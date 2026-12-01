import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { KEY_LIGHT, SKY_BOUNCE, GROUND_BOUNCE } from './palette';
import { GROUND } from './assets/ground';
import { audio, type SfxName } from '../audio/audio';
import { UNIT_MAP } from '../data/units';
import { BUILDING_MAP, bkind } from '../data/buildings';
import { FACTION_HOME, FACTION_MAP, laneId } from '../data/factions';
import { TERRAIN, FEATURE_INFO } from '../world/terrain';
import { bodyPos, getSurface, tileAt, type Universe } from '../world/gen';
import { HEX_SIZE, hexToWorld, hexesInRange as hexesInRangeW, type Hex } from '../world/hex';
import { mulberry, hashStr } from '../world/rng';
import { RANK_NAME, rankOf, uni, type GameState, type Unit } from '../sim/state';
import { EVENTS, type SimEvent } from '../sim/units';
import { pathStyle } from '../sim/progression';
import { SAT_INFO, satKind, satellitesOver } from '../sim/satellites';
import { isExplored, tileVisible, unitVisible } from '../sim/fog';
import { alienCityModel, satWreck, sandbagRing, tintModel, applyBuildingLook, applyUnitLook, buildingModel, civilianModel, deadTree, featureProp, siteModel, forkliftModel, mat, ruinGeometries, unitModel, unitModelKey, worldGeometries } from './models';
import { glowTexture, planetTexture, starfield } from './textures';
import { icon } from '../ui/icons';
import { findPath, neighbors } from '../world/hex';
import { settlementById } from '../sim/state';

export type ViewKind = 'galaxy' | 'system' | 'orbit' | 'surface';
export interface ViewRef { kind: ViewKind; id: string } // system id or body id
export type Pick =
  | { kind: 'hex'; body: string; c: number; r: number }
  | { kind: 'unit'; id: number }
  | { kind: 'settlement'; id: number }
  | { kind: 'body'; id: string }
  | { kind: 'system'; id: string };

export const OWNER_COLOR = (o: string) => o === 'player' ? '#4fe3ff' : o === 'raiders' ? '#e67e22' : o === 'wild' ? '#c0392b' : FACTION_MAP[o]?.color ?? '#aaa';

const SYS_SCALE = 1;      // system view units
const tileTop = (e: number) => 0.12 + e * 1.1;
const BEVEL = 0.07;
const WATER_Y = 0.16;

// Colour grade + vignette, applied in linear space before tone mapping (see docs/ART.md).
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, vignette: { value: 0.32 }, lift: { value: new THREE.Vector3(0.004, 0.006, 0.012) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float vignette; uniform vec3 lift; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 d = vUv - 0.5; float v = 1.0 - vignette * smoothstep(0.25, 0.85, length(d * vec2(1.25, 1.0)));
      c.rgb = c.rgb * v + lift; gl_FragColor = c; }`,
};

/** Terrain texture id per terrain type (see terrainMaterial). */
const TERRAIN_KIND: Partial<Record<string, number>> = {
  desert: 1, plains: 2, tundra: 2, ash: 3, ruins: 4, rock: 5, hills: 5, mountains: 5, crater: 5,
  grass: 6, forest: 6, jungle: 6, glass: 7, ice: 8, toxic: 9, crystal: 10, lava: 11,
};
/**
 * Hex tiles with procedural surface detail computed in world space, so no textures are shipped: wind-rippled dunes,
 * sun-cracked flats, ash streaks, city-block rubble, rock strata, scrub, glassed craters with glowing veins...
 */
let groundTex: Record<string, THREE.Texture> | null = null;
function groundTextures() {
  if (groundTex) return groundTex;
  const loader = new THREE.TextureLoader();
  groundTex = {};
  for (const [k, g] of Object.entries(GROUND)) {
    const t = loader.load(g.url);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    groundTex[k] = t;
  }
  return groundTex;
}
function terrainMaterial() {
  const m = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.92, metalness: 0.04 });
  const T = groundTextures();
  const avg = (k: string) => new THREE.Vector3(...GROUND[k].avg.map(v => Math.pow(v, 2.2)));   // texture average in linear space
  m.onBeforeCompile = sh => {
    for (const [k, i] of [['cracked', 0], ['rocky', 1], ['gravel', 2], ['rubble', 3], ['mossy', 4]] as [string, number][]) {
      sh.uniforms[`tGround${i}`] = { value: T[k] }; sh.uniforms[`gAvg${i}`] = { value: avg(k) };
    }
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aKind; varying float vKind; varying vec3 vTW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvKind = aKind; vTW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying float vKind; varying vec3 vTW;
      uniform sampler2D tGround0, tGround1, tGround2, tGround3, tGround4;
      uniform vec3 gAvg0, gAvg1, gAvg2, gAvg3, gAvg4;
      float tdM = 1.0; float tdR = -1.0; vec3 tdE = vec3(0.0); vec3 tdTex = vec3(1.0);
      // the owner's ground textures: detail relative to the texture's average, so each hex keeps its terrain colour
      vec3 groundDetail(sampler2D t, vec3 avg, vec2 uv, float strength) {
        vec3 c = texture2D(t, uv).rgb; return mix(vec3(1.0), c / max(avg, vec3(0.01)), strength);
      }
      float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vn(p); p *= 2.03; a *= 0.5; } return s; }
      vec3 vor(vec2 p) { vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0, id = 0.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)); vec2 o = vec2(h21(i + g), h21(i + g + 17.3));
          float d = length(g + o - f); if (d < d1) { d2 = d1; d1 = d; id = h21(i + g + 3.1); } else if (d < d2) d2 = d; }
        return vec3(d1, d2, id); }
      void terrainDetail() {
        int k = int(vKind + 0.5); vec2 p = vTW.xz;
        vec2 uv = p * 0.3 + vec2(fbm(p * 0.2), fbm(p * 0.2 + 7.0)) * 0.15;   // slight warp hides the repeat
        if (k == 1 || k == 2) tdTex = groundDetail(tGround0, gAvg0, uv, 0.85);
        else if (k == 5) tdTex = groundDetail(tGround1, gAvg1, uv, 0.75);
        else if (k == 3) tdTex = groundDetail(tGround2, gAvg2, uv, 0.8);
        else if (k == 4) tdTex = groundDetail(tGround3, gAvg3, uv * 0.8, 0.75);
        else if (k == 6) tdTex = groundDetail(tGround4, gAvg4, uv, 0.7);
        if (k == 1) {            // dunes: long wind ripples over big soft swells, fine grain
          float rip = sin(dot(p, vec2(0.8, 0.6)) * 13.0 + fbm(p * 1.3) * 7.0);
          tdM = 0.86 + 0.1 * rip + 0.18 * (fbm(p * 0.45) - 0.5) + (vn(p * 55.0) - 0.5) * 0.08;
        } else if (k == 2) {     // sun-cracked flats
          vec3 v = vor(p * 2.6); float edge = smoothstep(0.0, 0.07, v.y - v.x);
          tdM = mix(0.5, 1.0, edge) * (0.9 + 0.18 * fbm(p * 3.0));
        } else if (k == 3) {     // ash: streaked, cinder-specked
          tdM = 0.7 + 0.38 * fbm(vec2(p.x * 2.0, p.y * 0.7)) - step(0.86, vn(p * 34.0)) * 0.28;
        } else if (k == 4) {     // dead city blocks and rubble
          vec2 g = fract(p * 1.9); float lines = step(0.88, max(g.x, g.y));
          tdM = (0.72 + 0.35 * h21(floor(p * 1.9))) * (1.0 - 0.45 * lines) * (0.85 + 0.25 * vn(p * 22.0));
        } else if (k == 5) {     // rock strata
          tdM = 0.75 + 0.32 * fbm(vec2(p.x * 0.6, p.y * 3.2 + fbm(p * 0.8) * 2.5));
        } else if (k == 6) {     // scrub and grass
          tdM = 0.78 + 0.4 * vn(p * 16.0) * fbm(p * 1.7);
        } else if (k == 7) {     // glassed crater: smooth fused cells with hot veins
          vec3 v = vor(p * 2.8); float vein = 1.0 - smoothstep(0.0, 0.035, v.y - v.x);
          tdM = (0.7 + 0.35 * (1.0 - v.x) + v.z * 0.1) * mix(1.0, 0.55, vein); tdR = 0.16; tdE = vec3(0.03, 0.3, 0.24) * vein * 0.22;
        } else if (k == 8) {     // ice: smooth with hairline cracks
          vec3 v = vor(p * 1.2); tdM = (0.94 + 0.08 * fbm(p * 2.0)) * mix(0.82, 1.0, smoothstep(0.0, 0.03, v.y - v.x)); tdR = 0.35;
        } else if (k == 9) {     // toxic pools
          float b = smoothstep(0.45, 0.62, fbm(p * 1.6)); tdM = 0.78 + 0.3 * b; tdE = vec3(0.18, 0.22, 0.02) * b;
        } else if (k == 10) {    // crystal facets
          vec3 v = vor(p * 2.2); tdM = 0.7 + 0.55 * v.z; tdR = 0.2;
        } else if (k == 11) {    // lava: crust with glowing seams
          vec3 v = vor(p * 1.5); float seam = 1.0 - smoothstep(0.0, 0.09, v.y - v.x); tdM = 0.45 + 0.2 * fbm(p * 3.0); tdE = vec3(1.0, 0.35, 0.05) * seam * 1.5;
        }
      }`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nterrainDetail(); diffuseColor.rgb *= mix(1.0, tdM, 0.55) * tdTex;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (tdR >= 0.0) roughnessFactor = tdR;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += tdE;');
  };
  return m;
}

/** Soft, lumpy puff for fallout clouds (generated once). */
let puffTex: THREE.Texture | null = null;
function falloutPuff() {
  if (puffTex) return puffTex;
  const N = 128, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d')!, img = g.createImageData(N, N);
  const h = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vn = (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = x / N - 0.5, dy = y / N - 0.5, r = Math.sqrt(dx * dx + dy * dy) * 2;
    const n = vn(x / 14, y / 14) * 0.55 + vn(x / 6, y / 6) * 0.3 + vn(x / 3, y / 3) * 0.15;
    const a = Math.max(0, 1 - r) ** 1.5 * (0.45 + 0.75 * n);
    const o = (y * N + x) * 4; img.data[o] = 255; img.data[o + 1] = 255; img.data[o + 2] = 255; img.data[o + 3] = Math.min(255, a * 255);
  }
  g.putImageData(img, 0, 0);
  puffTex = new THREE.CanvasTexture(cv); puffTex.colorSpace = THREE.SRGBColorSpace;
  return puffTex;
}

/** Water surface material: standard lighting plus a moving ripple pattern in world space. */
function waterMaterial() {
  // animated water: layered wave normals catch the sun, fresnel reflects a pale sky at grazing angles, troughs darken
  const m = new THREE.MeshStandardMaterial({ color: '#1f6f9c', roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.86, flatShading: false });
  const uTime = { value: 0 };
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uTime; varying vec3 vWPos;
float wh(vec2 p) {
  return sin(p.x * 1.9 + uTime * 1.2) * 0.5 + sin(p.y * 2.3 - uTime * 0.9) * 0.4
       + sin((p.x + p.y) * 4.7 + uTime * 2.1) * 0.18 + sin((p.x - p.y) * 7.3 - uTime * 2.7) * 0.09;
}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 wp = vWPos.xz; float e = 0.05;
        float h0 = wh(wp), hx = wh(wp + vec2(e, 0.0)), hz = wh(wp + vec2(0.0, e));
        vec3 wn = normalize(vec3(-(hx - h0) / e * 0.18, 1.0, -(hz - h0) / e * 0.18));
        normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
        float crest = smoothstep(0.55, 1.05, h0);
        diffuseColor.rgb = mix(diffuseColor.rgb * 0.7, diffuseColor.rgb * 1.15 + vec3(0.02, 0.06, 0.08), h0 * 0.5 + 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.92, 0.98), crest * 0.35);   // foam on crests`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 vdir = normalize(cameraPosition - vWPos);
        float fres = pow(1.0 - max(dot(vdir, vec3(0.0, 1.0, 0.0)), 0.0), 3.0);
        totalEmissiveRadiance += vec3(0.22, 0.32, 0.4) * fres * 0.6;`);
  };
  m.userData.uTime = uTime;
  return m;
}

interface Seg { phase: number; pts: THREE.Vector3[]; started?: boolean }
interface UnitVis {
  obj: THREE.Group; segs: Seg[]; t: number; dying?: number; pos: THREE.Vector3; key: string;
  cat: string; model: string; models: THREE.Object3D[]; yaw: number; moving: number; lunge?: { dir: THREE.Vector3; t: number; dist: number }; shake?: number; flash?: number;
}
/** A short-lived effect: returns false when finished. */
type Anim = (dt: number) => boolean;
const CITY_SLOTS: [number, number][] = [
  ...[0, 1, 2, 3, 4, 5].map(i => [Math.cos(i * Math.PI / 3 + Math.PI / 6) * 0.5, Math.sin(i * Math.PI / 3 + Math.PI / 6) * 0.5] as [number, number]),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => [Math.cos(i * Math.PI / 6) * 0.79, Math.sin(i * Math.PI / 6) * 0.79] as [number, number]),
];

export class Engine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  root = new THREE.Group();
  view: ViewRef = { kind: 'surface', id: 'sol:terra' };
  s!: GameState;
  U!: Universe;
  labelsEl: HTMLElement;
  labels: { el: HTMLElement; pos: THREE.Vector3 }[] = [];
  pickables: THREE.Object3D[] = [];
  unitVis = new Map<number, UnitVis>();
  unitLayer = new THREE.Group();
  fx = new THREE.Group();
  overlay = new THREE.Group();
  ambient = new THREE.Group();
  tileMesh: THREE.InstancedMesh | null = null;
  fogSig = '';
  buildSig = '';
  eventCursor = 0;
  phase = 0;          // currently playing phase index
  maxPhase = 0;
  phaseOwners: string[] = [];
  phaseTimer = 0;
  onPhase: (owner: string | null) => void = () => {};
  onPick: (p: Pick | null, button: number, shift?: boolean) => void = () => {};
  onHover: (p: Pick | null) => void = () => {};
  selectedUnit: number | null = null;
  flags = new Map<number, HTMLElement>();
  lens: 'none' | 'resources' | 'logistics' = 'none';
  lensGroup = new THREE.Group();
  /** resource-lens hex highlights (rebuilt with the buildings) and the selected city's borders */
  resLens = new THREE.Group();
  influence = new THREE.Group();
  clock = new THREE.Clock();
  private down = { x: 0, y: 0, b: 0 };
  private raycaster = new THREE.Raycaster();
  private stars: THREE.Points;
  private sun: THREE.DirectionalLight;
  private keys = new Set<string>();
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private capMesh: THREE.InstancedMesh | null = null;
  private waterMesh: THREE.InstancedMesh | null = null;
  private animNodes: THREE.Object3D[] = [];
  private animScan = 0;

  constructor(container: HTMLElement, labels: HTMLElement) {
    this.labelsEl = labels;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 3000);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.45, 1.25);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new ShaderPass(GradeShader));
    this.composer.addPass(new OutputPass());
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.scene.add(this.root, this.unitLayer, this.fx, this.overlay, this.ambient, this.lensGroup, this.resLens, this.influence);
    this.scene.add(new THREE.HemisphereLight(SKY_BOUNCE, GROUND_BOUNCE, 0.75));
    this.sun = new THREE.DirectionalLight(KEY_LIGHT, 2.2);
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.02;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.scene.add(this.sun, this.sun.target);
    this.stars = starfield();
    this.scene.add(this.stars);
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', e => { this.down = { x: e.clientX, y: e.clientY, b: e.button }; });
    el.addEventListener('pointerup', e => {
      // a finger wobbles more than a mouse: allow a little drift before a tap becomes a pan
      if (Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > (e.pointerType === 'touch' ? 14 : 6)) return;
      this.onPick(this.pickAt(e.clientX, e.clientY), e.button, e.shiftKey);
    });
    el.addEventListener('contextmenu', e => e.preventDefault());
    let last = 0;
    el.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;   // no hover on touch screens
      const now = performance.now(); if (now - last < 60) return; last = now;
      this.onHover(this.pickAt(e.clientX, e.clientY));
    });
    el.addEventListener('pointerleave', () => this.onHover(null));
    window.addEventListener('keydown', e => { if (!(e.target as HTMLElement).matches('input,select,textarea')) this.keys.add(e.key.toLowerCase()); });
    window.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    const p = this.renderer.domElement.parentElement!;
    const w = p.clientWidth, h = p.clientHeight;
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ view switching
  setView(s: GameState, v: ViewRef) {
    this.s = s; this.U = uni(s);
    this.view = v;
    this.clearGroup(this.root); this.clearGroup(this.overlay); this.clearGroup(this.ambient); this.clearGroup(this.fx);
    for (const uv of this.unitVis.values()) this.unitLayer.remove(uv.obj);
    this.unitVis.clear();
    for (const f of this.flags.values()) f.remove();
    this.flags.clear();
    this.clearLens(); this.clearGroup(this.resLens); this.clearGroup(this.satGroup); this.satSig = ''; this.clearGroup(this.influence); this.influenceSig = '';
    this.pickables = []; this.tileMesh = null; this.capMesh = null; this.waterMesh = null; this.animScan = 0; this.anims = []; this.clearRoute('path'); this.clearRoute('orders'); for (const l of this.falloutLabels) l.el.remove(); this.falloutLabels = []; this.falloutSig = ''; this.reachSig = ''; this.pathSig = ''; this.ordersSig = ''; this.fogSig = ''; this.buildSig = '';
    this.setLabels([]);
    const c = this.controls;
    c.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    c.enablePan = true; c.minPolarAngle = 0; c.maxPolarAngle = Math.PI;
    this.scene.fog = null;
    if (v.kind === 'galaxy') this.buildGalaxy();
    else if (v.kind === 'system') this.buildSystem(v.id);
    else if (v.kind === 'orbit') this.buildOrbit(v.id);
    else this.buildSurface(v.id);
    this.sync(s);
  }

  private clearGroup(g: THREE.Group) { while (g.children.length) g.remove(g.children[0]); }

  private staticLabels: { el: HTMLElement; pos: THREE.Vector3 }[] = [];
  /** Replace the view's static labels (names, banners); transient ones (damage, turn numbers) and unit flags stay. */
  private setLabels(items: { text: string; pos: THREE.Vector3; cls?: string; html?: boolean }[]) {
    for (const l of this.staticLabels) l.el.remove();
    this.labels = this.labels.filter(l => !this.staticLabels.includes(l));
    this.staticLabels = items.map(it => {
      const el = document.createElement('div');
      el.className = 'lbl ' + (it.cls ?? '');
      if (it.html) el.innerHTML = it.text; else el.textContent = it.text;
      this.labelsEl.appendChild(el);
      return { el, pos: it.pos };
    });
    this.labels.push(...this.staticLabels);
  }

  // ------------------------------------------------------------ galaxy
  private buildGalaxy() {
    const s = this.s, U = this.U;
    this.camera.position.set(0, 70, 55); this.controls.target.set(0, 0, 0);
    this.controls.minDistance = 20; this.controls.maxDistance = 200;
    this.sun.position.set(0, 50, 0); this.sun.intensity = 0.5;
    const neb = mulberry(4242);
    for (let i = 0; i < 18; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: ['#3a2a6a', '#1a3a6a', '#4a1a4a', '#1a4a5a'][i % 4], transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.position.set((neb() - 0.5) * 120, -12 - neb() * 10, (neb() - 0.5) * 80); sp.scale.setScalar(30 + neb() * 50);
      this.root.add(sp);
    }
    const labels: Parameters<Engine['setLabels']>[0] = [];
    for (const sys of Object.values(U.systems)) {
      if (!s.knownSystems.includes(sys.id)) continue;
      const explored = s.exploredSystems.includes(sys.id);
      const p = new THREE.Vector3(...sys.pos);
      const star = new THREE.Mesh(new THREE.SphereGeometry(explored ? 0.9 : 0.6, 16, 12), new THREE.MeshBasicMaterial({ color: explored ? sys.star : '#556' }));
      star.position.copy(p); star.userData.pick = { kind: 'system', id: sys.id };
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: sys.star, transparent: true, opacity: explored ? 0.9 : 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.scale.setScalar(explored ? 6 : 3.5); glow.position.copy(p);
      this.root.add(star, glow); this.pickables.push(star);
      const fac = sys.faction ? s.factions[sys.faction] : null;
      if (fac?.contacted) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.07, 6, 32), new THREE.MeshBasicMaterial({ color: FACTION_MAP[sys.faction!].color }));
        ring.position.copy(p); ring.rotation.x = Math.PI / 2; this.root.add(ring);
      }
      const statusTag = fac && ['war', 'accord', 'alliance', 'occupied', 'vassal'].includes(fac.status) ? ` (${fac.status})` : '';
      labels.push({ text: explored ? `${sys.name}${statusTag}` : `${sys.name} (?)`, pos: p.clone().add(new THREE.Vector3(0, -2.4, 0)), cls: explored ? '' : 'dim' });
    }
    for (const sys of Object.values(U.systems)) for (const n of sys.lanes) {
      if (sys.id > n || !s.knownSystems.includes(sys.id) || !s.knownSystems.includes(n)) continue;
      const vis = s.exploredSystems.includes(sys.id) || s.exploredSystems.includes(n);
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...sys.pos), new THREE.Vector3(...U.systems[n].pos)]);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: vis ? '#5a7aa8' : '#2a3040', transparent: true, opacity: vis ? 0.8 : 0.4 }));
      this.root.add(line);
      void laneId;
    }
    this.setLabels(labels);
  }

  // ------------------------------------------------------------ system
  private buildSystem(sysId: string) {
    const s = this.s, U = this.U;
    const sys = U.systems[sysId];
    this.camera.position.set(0, 70, 80); this.controls.target.set(0, 0, 0);
    this.controls.minDistance = 10; this.controls.maxDistance = 260;
    this.sun.position.set(0, 0, 0); this.sun.intensity = 0;
    const starLight = new THREE.PointLight(sys.star, 3000, 0, 1.6);
    this.root.add(starLight);
    const star = new THREE.Mesh(new THREE.SphereGeometry(sys.starSize, 24, 16), new THREE.MeshBasicMaterial({ color: sys.star }));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: sys.star, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(sys.starSize * 7);
    this.root.add(star, glow);
    const labels: Parameters<Engine['setLabels']>[0] = [{ text: sys.name, pos: new THREE.Vector3(0, sys.starSize + 2, 0), cls: 'big' }];
    const explored = s.exploredSystems.includes(sysId);
    for (const bid of sys.bodies) {
      const b = U.bodies[bid];
      const p = new THREE.Vector3(...bodyPos(U, bid)).multiplyScalar(SYS_SCALE);
      if (!b.parent && b.kind !== 'jump') {
        const ring = new THREE.Mesh(new THREE.RingGeometry(b.orbit - 0.06, b.orbit + 0.06, 96), new THREE.MeshBasicMaterial({ color: '#2a3a50', side: THREE.DoubleSide, transparent: true, opacity: 0.6 }));
        ring.rotation.x = -Math.PI / 2; this.root.add(ring);
      }
      if (!explored && bid !== `${sysId}:jump`) continue;
      let obj: THREE.Object3D;
      if (b.kind === 'jump') {
        obj = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.18, 8, 40), new THREE.MeshBasicMaterial({ color: '#b48cff' }));
        obj.rotation.x = Math.PI / 2;
      } else if (b.kind === 'asteroid') {
        obj = this.asteroidBelt(b.orbit, bid);
        const marker = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 6), mat('#8a8070'));
        marker.position.copy(p); marker.userData.pick = { kind: 'body', id: bid }; this.root.add(marker); this.pickables.push(marker);
      } else {
        const fogKey = s.surveyed.includes(bid) ? 'all' : (s.explored[bid] ?? '').length + ':' + ((s.explored[bid] ?? '').split('1').length);
        const tex = planetTexture(U, b, i => b.w ? isExplored(s, bid, i % b.w, Math.floor(i / b.w)) : true, fogKey);
        obj = new THREE.Mesh(new THREE.SphereGeometry(b.size, 32, 20), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
        obj.position.copy(p);
        if (b.kind === 'gas' && hashStr(bid) % 2) {
          const r = new THREE.Mesh(new THREE.RingGeometry(b.size * 1.4, b.size * 2.1, 48), new THREE.MeshBasicMaterial({ color: '#c8b090', side: THREE.DoubleSide, transparent: true, opacity: 0.5 }));
          r.rotation.x = -Math.PI / 2.4; r.position.copy(p); this.root.add(r);
        }
      }
      if (b.kind !== 'asteroid') { obj.userData.pick = { kind: 'body', id: bid }; this.pickables.push(obj); obj.position.copy(p); }
      this.root.add(obj);
      const st = s.settlements.find(x => x.body === bid && x.owner === 'player');
      const fac = b.homeworldOf && s.factions[b.homeworldOf].contacted ? ` · ${FACTION_MAP[b.homeworldOf].name}` : '';
      labels.push({ text: `${b.name}${st ? ' ★' : ''}${fac}`, pos: p.clone().add(new THREE.Vector3(0, -b.size - 1.2, 0)), cls: b.parent ? 'small' : '' });
    }
    this.setLabels(labels);
  }

  private asteroidBelt(radius: number, id: string) {
    const n = 600;
    const geo = new THREE.DodecahedronGeometry(0.18, 0);
    const im = new THREE.InstancedMesh(geo, mat('#7a7068'), n);
    const r = mulberry(hashStr(id));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, rad = radius + (r() - 0.5) * 3;
      q.setFromEuler(new THREE.Euler(r() * 3, r() * 3, r() * 3)); sc.setScalar(0.4 + r() * 1.4);
      m.compose(new THREE.Vector3(Math.cos(a) * rad, (r() - 0.5) * 0.6, Math.sin(a) * rad), q, sc);
      im.setMatrixAt(i, m);
    }
    return im;
  }

  // ------------------------------------------------------------ orbit (planet + moons + stations)
  private buildOrbit(bodyId: string) {
    const s = this.s, U = this.U;
    const b = U.bodies[bodyId];
    const R = b.kind === 'gas' ? 9 : b.kind === 'asteroid' ? 3 : 6;
    this.camera.position.set(0, 10, 26); this.controls.target.set(0, 0, 0);
    this.controls.minDistance = R + 2; this.controls.maxDistance = 90;
    this.sun.position.set(-40, 20, 30); this.sun.target.position.set(0, 0, 0); this.sun.intensity = 2.6; this.sun.castShadow = false;
    const fogKey = s.surveyed.includes(bodyId) ? 'all' : (s.explored[bodyId] ?? '').split('1').length + '';
    let planet: THREE.Mesh;
    if (b.kind === 'asteroid') {
      planet = new THREE.Mesh(new THREE.DodecahedronGeometry(R, 1), mat('#7a7068'));
      this.root.add(this.asteroidBelt(R * 2.2, bodyId + 'o'));
    } else {
      const tex = planetTexture(U, b, i => b.w ? isExplored(s, bodyId, i % b.w, Math.floor(i / b.w)) : true, fogKey);
      planet = new THREE.Mesh(new THREE.SphereGeometry(R, 64, 40), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
      if (b.kind !== 'barren' && b.kind !== 'gas') {
        const atm = new THREE.Mesh(new THREE.SphereGeometry(R * 1.04, 48, 32), new THREE.MeshBasicMaterial({ color: b.kind === 'ruined' ? '#c08a60' : b.kind === 'toxic' ? '#c0c060' : '#7ab8ff', transparent: true, opacity: 0.12, side: THREE.BackSide }));
        this.root.add(atm);
      }
    }
    planet.userData.pick = { kind: 'body', id: bodyId };
    this.root.add(planet); this.pickables.push(planet);
    const labels: Parameters<Engine['setLabels']>[0] = [{ text: b.name + (b.w ? ' — click the planet to land' : ''), pos: new THREE.Vector3(0, R + 1.5, 0), cls: 'big' }];
    // moons
    const moons = Object.values(U.bodies).filter(m => m.parent === bodyId);
    moons.forEach((m, i) => {
      const d = R * 2.4 + i * 5;
      const tex = planetTexture(U, m, j => m.w ? isExplored(s, m.id, j % m.w, Math.floor(j / m.w)) : true, s.surveyed.includes(m.id) ? 'all' : (s.explored[m.id] ?? '').split('1').length + '');
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(m.size * 2.2, 32, 20), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
      mesh.position.set(Math.cos(m.phase) * d, 0.5, Math.sin(m.phase) * d);
      mesh.userData.pick = { kind: 'body', id: m.id };
      this.root.add(mesh); this.pickables.push(mesh);
      labels.push({ text: m.name, pos: mesh.position.clone().add(new THREE.Vector3(0, -m.size * 2.2 - 0.8, 0)), cls: 'small' });
    });
    // stations
    for (const st of s.settlements.filter(x => x.orbital && x.body === bodyId)) {
      const G = new THREE.Group();
      st.buildings.forEach((bl, i) => {
        const model = buildingModel(BUILDING_MAP[bl.type].model, OWNER_COLOR(st.owner));
        if (bl.type === 'station_core') { /* center */ }
        else if (bl.type === 'ring') model.scale.setScalar(0.4);
        else if (bl.type === 'tether') model.position.set(0, 0, 0);
        else { const a = (i / Math.max(1, st.buildings.length)) * Math.PI * 2; model.position.set(Math.cos(a) * 2.4, 0, Math.sin(a) * 2.4); model.scale.setScalar(0.6); }
        if (bl.left) model.traverse(o => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = mat('#7a8aa0', { opacity: 0.35 }); });
        G.add(model);
      });
      G.position.set(R + 5, 2, 0); G.rotation.z = 0.2;
      G.traverse(o => { o.userData.pick = { kind: 'settlement', id: st.id }; });
      this.root.add(G); this.pickables.push(...G.children);
      labels.push({ text: st.name, pos: G.position.clone().add(new THREE.Vector3(0, 2.4, 0)), cls: st.owner === 'player' ? 'own' : '' });
      if (st.buildings.some(x => x.type === 'tether' && !x.left)) {
        const t = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 6, 6), mat('#cfefff', { emissive: '#4a7a9a' }));
        t.position.set(R + 2.5, 1, 0); t.rotation.z = Math.PI / 2 + 0.3; this.root.add(t);
      }
    }
    this.setLabels(labels);
  }

  // ------------------------------------------------------------ surface
  private buildSurface(bodyId: string) {
    const U = this.U;
    const surf = getSurface(U, bodyId);
    const w = surf.w, h = surf.h;
    const center = hexToWorld(w / 2, h / 2);
    const hq = this.s.settlements.find(x => x.id === this.s.hq && x.body === bodyId);
    const focus = hq ? hexToWorld(hq.c, hq.r) : center;
    this.camera.position.set(focus.x, 22, focus.z + 20); this.controls.target.set(focus.x, 0, focus.z);
    this.controls.minDistance = 6; this.controls.maxDistance = 70;
    this.controls.maxPolarAngle = Math.PI * 0.42;
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.screenSpacePanning = false;
    this.sun.position.set(center.x - 28, 42, center.z + 22); this.sun.target.position.set(center.x, 0, center.z); this.sun.intensity = 2.2; this.sun.castShadow = true;
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = -50; sc.right = 50; sc.top = 50; sc.bottom = -50; sc.far = 200; sc.updateProjectionMatrix();
    const b = U.bodies[bodyId];
    this.scene.fog = new THREE.Fog(b.kind === 'ruined' ? 0x3a2e26 : b.kind === 'ice' ? 0x1c2836 : 0x141a24, 55, 140);
    const tileMat = terrainMaterial();
    const geo = new THREE.CylinderGeometry(HEX_SIZE * 0.985, HEX_SIZE * 0.985, 1, 6);
    geo.translate(0, 0.5, 0);
    geo.setAttribute('aKind', new THREE.InstancedBufferAttribute(new Float32Array(w * h), 1));
    const im = new THREE.InstancedMesh(geo, tileMat, w * h);
    im.receiveShadow = true;
    im.userData.pickHex = bodyId;
    this.tileMesh = im;
    // bevelled cap: a short frustum on top of each prism, unscaled so every tile gets the same chamfer
    const capGeo = new THREE.CylinderGeometry(HEX_SIZE * 0.9, HEX_SIZE * 0.985, BEVEL, 6);
    capGeo.translate(0, BEVEL / 2, 0);
    capGeo.setAttribute('aKind', geo.getAttribute('aKind'));
    const cap = new THREE.InstancedMesh(capGeo, tileMat, w * h);
    cap.receiveShadow = true; cap.userData.pickHex = bodyId;
    this.capMesh = cap;
    this.root.add(im, cap); this.pickables.push(im, cap);
    const water = new THREE.InstancedMesh(new THREE.CylinderGeometry(HEX_SIZE, HEX_SIZE, 0.02, 6), waterMaterial(), w * h);
    water.count = 0; water.receiveShadow = true;
    this.waterMesh = water; this.root.add(water);
    // ground skirt
    const base = new THREE.Mesh(new THREE.PlaneGeometry(w * 2 + 40, h * 1.5 + 40), new THREE.MeshStandardMaterial({ color: '#0a0c10' }));
    base.rotation.x = -Math.PI / 2; base.position.set(center.x, -0.01, center.z); this.root.add(base);
  }

  private decorations = new THREE.Group();
  // ------------------------------------------------------------ radioactive fallout clouds
  private falloutGroup = new THREE.Group();
  private falloutSig = '';
  private refreshFallout() {
    const s = this.s, body = this.view.id;
    const clouds = (s.fallout ?? []).filter(c => c.body === body);
    const sig = JSON.stringify(clouds.map(c => [c.id, c.c, c.r, c.rad])) + (s.explored[body] ?? '').length + (s.explored[body] ?? '').split('1').length;
    if (sig === this.falloutSig && this.falloutGroup.parent) return;
    this.falloutSig = sig;
    this.root.remove(this.falloutGroup);
    this.falloutGroup = new THREE.Group();
    for (const l of this.falloutLabels) { l.el.remove(); this.labels = this.labels.filter(x => x !== l); }
    this.falloutLabels = [];
    const tex = falloutPuff();
    const groundMat = new THREE.MeshBasicMaterial({ color: '#7a9a28', transparent: true, opacity: 0.12, depthWrite: false });
    const disc = new THREE.CircleGeometry(0.92, 6); disc.rotateX(-Math.PI / 2); disc.rotateY(Math.PI / 6);
    const b = this.U.bodies[body];
    for (const cl of clouds) {
      const hexes = [...Array(0)] as { c: number; r: number }[];
      for (let r = Math.max(0, cl.r - cl.rad); r <= Math.min(b.h - 1, cl.r + cl.rad); r++) for (let c = Math.max(0, cl.c - cl.rad - 1); c <= Math.min(b.w - 1, cl.c + cl.rad + 1); c++)
        if (this.hexDistance(cl, { c, r }) <= cl.rad && isExplored(s, body, c, r)) hexes.push({ c, r });
      if (!hexes.length) continue;
      for (const h of hexes) {
        const p = this.hexPos(body, h);
        const d = new THREE.Mesh(disc, groundMat); d.position.set(p.x, p.y + 0.04, p.z); d.userData.glow = { phase: h.c * 0.7 + h.r };
        this.falloutGroup.add(d);
        // billowing puffs over every hex of the cloud
        for (let k = 0; k < 3; k++) {
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: k ? '#9cb048' : '#c8d468', transparent: true, opacity: 0.5, depthWrite: false }));
          const ox = (Math.sin(cl.id * 3 + h.c * 1.7 + k * 2.1)) * 0.45, oz = Math.cos(cl.id * 5 + h.r * 1.3 + k * 1.7) * 0.45;
          sp.position.set(p.x + ox, p.y + 0.7 + k * 0.35, p.z + oz);
          const sc = 1.6 + ((h.c * 13 + h.r * 7 + k * 5) % 7) * 0.12; sp.scale.set(sc, sc * 0.7, 1);
          sp.userData.puff = { base: sp.position.clone(), phase: cl.id + h.c * 0.9 + h.r * 0.4 + k, sc };
          this.falloutGroup.add(sp);
        }
      }
      const cp = this.hexPos(body, cl);
      const el = document.createElement('div'); el.className = 'lbl radmark'; el.innerHTML = icon('radiation', '', 16);
      el.title = 'Radioactive fallout'; this.labelsEl.appendChild(el);
      const entry = { el, pos: cp.clone().add(new THREE.Vector3(0, 1.9, 0)) }; this.falloutLabels.push(entry); this.labels.push(entry);
    }
    this.root.add(this.falloutGroup);
  }
  private falloutLabels: { el: HTMLElement; pos: THREE.Vector3 }[] = [];
  private hexDistance(a: Hex, b: Hex) {
    const cube = (h: Hex) => { const x = h.c - (h.r - (h.r & 1)) / 2; return [x, h.r, -x - h.r]; };
    const A = cube(a), B = cube(b);
    return Math.max(Math.abs(A[0] - B[0]), Math.abs(A[1] - B[1]), Math.abs(A[2] - B[2]));
  }

  private refreshTiles() {
    const s = this.s, U = this.U, bodyId = this.view.id;
    const surf = getSurface(U, bodyId);
    const sig = (s.explored[bodyId] ?? '') + '|' + s.surveyed.includes(bodyId) + '|' + s.turn + '|' + s.units.length + '|' + s.cleared.length + '|' + (s.sites?.length ?? 0) + '|' + (s.debris?.length ?? 0);
    if (sig === this.fogSig) return;
    this.fogSig = sig;
    const im = this.tileMesh!, cap = this.capMesh!, water = this.waterMesh!;
    const kinds = im.geometry.getAttribute('aKind') as THREE.InstancedBufferAttribute;
    let nWater = 0;
    const m = new THREE.Matrix4(), col = new THREE.Color();
    const r = mulberry(hashStr(bodyId + 'tint'));
    this.root.remove(this.decorations);
    this.decorations = new THREE.Group();
    const trees: THREE.Vector3[] = [], peaks: [THREE.Vector3, number][] = [], hills: [THREE.Vector3, number][] = [], stones: [THREE.Vector3, number][] = [], ruins: THREE.Vector3[] = [];
    for (let i = 0; i < surf.tiles.length; i++) {
      const c = i % surf.w, rr = Math.floor(i / surf.w);
      const t = surf.tiles[i];
      const p = hexToWorld(c, rr);
      const exp = isExplored(s, bodyId, c, rr);
      const vis = exp && tileVisible(s, bodyId, c, rr);
      const T = TERRAIN[t.t];
      const top = exp ? tileTop(t.e) : 0.05;
      m.makeScale(1, Math.max(0.01, top - BEVEL), 1); m.setPosition(p.x, 0, p.z);
      im.setMatrixAt(i, m);
      m.makeTranslation(p.x, Math.max(0.01, top - BEVEL), p.z);
      cap.setMatrixAt(i, m);
      if (!exp) col.set('#0d1015');
      else { col.set(T.color).multiplyScalar(0.88 + r() * 0.24); if (T.water) col.multiplyScalar(0.55); if (!vis) col.multiplyScalar(0.5); }
      im.setColorAt(i, col.clone().multiplyScalar(0.82));
      cap.setColorAt(i, col);
      kinds.setX(i, exp ? TERRAIN_KIND[t.t] ?? 0 : 0);
      if (exp && T.water) { m.makeTranslation(p.x, Math.max(WATER_Y, top + 0.012), p.z); water.setMatrixAt(nWater, m); water.setColorAt(nWater, col.set(vis ? (t.t === 'deep' ? '#1f6a9a' : '#3a9ac0') : '#1a3a50')); nWater++; }
      if (!exp) continue;
      const y = top;
      if (t.t === 'forest' || t.t === 'jungle') for (let k = 0; k < 4; k++) trees.push(new THREE.Vector3(p.x + (r() - 0.5) * 1.1, y, p.z + (r() - 0.5) * 1.1));
      else if ((t.t === 'ash' || t.t === 'plains' || t.t === 'tundra') && r() < 0.3) for (let k = 0; k < 1 + Math.floor(r() * 2); k++) trees.push(new THREE.Vector3(p.x + (r() - 0.5) * 1.1, y, p.z + (r() - 0.5) * 1.1));   // lone dead trees
      if (t.t === 'mountains') peaks.push([new THREE.Vector3(p.x, y - 0.03, p.z), 0.36 + r() * 0.04]);   // centred and small enough that even the long axis stays inside the hex   // sized so the base stays inside its hex
      if (t.t === 'hills') hills.push([new THREE.Vector3(p.x + (r() - 0.5) * 0.4, y, p.z + (r() - 0.5) * 0.3), 0.45 + r() * 0.25]);
      // loose boulders on rocky and sandy ground
      if ((t.t === 'rock' || t.t === 'desert' || t.t === 'crater' || t.t === 'tundra') && r() < 0.35) for (let k = 0; k < 1 + Math.floor(r() * 2); k++) stones.push([new THREE.Vector3(p.x + (r() - 0.5) * 1.2, y, p.z + (r() - 0.5) * 1.2), 0.35 + r() * 0.5]);
      if (t.t === 'ruins') { ruins.push(new THREE.Vector3(p.x + (r() - 0.5) * 0.3, y, p.z + (r() - 0.5) * 0.3)); if (r() < 0.4) ruins.push(new THREE.Vector3(p.x + (r() - 0.5) * 0.9, y, p.z + (r() - 0.5) * 0.9)); }
      if (t.f && !s.cleared.includes(`${bodyId}:${c}:${rr}`) && !s.settlements.some(st => st.body === bodyId && st.buildings.some(bl => bl.c === c && bl.r === rr && bl.type !== 'road' && bkind(bl.type) !== 'city'))) {
        const fm = this.featureModel(t.f);
        fm.position.set(p.x + 0.35, y, p.z + 0.3);
        this.decorations.add(fm);
      }
    }
    for (const x of [im, cap, water]) { x.instanceMatrix.needsUpdate = true; if (x.instanceColor) x.instanceColor.needsUpdate = true; }
    kinds.needsUpdate = true;
    this.refreshFallout();
    water.count = nWater;
    this.animScan = 0;
    /**
     * Scatter copies of a mesh in map chunks: one instanced mesh per region with its own bounds, so the renderer
     * (and the shadow pass) skips regions outside the view instead of drawing every copy on the map each frame.
     */
    const CHUNK = 22;
    const chunked = (geo: THREE.BufferGeometry, material: THREE.Material, n: number, place: (i: number, m: THREE.Matrix4) => THREE.Vector3, receive = false) => {
      const mats: THREE.Matrix4[] = [], buckets = new Map<string, number[]>();
      for (let i = 0; i < n; i++) { const m = new THREE.Matrix4(), p = place(i, m); mats.push(m); const k = `${Math.floor(p.x / CHUNK)},${Math.floor(p.z / CHUNK)}`; (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(i); }
      for (const idxs of buckets.values()) {
        const x = new THREE.InstancedMesh(geo, material, idxs.length);
        idxs.forEach((i, j) => x.setMatrixAt(j, mats[i]));
        x.computeBoundingSphere(); x.castShadow = true; x.receiveShadow = receive; this.decorations.add(x);
      }
    };
    // the owner's dead-tree pack: three variants, randomly turned and sized
    const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, color: new THREE.Color(1.3, 1.25, 1.2) });
    for (let v = 0; v < 3; v++) {
      const list = trees.filter((_, i) => i % 3 === v);
      if (!list.length) continue;
      for (const geo of deadTree(v)) {
        const q = new THREE.Quaternion();
        chunked(geo, treeMat, list.length, (i, mm) => { const p = list[i]; q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (p.x * 7.3 + p.z * 3.1) % 6.28); const sc = 0.75 + ((p.x * 13 + p.z * 7) % 1 + 1) % 1 * 0.6; mm.compose(p, q, new THREE.Vector3(sc, sc, sc)); return p; });
      }
    }
    // mountains, hills and boulders from the Sketchfab packs (docs/CREDITS.md), randomly turned and sized
    const kind = U.bodies[bodyId].kind;
    const rockTint = kind === 'ice' ? '#e8f0f4' : kind === 'lava' ? '#5a4a44' : '#b59a80';
    const scatter = (key: string, list: [THREE.Vector3, number][], tint: string, squash = 1) => {
      if (!list.length) return;
      const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, side: THREE.DoubleSide, color: new THREE.Color(tint).multiplyScalar(1.2) });
      for (const geo of worldGeometries(key)) {
        const q = new THREE.Quaternion();
        chunked(geo, material, list.length, (i, mm) => { const [p, sc] = list[i]; q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (p.x * 5.1 + p.z * 2.3) % 6.28); mm.compose(p, q, new THREE.Vector3(sc, sc * squash, sc)); return p; }, true);
      }
    };
    scatter('mountain', peaks, kind === 'ice' ? '#ffffff' : '#c8b8a8', 2.3);
    scatter('hillrock', hills, rockTint);
    for (let v = 0; v < 3; v++) scatter('rock' + v, stones.filter((_, i) => i % 3 === v), rockTint);
    // fallen satellites: a scorched wreck with a smoking crater
    for (const d of s.debris ?? []) {
      if (d.body !== bodyId || !isExplored(s, bodyId, d.c, d.r)) continue;
      const p = this.hexPos(bodyId, d), g = satWreck();
      g.position.copy(p).add(new THREE.Vector3(0.42, 0, -0.32)); g.scale.setScalar(1.3); g.rotation.y = (d.id * 1.7) % 6.28; this.decorations.add(g);   // off to the side so units on the hex don't hide it
    }
    // expedition sites: an excavation among old ruins, marked by a golden beacon
    for (const site of s.sites ?? []) {
      if (site.body !== bodyId || !isExplored(s, bodyId, site.c, site.r)) continue;
      const p = this.hexPos(bodyId, site), g = new THREE.Group();
      const ruin = siteModel(); ruin.position.set(0, 0, 0); g.add(ruin);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.14, 2.2, 8, 1, true), new THREE.MeshBasicMaterial({ color: '#ffd166', transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      beam.position.y = 1.1; g.add(beam);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.03, 6, 28), mat('#ffd166', { emissive: '#ffd166', glow: 2 }));
      ring.rotation.x = Math.PI / 2; ring.position.y = 0.04; ring.userData.pulse = { speed: 1.3 }; g.add(ring);
      g.position.copy(p); g.userData.site = true;
      this.decorations.add(g);
    }
    // the owner's ruined buildings: mostly the concrete block, the (heavier) wooden shack on one ruin in five
    const ruinMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, side: THREE.DoubleSide, color: new THREE.Color(1.3, 1.25, 1.2) });
    const hash = (p: THREE.Vector3) => ((p.x * 12.9898 + p.z * 78.233) % 1 + 1) % 1;
    for (let v = 0; v < 2; v++) {
      const list = ruins.filter(p => (hash(p) < 0.2 ? 0 : 1) === v);
      if (!list.length) continue;
      for (const geo of ruinGeometries(v)) {
        const q = new THREE.Quaternion();
        chunked(geo, ruinMat, list.length, (i, mm) => { const p = list[i]; q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash(p) * 37 % 6.28); const sc = (v ? 0.55 : 0.5) + (hash(p) * 7 % 1) * 0.3; mm.compose(p, q, new THREE.Vector3(sc, sc, sc)); return p; }, true);
      }
    }
    this.root.add(this.decorations);
  }

  /** A road piece: a pad on the hex and a strip toward every neighbouring road or settlement. */
  private roadModel(c: number, r: number, roads: Set<string>, building: boolean) {
    const surf = getSurface(this.U, this.view.id);
    const g = new THREE.Group();
    const p = hexToWorld(c, r), y = tileTop(tileAt(surf, c, r).e) + 0.012;
    const asphalt = mat(building ? '#8a7a5a' : '#3b3834', { rough: 0.95, metal: 0 }), paint = mat('#d8c48a', { rough: 0.8 });
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 6), asphalt); pad.position.set(p.x, y, p.z); pad.receiveShadow = true; g.add(pad);
    for (const n of neighbors(c, r, surf.w, surf.h)) {
      if (!roads.has(`${n.c},${n.r}`)) continue;
      const q = hexToWorld(n.c, n.r);
      const dx = q.x - p.x, dz = q.z - p.z, len = Math.hypot(dx, dz) / 2;
      const ny = tileTop(tileAt(surf, n.c, n.r).e) + 0.012;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(len, 0.02, 0.24), asphalt);
      strip.position.set(p.x + dx / 4, (y + (y + ny) / 2) / 2, p.z + dz / 4);
      strip.rotation.y = Math.atan2(-dz, dx); strip.rotation.z = Math.atan2(((y + ny) / 2 - y), len);
      strip.receiveShadow = true; g.add(strip);
      const line = new THREE.Mesh(new THREE.BoxGeometry(len * 0.8, 0.022, 0.025), paint);
      line.position.copy(strip.position); line.position.y += 0.002; line.rotation.copy(strip.rotation); g.add(line);
    }
    g.userData.road = true;
    return g;
  }

  private featureModel(f: string): THREE.Group {
    const prop = featureProp(f);
    if (prop) { prop.traverse(o => { o.castShadow = true; }); return prop; }
    const G = new THREE.Group();
    const c = FEATURE_INFO[f as keyof typeof FEATURE_INFO]?.color ?? '#fff';
    const add = (o: THREE.Mesh) => { o.castShadow = true; G.add(o); };
    switch (f) {
      case 'ore': case 'rare': for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.1 + i * 0.03), mat(c, { emissive: f === 'rare' ? '#4a1a6a' : undefined })); m.position.set(i * 0.12 - 0.1, 0.1, (i % 2) * 0.1); add(m); } break;
      case 'fuel': { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.22, 8), mat(c)); m.position.y = 0.11; add(m); break; }
      case 'salvage': { const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.35), mat('#2a3a3a', { metal: 0.8 })); m.scale.set(1.4, 0.5, 0.8); m.rotation.z = 0.5; m.position.y = 0.12; add(m);
        const gl = new THREE.Mesh(new THREE.SphereGeometry(0.07), mat('#3ef0c0', { emissive: '#3ef0c0' })); gl.position.set(0.1, 0.25, 0); add(gl); break; }
      case 'exotic': { const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.25), mat('#ff5fd2', { emissive: '#ff5fd2' })); m.position.y = 0.45; m.userData.spin = true; add(m); break; }
      case 'scrap': for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.08, 0.1), mat('#7a6a5a', { metal: 0.6 })); m.position.set(i * 0.1 - 0.1, 0.05 + i * 0.03, 0); m.rotation.y = i; add(m); } break;
      case 'nest': { const m = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat('#6a2a20')); add(m); break; }
      case 'camp': { const t = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.3, 4), mat('#8a6a4a')); t.position.y = 0.15; add(t);
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.5, 0.02), mat('#444')); p.position.set(0.2, 0.25, 0); add(p);
        const fl = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.1, 0.01), mat('#e67e22')); fl.position.set(0.28, 0.45, 0); add(fl); break; }
      case 'geo': { const m = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), mat('#ffffff', { opacity: 0.35 })); m.position.y = 0.3; add(m);
        const v = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.06, 8), mat('#ffb347', { emissive: '#a04a10', glow: 1.5 })); add(v); break; }
      case 'flora': for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 4), mat('#8fd16a')); m.position.set(i * 0.12 - 0.12, 0.06, (i % 2) * 0.1); add(m); } break;
      case 'aquifer': { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 12), mat('#5fb8ff', { emissive: '#1a4a7a', glow: 1 })); m.position.y = 0.01; add(m); break; }
    }
    return G;
  }

  private refreshBuildings() {
    const s = this.s, bodyId = this.view.id;
    const list = s.settlements.filter(x => !x.orbital && x.body === bodyId);
    const sig = JSON.stringify(list.map(x => [x.id, x.owner, x.radius, Math.round(x.pop), x.queue.length, x.buildings.map(b => [b.type, b.c, b.r, b.left > 0])])) + this.fogSig.length + this.lens + JSON.stringify(pathStyle(s));
    if (sig === this.buildSig) return;
    this.buildSig = sig;
    for (const o of [...this.root.children]) if (o.userData.building || o.userData.footprint) this.root.remove(o);
    this.clearGroup(this.ambient);
    const surf = getSurface(this.U, bodyId);
    const labels: Parameters<Engine['setLabels']>[0] = [];
    // hexes with roads or settlement centres, so road pieces can join up
    const roadKeys = new Set<string>();
    for (const st of list) { roadKeys.add(`${st.c},${st.r}`); for (const b of st.buildings) if (b.type === 'road' && !b.left) roadKeys.add(`${b.c},${b.r}`); }
    const ghost = (model: THREE.Object3D, size: number) => {
      model.traverse(o => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = mat('#9fb8d0', { opacity: 0.35 }); });
      const scaffold = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(size, size * 0.8, size)), new THREE.LineBasicMaterial({ color: '#ffd166' }));
      scaffold.position.y = size * 0.4; model.add(scaffold);
    };
    for (const st of list) {
      if (st.owner !== 'player' && !isExplored(s, bodyId, st.c, st.r)) continue;
      const color = OWNER_COLOR(st.owner);
      const spots: THREE.Vector3[] = [];
      const centre = hexToWorld(st.c, st.r), cy = tileTop(tileAt(surf, st.c, st.r).e);
      let slot = 0;
      const add = (model: THREE.Object3D) => {
        model.userData.building = true;
        model.traverse(o => { o.userData.pick = { kind: 'settlement', id: st.id }; });
        this.root.add(model); this.pickables.push(model);
      };
      if (FACTION_MAP[st.owner] && !st.orbital) {   // alien civilizations build in their own style (models.ts alienCityModel)
        const city = alienCityModel(st.owner, FACTION_HOME[st.owner]?.capital === st.name, st.id);
        city.scale.setScalar(0.56); city.position.set(centre.x, cy, centre.z); add(city);
      } else
      for (const bl of st.buildings) {
        const def = BUILDING_MAP[bl.type];
        const kind = bkind(bl.type);
        if (bl.type === 'road') { add(this.roadModel(bl.c, bl.r, roadKeys, !!bl.left)); continue; }
        const model = st.owner === 'player' ? applyBuildingLook(buildingModel(def.model, color), pathStyle(s), bl.c * 31 + bl.r * 7 + slot) : buildingModel(def.model, color);
        if (kind === 'city') {
          // everything that is part of the city shares its tile: the centre structure in the middle, the rest packed around it
          if (def.buildable === false) { model.scale.setScalar(0.62); model.position.set(centre.x, cy, centre.z); }
          else {
            const sl = CITY_SLOTS[slot++ % CITY_SLOTS.length];
            const sc = slot > CITY_SLOTS.length ? 0.22 : 0.3;
            model.scale.setScalar(sc);
            model.position.set(centre.x + sl[0], cy, centre.z + sl[1]);
            model.rotation.y = Math.atan2(-sl[1], sl[0]) + Math.PI;
            spots.push(model.position.clone());
          }
          if (bl.left) ghost(model, 1);
          add(model);
          continue;
        }
        const t = tileAt(surf, bl.c, bl.r);
        const p = hexToWorld(bl.c, bl.r);
        model.position.set(p.x, tileTop(t.e), p.z);
        model.rotation.y = (hashStr(`${bl.c},${bl.r}`) % 6) * (Math.PI / 3);
        if (bl.left) ghost(model, 1);
        spots.push(model.position.clone());
        add(model);
      }
      if (spots.length < 2) spots.push(new THREE.Vector3(centre.x + 0.3, cy, centre.z), new THREE.Vector3(centre.x - 0.3, cy, centre.z));
      // footprint outline
      if (st.owner === 'player') {
        const ring = new THREE.Group(); ring.userData.footprint = true;
        for (const bl of footprintHexes(this.U, st)) {
          const p = hexToWorld(bl.c, bl.r);
          const e = new THREE.LineLoop(hexOutline(0.97), new THREE.LineBasicMaterial({ color: '#4fe3ff', transparent: true, opacity: 0.25 }));
          e.position.set(p.x, tileTop(tileAt(surf, bl.c, bl.r).e) + 0.02, p.z); ring.add(e);
        }
        this.root.add(ring);
        this.spawnCitizens(st, spots);
      }
      const p = hexToWorld(st.c, st.r);
      const bc = OWNER_COLOR(st.owner);
      const prod = st.queue[0] ? ` <span class="s">${icon('build', '', 12)}</span>` : '';
      labels.push({ text: `<div class="cbanner" style="--bc:${bc}" data-act="selst" data-id="${st.id}"><div class="p">${Math.max(1, Math.round(st.pop))}</div><div class="n">${st.id === this.s.hq ? '★ ' : ''}${st.name.replace(/</g, '')}${prod}</div></div>`,
        pos: new THREE.Vector3(p.x, tileTop(tileAt(surf, st.c, st.r).e) + 1.9, p.z), html: true });
    }
    this.clearGroup(this.resLens);
    if (this.lens === 'resources') {
      // every deposit hex lights up in its resource colour; the icons float above
      const disc = new THREE.CylinderGeometry(0.86, 0.86, 0.04, 6), rim = new THREE.TorusGeometry(0.86, 0.035, 4, 6);
      rim.rotateX(Math.PI / 2); rim.rotateY(Math.PI / 6 + Math.PI / 2);
      surf.tiles.forEach((t, i) => {
        if (!t.f) return;
        const c = i % surf.w, r = Math.floor(i / surf.w);
        if (!isExplored(s, bodyId, c, r) || s.cleared.includes(`${bodyId}:${c}:${r}`)) return;
        const col = FEATURE_INFO[t.f].color, p = this.hexPos(bodyId, { c, r });
        const d = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.38, depthWrite: false, blending: THREE.AdditiveBlending }));
        d.position.set(p.x, p.y + 0.03, p.z);
        const o = new THREE.Mesh(rim, new THREE.MeshBasicMaterial({ color: col })); o.position.set(p.x, p.y + 0.05, p.z);
        this.resLens.add(d, o);
      });
      surf.tiles.forEach((t, i) => {
        if (!t.f) return;
        const c = i % surf.w, r = Math.floor(i / surf.w);
        if (!isExplored(s, bodyId, c, r) || s.cleared.includes(`${bodyId}:${c}:${r}`)) return;
        const col = FEATURE_INFO[t.f].color;
        const ic = ({ ore: 'ore', rare: 'rare', fuel: 'fuel', salvage: 'salvage', exotic: 'exotics', scrap: 'scrap', nest: 'warning', camp: 'warning', geo: 'energy', flora: 'food', aquifer: 'water' } as Record<string, string>)[t.f];
        const p = hexToWorld(c, r);
        labels.push({ text: `<div class="lensico" style="--c:${col}" title="${FEATURE_INFO[t.f].name}">${icon(ic, '', 22)}</div>`, pos: new THREE.Vector3(p.x, tileTop(t.e) + 0.9, p.z), html: true });
      });
    }
    this.setLabels(labels);
  }

  /** Civilians (the owner's PSX civilian pack) and forklifts going about a settlement. */
  private spawnCitizens(st: GameState['settlements'][number], allSpots: THREE.Vector3[]) {
    // walkers stay on dry land: only spots joined by a straight line over land are connected
    const surf = getSurface(this.U, st.body);
    const near = hexesInRangeW(st, st.radius + 2, surf.w, surf.h).map(h => ({ h, p: hexToWorld(h.c, h.r) }));
    const dry = (x: number, z: number) => { let best = near[0], bd = Infinity; for (const n of near) { const d = (n.p.x - x) ** 2 + (n.p.z - z) ** 2; if (d < bd) { bd = d; best = n; } } return !!best && !TERRAIN[tileAt(surf, best.h.c, best.h.r).t].water; };
    const spots = allSpots.filter(p => dry(p.x, p.z));
    if (spots.length < 2) return;
    const links = spots.map((a, i) => spots.map((b, j) => j).filter(j => j !== i && [0.2, 0.35, 0.5, 0.65, 0.8].every(k => dry(a.x + (spots[j].x - a.x) * k, a.z + (spots[j].z - a.z) * k))));
    const n = Math.round(Math.min(24, Math.round(st.pop * 0.8) + 2) * (this.quality === 'high' ? 1 : this.quality === 'balanced' ? 0.5 : 0.25));
    const r = mulberry(st.id * 7919);
    for (let i = 0; i < n; i++) {
      const cart = i % 6 === 5;
      const m = cart ? forkliftModel() : civilianModel(Math.floor(r() * 6));
      m.traverse(o => { o.castShadow = false; });
      const a = Math.floor(r() * spots.length), b = links[a].length ? links[a][Math.floor(r() * links[a].length)] : a;
      m.userData.walk = { a, b, t: r(), speed: (cart ? 0.18 : 0.1) * (0.7 + r() * 0.6), spots, links, cart, off: new THREE.Vector3((r() - 0.5) * 0.16, 0, (r() - 0.5) * 0.16) };
      this.ambient.add(m);
    }
  }

  // ------------------------------------------------------------ units
  unitWorldPos(u: Unit, idx = 0): THREE.Vector3 | null {
    const U = this.U, v = this.view, l = u.loc;
    if (v.kind === 'surface') {
      if (l.k !== 'surf' || l.body !== v.id) return null;
      return this.hexPos(l.body, l, idx);
    }
    if (v.kind === 'orbit') {
      const b = U.bodies[v.id];
      const R = b.kind === 'gas' ? 9 : b.kind === 'asteroid' ? 3 : 6;
      if (l.k === 'orbit' && l.body === v.id) {
        const a = idx * 0.9 + (u.id % 7);
        return new THREE.Vector3(Math.cos(a) * (R + 3 + (idx % 3)), 1 + (idx % 4) * 0.6, Math.sin(a) * (R + 3 + (idx % 3)));
      }
      return null;
    }
    if (v.kind === 'system') {
      if (l.k === 'orbit' && U.bodies[l.body].system === v.id) {
        const p = new THREE.Vector3(...bodyPos(U, l.body));
        const b = U.bodies[l.body];
        const a = idx * 1.1 + u.id;
        return p.add(new THREE.Vector3(Math.cos(a) * (b.size + 1.2), 0.8, Math.sin(a) * (b.size + 1.2)));
      }
      if (l.k === 'transit' && l.system === v.id) {
        const A = new THREE.Vector3(...bodyPos(U, l.from)), B = new THREE.Vector3(...bodyPos(U, l.to));
        return A.lerp(B, (l.t + 0.5) / l.total).add(new THREE.Vector3(0, 0.8, 0));
      }
      return null;
    }
    if (l.k === 'ftl') {
      const A = new THREE.Vector3(...U.systems[l.path[l.leg]].pos), B = new THREE.Vector3(...U.systems[l.path[l.leg + 1]].pos);
      return A.lerp(B, (l.t + 0.5) / l.legTotal).add(new THREE.Vector3(0, 1, 0));
    }
    const sys = l.k === 'orbit' ? U.bodies[l.body].system : l.k === 'transit' ? l.system : null;
    if (!sys) return null;
    return new THREE.Vector3(...U.systems[sys].pos).add(new THREE.Vector3(1.5 + (idx % 3) * 0.6, 1.2, 1.5 + Math.floor(idx / 3) * 0.6));
  }

  hexPos(body: string, h: Hex, idx = 0) {
    const t = tileAt(getSurface(this.U, body), h.c, h.r);
    const p = hexToWorld(h.c, h.r);
    const off = idx ? [[0, 0], [0.42, 0.2], [-0.42, 0.2], [0, -0.45], [0.4, -0.3], [-0.4, -0.3]][idx % 6] : [0, 0];
    return new THREE.Vector3(p.x + off[0], TERRAIN[t.t].water ? Math.max(WATER_Y, tileTop(t.e) + 0.012) : tileTop(t.e), p.z + off[1]);
  }

  private syncUnits() {
    const s = this.s;
    const seen = new Set<number>();
    const stackIdx = new Map<string, number>();
    const scale = this.view.kind === 'surface' ? 1.35 : this.view.kind === 'orbit' ? 1.6 : this.view.kind === 'system' ? 1.3 : 1.6;
    for (const u of s.units) {
      if (!unitVisible(s, u)) continue;
      const k = JSON.stringify(u.loc.k === 'surf' ? [u.loc.body, u.loc.c, u.loc.r] : u.loc.k === 'orbit' ? u.loc.body : u.id);
      const idx = stackIdx.get(k) ?? 0; stackIdx.set(k, idx + 1);
      const pos = this.unitWorldPos(u, idx);
      if (!pos) continue;
      seen.add(u.id);
      const d = UNIT_MAP[u.type];
      const look = u.owner === 'player' && d.human ? pathStyle(s) : { path: null, tier: 0 };
      const key = `${u.type}|${u.owner}|${u.count}|${this.view.kind}|${u.refit ?? ''}|${look.path}${look.tier}`;
      let uv = this.unitVis.get(u.id);
      if (uv && uv.key !== key) { this.unitLayer.remove(uv.obj); uv = undefined; this.unitVis.delete(u.id); }
      if (!uv) {
        const obj = new THREE.Group();
        const mkey = unitModelKey(u);
        let model = mkey.startsWith('alien:') ? unitModel(mkey, OWNER_COLOR(u.owner))   // alien peoples keep their own look
          : applyUnitLook(unitModel(mkey, OWNER_COLOR(u.owner)), look, d.cat === 'infantry' && !d.robot);
        if (d.faction && !mkey.startsWith('alien:')) model = tintModel(model, FACTION_MAP[d.faction].color);
        const copies = Math.min(3, u.count);
        const models: THREE.Object3D[] = [];
        for (let i = 0; i < copies; i++) {
          const m = i ? model.clone() : model;
          const holder = new THREE.Group(); holder.position.set(-i * 0.18, 0, i * 0.18); holder.add(m); holder.userData.phase = i * 1.7 + u.id;
          obj.add(holder); models.push(holder);
        }
        if (this.view.kind === 'surface') {
          const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.02, 20), mat('#0c1016', { opacity: 0.55 }));
          disc.position.y = 0.01; obj.add(disc);
          const rim = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.022, 4, 28), mat(OWNER_COLOR(u.owner), { emissive: OWNER_COLOR(u.owner), glow: 1.1 }));
          rim.rotation.x = Math.PI / 2; rim.position.y = 0.025; obj.add(rim);
        }
        obj.scale.setScalar(scale);
        obj.traverse(o => { o.userData.pick = { kind: 'unit', id: u.id }; (o as THREE.Mesh).castShadow = true; });
        this.unitLayer.add(obj);
        uv = { obj, segs: [], t: 0, pos: pos.clone(), key, cat: d.cat, model: d.model, models, yaw: 0, moving: 0 };
        obj.position.copy(pos);
        this.unitVis.set(u.id, uv);
      }
      uv.pos.copy(pos);
      (uv.obj.userData as any).hp = u.hp;
      // fortified troops sit behind a ring of sandbags; they come down when the unit moves off
      const bags = uv.obj.getObjectByName('sandbags');
      const wantBags = !!u.fortified && this.view.kind === 'surface' && (d.cat === 'infantry' || d.cat === 'land');
      if (wantBags && !bags) uv.obj.add(sandbagRing(d.cat === 'land' ? 0.42 : 0.3));
      else if (!wantBags && bags) uv.obj.remove(bags);
      if (this.view.kind === 'surface') {
        let f = this.flags.get(u.id);
        if (!f) {
          f = document.createElement('div');
          f.className = 'lbl uflag';
          if (u.route == null) { f.dataset.act = 'selunit'; f.dataset.id = String(u.id); } else f.classList.add('convoy');
          this.labelsEl.appendChild(f); this.flags.set(u.id, f);
        }
        const catIcon = ({ infantry: 'infantry', land: 'vehicle', water: 'boat', space: 'space', ftl: 'ftl' } as Record<string, string>)[d.cat];
        const roleIcon = d.role === 'transport' ? 'transport' : d.role === 'colony' ? 'colony' : d.role === 'scout' ? 'scout' : catIcon;
        const hpc = u.hp > 6 ? '#8fd16a' : u.hp > 3 ? '#ffc04d' : '#ff6b5e';
        const html = `<div class="sh" style="--bc:${OWNER_COLOR(u.owner)}">${icon(roleIcon, '', 14)}</div><div class="hb"><div style="width:${u.hp * 10}%;background:${hpc}"></div></div>${u.count > 1 ? `<span class="cnt">×${u.count}</span>` : ''}${rankOf(u) ? `<span class="rank r${rankOf(u)}" title="${RANK_NAME[rankOf(u)]}">${'^'.repeat(rankOf(u))}</span>` : ''}${d.troops ? (() => { const n = s.units.filter(x => x.loc.k === 'aboard' && x.loc.carrier === u.id).length; return n ? `<span class="cnt" title="Troops aboard">+${n}</span>` : ''; })() : ''}`;
        if (f.dataset.h !== html) { f.innerHTML = html; f.dataset.h = html; }
        f.style.setProperty('--bc', OWNER_COLOR(u.owner));
        f.classList.toggle('sel', this.selectedUnit === u.id);
      }
    }
    for (const [id, uv] of this.unitVis) if (!seen.has(id) && uv.dying === undefined && !this.pendingDeath.has(id)) uv.dying = 0;
    for (const [id, f] of this.flags) if (!seen.has(id)) { f.remove(); this.flags.delete(id); }
    if (this.lens === 'logistics') this.drawRouteLens();
    this.pickables = this.pickables.filter(p => !p.userData.isUnit);
    for (const uv of this.unitVis.values()) { uv.obj.userData.isUnit = true; this.pickables.push(uv.obj); }
  }

  /** Read new simulation events and queue animations by turn phase. */
  private ingestEvents() {
    let phase = this.maxPhase;
    for (; this.eventCursor < EVENTS.length; this.eventCursor++) {
      const e: SimEvent = EVENTS[this.eventCursor];
      if (e.k === 'phase') { phase++; this.phaseOwners[phase] = e.owner; continue; }
      if (e.k === 'move' && this.view.kind === 'surface' && e.body === this.view.id) {
        const u = this.s.units.find(x => x.id === e.unit);
        const visible = u?.owner === 'player' || e.path.some(h => tileVisible(this.s, e.body, h.c, h.r));
        if (!visible) continue;
        const uv = this.unitVis.get(e.unit);
        const pts = e.path.map(h => this.hexPos(e.body, h));
        if (uv) uv.segs.push({ phase, pts });
        else this.pendingSegs.push({ unit: e.unit, seg: { phase, pts } });
      }
      if (e.k === 'heal') { const u = this.s.units.find(x => x.id === e.unit); if (u && unitVisible(this.s, u)) this.fxQueue.push({ phase, e }); continue; }
      if (e.k === 'crash') {
        if (this.view.kind === 'surface' && this.view.id === e.body) {
          this.satCrash(e.c, e.r);
          const sp = this.placeSound(this.hexPos(e.body, e));
          audio.play(e.bombard ? 'bombard' : 'satcrash', { pan: sp.pan, vol: Math.max(0.35, sp.vol), minGap: 0.6 });
        }
        continue;
      }
      if (e.k === 'battle' || e.k === 'shot') {
        this.fxQueue.push({ phase, e });
        for (const id of e.k === 'battle' ? e.killed : e.killed ? [e.target] : []) this.pendingDeath.add(id);
      }
    }
    this.maxPhase = phase;
    if (EVENTS.length < this.eventCursor) this.eventCursor = EVENTS.length;
  }
  private pendingSegs: { unit: number; seg: Seg }[] = [];
  private fxQueue: { phase: number; e: Extract<SimEvent, { k: 'battle' | 'shot' | 'heal' }> }[] = [];
  private phaseFxAt = -1;
  /** Units the simulation already removed but whose death has not been shown yet. */
  private pendingDeath = new Set<number>();
  private spawnFx(e: Extract<SimEvent, { k: 'battle' | 'shot' | 'heal' }>) {
    if (e.k === 'heal') { const p = this.uvPos(e.unit); if (p) this.damageLabel(p, `+${e.amount}`, 'heal'); return; }
    this.spawnBattleFx(e);
    setTimeout(() => this.releaseDeaths(e), e.k === 'shot' && e.heavy ? 1100 : 750);
  }
  private releaseDeaths(e: Extract<SimEvent, { k: 'battle' | 'shot' | 'heal' }>) {
    if (e.k === 'heal') return;
    for (const id of e.k === 'battle' ? e.killed : e.killed ? [e.target] : []) {
      this.pendingDeath.delete(id);
      const uv = this.unitVis.get(id);
      if (uv && uv.dying === undefined && !this.s.units.some(u => u.id === id)) uv.dying = 0;
    }
  }
  private anims: Anim[] = [];

  /** Is the engine still playing back AI turns? */
  get busy() { return this.phase < this.maxPhase; }
  private lastOwnFx = 0;
  /** An attack exchange is still on screen: the next attack waits for it (one fight at a time). */
  get fighting() { return this.fxQueue.some(f => f.phase <= this.phase) || performance.now() - this.lastOwnFx < 1100; }

  skipAnimations() {
    for (const uv of this.unitVis.values()) uv.segs = [];
    this.fxQueue = []; this.pendingDeath.clear(); this.phase = this.maxPhase; this.onPhase(null);
    for (const [id, uv] of this.unitVis) if (uv.dying === undefined && !this.s.units.some(u => u.id === id)) uv.dying = 0;
  }

  /** Time of the last fight seen on screen (drives combat music). */
  lastCombat = -1e9;
  /** Stereo pan and volume for a sound at a world position: louder when close, quieter off screen. */
  private placeSound(p: THREE.Vector3) {
    const v = p.clone().project(this.camera);
    const d = this.camera.position.distanceTo(p);
    const off = Math.max(0, Math.max(Math.abs(v.x), Math.abs(v.y)) - 1);
    const vol = Math.max(0, Math.min(1, 14 / Math.max(6, d))) * Math.max(0, 1 - off * 1.5) * (v.z > 1 ? 0 : 1);
    return { pan: Math.max(-1, Math.min(1, v.x * 0.8)), vol };
  }
  private sfx(name: SfxName, p: THREE.Vector3, vol = 1, minGap?: number) {
    const sp = this.placeSound(p);
    if (sp.vol * vol > 0.02) audio.play(name, { pan: sp.pan, vol: sp.vol * vol, minGap });
  }

  private uvPos(id: number | null) {
    if (id == null) return null;
    const uv = this.unitVis.get(id);
    return uv ? uv.obj.position.clone() : null;
  }
  /** Glowing bolt from A to B; calls onHit on arrival. */
  private bolt(A: THREE.Vector3, B: THREE.Vector3, color: string, delay: number, size: number, onHit: () => void, arc = 0) {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(size, size * 6, 2, 6), new THREE.MeshBasicMaterial({ color }));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(size * 9); m.add(glow);
    m.visible = false; this.fx.add(m);
    const dir = B.clone().sub(A); const len = dir.length();
    const dur = Math.max(0.16, len * 0.05) * (arc ? 2.2 : 1);
    let t = -delay;
    this.anims.push(dt => {
      t += dt;
      if (t < 0) return true;
      const k = Math.min(1, t / dur);
      m.visible = true;
      const p = A.clone().lerp(B, k); p.y += Math.sin(k * Math.PI) * arc;
      const ahead = A.clone().lerp(B, Math.min(1, k + 0.05)); ahead.y += Math.sin(Math.min(1, k + 0.05) * Math.PI) * arc;
      m.position.copy(p); m.lookAt(ahead); m.rotateX(Math.PI / 2);
      if (k >= 1) { this.fx.remove(m); onHit(); return false; }
      return true;
    });
  }
  /** Expanding flash + debris at a point. */
  // ---- satellites parked over the surface: the craft high above its hex, a beam and the area it covers
  private satGroup = new THREE.Group();
  private satSig = '';
  private drawSatellites() {
    const body = this.view.id, sats = satellitesOver(this.s, body);
    const sig = body + sats.map(u => `${u.id}:${u.orbitSat!.c},${u.orbitSat!.r}:${u.orbitSat!.fuel <= 3}:${this.selectedUnit === u.id}`).join('|');
    if (sig === this.satSig && this.satGroup.parent) return;
    this.satSig = sig;
    this.clearGroup(this.satGroup); this.scene.add(this.satGroup);
    this.pickables = this.pickables.filter(p => !p.userData.isSat);
    for (const u of sats) {
      const kind = satKind(u)!, info = SAT_INFO[kind], o = u.orbitSat!, p = this.hexPos(body, o), sel = this.selectedUnit === u.id;
      const craft = unitModel(UNIT_MAP[u.type].model, '#4fe3ff'); craft.scale.setScalar(1.6);
      const holder = new THREE.Group(); holder.add(craft); holder.position.set(p.x, p.y + 4.2, p.z);
      holder.userData.spin = { speed: 0.25, axis: 'y' }; holder.userData.bob = { amp: 0.12, speed: 0.6, base: p.y + 4.2 };
      holder.userData.pick = { kind: 'unit', id: u.id }; holder.userData.isSat = true;
      this.satGroup.add(holder); this.pickables.push(holder);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.5, 4.1, 10, 1, true), new THREE.MeshBasicMaterial({ color: info.color, transparent: true, opacity: sel ? 0.22 : 0.1, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      beam.position.set(p.x, p.y + 2.1, p.z); this.satGroup.add(beam);
      // the covered area: a glowing ring at the radius, faint fill when selected
      const rad = info.radius * HEX_SIZE * 1.73 + 0.4;
      const ring = new THREE.Mesh(new THREE.RingGeometry(rad - 0.08, rad, 64), new THREE.MeshBasicMaterial({ color: o.fuel <= 3 ? '#ff6b5e' : info.color, transparent: true, opacity: sel ? 0.8 : 0.4, depthWrite: false, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(p.x, 0.9, p.z); this.satGroup.add(ring);
      if (sel) { const fill = new THREE.Mesh(new THREE.CircleGeometry(rad, 64), new THREE.MeshBasicMaterial({ color: info.color, transparent: true, opacity: 0.07, depthWrite: false })); fill.rotation.x = -Math.PI / 2; fill.position.set(p.x, 0.88, p.z); this.satGroup.add(fill); }
    }
    this.animScan = 0;
  }
  /** A spent satellite burns in: a streak from the sky and an impact on its hex. */
  private satCrash(c: number, r: number) {
    const p = this.hexPos(this.view.id, { c, r });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), mat('#ffd9a0', { emissive: '#ff8a30', glow: 3 }));
    const top = p.clone().add(new THREE.Vector3(-3, 7, -2)); ball.position.copy(top); this.fx.add(ball);
    let t = 0;
    this.anims.push(dt => {
      t += dt / 1.1;
      ball.position.lerpVectors(top, p, Math.min(1, t * t));
      if (Math.random() < 0.7) this.burst(ball.position.clone(), '#ff9a40', 0.25, 0);
      if (t >= 1) { this.fx.remove(ball); this.burst(p.clone().add(new THREE.Vector3(0, 0.2, 0)), '#ff7a30', 2.6, 18); audio.play('explosion'); return false; }
      return true;
    });
  }
  private burst(p: THREE.Vector3, color: string, size: number, debris = 0) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.position.copy(p); this.fx.add(sp);
    const bits: { m: THREE.Mesh; v: THREE.Vector3 }[] = [];
    for (let i = 0; i < debris; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), mat(i % 2 ? '#3a3f46' : '#ff8a3d', i % 2 ? {} : { emissive: '#ff6a20', glow: 2 }));
      m.position.copy(p); this.fx.add(m);
      bits.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * 3, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 3) });
    }
    let t = 0;
    this.anims.push(dt => {
      t += dt;
      sp.scale.setScalar(size * (0.4 + t * 5));
      (sp.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - t / 0.45);
      for (const b of bits) { b.v.y -= 6 * dt; b.m.position.addScaledVector(b.v, dt); b.m.rotation.x += dt * 8; b.m.rotation.z += dt * 6; }
      if (t > 0.9) { this.fx.remove(sp); for (const b of bits) this.fx.remove(b.m); return false; }
      return true;
    });
  }
  private damageLabel(p: THREE.Vector3, text: string, cls = '') {
    const el = document.createElement('div');
    el.className = 'lbl dmg ' + cls; el.textContent = text;
    this.labelsEl.appendChild(el);
    const entry = { el, pos: p.clone().add(new THREE.Vector3(0, 0.7, 0)) };
    this.labels.push(entry);
    let t = 0;
    this.anims.push(dt => {
      t += dt; entry.pos.y += dt * 0.6; el.style.opacity = String(Math.max(0, 1 - Math.max(0, t - 0.6) / 0.6));
      if (t > 1.2) { el.remove(); this.labels = this.labels.filter(x => x !== entry); return false; }
      return true;
    });
  }

  private spawnBattleFx(e: Extract<SimEvent, { k: 'battle' | 'shot' }>) {
    if (e.k === 'shot') return this.spawnShotFx(e);
    // ---- surface battles: the attacker lunges, fires a volley, the defender recoils
    if (e.body && this.view.kind === 'surface' && e.body === this.view.id) {
      if (!tileVisible(this.s, e.body, e.c, e.r) && !this.s.units.some(u => u.id === e.attacker && u.owner === 'player')) return;
      const D = this.uvPos(e.defender) ?? this.hexPos(e.body, { c: e.c, r: e.r });
      const auv = this.unitVis.get(e.attacker);
      const A = auv ? auv.obj.position.clone() : D.clone().add(new THREE.Vector3(0.8, 0, 0));
      const atk = this.s.units.find(u => u.id === e.attacker);
      const ad = e.attType ? UNIT_MAP[e.attType] : atk ? UNIT_MAP[atk.type] : null;
      const melee = !!ad && (ad.model === 'beast' || ad.model === 'stalker') || ad?.model === 'leviathan';
      const energy = e.attEnergy ?? (!!ad && ad.nrg > ad.atk);
      const dir = D.clone().sub(A).setY(0);
      if (auv) { auv.lunge = { dir: dir.clone().normalize(), t: 0, dist: melee ? Math.min(0.75, dir.length() * 0.6) : 0.18 }; auv.yaw = Math.atan2(-dir.z, dir.x); }
      const duv = e.defender != null ? this.unitVis.get(e.defender) : undefined;
      const hit = () => { if (duv) { duv.shake = 0.35; duv.flash = 0.25; } };
      this.lastCombat = performance.now();
      const killedDef = e.killed.includes(e.defender ?? -1);
      const up = new THREE.Vector3(0, 0.35, 0);
      if (melee) {
        this.sfx('roar', A, 0.8);
        this.anims.push(((t = 0, done = false) => (dt: number) => { t += dt; if (t > 0.18 && !done) { done = true; hit(); this.sfx('melee', D); if (killedDef) this.sfx('explosion', D, 0.7); this.burst(D.clone().add(up), '#ff5040', 0.9); } return t < 0.3; })());
      } else {
        const shots = ad && ad.atk + ad.nrg >= 10 ? 4 : 3;
        for (let i = 0; i < shots; i++) {
          const last = i === shots - 1;
          const jitter = new THREE.Vector3((Math.random() - 0.5) * 0.25, Math.random() * 0.15, (Math.random() - 0.5) * 0.25);
          this.burst(A.clone().add(up).addScaledVector(dir.clone().normalize(), 0.3), energy ? '#9fe8ff' : '#ffd080', 0.35);
          const heavyGun = !!ad && ad.atk >= 10;
          setTimeout(() => this.sfx(energy ? 'shot-energy' : heavyGun ? 'shot-heavy' : 'shot-kinetic', A, 0.9, 0.03), i * 90);
          this.bolt(A.clone().add(up), D.clone().add(up).add(jitter), energy ? '#6fe8ff' : '#ffb347', i * 0.09, 0.025,
            () => { hit(); this.sfx(last && e.killed.length ? 'explosion' : 'impact', D, last && e.killed.length ? 0.9 : 0.6, 0.03); this.burst(D.clone().add(up).add(jitter), energy ? '#6fd8ff' : '#ff9a40', last && e.killed.length ? 1.6 : 0.6, last && e.killed.length ? 10 : 2); });
        }
      }
      setTimeout(() => this.damageLabel(D, killedDef ? 'DESTROYED' : `-${e.dmgD}`, killedDef ? 'kill' : ''), 250);
      // the defender (unit or settlement garrison) fires back
      if (e.dmgA > 0) {
        const dd = e.defType ? UNIT_MAP[e.defType] : null;   // a destroyed defender still gets its shots off
        const shoots = e.defender == null || (!!dd && dd.atk + dd.nrg > 0);
        const attackerDies = e.killed.includes(e.attacker);
        setTimeout(() => {
          if (shoots) this.returnFire(D, A, e.defender, e.defEnergy ?? (dd ? dd.nrg > dd.atk : false), e.defOwner === 'wild' && e.defType !== 'drone', attackerDies);
          if (auv) setTimeout(() => { auv.shake = 0.3; this.damageLabel(A, attackerDies ? 'DESTROYED' : `-${e.dmgA}`, attackerDies ? 'kill' : 'back'); }, shoots ? 260 : 0);
        }, melee ? 380 : 480);
      }
      return;
    }
    let p: THREE.Vector3 | null = null;
    if (e.body && this.view.kind === 'surface' && e.body === this.view.id) {
      if (!tileVisible(this.s, e.body, e.c, e.r) && !this.s.units.some(u => u.id === e.attacker && u.owner === 'player')) return;
      p = this.hexPos(e.body, { c: e.c, r: e.r }).add(new THREE.Vector3(0, 0.4, 0));
    } else if (e.orbit && this.view.kind === 'orbit' && e.orbit === this.view.id) p = new THREE.Vector3(9, 1.5, 0);
    else if (e.orbit && this.view.kind === 'system' && this.U.bodies[e.orbit].system === this.view.id) p = new THREE.Vector3(...bodyPos(this.U, e.orbit)).add(new THREE.Vector3(0, 1, 0));
    if (!p) return;
    this.lastCombat = performance.now();
    const at = p;
    this.sfx('shot-energy', at, 0.8); setTimeout(() => this.sfx('shot-heavy', at, 0.6), 120);
    setTimeout(() => this.sfx(e.killed.length ? 'explosion' : 'impact', at, 0.8), 350);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#ffaa44', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.position.copy(p); sp.userData.life = 0; sp.scale.setScalar(0.5);
    this.fx.add(sp);
    const el = document.createElement('div');
    el.className = 'lbl dmg'; el.textContent = e.killed.length ? '✖ destroyed' : `-${e.dmgD}`;
    this.labelsEl.appendChild(el);
    this.labels.push({ el, pos: p.clone().add(new THREE.Vector3(0, 0.6, 0)) });
    sp.userData.label = el;
  }

  /** Counter-attack from the defender's position back at the attacker. */
  private returnFire(D: THREE.Vector3, A: THREE.Vector3, defenderId: number | null, energy: boolean, melee: boolean, kill: boolean) {
    const up = new THREE.Vector3(0, 0.35, 0);
    const duv = defenderId != null ? this.unitVis.get(defenderId) : undefined;
    const dir = A.clone().sub(D).setY(0);
    if (duv) { duv.yaw = Math.atan2(-dir.z, dir.x); duv.lunge = { dir: dir.clone().normalize(), t: 0, dist: melee ? 0.4 : 0.12 }; }
    if (melee) { this.sfx('roar', D, 0.7); setTimeout(() => { this.sfx('melee', A); this.burst(A.clone().add(up), '#ff5040', 0.8); }, 180); return; }
    const color = energy ? '#6fe8ff' : '#ffb347';
    const muzzle = D.clone().add(up).addScaledVector(dir.clone().normalize(), 0.3);
    for (let i = 0; i < 2; i++) {
      const jitter = new THREE.Vector3((Math.random() - 0.5) * 0.25, Math.random() * 0.12, (Math.random() - 0.5) * 0.25);
      setTimeout(() => { this.burst(muzzle, energy ? '#9fe8ff' : '#ffd080', 0.35); this.sfx(energy ? 'shot-energy' : defenderId == null ? 'turret' : 'shot-kinetic', D, 0.8, 0.03); }, i * 110);
      this.bolt(D.clone().add(up), A.clone().add(up).add(jitter), color, i * 0.11, 0.025, () => {
        const last = i === 1;
        this.sfx(last && kill ? 'explosion' : 'impact', A, last && kill ? 0.9 : 0.6, 0.03);
        this.burst(A.clone().add(up).add(jitter), color, last && kill ? 1.6 : 0.6, last && kill ? 10 : 2);
      });
    }
  }

  /** Turret, missile battery and xeno capital fire. */
  private spawnShotFx(e: Extract<SimEvent, { k: 'shot' }>) {
    if (this.view.kind !== 'surface' || e.body !== this.view.id) return;
    if (!tileVisible(this.s, e.body, e.to.c, e.to.r) && !tileVisible(this.s, e.body, e.from.c, e.from.r)) return;
    const A = this.hexPos(e.body, e.from).add(new THREE.Vector3(0, e.heavy ? 0.5 : 0.35, 0));
    const B = this.uvPos(e.target) ?? this.hexPos(e.body, e.to);
    const up = new THREE.Vector3(0, 0.3, 0);
    const tuv = this.unitVis.get(e.target);
    this.lastCombat = performance.now();
    this.sfx(e.heavy ? 'missile' : 'turret', A);
    setTimeout(() => this.sfx(e.killed ? 'explosion' : e.heavy ? 'explosion' : 'impact', B, e.heavy ? 0.8 : 0.6), e.heavy ? 700 : 200);
    if (e.heavy) {
      this.burst(A, '#ffe0a0', 0.8);
      this.bolt(A, B.clone().add(up), '#ffcf70', 0, 0.045, () => { if (tuv) tuv.shake = 0.4; this.burst(B.clone().add(up), '#ff7a30', 1.8, e.killed ? 12 : 6); this.damageLabel(B, e.killed ? 'DESTROYED' : `-${e.dmg}`, e.killed ? 'kill' : ''); }, 1.6);
    } else {
      for (let i = 0; i < 3; i++) this.bolt(A, B.clone().add(up), '#ffb347', i * 0.08, 0.022, () => { if (tuv) tuv.shake = 0.25; this.burst(B.clone().add(up), '#ff9a40', i === 2 && e.killed ? 1.4 : 0.5, i === 2 && e.killed ? 8 : 0); if (i === 2) this.damageLabel(B, e.killed ? 'DESTROYED' : `-${e.dmg}`, e.killed ? 'kill' : ''); });
    }
  }

  // ------------------------------------------------------------ selection overlays
  private reachSig = '';
  showReach(hexes: Hex[], attackable: Hex[], body: string) {
    const sig = body + JSON.stringify(hexes) + JSON.stringify(attackable) + this.view.id;
    if (sig === this.reachSig && this.overlay.children.some(o => o.userData.reach)) return;
    this.reachSig = sig;
    for (const o of [...this.overlay.children]) if (!o.userData.path && !o.userData.orders) this.overlay.remove(o);
    if (this.view.kind !== 'surface' || this.view.id !== body) return;
    const geo = new THREE.CylinderGeometry(0.9, 0.9, 0.04, 6);
    const add = (list: Hex[], color: string, op: number) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false }), list.length);
      const m = new THREE.Matrix4();
      list.forEach((h, i) => { const p = this.hexPos(body, h); m.makeTranslation(p.x, p.y + 0.03, p.z); im.setMatrixAt(i, m); });
      im.userData.reach = true;
      this.overlay.add(im);
    };
    add(hexes, '#4fe3ff', 0.22); add(attackable, '#ff4040', 0.45);
  }

  // ---- movement path indicators: a glowing ribbon with travelling chevrons, turn numbers and a beacon at the goal
  private pathAnims: { curve: THREE.CatmullRomCurve3; chevrons: THREE.Object3D[]; tag: 'path' | 'orders' | 'lens' }[] = [];
  private pathLabels: { el: HTMLElement; pos: THREE.Vector3; tag: string }[] = [];
  private ordersSig = '';
  private drawRoute(path: Hex[], body: string, marks: { i: number; turn: number }[], tag: 'path' | 'orders', stops: number[] = []) {
    const lift = new THREE.Vector3(0, 0.16, 0);
    const pts = path.map(h => this.hexPos(body, h).add(lift));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.3);
    const main = tag === 'path' ? '#ffd166' : '#5fe0ff';
    const g = new THREE.Group(); g.userData[tag] = true;
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(8, pts.length * 10), tag === 'path' ? 0.055 : 0.04, 6, false),
      mat(main, { emissive: main, glow: tag === 'path' ? 1.6 : 1.1, opacity: tag === 'path' ? 0.95 : 0.7 }));
    const under = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(8, pts.length * 10), 0.12, 6, false), new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.35, depthWrite: false }));
    under.position.y = -0.05;
    g.add(under, tube);
    // chevrons that travel along the path
    const chevGeo = new THREE.ConeGeometry(0.11, 0.26, 3); chevGeo.rotateZ(-Math.PI / 2);
    const chevrons: THREE.Object3D[] = [];
    const n = Math.max(2, Math.round(curve.getLength() * 1.2));
    for (let i = 0; i < n; i++) { const c = new THREE.Mesh(chevGeo, mat('#ffffff', { emissive: main, glow: 2.4 })); c.userData.k = i / n; g.add(c); chevrons.push(c); }
    // goal beacon: pulsing ring + light column
    const end = pts[pts.length - 1].clone().sub(lift);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.05, 6, 32), mat(main, { emissive: main, glow: 2.2 }));
    ring.rotation.x = Math.PI / 2; ring.position.copy(end).add(new THREE.Vector3(0, 0.08, 0)); ring.userData.pulse = { speed: 1.4 };
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.12, 1.6, 8, 1, true), new THREE.MeshBasicMaterial({ color: main, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    beam.position.copy(end).add(new THREE.Vector3(0, 0.85, 0));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.5, 6), new THREE.MeshBasicMaterial({ color: main, transparent: true, opacity: 0.25, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2; disc.rotation.z = Math.PI / 6; disc.position.copy(end).add(new THREE.Vector3(0, 0.05, 0));
    g.add(ring, beam, disc);
    // waypoint pins
    for (const i of stops.slice(0, -1)) {
      const pin = new THREE.Mesh(new THREE.OctahedronGeometry(0.14), mat(main, { emissive: main, glow: 2 }));
      pin.position.copy(pts[i]).add(new THREE.Vector3(0, 0.35, 0)); pin.userData.spin = { speed: 2, axis: 'y' };
      g.add(pin);
    }
    this.overlay.add(g);
    this.pathAnims.push({ curve, chevrons, tag });
    this.animScan = 0;
    // turn numbers where each turn's movement ends (Civ-style)
    for (const m of marks) {
      if (m.i <= 0 || m.i >= pts.length) continue;
      const el = document.createElement('div');
      el.className = `lbl turnmark ${tag}`; el.textContent = String(m.turn);
      this.labelsEl.appendChild(el);
      const entry = { el, pos: pts[m.i].clone().add(new THREE.Vector3(0, 0.45, 0)), tag };
      this.pathLabels.push(entry); this.labels.push(entry);
    }
  }
  private clearRoute(tag: 'path' | 'orders') {
    for (const o of [...this.overlay.children]) if (o.userData[tag]) this.overlay.remove(o);
    this.pathAnims = this.pathAnims.filter(p => p.tag !== tag);
    for (const l of this.pathLabels.filter(x => x.tag === tag)) { l.el.remove(); this.labels = this.labels.filter(x => x !== l); }
    this.pathLabels = this.pathLabels.filter(x => x.tag !== tag);
  }
  private pathSig = '';
  showPath(path: Hex[] | null, body: string, marks: { i: number; turn: number }[] = []) {
    const sig = path ? body + JSON.stringify(path) + JSON.stringify(marks) : '';
    if (sig === this.pathSig) return;
    this.pathSig = sig;
    this.clearRoute('path');
    if (!path || path.length < 2 || this.view.kind !== 'surface') return;
    this.drawRoute(path, body, marks, 'path');
  }
  /** The selected unit's standing orders (dest + queued waypoints). */
  showOrders(path: Hex[] | null, body: string, marks: { i: number; turn: number }[], stops: number[]) {
    const sig = path ? body + JSON.stringify(path) + JSON.stringify(marks) : '';
    if (sig === this.ordersSig) return;
    this.ordersSig = sig;
    this.clearRoute('orders');
    if (!path || path.length < 2 || this.view.kind !== 'surface') return;
    this.drawRoute(path, body, marks, 'orders', stops);
  }
  showPlacement(hexes: Hex[], body: string) {
    this.clearGroup(this.overlay); this.reachSig = ''; this.pathSig = ''; this.ordersSig = ''; this.clearRoute('path'); this.clearRoute('orders');
    const geo = new THREE.CylinderGeometry(0.85, 0.85, 0.05, 6);
    if (!hexes.length) return;
    const im = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#8fd16a', transparent: true, opacity: 0.45, depthWrite: false }), hexes.length);
    const m = new THREE.Matrix4();
    hexes.forEach((h, i) => { const p = this.hexPos(body, h); m.makeTranslation(p.x, p.y + 0.03, p.z); im.setMatrixAt(i, m); });
    this.overlay.add(im);
  }
  focusHex(body: string, h: Hex) {
    if (this.view.kind !== 'surface' || this.view.id !== body) return;
    const p = this.hexPos(body, h);
    const d = this.camera.position.clone().sub(this.controls.target);
    this.controls.target.copy(p); this.camera.position.copy(p.clone().add(d));
  }

  // ------------------------------------------------------------ per-frame
  sync(s: GameState) {
    this.s = s;
    if (this.view.kind === 'surface') { this.refreshTiles(); this.refreshBuildings(); this.drawSatellites(); }
    this.ingestEvents();   // first: units killed in these events must stay on screen until their fight has played
    this.syncUnits();
    for (const p of [...this.pendingSegs]) { const uv = this.unitVis.get(p.unit); if (uv) { uv.segs.push(p.seg); this.pendingSegs.splice(this.pendingSegs.indexOf(p), 1); } }
    if (this.pendingSegs.length > 200) this.pendingSegs = [];
  }

  /** Walk cycles, idle sway, attack lunges and hit recoil for a unit on the surface. */
  private unitMotion(uv: UnitVis, t: number, dt: number) {
    const mv = uv.moving;
    // attack lunge (along the unit's facing, which was turned toward the target) and hit recoil, in local space
    let ox = 0, oz = 0;
    if (uv.lunge) {
      uv.lunge.t += dt;
      const k = uv.lunge.t / 0.45;
      if (k >= 1) uv.lunge = undefined;
      else ox += Math.sin(k * Math.PI) * uv.lunge.dist / Math.max(0.1, uv.obj.scale.x);
    }
    if (uv.shake && uv.shake > 0) {
      uv.shake -= dt;
      const a = Math.max(0, uv.shake) * 0.3;
      ox += (Math.random() - 0.5) * a - a * 0.3; oz += (Math.random() - 0.5) * a;
    }
    for (const h of uv.models) {
      const ph = t + (h.userData.phase ?? 0);
      const base = (h.userData.base ??= { x: h.position.x, z: h.position.z }) as { x: number; z: number };
      h.position.x = base.x + ox; h.position.z = base.z + oz;
      const troopers: THREE.Object3D[] = h.userData.troopers ??= (() => { const l: THREE.Object3D[] = []; h.traverse(o => { if (o.userData.trooper) l.push(o); }); return l; })();
      const aliens: THREE.Object3D[] = h.userData.aliens ??= (() => { const l: THREE.Object3D[] = []; h.traverse(o => { if (o.userData.alien) l.push(o); }); return l; })();
      if (aliens.length) { aliens.forEach((m, i) => { m.visible = !(this.lodFar && i >= 2); }); this.alienMotion(aliens, t, mv); continue; }
      if (uv.cat === 'infantry' && troopers.length) {
        // each soldier keeps his own step: bob, lean into the march, sway the rifle; breathe at rest
        for (let ti = 0; ti < troopers.length; ti++) {
          const tr = troopers[ti];
          tr.visible = !(this.lodFar && ti >= 2);   // zoomed out: two figures stand for the squad
          if (!tr.visible) continue;
          const q = t + tr.userData.trooper.phase;
          const stride = Math.sin(q * 5.5);                         // one full step cycle per ~1.1 s
          tr.position.y = Math.abs(Math.cos(q * 5.5)) * 0.012 * mv;  // body rises over each planted foot
          tr.rotation.z = -0.06 * mv;                                // lean into the march
          tr.scale.y = 1 + Math.sin(q * 1.9) * 0.008 * (1 - mv);     // breathing at rest
          const B = tr.userData.bones as Record<string, THREE.Bone> | undefined;
          if (!B) continue;
          if (tr.userData.trooper.pose === 'kneel') {
            // crew-served weapon: kneel on the left knee, right foot planted, keep still apart from breathing
            tr.position.y = -0.105; tr.rotation.z = 0;
            B.thighL.rotation.z = -0.15; B.shinL.rotation.z = -1.45; B.footL.rotation.z = 1.6;
            B.thighR.rotation.z = 1.35; B.shinR.rotation.z = -1.45; B.footR.rotation.z = 0.1;
            B.spine.rotation.z = -0.15 + Math.sin(q * 1.9) * 0.01; B.head.rotation.y = Math.sin(q * 0.43) * 0.15;
            continue;
          }
          // legs: thighs swing opposite each other, knees bend as the leg comes forward, feet stay level
          B.thighL.rotation.z = stride * 0.5 * mv;
          B.thighR.rotation.z = -stride * 0.5 * mv;
          const kneeL = (0.12 + 0.7 * Math.max(0, Math.cos(q * 5.5 + 0.6))) * mv, kneeR = (0.12 + 0.7 * Math.max(0, -Math.cos(q * 5.5 + 0.6))) * mv;
          B.shinL.rotation.z = -kneeL; B.shinR.rotation.z = -kneeR;
          B.footL.rotation.z = kneeL - stride * 0.5 * mv; B.footR.rotation.z = kneeR + stride * 0.5 * mv;
          // arms keep the rifle up but bob with the stride; torso counter-twists; head steadies
          B.upperR.rotation.z = Math.sin(q * 11) * 0.04 * mv; B.upperL.rotation.z = -Math.sin(q * 11) * 0.04 * mv;
          B.foreR.rotation.z = Math.sin(q * 11 + 0.5) * 0.03 * mv;
          B.spine.rotation.y = stride * 0.1 * mv; B.head.rotation.y = -stride * 0.08 * mv;
          B.hips.rotation.y = -stride * 0.08 * mv;
          // idle: weight shift and a glance around
          if (mv < 0.5) { B.spine.rotation.z = Math.sin(q * 0.7) * 0.03 * (1 - mv); B.head.rotation.y += Math.sin(q * 0.43) * 0.25 * (1 - mv); }
        }
      } else if (uv.cat === 'infantry') {
        h.position.y = Math.abs(Math.sin(ph * 9)) * 0.045 * mv + Math.sin(ph * 1.8) * 0.004 * (1 - mv);
        h.rotation.z = -0.12 * mv + Math.sin(ph * 9) * 0.04 * mv;       // lean into the march
        h.rotation.x = Math.sin(ph * 4.5) * 0.05 * mv;
        h.scale.y = 1 + Math.sin(ph * 2) * 0.012 * (1 - mv);           // breathing at rest
      } else if (uv.cat === 'land') {
        if (mv > 0.05) h.traverse(o => { if (o.userData.wheel) o.rotation.z -= dt * 14 * mv; });
        h.position.y = Math.abs(Math.sin(ph * 16)) * 0.012 * mv;
        h.rotation.z = -0.05 * mv + Math.sin(ph * 11) * 0.015 * mv;     // nose lifts under power, chassis judders
        h.rotation.x = Math.sin(ph * 7) * 0.02 * mv;
      } else if (uv.cat === 'water') {
        h.rotation.x = Math.sin(ph * 1.6) * 0.06;                       // rolls on the swell
        h.rotation.z = Math.sin(ph * 1.1) * 0.03 - 0.06 * mv;
      }
    }
  }

  /** Alien figures move by their people's gait (models.ts GAIT): each keeps its own phase; hovering ones are bobbed by animate(). */
  private alienMotion(list: THREE.Object3D[], t: number, mv: number) {
    for (const m of list) {
      const A = m.userData.alien as { gait: string; phase: number; ry: number; y: number }, q = t + A.phase, rest = 1 - mv;
      const lift = (v: number) => { if (!m.userData.bob) m.position.y = A.y + v; };
      switch (A.gait) {
        case 'walk':     // stride bob, waddle and lean
          lift(Math.abs(Math.sin(q * 7)) * 0.025 * mv); m.rotation.z = -0.08 * mv + Math.sin(q * 7) * 0.05 * mv; m.rotation.x = Math.sin(q * 3.5) * 0.06 * mv + Math.sin(q * 0.9) * 0.02 * rest;
          m.rotation.y = A.ry; m.scale.y = m.scale.x * (1 + Math.sin(q * 1.8) * 0.012 * rest); break;
        case 'skitter':  // quick small hops and jittery turns, twitching at rest
          lift(Math.abs(Math.sin(q * 18)) * 0.01 * mv); m.rotation.y = A.ry + Math.sin(q * 9) * 0.18 * mv + (Math.sin(q * 1.7) * 0.05 + (Math.sin(q * 3.1) > 0.97 ? 0.3 : 0)) * rest; m.rotation.z = -0.05 * mv; break;
        case 'slither':  // side-to-side undulation
          m.rotation.y = A.ry + Math.sin(q * 4) * (0.28 * mv + 0.06 * rest); m.rotation.x = Math.sin(q * 4 + 1) * 0.06 * (mv + 0.3); lift(Math.abs(Math.sin(q * 4)) * 0.008 * mv); break;
        case 'stomp':    // slow heavy steps rocking side to side
          lift(Math.abs(Math.sin(q * 3)) * 0.04 * mv); m.rotation.x = Math.sin(q * 3) * 0.09 * mv + Math.sin(q * 0.7) * 0.015 * rest; m.rotation.z = -0.05 * mv; m.rotation.y = A.ry; break;
        case 'sway':     // trees: lean and swing their crowns
          m.rotation.x = Math.sin(q * 2.4) * 0.12 * mv + Math.sin(q * 0.8) * 0.035 * rest; m.rotation.z = -0.06 * mv + Math.sin(q * 1.3) * 0.02; lift(Math.abs(Math.sin(q * 2.4)) * 0.012 * mv); break;
        case 'hover':    // tilt into the direction of travel and turn slowly in place
          m.rotation.z = -0.18 * mv; m.rotation.y = A.ry + Math.sin(q * 0.6) * 0.25 * rest; m.rotation.x = Math.sin(q * 1.4) * 0.05; break;
      }
    }
  }

  /** Drive the userData animation hooks set by models.ts (spin, blink, bob, pulse, rock, smoke). */
  private animate(dt: number, t: number) {
    this.animScan -= dt;
    if (this.animScan <= 0) {
      this.animScan = 0.5;
      this.animNodes = [];
      const scan = (root: THREE.Object3D) => root.traverse(o => {
        const u = o.userData;
        if (u.spin || u.blink || u.bob || u.pulse || u.rock || u.smoke) {
          if (!u.base) u.base = { s: o.scale.clone(), y: o.position.y };
          this.animNodes.push(o);
        }
      });
      scan(this.root); scan(this.unitLayer); scan(this.lensGroup); scan(this.satGroup);
    }
    // fallout: puffs roll and swell slowly, the ground glow breathes
    for (const o of this.falloutGroup.children) {
      const pf = o.userData.puff;
      if (pf) {
        o.position.set(pf.base.x + Math.sin(t * 0.3 + pf.phase) * 0.12, pf.base.y + Math.sin(t * 0.5 + pf.phase * 1.3) * 0.06, pf.base.z + Math.cos(t * 0.25 + pf.phase) * 0.12);
        const k = 1 + Math.sin(t * 0.4 + pf.phase) * 0.08; o.scale.set(pf.sc * k, pf.sc * 0.7 * k, 1);
        ((o as THREE.Sprite).material as THREE.SpriteMaterial).rotation = t * 0.05 + pf.phase;
      } else if (o.userData.glow) ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.1 + Math.sin(t * 1.2) * 0.04;
    }
    const wm = this.waterMesh?.material as THREE.MeshStandardMaterial | undefined;
    if (wm?.userData.uTime) wm.userData.uTime.value = t;
    for (const o of this.animNodes) {
      const u = o.userData, base = u.base as { s: THREE.Vector3; y: number };
      if (u.spin) {
        const sp = u.spin === true ? { speed: 1, axis: 'y' } : u.spin;
        o.rotation[sp.axis as 'x' | 'y' | 'z'] += dt * sp.speed;
      }
      if (u.blink) { const on = Math.sin(t * Math.PI * 2 * u.blink.speed * 0.5 + u.blink.phase * 6.28) > 0.2; o.scale.copy(base.s).multiplyScalar(on ? 1 : 0.35); }
      if (u.pulse) o.scale.copy(base.s).multiplyScalar(1 + Math.sin(t * u.pulse.speed * 3 + o.id) * 0.12);
      if (u.bob) o.position.y = base.y + Math.sin(t * u.bob.speed * 2 + o.id * 0.7) * u.bob.amp;
      if (u.rock) o.rotation.z = Math.sin(t * u.rock.speed * 2) * u.rock.amp;
      if (u.smoke) {
        const k = ((t * 0.35 + u.smoke.i / 3) % 1);
        o.position.y = k * 0.45; o.scale.copy(base.s).multiplyScalar(0.6 + k * 1.6);
        o.visible = k < 0.92;
      }
    }
  }

  frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    // keyboard panning
    const pan = new THREE.Vector3();
    if (this.keys.has('w') || this.keys.has('arrowup')) pan.z -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) pan.z += 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) pan.x -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) pan.x += 1;
    if (pan.lengthSq()) {
      const yaw = Math.atan2(this.camera.position.x - this.controls.target.x, this.camera.position.z - this.controls.target.z);
      pan.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiplyScalar(dt * this.camera.position.distanceTo(this.controls.target) * 0.9);
      this.camera.position.add(pan); this.controls.target.add(pan);
    }
    this.controls.update();
    // phase playback
    while (this.phase < this.maxPhase) {
      const next = this.phase + 1;
      const active = [...this.unitVis.values()].some(uv => uv.dying === undefined && uv.segs.some(sg => sg.phase <= next));
      const fx = this.fxQueue.filter(f => f.phase <= next);
      if (!active && !fx.length && this.phaseTimer === 0) { this.phase = next; if (this.phase >= this.maxPhase) this.onPhase(null); continue; }
      if (this.phaseTimer === 0) { this.phaseFxAt = -1; if (active || fx.length) this.onPhase(this.phaseOwners[next]); }
      // each attack fires once its attacker has finished moving into range, a beat apart so every exchange reads
      const moving = (id: number) => { const uv = this.unitVis.get(id); return !!uv && uv.dying === undefined && uv.segs.some(sg => sg.phase <= next); };
      // strictly in simulation order: a later exchange never plays before an earlier one
      const ready = fx[0] && (fx[0].e.k !== 'battle' || !moving(fx[0].e.attacker)) ? fx[0] : undefined;
      if (ready && (this.phaseFxAt < 0 || this.phaseTimer - this.phaseFxAt > 0.55)) {
        this.fxQueue = this.fxQueue.filter(f => f !== ready);
        this.spawnFx(ready.e);
        this.phaseFxAt = this.phaseTimer;
      }
      this.phaseTimer += dt;
      const pending = this.fxQueue.some(f => f.phase <= next);
      const settled = this.phaseFxAt < 0 || this.phaseTimer - this.phaseFxAt > 1.4;
      if ((!active && !pending && settled) || this.phaseTimer > 24) {
        for (const f of this.fxQueue.filter(f => f.phase <= next)) this.releaseDeaths(f.e);
        this.fxQueue = this.fxQueue.filter(f => f.phase > next);
        this.phase = next; this.phaseTimer = 0; if (this.phase >= this.maxPhase) this.onPhase(null);
      }
      break;
    }
    // the player's own attacks play as they happen, one exchange at a time
    const now = this.fxQueue.find(f => f.phase <= this.phase);
    if (now && performance.now() - this.lastOwnFx > 900) { this.fxQueue = this.fxQueue.filter(f => f !== now); this.spawnFx(now.e); this.lastOwnFx = performance.now(); }
    for (const [id, uv] of this.unitVis) {
      if (uv.dying !== undefined) {
        uv.segs = [];
        uv.dying += dt;
        uv.obj.scale.multiplyScalar(0.94);
        if (uv.dying > 0.8) { this.unitLayer.remove(uv.obj); this.unitVis.delete(id); }
        continue;
      }
      const seg = uv.segs[0];
      let moving = false;
      if (seg && seg.phase <= this.phase + 1 && (seg.phase <= this.phase || this.phase < this.maxPhase)) {
        // one hex every ~0.45 s, eased within each step so troops accelerate and settle
        const speed = uv.cat === 'infantry' ? 2.0 : 2.6;
        if (!seg.started) {
          seg.started = true;
          if (this.view.kind === 'surface') { const sp = this.placeSound(seg.pts[0]); audio.movement(uv.cat, uv.model, (seg.pts.length - 1) / speed, sp.pan, sp.vol * 0.7); }
        }
        uv.t += dt * speed;
        const i = Math.floor(uv.t);
        if (i >= seg.pts.length - 1) { uv.segs.shift(); uv.t = 0; uv.obj.position.copy(seg.pts[seg.pts.length - 1]); }
        else {
          const a = seg.pts[i], b = seg.pts[i + 1];
          const f = uv.t - i, e = f * f * (3 - 2 * f);
          uv.obj.position.lerpVectors(a, b, i === 0 || i === seg.pts.length - 2 ? e : f);
          uv.yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
          moving = true;
        }
      } else if (seg) {
        uv.obj.position.copy(seg.pts[0]);
      } else {
        uv.obj.position.lerp(uv.pos, Math.min(1, dt * 4));
        if (uv.obj.position.distanceToSquared(uv.pos) > 0.01) moving = true;
      }
      uv.moving += ((moving ? 1 : 0) - uv.moving) * Math.min(1, dt * 8);
      if (this.view.kind === 'surface') {
        this.lodFar = this.camera.position.distanceTo(this.controls.target) > this.lodDistance();
        // turn smoothly toward the heading
        let dy = uv.yaw - uv.obj.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        uv.obj.rotation.y += dy * Math.min(1, dt * 7);
        this.unitMotion(uv, t, dt);
      } else uv.obj.rotation.y += dt * 0.3;
      const sel = this.selectedUnit === id;
      const ring = uv.obj.userData.ring as THREE.Mesh | undefined;
      if (sel && !ring) {
        const r = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.035, 6, 24), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
        r.rotation.x = Math.PI / 2; r.position.y = 0.05; uv.obj.add(r); uv.obj.userData.ring = r;
      } else if (!sel && ring) { uv.obj.remove(ring); uv.obj.userData.ring = undefined; }
      if (ring) ring.rotation.z += dt * 2;
    }
    // ambient citizens
    for (const m of this.ambient.children) {
      const w = m.userData.walk; if (!w) continue;
      { const A0 = w.spots[w.a] as THREE.Vector3, B0 = w.spots[w.b] as THREE.Vector3; w.t += dt * w.speed * 0.6 / Math.max(0.15, A0.distanceTo(B0)); }   // constant walking pace
      if (w.t >= 1) { w.t = 0; w.a = w.b; const l = w.links?.[w.a] ?? []; w.b = l.length ? l[Math.floor(Math.random() * l.length)] : w.a; }
      const A = w.spots[w.a] as THREE.Vector3, B = w.spots[w.b] as THREE.Vector3;
      m.position.lerpVectors(A, B, w.t).add(w.off);
      const moving = Math.hypot(B.x - A.x, B.z - A.z) > 0.01, ph = t * (w.cart ? 3 : 9) + (w.off.x * 50);
      m.position.y = Math.min(A.y, B.y) + 0.005 + (w.cart || !moving ? 0 : Math.abs(Math.sin(ph)) * 0.01);   // step bob
      if (moving) {
        const want = Math.atan2(-(B.z - A.z), B.x - A.x);
        let d = want - m.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); m.rotation.y += d * Math.min(1, dt * 8);   // turn smoothly
      }
      m.rotation.z = w.cart ? Math.sin(ph) * 0.02 : moving ? -0.06 + Math.sin(ph) * 0.05 : 0;   // lean and sway while walking
      m.rotation.x = w.cart ? 0 : Math.sin(ph * 0.5) * (moving ? 0.06 : 0.02);
    }
    this.animate(dt, t);
    { const cur = this.anims; this.anims = []; for (const a of cur) if (a(dt)) this.anims.push(a); } // effects may start new effects (impacts) while updating
    for (const pa of this.pathAnims) for (const c of pa.chevrons) {
      const k = (c.userData.k + t * (pa.tag === 'path' ? 0.35 : 0.2) / Math.max(1, pa.curve.getLength() * 0.25)) % 1;
      c.position.copy(pa.curve.getPointAt(k));
      const tan = pa.curve.getTangentAt(k);
      c.rotation.set(0, Math.atan2(-tan.z, tan.x), 0);
      const sc = Math.min(1, k * 8, (1 - k) * 8); c.scale.setScalar(Math.max(0.01, sc));
    }
    for (const sp of [...this.fx.children]) {
      if (sp.userData.life === undefined) continue;
      sp.userData.life += dt;
      const l = sp.userData.life;
      sp.scale.setScalar(0.5 + l * 3);
      ((sp as THREE.Sprite).material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - l / 0.9);
      if (l > 0.9) { this.fx.remove(sp); const el = sp.userData.label as HTMLElement; el?.remove(); this.labels = this.labels.filter(x => x.el !== el); }
    }
    if (this.view.kind !== 'surface') this.root.rotation.y = 0;
    // bloom only pays off where emissives are on screen; space views keep it lighter so stars don't smear
    this.bloom.strength = this.view.kind === 'surface' ? 0.55 : 0.4;
    this.composer.render(dt);
    // labels
    const w = this.renderer.domElement.clientWidth, h = this.renderer.domElement.clientHeight;
    const v = new THREE.Vector3();
    for (const [id, f] of this.flags) {
      const uv = this.unitVis.get(id);
      if (!uv) continue;
      v.copy(uv.obj.position).add(new THREE.Vector3(0, 1.15, 0)).project(this.camera);
      const dist = this.camera.position.distanceTo(uv.obj.position);
      const show = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05 && dist < 48;
      f.style.display = show ? '' : 'none';
      if (show) f.style.transform = `translate(${(v.x * 0.5 + 0.5) * w}px, ${(-v.y * 0.5 + 0.5) * h}px) translate(-50%, -100%)`;
    }
    for (const L of this.labels) {
      v.copy(L.pos).project(this.camera);
      const dist = this.camera.position.distanceTo(L.pos);
      const show = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 && (this.view.kind !== 'surface' || dist < 55);
      L.el.style.display = show ? '' : 'none';
      if (show) L.el.style.transform = `translate(${(v.x * 0.5 + 0.5) * w}px, ${(-v.y * 0.5 + 0.5) * h}px) translate(-50%, -50%)`;
    }
    void t;
  }

  /** Touch screens: one finger pans, two fingers pinch-zoom and twist to rotate; labels get bigger. */
  private touchMode = false;
  // ------------------------------------------------------------ graphics quality
  quality: 'high' | 'balanced' | 'low' = 'high';
  /** zoomed out far enough that squads are drawn with two figures (set each frame) */
  private lodFar = false;
  /** Render resolution, shadows, glow and crowd size; 'balanced' suits phones, 'low' weak devices. */
  setQuality(q: Engine['quality']) {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(Math.min(q === 'high' ? 2 : q === 'balanced' ? 1.5 : 1, dpr));
    this.sun.castShadow = q !== 'low';
    const ms = q === 'high' ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== ms) { this.sun.shadow.mapSize.set(ms, ms); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null as any; }
    this.bloom.enabled = q !== 'low';
    this.resize();
    this.buildSig = ''; if (this.s) this.sync(this.s);   // rebuild crowds at the new size
  }
  /** Camera distance beyond which squads thin out, by quality. */
  private lodDistance() { return this.quality === 'high' ? 34 : this.quality === 'balanced' ? 22 : 0; }

  setTouchMode(on: boolean) {
    this.touchMode = on;
    this.controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
    this.renderer.domElement.style.touchAction = 'none';
  }

  setLens(l: Engine['lens']) {
    this.lens = l; this.buildSig = ''; this.clearLens();
    if (this.s) this.sync(this.s);
  }
  private lensLabels: { el: HTMLElement; pos: THREE.Vector3 }[] = [];
  private clearLens() {
    this.clearGroup(this.lensGroup); this.routeSig = '';
    this.pathAnims = this.pathAnims.filter(p => p.tag !== 'lens');
    for (const l of this.lensLabels) { l.el.remove(); this.labels = this.labels.filter(x => x !== l); }
    this.lensLabels = [];
  }
  private routeSig = '';
  /** Routes lens: each supply route drawn like a move order, a glowing ribbon with chevrons running toward the destination. */
  private drawRouteLens() {
    if (this.view.kind !== 'surface') return;
    const s = this.s, body = this.view.id;
    const sig = s.routes.map(r => r.id + ':' + r.kind + ':' + (r.stats.stolen > 0) + ':' + r.active).join(',') + body;
    if (sig === this.routeSig && this.lensGroup.children.length) return;
    this.clearLens(); this.routeSig = sig;
    const b = this.U.bodies[body];
    for (const r of s.routes) {
      const a = settlementById(s, r.from), z = settlementById(s, r.to);
      if (!a || !z || a.body !== body || z.body !== body || a.orbital || z.orbital) continue;
      const surf = getSurface(this.U, body);
      const path = findPath({ c: a.c, r: a.r }, { c: z.c, r: z.r }, b.w, b.h, (c, rr) => {
        const T = TERRAIN[tileAt(surf, c, rr).t];
        return r.kind === 'water' ? (T.water ? 1 : 3) : T.water || !isFinite(T.cost) ? Infinity : T.cost;
      });
      if (!path) continue;
      const lift = new THREE.Vector3(0, 0.2, 0);
      const pts = path.map(h => this.hexPos(body, h).add(lift));
      const col = !r.active ? '#8a96a3' : r.stats.stolen > 0 ? '#ff8a5e' : '#5fd3e6';
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.3);
      const segs = Math.max(8, pts.length * 10);
      const g = new THREE.Group();
      const under = new THREE.Mesh(new THREE.TubeGeometry(curve, segs, 0.13, 6, false), new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.35, depthWrite: false }));
      under.position.y = -0.05;
      g.add(under, new THREE.Mesh(new THREE.TubeGeometry(curve, segs, 0.06, 6, false), mat(col, { emissive: col, glow: 1.6, opacity: 0.95 })));
      const chevGeo = new THREE.ConeGeometry(0.13, 0.3, 3); chevGeo.rotateZ(-Math.PI / 2);
      const chevrons: THREE.Object3D[] = [];
      const n = Math.max(2, Math.round(curve.getLength() * 1.2));
      for (let i = 0; i < n; i++) { const c = new THREE.Mesh(chevGeo, mat('#ffffff', { emissive: col, glow: 2.4 })); c.userData.k = i / n; g.add(c); chevrons.push(c); }
      // end rings at both settlements
      for (const e of [pts[0], pts[pts.length - 1]]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.05, 6, 32), mat(col, { emissive: col, glow: 2 }));
        ring.rotation.x = Math.PI / 2; ring.position.copy(e).add(new THREE.Vector3(0, -0.1, 0)); ring.userData.pulse = { speed: 1.2 };
        g.add(ring);
      }
      this.lensGroup.add(g);
      this.pathAnims.push({ curve, chevrons, tag: 'lens' });
      // a big route marker at the middle of the road
      const el = document.createElement('div');
      el.className = 'lbl routemark';
      el.style.setProperty('--c', col);
      el.innerHTML = `${icon(r.kind === 'water' ? 'boat' : 'route', '', 20)}<span>${r.name.replace(/</g, '')}</span>`;
      this.labelsEl.appendChild(el);
      const entry = { el, pos: curve.getPointAt(0.5).add(new THREE.Vector3(0, 0.55, 0)) };
      this.lensLabels.push(entry); this.labels.push(entry as any);
    }
    this.animScan = 0;
  }

  // ---- the selected settlement's borders: where its improvements and special buildings can go
  private influenceSig = '';
  showInfluence(hexes: Hex[] | null, body: string, color: string) {
    const sig = hexes && this.view.kind === 'surface' && this.view.id === body ? body + color + hexes.map(h => h.c + ',' + h.r).join(';') : '';
    if (sig === this.influenceSig) return;
    this.influenceSig = sig; this.clearGroup(this.influence);
    if (!sig || !hexes) return;
    const key = (x: number, z: number) => `${Math.round(x * 4)},${Math.round(z * 4)}`;
    const inside = new Set(hexes.map(h => { const p = hexToWorld(h.c, h.r); return key(p.x, p.z); }));
    const fill = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.14, depthWrite: false });
    const edgeMat = mat(color, { emissive: color, glow: 1.8 });
    const wallMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const discGeo = new THREE.CylinderGeometry(0.97, 0.97, 0.02, 6);
    const R = HEX_SIZE * 0.985, S3 = Math.sqrt(3);
    for (const h of hexes) {
      const p = this.hexPos(body, h);
      const d = new THREE.Mesh(discGeo, fill); d.position.set(p.x, p.y + 0.02, p.z); this.influence.add(d);
      for (let k = 0; k < 6; k++) {
        const a0 = k * Math.PI / 3, a1 = (k + 1) * Math.PI / 3, am = (k + 0.5) * Math.PI / 3;
        const w = hexToWorld(h.c, h.r);
        if (inside.has(key(w.x + S3 * Math.sin(am), w.z + S3 * Math.cos(am)))) continue;   // shared with another inside hex
        const c0 = new THREE.Vector3(p.x + R * Math.sin(a0), p.y + 0.05, p.z + R * Math.cos(a0));
        const c1 = new THREE.Vector3(p.x + R * Math.sin(a1), p.y + 0.05, p.z + R * Math.cos(a1));
        const len = c0.distanceTo(c1), mid = c0.clone().add(c1).multiplyScalar(0.5), yaw = Math.atan2(c1.x - c0.x, c1.z - c0.z);
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, len), edgeMat); bar.position.copy(mid); bar.rotation.y = yaw;
        const wall = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.32), wallMat); wall.position.copy(mid).add(new THREE.Vector3(0, 0.16, 0)); wall.rotation.y = yaw + Math.PI / 2;
        this.influence.add(bar, wall);
      }
    }
  }

  // ------------------------------------------------------------ minimap
  drawMinimap(cv: HTMLCanvasElement) {
    const g = cv.getContext('2d'); if (!g || !this.s) return;
    const W = cv.width, H = cv.height, s = this.s, v = this.view;
    g.fillStyle = '#04070a'; g.fillRect(0, 0, W, H);
    if (v.kind === 'surface') {
      const surf = getSurface(this.U, v.id);
      const cw = W / (surf.w + 0.5), ch = H / surf.h;
      for (let r = 0; r < surf.h; r++) for (let c = 0; c < surf.w; c++) {
        if (!isExplored(s, v.id, c, r)) continue;
        const t = surf.tiles[r * surf.w + c];
        g.fillStyle = TERRAIN[t.t].color;
        g.globalAlpha = tileVisible(s, v.id, c, r) ? 1 : 0.55;
        g.fillRect((c + (r & 1) * 0.5) * cw, r * ch, Math.ceil(cw), Math.ceil(ch));
      }
      g.globalAlpha = 1;
      for (const st of s.settlements) if (!st.orbital && st.body === v.id && isExplored(s, v.id, st.c, st.r)) {
        g.fillStyle = OWNER_COLOR(st.owner); g.strokeStyle = '#000';
        g.fillRect((st.c + (st.r & 1) * 0.5) * cw - 3, st.r * ch - 3, 7, 7); g.strokeRect((st.c + (st.r & 1) * 0.5) * cw - 3, st.r * ch - 3, 7, 7);
      }
      for (const u of s.units) if (u.loc.k === 'surf' && u.loc.body === v.id && unitVisible(s, u)) {
        g.fillStyle = OWNER_COLOR(u.owner);
        g.beginPath(); g.arc((u.loc.c + (u.loc.r & 1) * 0.5 + 0.5) * cw, (u.loc.r + 0.5) * ch, 2, 0, 7); g.fill();
      }
      const t = this.controls.target;
      const cx = t.x / (HEX_SIZE * Math.sqrt(3)) * cw, cz = t.z / (HEX_SIZE * 1.5) * ch;
      const span = this.camera.position.distanceTo(t) * 0.55;
      g.strokeStyle = '#fff'; g.lineWidth = 1;
      g.strokeRect(cx - span * cw / 1.7, cz - span * ch / 2.4, span * cw / 0.85, span * ch / 1.2);
      this.miniMap = { kind: 'surface', sx: (HEX_SIZE * Math.sqrt(3)) / cw, sz: (HEX_SIZE * 1.5) / ch, ox: 0, oz: 0 };
    } else {
      const pts: [number, number, string, number][] = [];
      if (v.kind === 'galaxy') for (const sys of Object.values(this.U.systems)) { if (s.knownSystems.includes(sys.id)) pts.push([sys.pos[0], sys.pos[2], sys.star, s.exploredSystems.includes(sys.id) ? 3 : 2]); }
      else { const sysId = v.kind === 'system' ? v.id : this.U.bodies[v.id].system; pts.push([0, 0, this.U.systems[sysId].star, 4]); for (const bid of this.U.systems[sysId].bodies) { const p = bodyPos(this.U, bid); pts.push([p[0], p[2], this.U.bodies[bid].kind === 'jump' ? '#b48cff' : '#9aa', 2]); } }
      const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
      const minx = Math.min(...xs) - 5, maxx = Math.max(...xs) + 5, minz = Math.min(...zs) - 5, maxz = Math.max(...zs) + 5;
      const sc = Math.min(W / (maxx - minx), H / (maxz - minz));
      const ox = (W - (maxx - minx) * sc) / 2, oz = (H - (maxz - minz) * sc) / 2;
      for (const [x, z, c, r] of pts) { g.fillStyle = c; g.beginPath(); g.arc(ox + (x - minx) * sc, oz + (z - minz) * sc, r, 0, 7); g.fill(); }
      this.miniMap = { kind: 'space', sx: 1 / sc, sz: 1 / sc, ox: minx - ox / sc, oz: minz - oz / sc };
    }
  }
  private miniMap: { kind: string; sx: number; sz: number; ox: number; oz: number } | null = null;
  minimapClick(px: number, py: number) {
    const m = this.miniMap; if (!m || (this.view.kind !== 'surface' && this.view.kind !== 'galaxy' && this.view.kind !== 'system')) return;
    const x = m.ox + px * m.sx, z = m.oz + py * m.sz;
    const d = this.camera.position.clone().sub(this.controls.target);
    this.controls.target.set(x, 0, z); this.camera.position.copy(this.controls.target).add(d);
  }

  // ------------------------------------------------------------ picking
  /** The terrain hex under the cursor among a ray's hits, if any. */
  private groundHex(hits: THREE.Intersection[]): Extract<Pick, { kind: 'hex' }> | null {
    for (const hit of hits) {
      let o: THREE.Object3D | null = hit.object;
      while (o && !o.userData.pickHex) o = o.parent;
      if (o && hit.instanceId !== undefined) { const surf = getSurface(this.U, o.userData.pickHex); return { kind: 'hex', body: o.userData.pickHex, c: hit.instanceId % surf.w, r: Math.floor(hit.instanceId / surf.w) }; }
    }
    return null;
  }
  pickAt(cx: number, cy: number): Pick | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickables, true);
    for (const hit of hits) {
      let o: THREE.Object3D | null = hit.object;
      while (o && !o.userData.pick && !o.userData.pickHex) o = o.parent;
      if (!o) continue;
      if (o.userData.pickHex && hit.instanceId !== undefined) {
        const surf = getSurface(this.U, o.userData.pickHex);
        return { kind: 'hex', body: o.userData.pickHex, c: hit.instanceId % surf.w, r: Math.floor(hit.instanceId / surf.w) };
      }
      if (o.userData.pick) {
        const p = o.userData.pick as Pick;
        // a settlement's improvements and defenses stand on other hexes: clicking one means that hex, not the city centre
        if (p.kind === 'settlement') {
          const st = this.s.settlements.find(x => x.id === p.id);
          const ground = this.groundHex(hits);
          if (st && ground && (ground.c !== st.c || ground.r !== st.r)) return ground;
        }
        return p;
      }
    }
    return null;
  }
}

function hexOutline(r: number) {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < 6; i++) { const a = (Math.PI / 3) * i; pts.push(new THREE.Vector3(Math.sin(a) * r, 0, Math.cos(a) * r)); }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function footprintHexes(U: Universe, st: GameState['settlements'][number]): Hex[] {
  const b = U.bodies[st.body];
  const out: Hex[] = [];
  for (let r = Math.max(0, st.r - st.radius); r <= Math.min(b.h - 1, st.r + st.radius); r++)
    for (let c = Math.max(0, st.c - st.radius - 1); c <= Math.min(b.w - 1, st.c + st.radius + 1); c++) {
      const A = { c, r };
      const ax = A.c - (A.r - (A.r & 1)) / 2, bx = st.c - (st.r - (st.r & 1)) / 2;
      const d = Math.max(Math.abs(ax - bx), Math.abs(A.r - st.r), Math.abs((-ax - A.r) - (-bx - st.r)));
      if (d <= st.radius) out.push(A);
    }
  return out;
}
