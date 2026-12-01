// Procedural low-poly model library (see docs/ART.md). Every unit, building and station module is assembled from
// bevelled, tapered primitives, tinted from the art-bible palette plus the owner's colour, with emissive details and
// animation hooks (userData.spin / blink / bob / pulse) that the engine drives each frame.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { PAL } from './palette';
import { TRUCK } from './assets/truck';
import { SOLDIER } from './assets/soldier';
import { CHAR_MARINE_E } from './assets/char_marine_e';
import { CHAR_SNIPER } from './assets/char_sniper';
import { CHAR_RECON } from './assets/char_recon';
import { CHAR_HAZMAT } from './assets/char_hazmat';
import { CHAR_ROBOT } from './assets/char_robot';
import { CHAR_MARINE_R1 } from './assets/char_marine_r1';
import { CHAR_MARINE_R2 } from './assets/char_marine_r2';
import { CHAR_HEAVY_LMG } from './assets/char_heavy_lmg';
import { CHAR_RECON_C } from './assets/char_recon_c';
import { CHAR_HAZMAT_F } from './assets/char_hazmat_f';
import { ALIENS, PROPS, SKETCHFAB, VEHICLES, WORLD } from './assets/registry';   // loaded before the game starts (boot.ts)
import { UNIT_MAP } from '../data/units';
import { FACTION_MAP } from '../data/factions';

// ------------------------------------------------------------ materials
const matCache = new Map<string, THREE.MeshStandardMaterial>();
export interface MatOpts { emissive?: string | number; glow?: number; metal?: number; rough?: number; opacity?: number }
export function mat(color: string | number, opts: MatOpts = {}) {
  const key = `${color}|${opts.emissive ?? ''}|${opts.glow ?? ''}|${opts.metal ?? ''}|${opts.rough ?? ''}|${opts.opacity ?? ''}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color, flatShading: true, metalness: opts.metal ?? 0.3, roughness: opts.rough ?? 0.62,
      emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.emissive ? (opts.glow ?? 2.2) : 0,
      transparent: opts.opacity !== undefined, opacity: opts.opacity ?? 1, depthWrite: opts.opacity === undefined || opts.opacity > 0.6,
    });
    matCache.set(key, m);
  }
  return m;
}
const M = {
  hull: () => mat(PAL.ceramic, { metal: 0.25, rough: 0.55 }),
  hull2: () => mat(PAL.ceramicDark, { metal: 0.3, rough: 0.6 }),
  gun: () => mat(PAL.gunmetal, { metal: 0.65, rough: 0.45 }),
  steel: () => mat(PAL.steel, { metal: 0.7, rough: 0.4 }),
  olive: () => mat(PAL.olive, { metal: 0.15, rough: 0.75 }),
  dark: () => mat(PAL.shadow, { metal: 0.4, rough: 0.7 }),
  rubber: () => mat('#15171a', { metal: 0, rough: 0.95 }),
  rust: () => mat(PAL.rust, { metal: 0.35, rough: 0.85 }),
  rustDark: () => mat(PAL.rustDark, { metal: 0.3, rough: 0.9 }),
  oliveDark: () => mat('#3d473f', { rough: 0.8 }),
  oliveLight: () => mat(PAL.oliveLight, { metal: 0.15, rough: 0.7 }),
  glassLit: () => mat(PAL.lamp, { emissive: PAL.lamp, glow: 1.6 }),
  glass: () => mat(PAL.glass, { metal: 0.6, rough: 0.15 }),
  engine: () => mat(PAL.thruster, { emissive: PAL.thruster, glow: 3.2 }),
  hazard: () => mat(PAL.hazard, { rough: 0.6 }),
  team: (c: string) => mat(c, { metal: 0.3, rough: 0.5 }),
  teamGlow: (c: string, g = 2.4) => mat(c, { emissive: c, glow: g }),
  red: () => mat(PAL.red, { emissive: PAL.red, glow: 3 }),
  fold: () => mat(PAL.alienGlow, { emissive: '#7a4ad0', glow: 2.6 }),
};

// ------------------------------------------------------------ geometry
const geoCache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry) {
  let g = geoCache.get(key);
  if (!g) { g = make(); geoCache.set(key, g); }
  return g;
}
/** Bevelled box (unit size, scaled by the part). */
const rbox = (r = 0.12) => cached(`rb${r}`, () => new RoundedBoxGeometry(1, 1, 1, 2, r));
/** Box tapered toward +y (top) and +x (front): the workhorse for hulls, turrets and sloped armour. */
const taper = (top = 0.75, front = 1) => cached(`tp${top}|${front}`, () => {
  const g = new THREE.BoxGeometry(1, 1, 1);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y > 0) { z *= top; x = x * (0.5 + top * 0.5); }
    if (x > 0) { y *= front; z *= front; }
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
});
const cyl = (seg = 10, top = 1) => cached(`cy${seg}|${top}`, () => new THREE.CylinderGeometry(0.5 * top, 0.5, 1, seg));
const cone = (seg = 8) => cached(`co${seg}`, () => new THREE.ConeGeometry(0.5, 1, seg));
const sph = (w = 12, h = 8) => cached(`sp${w}|${h}`, () => new THREE.SphereGeometry(0.5, w, h));
const dome = () => cached('dome', () => new THREE.SphereGeometry(0.5, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2));
const torus = (t = 0.08, seg = 24) => cached(`to${t}|${seg}`, () => new THREE.TorusGeometry(0.5, t, 6, seg));
const oct = () => cached('oct', () => new THREE.OctahedronGeometry(0.5));
const ico = () => cached('ico', () => new THREE.IcosahedronGeometry(0.5, 0));
const capsule = () => cached('cap', () => new THREE.CapsuleGeometry(0.25, 0.5, 3, 8));
const halfcyl = () => cached('hc', () => new THREE.CylinderGeometry(0.5, 0.5, 1, 12, 1, false, 0, Math.PI));
const hex = () => cached('hex', () => new THREE.CylinderGeometry(0.5, 0.5, 1, 6));

interface PartOpts { r?: [number, number, number]; shadow?: boolean }
function P(geo: THREE.BufferGeometry, material: THREE.Material, pos: [number, number, number], scale: [number, number, number] | number, o: PartOpts = {}) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(...pos);
  if (typeof scale === 'number') m.scale.setScalar(scale); else m.scale.set(...scale);
  if (o.r) m.rotation.set(o.r[0], o.r[1], o.r[2]);
  m.castShadow = o.shadow !== false; m.receiveShadow = true;
  return m;
}
const G = (...kids: THREE.Object3D[]) => { const g = new THREE.Group(); for (const k of kids) g.add(k); return g; };
const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; return o; };
const spin = <T extends THREE.Object3D>(o: T, speed = 1, axis: 'x' | 'y' | 'z' = 'y') => { o.userData.spin = { speed, axis }; return o; };
const blink = <T extends THREE.Object3D>(o: T, speed = 1.3, phase = 0) => { o.userData.blink = { speed, phase }; return o; };
const bob = <T extends THREE.Object3D>(o: T, amp = 0.03, speed = 1.6) => { o.userData.bob = { amp, speed, base: o.position.y }; return o; };
const pulse = <T extends THREE.Object3D>(o: T, speed = 1.2) => { o.userData.pulse = { speed }; return o; };
const H = Math.PI / 2;

// ------------------------------------------------------------ reusable sub-assemblies
function soldier(team: string, x: number, z: number, o: { bulk?: number; rifle?: boolean; pack?: boolean } = {}) {
  const k = o.bulk ?? 1;
  const g = G(
    P(capsule(), M.olive(), [0, 0.2 * k, 0], [0.24 * k, 0.26 * k, 0.2 * k]),                                  // torso
    P(rbox(0.3), M.team(team), [0, 0.25 * k, 0], [0.16 * k, 0.07 * k, 0.13 * k]),                            // chest plate in owner colour
    P(sph(), M.olive(), [0, 0.37 * k, 0], [0.11 * k, 0.1 * k, 0.11 * k]),                                     // helmet
    P(rbox(0.3), M.glassLit(), [0.045 * k, 0.37 * k, 0], [0.03, 0.025 * k, 0.08 * k]),                       // visor
    P(capsule(), M.dark(), [0, 0.06 * k, 0.04 * k], [0.07 * k, 0.12 * k, 0.07 * k], { r: [0.12, 0, 0] }),    // legs
    P(capsule(), M.dark(), [0, 0.06 * k, -0.04 * k], [0.07 * k, 0.12 * k, 0.07 * k], { r: [-0.12, 0, 0] }),
  );
  if (o.pack !== false) g.add(P(rbox(0.25), M.oliveDark(), [-0.08 * k, 0.24 * k, 0], [0.07 * k, 0.12 * k, 0.11 * k]));
  if (o.rifle !== false) g.add(P(rbox(0.2), M.gun(), [0.08 * k, 0.23 * k, 0.05 * k], [0.24 * k, 0.025 * k, 0.03 * k], { r: [0, 0, -0.25] }));
  g.position.set(x, 0, z);
  g.rotation.y = (x * 7 + z * 13) % 0.6 - 0.3;
  return g;
}

function wheels(g: THREE.Group, len: number, wid: number, n: number, r = 0.06, y = 0.06) {
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
    const x = -len / 2 + (len * i) / Math.max(1, n - 1);
    g.add(P(cyl(10), M.rubber(), [x, y, (s * wid) / 2], [r * 2, 0.05, r * 2], { r: [H, 0, 0] }));
    g.add(P(cyl(6), M.steel(), [x, y, (s * wid) / 2 + s * 0.026], [r * 0.9, 0.012, r * 0.9], { r: [H, 0, 0] }));
  }
}
function treads(g: THREE.Group, len: number, wid: number, h = 0.09) {
  for (const s of [-1, 1]) {
    g.add(P(rbox(0.4), M.rubber(), [0, h / 2 + 0.01, (s * wid) / 2], [len, h, 0.07]));
    for (let i = 0; i < 4; i++) g.add(P(cyl(8), M.gun(), [-len / 2 + 0.05 + i * (len - 0.1) / 3, h / 2 + 0.01, (s * wid) / 2 + s * 0.037], [0.06, 0.01, 0.06], { r: [H, 0, 0] }));
  }
}
function beacon(color = PAL.red, size = 0.035, speed = 1.3, phase = 0) {
  return blink(P(sph(8, 6), mat(color, { emissive: color, glow: 3.4 }), [0, 0, 0], size), speed, phase);
}
function antenna(h = 0.4, light = true) {
  const g = G(P(cyl(5), M.steel(), [0, h / 2, 0], [0.018, h, 0.018]));
  if (light) g.add(at(beacon(PAL.red, 0.03), 0, h, 0));
  return g;
}
function dish(r = 0.18) {
  const d = G(P(cyl(5), M.steel(), [0, 0.06, 0], [0.03, 0.12, 0.03]),
    at(G(P(dome(), M.hull(), [0, 0, 0], [r * 2, r * 0.6, r * 2], { r: [Math.PI, 0, 0] }), P(cyl(4), M.gun(), [0, -0.02, 0], [0.02, r * 0.8, 0.02])), 0, 0.14, 0));
  (d.children[1] as THREE.Group).rotation.x = -0.7;
  return spin(d, 0.6);
}
function engineGlow(len = 0.12, r = 0.05) {
  return G(P(cyl(10, 0.8), M.gun(), [0, 0, 0], [r * 2.4, len, r * 2.4], { r: [0, 0, H] }), pulse(P(sph(10, 6), M.engine(), [-len / 2, 0, 0], [r * 0.8, r * 1.9, r * 1.9]), 3));
}
function truckBase(team: string, armour: string, cargo: 'crates' | 'none' | 'tank' = 'none') {
  const g = G(
    P(rbox(0.25), mat(armour, { rough: 0.7 }), [-0.08, 0.12, 0], [0.42, 0.08, 0.22]),                     // chassis
    P(taper(0.7, 0.85), mat(armour, { rough: 0.7 }), [0.17, 0.18, 0], [0.16, 0.16, 0.21]),                // cab
    P(rbox(0.3), M.glassLit(), [0.245, 0.2, 0], [0.012, 0.05, 0.15]),                                      // windscreen
    P(rbox(0.3), M.team(team), [0.17, 0.27, 0], [0.13, 0.015, 0.18]),                                      // roof stripe
    P(rbox(0.2), M.gun(), [0.27, 0.1, 0], [0.03, 0.05, 0.22]),                                              // bumper / ram plate
  );
  if (cargo === 'crates') { g.add(P(rbox(0.15), M.olive(), [-0.14, 0.21, 0.05], [0.14, 0.1, 0.1]), P(rbox(0.15), M.hazard(), [-0.02, 0.21, -0.04], [0.1, 0.1, 0.1]), P(rbox(0.15), M.hull2(), [-0.2, 0.21, -0.06], [0.1, 0.08, 0.09])); }
  if (cargo === 'tank') g.add(P(cyl(12), M.hull(), [-0.1, 0.22, 0], [0.13, 0.3, 0.13], { r: [0, 0, H] }));
  wheels(g, 0.4, 0.24, 3);
  return g;
}

// ------------------------------------------------------------ imported supply truck (LCT-3000, see tools/convert-truck.mjs)
let truckGeo: { part: string; geo: THREE.BufferGeometry; center: number[] | null }[] | null = null;
function truckGeometries() {
  if (truckGeo) return truckGeo;
  const b64 = (s: string) => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
  const pos = new Int16Array(b64(TRUCK.positions).buffer), idx = new Uint16Array(b64(TRUCK.indices).buffer);
  truckGeo = TRUCK.parts.map(p => {
    const f = new Float32Array(p.vn * 3);
    for (let i = 0; i < p.vn * 3; i++) f[i] = pos[p.v0 * 3 + i] * TRUCK.scale;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(f, 3));
    g.setIndex(new THREE.BufferAttribute(idx.slice(p.i0, p.i0 + p.in), 1));
    g.computeVertexNormals();
    return { part: p.part, geo: g, center: p.center };
  });
  return truckGeo;
}
function supplyTruck(team: string) {
  const body = mat(new THREE.Color(PAL.oliveLight).lerp(new THREE.Color(team), 0.3).getStyle(), { metal: 0.35, rough: 0.55 });
  const MATS: Record<string, THREE.Material> = {
    body, under: M.gun(), glass: mat('#1c2a33', { metal: 0.7, rough: 0.12, emissive: '#2a4a5a', glow: 0.5 }),
    lamp: M.glassLit(), brake: M.red(), blink: mat(PAL.hazard, { emissive: PAL.hazard, glow: 2.6 }), wheel: M.rubber(),
  };
  const g = new THREE.Group();
  for (const p of truckGeometries()) {
    const m = new THREE.Mesh(p.geo, MATS[p.part]);
    m.castShadow = p.part !== 'glass'; m.receiveShadow = true;
    if (p.center) { const w = new THREE.Group(); w.position.set(p.center[0], p.center[1], p.center[2]); w.add(m); w.userData.wheel = true; g.add(w); }
    else { if (p.part === 'blink') blink(m, 1.1); g.add(m); }
  }
  // owner marking on the roof and a cargo beacon, so convoys read at a glance
  g.add(P(rbox(0.2), M.team(team), [-0.05, 0.238, 0], [0.32, 0.006, 0.13]), at(beacon(PAL.hazard, 0.014, 1.4), 0.15, 0.24, 0));
  return g;
}

// ------------------------------------------------------------ imported soldier with bullpup rifle (see tools/bake_soldier.py)
type CharAsset = typeof SOLDIER;
const CHARS: Record<string, CharAsset> = { soldier: SOLDIER, marine_e: CHAR_MARINE_E, sniper: CHAR_SNIPER, recon: CHAR_RECON, hazmat: CHAR_HAZMAT, robot: CHAR_ROBOT,
  marine_r1: CHAR_MARINE_R1, marine_r2: CHAR_MARINE_R2, heavy_lmg: CHAR_HEAVY_LMG, recon_c: CHAR_RECON_C, hazmat_f: CHAR_HAZMAT_F };
const charGeo = new Map<string, { tag: number; geo: THREE.BufferGeometry }[]>();
const charMats = new Map<string, THREE.Material[]>();
const b64 = (s: string) => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
// vertex colours were sampled from sRGB textures: convert to linear for lighting
const lin = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
function charGeometries(key: string) {
  const hit = charGeo.get(key); if (hit) return hit;
  const A = CHARS[key];
  const pos = new Int16Array(b64(A.positions).buffer), col = b64(A.colors), idx = new Uint16Array(b64(A.indices).buffer);
  const si = b64(A.skinIndex), sw = b64(A.skinWeight);
  const out = A.parts.map(p => {
    const f = new Float32Array(p.vn * 3), c = new Float32Array(p.vn * 3), ki = new Uint16Array(p.vn * 4), kw = new Float32Array(p.vn * 4);
    for (let i = 0; i < p.vn * 3; i++) { f[i] = pos[p.v0 * 3 + i] * A.scale; c[i] = lin(col[p.v0 * 3 + i]); }
    for (let i = 0; i < p.vn * 4; i++) { ki[i] = si[p.v0 * 4 + i]; kw[i] = sw[p.v0 * 4 + i] / 255; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(f, 3));
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(ki, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(kw, 4));
    g.setIndex(new THREE.BufferAttribute(idx.slice(p.i0, p.i0 + p.in), 1));
    g.computeVertexNormals();
    return { tag: p.tag, geo: g };
  });
  charGeo.set(key, out);
  return out;
}
/** One figure: skinned meshes on his own 15-bone skeleton, so the engine can swing his legs and arms. */
function trooper(team: string, x: number, z: number, yaw: number, phase: number, suit?: string, key = 'soldier') {
  const mk = key + team + (suit ?? '');
  let mats = charMats.get(mk);
  if (!mats) {
    const tint = suit ? new THREE.Color(suit).multiplyScalar(1.9) : new THREE.Color(1.35, 1.35, 1.35);
    const base = { vertexColors: true, flatShading: true, roughness: 0.8, metalness: 0.05, color: tint };
    mats = [new THREE.MeshStandardMaterial(base),
      new THREE.MeshStandardMaterial({ ...base, color: new THREE.Color('#ffffff').lerp(new THREE.Color(team), 0.55).multiplyScalar(1.35) }),   // owner colour
      new THREE.MeshStandardMaterial({ ...base, color: new THREE.Color(1.5, 1.5, 1.5), roughness: 0.5, metalness: 0.4 })];
    charMats.set(mk, mats);
  }
  const A = CHARS[key];
  const g = new THREE.Group();
  const bones = A.bones.map(b => { const bone = new THREE.Bone(); bone.name = b.name; return bone; });
  A.bones.forEach((b, i) => {
    const pp = b.parent >= 0 ? A.bones[b.parent].pos : [0, 0, 0];
    bones[i].position.set(b.pos[0] - pp[0], b.pos[1] - pp[1], b.pos[2] - pp[2]);
    if (b.parent >= 0) bones[b.parent].add(bones[i]);
  });
  g.add(bones[0]);
  g.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  for (const p of charGeometries(key)) {
    const m = new THREE.SkinnedMesh(p.geo, mats[p.tag]);
    // no self-shadowing: at this size the shadow map texels are bigger than the figure and would black it out
    m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false; m.userData.tag = p.tag;
    g.add(m); m.bind(skeleton);
  }
  g.position.set(x, 0, z); g.rotation.y = yaw;
  g.userData.trooper = { phase };
  g.userData.bones = Object.fromEntries(bones.map(b => [b.name, b]));
  return g;
}
/** A team of figures in formation; `key` may give each slot its own figure (mixed weapons). */
function fireTeam(team: string, slots: [number, number][], key: string | string[] = 'soldier', extra?: (g: THREE.Group) => void, suit?: string) {
  const g = G(...slots.map(([x, z], i) => trooper(team, x, z, (i % 2 ? 0.12 : -0.1) * (i ? 1 : 0.3), i * 1.37, suit, Array.isArray(key) ? key[i % key.length] : key)));
  extra?.(g);
  return g;
}
const WEDGE5: [number, number][] = [[0.2, 0], [0.04, 0.19], [0.04, -0.19], [-0.15, 0.09], [-0.15, -0.11]];

// ------------------------------------------------------------ imported static models (vehicles, props: tools/bake_static.py)
type StaticAsset = { scale: number; parts: { tag: number; v0: number; vn: number }[]; positions: string; colors: string };
const staticGeo = new Map<string, THREE.BufferGeometry[]>();
function staticGeometries(lib: Record<string, StaticAsset>, key: string) {
  const ck = key; const hit = staticGeo.get(ck); if (hit) return hit;
  const A = lib[key];
  const pos = new Int16Array(b64(A.positions).buffer), col = b64(A.colors);
  const out = A.parts.map(p => {
    const f = new Float32Array(p.vn * 3), c = new Float32Array(p.vn * 3);
    for (let i = 0; i < p.vn * 3; i++) { f[i] = pos[p.v0 * 3 + i] * A.scale; c[i] = lin(col[p.v0 * 3 + i]); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(f, 3));
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.computeVertexNormals();
    g.userData.tag = p.tag;
    return g;
  });
  staticGeo.set(ck, out);
  return out;
}
const staticMat = new Map<string, THREE.Material>();
function staticModel(lib: Record<string, StaticAsset>, key: string, bright = 1.35) {
  const mk = String(bright);
  let m = staticMat.get(mk);
  // double-sided as a safety net: decimation can leave the odd sliver facing inward
  if (!m) { m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.75, metalness: 0.2, side: THREE.DoubleSide, color: new THREE.Color(bright, bright, bright) }); staticMat.set(mk, m); }
  const g = new THREE.Group();
  for (const geo of staticGeometries(lib, key)) { const mesh = new THREE.Mesh(geo, m); mesh.castShadow = true; mesh.receiveShadow = true; g.add(mesh); }
  return g;
}
// ownership shows in the coloured ring under each unit, so imported vehicles keep their own paint
const vehicle = (key: string, _team: string) => staticModel(VEHICLES, key);
export const deadTree = (i: number) => staticGeometries(PROPS, `tree${i % 3}`);
/** Ruined buildings from the owner's packs: 0 = wooden shack (heavy, used sparingly), 1 = shattered concrete block. */
export const ruinGeometries = (i: number) => staticGeometries(PROPS, `ruin${i}`);
/** Settlement life: six civilians (forward +x) and the forklift. */
// both packs face +z: turn the mesh inside a holder so the holder's +x is the walking direction
const facingX = (m: THREE.Group) => { m.rotation.y = Math.PI / 2; const h = new THREE.Group(); h.add(m); return h; };
export const civilianModel = (i: number) => facingX(staticModel(PROPS, `civ${i % 6}`, 1.25));
export const forkliftModel = () => facingX(staticModel(PROPS, 'forklift', 1.3));

// ------------------------------------------------------------ Sketchfab models (CC BY, see docs/CREDITS.md)
const sf = (key: string, scale = 1, bright = 1.35) => { const g = staticModel(SKETCHFAB, key, bright); g.scale.setScalar(scale); return g; };
/**
 * The construction-worker model comes in a T-pose: swing each arm down around its shoulder once, when the
 * geometry is first built, so the crew stands naturally.
 */
function relaxedWorker() {
  const key = 'engineer_relaxed';
  if (!staticGeo.has(key)) {
    const src = staticGeometries(SKETCHFAB, 'engineer');
    const box = new THREE.Box3();
    for (const g of src) { g.computeBoundingBox(); box.union(g.boundingBox!); }
    const H = box.max.y - box.min.y, lateralX = box.max.x - box.min.x > box.max.z - box.min.z;
    const cx = (box.max.x + box.min.x) / 2, cz = (box.max.z + box.min.z) / 2;
    const ys = box.min.y + 0.8 * H, so = 0.1 * H, ang = 1.25;
    staticGeo.set(key, src.map(g => {
      const out = g.clone(), p = out.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const lat = lateralX ? p.getX(i) - cx : p.getZ(i) - cz, y = p.getY(i);
        if (Math.abs(lat) < so || y < box.min.y + 0.55 * H) continue;
        const sg = Math.sign(lat), dl = lat - sg * so, dy = y - ys;
        const a = -sg * ang, c = Math.cos(a), sn = Math.sin(a);
        const nl = sg * so + dl * c - dy * sn, ny = ys + dl * sn + dy * c;
        if (lateralX) p.setX(i, nl + cx); else p.setZ(i, nl + cz);
        p.setY(i, ny);
      }
      p.needsUpdate = true; out.computeVertexNormals(); out.userData.tag = g.userData.tag;
      return out;
    }));
  }
  const m = staticMat.get('1.35') ?? staticModel(SKETCHFAB, 'engineer').children.map(c => (c as THREE.Mesh).material)[0] as THREE.Material;
  const g = new THREE.Group();
  for (const geo of staticGeo.get(key)!) { const mesh = new THREE.Mesh(geo, m); mesh.castShadow = true; g.add(mesh); }
  return g;
}
// ------------------------------------------------------------ alien civilizations: one themed model set each
type AlienKind = 'inf' | 'u' | 'walker' | 'boat' | 'ship' | 'trader';
const X_KIND: Record<string, AlienKind> = { x_infantry: 'inf', x_aux: 'inf', x_walker: 'walker', x_boat: 'boat', x_cruiser: 'ship', x_trader: 'trader' };
const hasAlien = (fid: string, k: AlienKind) => !!ALIENS[`a_${fid}_${k === 'u' ? 'u' : k === 'ship' || k === 'trader' ? 'ship' : 'inf'}`];
/** The model key for a unit: alien civilizations' units (and the auxiliaries they lend us) use their own people's look. */
export function unitModelKey(u: { type: string; owner: string; refit?: string; origin?: string }) {
  const d = UNIT_MAP[u.type];
  const kind = X_KIND[u.type];
  const fid = u.origin ?? (FACTION_MAP[u.owner] ? u.owner : null);
  if (kind && fid && hasAlien(fid, kind)) return `alien:${fid}:${kind}`;
  return d.model + (u.refit === 'energy' ? '_e' : '');
}
// per civilization: how big its people stand, whether they hover, and how many make up a squad
const ALIEN_LOOK: Record<string, { s?: number; fly?: number; squad?: number; us?: number; un?: number; ufly?: number }> = {
  vharr: { un: 3, us: 0.75 }, ossuan: { squad: 2, un: 2, us: 0.85 }, talkesh: {}, drenn: { un: 6, us: 0.32 },
  aelith: { ufly: 0.06, un: 3, us: 0.85 }, korrgan: { squad: 2 }, synthari: { un: 3, us: 0.6, ufly: 0.3 },
  myrrhani: { un: 2, us: 1.05 }, ghultar: { squad: 2, un: 2, us: 0.95 }, pelagi: { un: 1, us: 1.2 }, quorr: { s: 1.15, un: 2, us: 0.95 },
  veyru: { un: 1, us: 1.1 }, lumen: { fly: 0.14, s: 0.8, un: 4, us: 0.55, ufly: 0.26 }, hruun: { squad: 2, s: 0.8, un: 1, us: 1.35 },
  sere: { fly: 0.16, s: 0.9, un: 1, us: 1.7, ufly: 0.05 },
};
/** How each civilization's warriors (inf) and unique unit (u) move: engine.ts unitMotion animates each figure by its gait. */
export type Gait = 'walk' | 'skitter' | 'slither' | 'stomp' | 'sway' | 'hover';
const GAIT: Record<string, { inf: Gait; u: Gait }> = {
  vharr: { inf: 'walk', u: 'walk' }, ossuan: { inf: 'stomp', u: 'walk' }, talkesh: { inf: 'walk', u: 'hover' }, drenn: { inf: 'skitter', u: 'skitter' },
  aelith: { inf: 'hover', u: 'hover' }, korrgan: { inf: 'stomp', u: 'hover' }, synthari: { inf: 'walk', u: 'hover' }, myrrhani: { inf: 'sway', u: 'stomp' },
  ghultar: { inf: 'stomp', u: 'walk' }, pelagi: { inf: 'slither', u: 'slither' }, quorr: { inf: 'stomp', u: 'hover' }, veyru: { inf: 'slither', u: 'stomp' },
  lumen: { inf: 'hover', u: 'hover' }, hruun: { inf: 'stomp', u: 'stomp' }, sere: { inf: 'hover', u: 'hover' },
};
const SQUAD: [number, number][] = [[0.12, 0], [-0.08, 0.14], [-0.08, -0.14], [0.02, 0.24], [0.02, -0.24], [-0.18, 0]];
const am = (key: string, scale: number) => { const g = staticModel(ALIENS, key, 1.3); g.scale.setScalar(scale); return g; };
function alienGroup(key: string, n: number, scale: number, fly = 0, gait: Gait = 'walk') {
  const tag = (m: THREE.Object3D, i: number) => { m.userData.alien = { gait, phase: i * 1.37, ry: m.rotation.y, y: m.position.y }; return m; };
  if (n <= 1) { const m = am(key, scale); m.position.y = fly; return G(tag(fly ? bob(m, 0.02, 1.3) : m, 0)); }
  return G(...SQUAD.slice(0, n).map(([x, z], i) => { const m = am(key, scale); at(m, x * (n > 3 ? 1.1 : 1), fly + (fly ? (i % 2) * 0.06 : 0), z, (i * 0.37) % 0.5 - 0.25); return tag(fly ? bob(m, 0.02, 1.2 + i * 0.3) : m, i); }));
}
/** An alien civilization's unit: its own infantry and unique models, plus walkers, boats and traders kitbashed from them. */
function alienModel(fid: string, kind: AlienKind, c: string): THREE.Group {
  const L = ALIEN_LOOK[fid] ?? {}, s = (L.s ?? 1) * 0.9, inf = `a_${fid}_inf`, ship = `a_${fid}_ship`;
  switch (kind) {
    case 'inf': return alienGroup(inf, L.squad ?? 3, s, L.fly ?? 0, GAIT[fid]?.inf);
    case 'u': {
      const sp = UNIT_MAP['u_' + fid]?.cat === 'space';
      return sp ? G(am(`a_${fid}_u`, 1.25)) : alienGroup(`a_${fid}_u`, L.un ?? 1, L.us ?? 1, L.ufly ?? 0, GAIT[fid]?.u);
    }
    case 'walker': {   // the generic war machine, crewed by one of their people
      const g = unitModel('walker', c), pilot = am(inf, s * 0.7);
      pilot.position.set(-0.02, 0.42 + (L.fly ?? 0) * 0.5, 0); g.add(pilot);
      return g;
    }
    case 'boat': {     // a native hull with one of their people at the prow
      const g = unitModel('xboat', c), rider = am(inf, s * 0.6);
      rider.position.set(0.12, 0.08, 0); g.add(rider);
      return g;
    }
    case 'ship': return G(am(ship, 1.3));
    case 'trader': {   // their hull, smaller, hauling cargo pods
      const g = G(am(ship, 0.85));
      for (const [x, z] of [[-0.12, 0.17], [0.08, 0.17], [-0.12, -0.17], [0.08, -0.17]]) g.add(P(cyl(10), M.hazard(), [x, 0, z], [0.09, 0.14, 0.09], { r: [H, 0, 0] }));
      g.add(P(rbox(0.2), M.gun(), [-0.02, 0, 0], [0.32, 0.03, 0.36]), at(engineGlow(0.06, 0.04), -0.32, 0, 0));
      return g;
    }
  }
}

function sfUnit(key: string, c: string): THREE.Group | null {
  if (key.startsWith('alien:')) { const [, fid, kind] = key.split(':'); return hasAlien(fid, kind as AlienKind) ? alienModel(fid, kind as AlienKind, c) : null; }
  switch (key) {
    case 'engineer': return G(...[[0.07, 0.07, 0.3], [-0.08, -0.06, -0.5]].map(([x, z, yaw], i) => { const w = relaxedWorker(); w.position.set(x, 0, z); w.rotation.y = yaw; w.userData.trooper = undefined; return bob(w, 0.004, 3 + i); }));
    case 'heli': { const h = sf('heli'); h.position.y = 0.28; return G(bob(h, 0.025, 1.4)); }
    case 'boat': return bob(G(sf('boat')), 0.012, 1.1);
    case 'barge': return bob(G(sf('barge')), 0.01, 0.9);
    case 'stalker': return G(sf('stalker'));
    case 'beast': return G(sf('xbeast', 1, 2.2));   // the source texture is very dark
    case 'xinfantry': return G(...[[0.09, 0.08], [-0.09, -0.08]].map(([x, z]) => { const a = sf('xinf'); a.position.set(x, 0, z); return a; }));
    case 'probe': return G(sf('ship3', 0.7));
    case 'lifter': return G(sf('freighter2', 0.8));
    case 'lander': return G(sf('lander'));
    case 'corvette': return G(sf('fighter2'));
    case 'gunship': return G(sf('fighter'));
    case 'freighter': return G(sf('freighter'));
    case 'missilecruiser': { const g = G(sf('fighter', 1.25)); g.children[0].traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.material = (m.material as THREE.MeshStandardMaterial).clone(); }); return g; }
    case 'carrier': { const hull = sf('freighter', 1.6, 1.0); const wing = (x: number, z: number) => at3(sf('fighter2', 0.35), x, 0.15, z, 0); return G(hull, bob(wing(0.5, 0.35), 0.04, 1.6), bob(wing(0.6, -0.3), 0.04, 1.9), bob(wing(0.35, 0.05), 0.04, 1.3)); }
    case 'foldfreighter': return G(sf('freighter', 1.15));
  }
  void c;
  return null;
}

// ------------------------------------------------------------ units
/** Units built from the owner's imported models. */
function importedUnit(key: string, c: string): THREE.Group | null {
  switch (key) {
    case 'recon': return fireTeam(c, [[0.08, 0.08], [-0.08, -0.08]], ['recon', 'recon_c']);
    case 'hazmat': return fireTeam(c, [[0.16, 0], [0.02, 0.17], [0.02, -0.17], [-0.14, 0]], ['hazmat_f', 'hazmat', 'hazmat', 'hazmat_f']);
    case 'robots': return fireTeam(c, [[0.14, 0.06], [-0.08, 0.15], [-0.06, -0.14]], 'robot');
    case 'heavyteam': {
      // one gunner kneeling on the tripod machine gun, two support troops (ammo bearer and rifleman) beside him
      const g = fireTeam(c, [[-0.1, 0.17], [-0.14, -0.16]], ['heavy_lmg', 'marine_r1']);
      const mg = staticModel(VEHICLES, 'mgturret'); mg.scale.setScalar(0.44); mg.rotation.y = Math.PI / 2; mg.position.set(0.15, 0, 0); g.add(mg);   // model's barrel runs along +z: turn it to the squad's front (+x)
      const gunner = trooper(c, -0.06, 0, 0, 0.7, undefined, 'soldier');
      for (const m of [...gunner.children]) if (m.userData.tag === 2) gunner.remove(m);   // both hands on the gun, rifle slung out of sight
      gunner.userData.trooper.pose = 'kneel';
      g.add(gunner);
      return g;
    }
    // corpsmen in white with red crosses on their packs
    case 'medic': return fireTeam(c, [[0.08, 0.1], [-0.08, -0.1], [0.12, -0.14]], ['recon_c', 'soldier', 'soldier'], g => {
      for (const [x, z] of [[0.08, 0.1], [-0.08, -0.1], [0.12, -0.14]]) { const cr = G(P(rbox(0.01), mat('#e04040', { emissive: '#601010' }), [0, 0, 0], [0.012, 0.05, 0.016]), P(rbox(0.01), mat('#e04040', { emissive: '#601010' }), [0, 0, 0], [0.012, 0.016, 0.05])); cr.position.set(x - 0.04, 0.27, z); g.add(cr); }
    }, '#d8dce0');
    // two crew kneeling by a mortar tube on a baseplate
    case 'mortar': {
      const g = fireTeam(c, [[-0.12, 0.12]], ['marine_r1']);
      const tube = G(P(cyl(10), mat('#3a4038', { metal: 0.5, rough: 0.5 }), [0, 0.09, 0], [0.035, 0.2, 0.035]), P(cyl(8), mat('#2a2e28', { rough: 0.7 }), [0, 0.006, 0], [0.12, 0.012, 0.12]));
      tube.children[0].rotation.z = -0.6; tube.position.set(0.1, 0, 0); g.add(tube);
      for (const [x, z] of [[-0.02, 0.06], [-0.02, -0.08]]) { const k = trooper(c, x, z, 0, x * 7, undefined, 'soldier'); for (const m of [...k.children]) if (m.userData.tag === 2) k.remove(m); k.userData.trooper.pose = 'kneel'; g.add(k); }
      return g;
    }
    case 'technical': return staticModel(VEHICLES, 'technical');   // raiders carry no owner marking
    case 'rover': case 'guntruck': case 'settler': case 'tank': case 'hover': case 'howitzer': return vehicle(key, c);
    case 'apc': { const m = vehicle('apc', c); m.rotation.y = Math.PI; return G(m); }   // the BTR was baked nose-back
    case 'mech': { const g = vehicle('mech', c); g.userData.trooper = { phase: 0 }; return g; }
    // satellites (Sketchfab models, docs/CREDITS.md), each type with its own look
    case 'defplatform': return G(at3(worldModel('missile', '#b8c0c8', 1.3), 0, -0.15, 0, 0, 0.8), at3(worldModel('sat1', '#9098a8', 1.2), 0, 0.12, 0, 0, 1.3));
    case 'sat_solar': return G(worldModel('sat1', '#a8c8ff', 1.5));
    case 'sat_comms': return G(worldModel('sat2', '#ffffff', 1.4));
    case 'sat_weather': return G(worldModel('sat2', '#c8f0c0', 1.4));
    case 'sat_spy': return G(worldModel('sat3', '#9098a0', 1.2));
    case 'sat_nav': return G(worldModel('sat3', '#ffe8a0', 1.4));
    case 'uav': { const d = worldModel('uav', '#9aa4ac', 1.5); d.position.y = 0.45; return G(bob(d, 0.03, 1.1)); }
    case 'tiltrotor': { const d = worldModel('tiltrotor'); d.position.y = 0.35; return G(bob(d, 0.025, 1.3)); }
    case 'quadbots': {
      // a flight of three drones hovering at different heights
      const g = G();
      [[0.14, 0.32, 0], [-0.08, 0.4, 0.15], [-0.08, 0.36, -0.15]].forEach(([x, y, z], i) => {
        const d = staticModel(VEHICLES, 'drone', 1.5); d.position.set(x, y, z);
        d.add(at(beacon(c, 0.012, 1.6, i * 0.3), 0, 0.03, 0));
        g.add(bob(d, 0.03, 1.3 + i * 0.3));
      });
      return g;
    }
  }
  return null;
}

export function unitModel(key: string, color: string): THREE.Group {
  const c = color;
  const imported = importedUnit(key, c) ?? sfUnit(key, c);
  if (imported) return imported;
  switch (key) {
    // ---------- infantry
    case 'infantry': return fireTeam(c, WEDGE5, ['soldier', 'marine_r1', 'marine_r2', 'marine_r1', 'soldier']);   // mixed rifles from the gun pack
    case 'infantry_e': return fireTeam(c, WEDGE5, 'marine_e');
    case 'sniper': return fireTeam(c, [[0.1, 0.1], [-0.06, -0.12]], 'sniper');
    case 'exo': {
      const trooper = (x: number, z: number) => {
        const s = soldier(c, x, z, { bulk: 1.45 });
        s.add(P(rbox(0.35), M.gun(), [0, 0.42, 0.09], [0.1, 0.06, 0.08]), P(rbox(0.35), M.gun(), [0, 0.42, -0.09], [0.1, 0.06, 0.08]));     // shoulder pads
        s.add(P(cyl(8), M.gun(), [0.15, 0.36, 0.09], [0.04, 0.22, 0.04], { r: [0, 0, H] }));                                                   // arm cannon
        return s;
      };
      return G(trooper(0.1, 0.06), trooper(-0.12, -0.08));
    }
    case 'xinfantry': return G(...[[0.12, 0], [-0.08, 0.13], [-0.08, -0.13]].map(([x, z]) => {
      const g = G(P(cone(6), mat(c, { rough: 0.5 }), [0, 0.22, 0], [0.13, 0.42, 0.13]),
        P(capsule(), mat(c, { rough: 0.5 }), [0, 0.06, 0.03], [0.05, 0.14, 0.05]), P(capsule(), mat(c, { rough: 0.5 }), [0, 0.06, -0.03], [0.05, 0.14, 0.05]),
        pulse(P(sph(10, 8), M.teamGlow(c, 2.8), [0, 0.47, 0], [0.12, 0.09, 0.12]), 1.4),
        P(rbox(0.2), M.dark(), [0.06, 0.3, 0.06], [0.03, 0.03, 0.22], { r: [0, 0.3, 0.4] }));
      return at(g, x, 0, z, x);
    }));

    case 'engineer': {
      const worker = (x: number, z: number, tool: 'drill' | 'case') => {
        const w = soldier(PAL.hazard, x, z, { rifle: false, pack: tool === 'drill' });
        w.add(P(sph(), M.hazard(), [0, 0.39, 0], [0.12, 0.07, 0.12]));                                                   // hard hat
        if (tool === 'drill') w.add(P(cyl(6), M.gun(), [0.09, 0.2, 0.05], [0.035, 0.18, 0.035], { r: [0, 0, -1.1] }), P(cone(6), M.steel(), [0.17, 0.16, 0.05], [0.03, 0.06, 0.03], { r: [0, 0, -Math.PI / 2] }));
        else w.add(P(rbox(0.2), M.team(c), [0.02, 0.1, 0.09], [0.12, 0.08, 0.05]));
        return w;
      };
      const g = G(worker(0.1, 0.05, 'drill'), worker(-0.1, -0.08, 'case'));
      g.add(at(G(P(rbox(0.15), M.hazard(), [0, 0.04, 0], [0.12, 0.06, 0.08]), P(rbox(0.15), M.dark(), [0, 0.08, 0], [0.1, 0.02, 0.06])), -0.02, 0, 0.16));   // toolbox
      return g;
    }

    // ---------- land vehicles
    case 'hauler': return supplyTruck(c);
    case 'heli': {
      const body = mat('#4b5446', { metal: 0.3, rough: 0.6 });
      const g = G(P(capsule(), body, [0, 0.3, 0], [0.12, 0.38, 0.12], { r: [0, 0, H] }), P(taper(0.6, 0.5), body, [0.13, 0.3, 0], [0.1, 0.08, 0.09]),
        P(rbox(0.3), mat('#1c2a33', { metal: 0.7, rough: 0.12, emissive: '#2a4a5a', glow: 0.4 }), [0.15, 0.34, 0], [0.07, 0.04, 0.07]),
        P(cyl(6, 0.5), body, [-0.27, 0.32, 0], [0.04, 0.26, 0.04], { r: [0, 0, H] }), P(taper(0.3, 1), body, [-0.39, 0.36, 0], [0.06, 0.08, 0.012]),
        P(rbox(0.2), M.team(c), [0, 0.37, 0], [0.12, 0.01, 0.06]),
        ...[-1, 1].map(sd => G(P(rbox(0.2), M.gun(), [0, 0.27, sd * 0.1], [0.12, 0.01, 0.06]), P(cyl(8), M.gun(), [0.02, 0.25, sd * 0.14], [0.03, 0.12, 0.03], { r: [0, 0, H] }))),
        ...[-1, 1].map(sd => P(rbox(0.2), M.steel(), [0, 0.16, sd * 0.06], [0.24, 0.012, 0.012])),
        P(cyl(8), M.gun(), [0, 0.41, 0], [0.03, 0.05, 0.03]),
        spin(at(G(...[0, 1, 2, 3].map(i => P(rbox(0.1), M.dark(), [0, 0, 0], [0.62, 0.008, 0.035], { r: [0, i * H / 2 * 2 / 2 + i * 0.785, 0] }))), 0, 0.44, 0), 22),
        spin(at(G(P(rbox(0.1), M.dark(), [0, 0, 0], [0.012, 0.14, 0.02]), P(rbox(0.1), M.dark(), [0, 0, 0], [0.012, 0.02, 0.14])), -0.4, 0.37, 0.02), 30, 'z'),
        at(beacon(PAL.red, 0.015, 1.2), -0.4, 0.41, 0));
      return bob(G(g), 0.02, 1.2);
    }
    case 'boat': return bob(G(
      P(taper(0.9, 0.12), M.hull(), [0.02, 0.06, 0], [0.58, 0.09, 0.2]), P(rbox(0.2), M.team(c), [0, 0.035, 0], [0.5, 0.025, 0.205]),
      P(taper(0.7, 0.8), M.hull2(), [-0.07, 0.14, 0], [0.18, 0.09, 0.13]), P(rbox(0.3), M.glassLit(), [0.02, 0.155, 0], [0.012, 0.035, 0.1]),
      at(G(P(cyl(8), M.gun(), [0, 0, 0], [0.07, 0.04, 0.07]), P(rbox(0.2), M.gun(), [0.08, 0.02, 0], [0.14, 0.02, 0.02])), 0.14, 0.13, 0),
      at(antenna(0.16), -0.1, 0.18, 0)), 0.012, 1.1);
    case 'barge': return bob(G(
      P(taper(0.95, 0.5), M.gun(), [0, 0.05, 0], [0.66, 0.07, 0.26]), P(rbox(0.2), M.hazard(), [0.33, 0.05, 0], [0.02, 0.06, 0.24]),
      ...[-0.18, 0, 0.16].map((x, i) => P(rbox(0.12), M.team(i === 1 ? c : [PAL.rust, PAL.olive, PAL.ceramicDark][i]), [x, 0.14, 0], [0.15, 0.1, 0.2])),
      P(rbox(0.25), M.hull(), [-0.29, 0.15, 0], [0.07, 0.13, 0.14]), P(rbox(0.3), M.glassLit(), [-0.255, 0.18, 0], [0.01, 0.03, 0.1])), 0.01, 0.8);
    case 'leviathan': return bob(G(
      ...[0, 1, 2, 3, 4].map(i => P(sph(10, 8), mat(i % 2 ? '#7a2a24' : c, { rough: 0.5 }), [0.3 - i * 0.15, 0.04 + Math.sin(i) * 0.03, 0], [0.24 - i * 0.03, 0.14 - i * 0.015, 0.18 - i * 0.02])),
      P(cone(6), mat('#5a1a18'), [-0.1, 0.16, 0], [0.06, 0.18, 0.04], { r: [0, 0, 0.5] }), P(cone(6), mat('#5a1a18'), [0.05, 0.17, 0], [0.06, 0.2, 0.04], { r: [0, 0, 0.4] }),
      P(cone(8), mat(c), [0.44, 0.06, 0], [0.12, 0.18, 0.13], { r: [0, 0, -H] }),
      pulse(P(sph(8, 6), mat('#ffd040', { emissive: '#ffb020', glow: 3 }), [0.42, 0.1, 0.06], 0.03)), pulse(P(sph(8, 6), mat('#ffd040', { emissive: '#ffb020', glow: 3 }), [0.42, 0.1, -0.06], 0.03))), 0.03, 0.7);
    case 'xboat': return bob(G(P(sph(12, 8), mat(c, { rough: 0.45 }), [0, 0.05, 0], [0.5, 0.09, 0.18]), P(cone(8), mat(c), [0, 0.2, 0], [0.06, 0.3, 0.06]),
      pulse(P(sph(8, 6), M.teamGlow(c), [0, 0.36, 0], 0.06)), P(rbox(0.2), mat(c), [-0.05, 0.16, 0], [0.04, 0.1, 0.3], { r: [0.2, 0, 0] })), 0.015, 1);

    // ---------- wildlife & derelicts
    case 'beast': {
      const hide = mat(c, { rough: 0.85, metal: 0 }), belly = mat(PAL.bone, { rough: 0.9, metal: 0 });
      const g = G(P(sph(10, 8), hide, [0, 0.2, 0], [0.4, 0.22, 0.22]), P(sph(8, 6), belly, [0.03, 0.15, 0], [0.28, 0.12, 0.16]),
        P(sph(10, 8), hide, [0.24, 0.27, 0], [0.16, 0.13, 0.13], { r: [0, 0, -0.15] }), P(rbox(0.2), belly, [0.33, 0.22, 0], [0.1, 0.05, 0.07]),
        ...[[0.12, 0.09], [0.12, -0.09], [-0.12, 0.09], [-0.12, -0.09]].map(([x, z]) => P(capsule(), hide, [x, 0.08, z], [0.06, 0.17, 0.06], { r: [z * 0.6, 0, x * 0.4] })),
        P(cone(5), belly, [0.27, 0.36, 0.05], [0.025, 0.1, 0.025], { r: [0.3, 0, -0.4] }), P(cone(5), belly, [0.27, 0.36, -0.05], [0.025, 0.1, 0.025], { r: [-0.3, 0, -0.4] }),
        P(cone(6), hide, [-0.27, 0.24, 0], [0.06, 0.22, 0.06], { r: [0, 0, 1.1] }),
        ...[0, 1, 2].map(i => P(cone(4), mat(PAL.bone), [-0.08 + i * 0.09, 0.33, 0], [0.03, 0.08, 0.03])),
        P(sph(6, 4), mat('#ffb030', { emissive: '#ff8a10', glow: 2.5 }), [0.32, 0.29, 0.05], 0.02), P(sph(6, 4), mat('#ffb030', { emissive: '#ff8a10', glow: 2.5 }), [0.32, 0.29, -0.05], 0.02));
      return bob(G(g), 0.01, 1.2);
    }
    case 'drone': return bob(G(
      P(ico(), M.dark(), [0, 0.38, 0], [0.24, 0.22, 0.24]), P(oct(), M.gun(), [0, 0.38, 0], [0.3, 0.12, 0.3]),
      pulse(P(sph(10, 8), mat('#3ef0c0', { emissive: '#3ef0c0', glow: 3.5 }), [0.11, 0.39, 0], 0.07), 2),
      spin(at(P(torus(0.06), mat('#3ef0c0', { emissive: '#1a8a70', glow: 2 }), [0, 0, 0], [0.42, 0.42, 0.42], { r: [H, 0, 0] }), 0, 0.26, 0), 1.6, 'z'),
      ...[0, 1, 2].map(i => P(cone(4), M.gun(), [Math.cos(i * 2.1) * 0.12, 0.25, Math.sin(i * 2.1) * 0.12], [0.03, 0.12, 0.03], { r: [Math.sin(i * 2.1) * 0.5, 0, -Math.cos(i * 2.1) * 0.5] }))), 0.04, 1.1);
    case 'walker': {
      const g = G(P(taper(0.7, 0.8), mat(c, { metal: 0.6, rough: 0.4 }), [0, 0.34, 0], [0.3, 0.13, 0.22]),
        pulse(P(sph(10, 8), M.teamGlow(c, 3), [0.15, 0.36, 0], [0.06, 0.06, 0.1]), 1.5),
        P(cyl(8), M.gun(), [0.22, 0.3, 0.1], [0.03, 0.2, 0.03], { r: [0, 0, H] }), P(cyl(8), M.gun(), [0.22, 0.3, -0.1], [0.03, 0.2, 0.03], { r: [0, 0, H] }));
      for (const [x, z] of [[0.1, 0.1], [0.1, -0.1], [-0.1, 0.1], [-0.1, -0.1]]) {
        g.add(P(capsule(), M.dark(), [x * 1.5, 0.33, z * 1.6], [0.06, 0.22, 0.06], { r: [z * 9, 0, -x * 9] }));          // thigh, splayed out
        g.add(P(sph(8, 6), M.gun(), [x * 2.1, 0.36, z * 2.2], 0.06));                                                    // knee
        g.add(P(capsule(), M.gun(), [x * 2.2, 0.17, z * 2.3], [0.05, 0.36, 0.05]));                                      // shin
        g.add(P(cyl(6), M.dark(), [x * 2.2, 0.01, z * 2.3], [0.08, 0.02, 0.08]));                                        // foot
      }
      return g;
    }

    // ---------- sub-light spacecraft (scaled up by the space views)
    case 'probe': return spin(G(
      P(ico(), M.hull(), [0, 0, 0], 0.16), P(rbox(0.1), mat('#1d3a6e', { metal: 0.8, rough: 0.25 }), [0.2, 0, 0], [0.24, 0.008, 0.1]), P(rbox(0.1), mat('#1d3a6e', { metal: 0.8, rough: 0.25 }), [-0.2, 0, 0], [0.24, 0.008, 0.1]),
      P(dome(), M.steel(), [0, 0.08, 0], [0.14, 0.05, 0.14], { r: [Math.PI, 0, 0] }), at(beacon(PAL.teal, 0.025, 2.5), 0, -0.1, 0)), 0.5);
    case 'lifter': return G(
      P(capsule(), M.hull(), [0, 0, 0], [0.3, 0.7, 0.3], { r: [0, 0, H] }), P(cone(10), M.team(c), [0.32, 0, 0], [0.15, 0.14, 0.15], { r: [0, 0, -H] }),
      P(taper(0.3, 1), M.hull2(), [-0.08, -0.04, 0], [0.22, 0.03, 0.5]), P(rbox(0.3), M.team(c), [-0.12, -0.03, 0.2], [0.1, 0.035, 0.06]), P(rbox(0.3), M.team(c), [-0.12, -0.03, -0.2], [0.1, 0.035, 0.06]),
      P(taper(0.4, 1), M.hull2(), [-0.16, 0.08, 0], [0.1, 0.14, 0.02]), P(rbox(0.3), M.glassLit(), [0.2, 0.05, 0], [0.06, 0.03, 0.1]),
      at(engineGlow(0.08, 0.05), -0.26, 0, 0.05), at(engineGlow(0.08, 0.05), -0.26, 0, -0.05));
    case 'lander': return G(
      P(dome(), M.hull(), [0, 0, 0], [0.4, 0.28, 0.4]), P(cyl(16), M.team(c), [0, -0.02, 0], [0.42, 0.06, 0.42]), P(cyl(16), M.gun(), [0, -0.08, 0], [0.3, 0.06, 0.3]),
      ...[0, 1, 2, 3].map(i => P(capsule(), M.steel(), [Math.cos(i * H) * 0.2, -0.15, Math.sin(i * H) * 0.2], [0.03, 0.18, 0.03], { r: [Math.sin(i * H) * 0.4, 0, -Math.cos(i * H) * 0.4] })),
      ...[0, 1, 2, 3].map(i => P(cyl(6), M.gun(), [Math.cos(i * H) * 0.26, -0.24, Math.sin(i * H) * 0.26], [0.06, 0.015, 0.06])),
      ...[0, 1, 2].map(i => P(rbox(0.3), M.glassLit(), [Math.cos(i * 2.1) * 0.16, 0.08, Math.sin(i * 2.1) * 0.16], [0.04, 0.025, 0.04])),
      pulse(P(cyl(10), M.engine(), [0, -0.12, 0], [0.12, 0.02, 0.12]), 2));
    case 'corvette': return G(
      P(taper(0.55, 0.45), M.hull(), [0, 0, 0], [0.56, 0.1, 0.18]), P(rbox(0.2), M.team(c), [0.02, 0.055, 0], [0.34, 0.012, 0.06]),
      P(taper(0.5, 0.6), M.hull2(), [-0.08, 0.07, 0], [0.18, 0.06, 0.1]), P(rbox(0.3), M.glassLit(), [0.0, 0.085, 0], [0.04, 0.02, 0.06]),
      P(cyl(8), M.gun(), [0.15, -0.02, 0], [0.025, 0.42, 0.025], { r: [0, 0, H] }), P(cyl(8), M.steel(), [0.3, -0.02, 0], [0.04, 0.03, 0.04], { r: [0, 0, H] }),
      at(engineGlow(0.08, 0.04), -0.3, 0, 0.05), at(engineGlow(0.08, 0.04), -0.3, 0, -0.05),
      P(taper(0.3, 1), M.hull2(), [-0.16, 0, 0], [0.12, 0.02, 0.32]));
    case 'freighter': {
      const g = G(P(rbox(0.3), M.gun(), [0, 0, 0], [0.72, 0.05, 0.05]), P(taper(0.6, 0.6), M.hull(), [0.35, 0, 0], [0.14, 0.12, 0.13]), P(rbox(0.3), M.glassLit(), [0.41, 0.02, 0], [0.01, 0.025, 0.08]),
        P(rbox(0.2), M.hull2(), [-0.33, 0, 0], [0.1, 0.14, 0.16]), at(engineGlow(0.07, 0.04), -0.4, 0.03, 0.04), at(engineGlow(0.07, 0.04), -0.4, -0.03, -0.04));
      [-0.22, -0.08, 0.06, 0.2].forEach((x, i) => { g.add(P(rbox(0.12), M.team(i % 2 ? c : [PAL.rust, PAL.olive, PAL.hazard, PAL.ceramicDark][i]), [x, 0.07, 0], [0.12, 0.09, 0.13]), P(rbox(0.12), M.team([PAL.olive, PAL.ceramicDark, PAL.rust, PAL.hazard][i]), [x, -0.07, 0], [0.12, 0.09, 0.13])); });
      return g;
    }
    case 'gunship': return G(
      P(taper(0.5, 0.35), M.gun(), [0, 0, 0], [0.62, 0.12, 0.24]), P(rbox(0.2), M.team(c), [0, 0.065, 0], [0.4, 0.015, 0.08]),
      P(taper(0.5, 0.6), M.hull(), [-0.1, 0.09, 0], [0.22, 0.07, 0.12]), P(rbox(0.3), M.glassLit(), [-0.02, 0.11, 0], [0.05, 0.02, 0.07]),
      ...[-1, 1].map(s => at(G(P(cyl(8), M.steel(), [0, 0, 0], [0.06, 0.04, 0.06]), P(cyl(6), M.gun(), [0.1, 0.015, 0], [0.018, 0.2, 0.018], { r: [0, 0, H] })), 0.06, 0.07, s * 0.08)),
      ...[-1, 1].map(s => P(taper(0.3, 1), M.hull2(), [-0.18, 0, s * 0.16], [0.16, 0.025, 0.14], { r: [0, s * 0.3, 0] })),
      at(engineGlow(0.1, 0.055), -0.34, 0, 0.06), at(engineGlow(0.1, 0.055), -0.34, 0, -0.06));

    // ---------- FTL spacecraft
    case 'foldscout': return G(
      P(taper(0.4, 0.3), M.hull(), [0.04, 0, 0], [0.5, 0.08, 0.12]), P(rbox(0.2), M.team(c), [0.02, 0.045, 0], [0.3, 0.01, 0.04]),
      spin(at(P(torus(0.07, 28), M.fold(), [0, 0, 0], [0.32, 0.32, 0.32], { r: [0, H, 0] }), -0.14, 0, 0), 1.2, 'x'),
      at(engineGlow(0.06, 0.035), -0.24, 0, 0), at(dish(0.06), 0.05, 0.04, 0));
    case 'foldfreighter': {
      const g = G(P(rbox(0.3), M.gun(), [0, 0, 0], [0.84, 0.05, 0.05]), P(taper(0.6, 0.6), M.hull(), [0.42, 0, 0], [0.15, 0.13, 0.14]), P(rbox(0.3), M.glassLit(), [0.49, 0.02, 0], [0.01, 0.03, 0.09]),
        spin(at(P(torus(0.06, 30), M.fold(), [0, 0, 0], [0.34, 0.34, 0.34], { r: [0, H, 0] }), -0.36, 0, 0), 0.9, 'x'), at(engineGlow(0.06, 0.045), -0.44, 0, 0));
      [-0.24, -0.08, 0.08, 0.24].forEach((x, i) => g.add(P(rbox(0.12), M.team(i % 2 ? c : PAL.hazard), [x, 0, 0], [0.14, 0.16, 0.16])));
      return g;
    }
    case 'colonyship': return G(
      P(capsule(), M.hull(), [0, 0, 0], [0.34, 0.9, 0.34], { r: [0, 0, H] }), spin(P(torus(0.1, 30), M.team(c), [0.02, 0, 0], [0.5, 0.5, 0.5], { r: [0, H, 0] }), 0.4, 'x'),
      ...[0, 1, 2, 3, 4, 5].map(i => P(rbox(0.3), M.glassLit(), [0.02 + Math.cos(i * 1.05) * 0, Math.cos(i * 1.05) * 0.25, Math.sin(i * 1.05) * 0.25], [0.05, 0.03, 0.03])),
      P(dome(), M.glass(), [0.42, 0, 0], [0.26, 0.18, 0.26], { r: [0, 0, -H] }),
      spin(at(P(torus(0.07, 30), M.fold(), [0, 0, 0], [0.38, 0.38, 0.38], { r: [0, H, 0] }), -0.42, 0, 0), 1, 'x'), at(engineGlow(0.08, 0.06), -0.5, 0, 0));
    case 'frigate': return G(
      P(taper(0.5, 0.3), M.hull(), [0.05, 0, 0], [0.86, 0.13, 0.26]), P(taper(0.5, 0.5), M.gun(), [-0.08, 0.09, 0], [0.34, 0.08, 0.14]),
      P(rbox(0.2), M.team(c), [0.08, 0.07, 0], [0.5, 0.015, 0.06]), P(rbox(0.3), M.glassLit(), [0.02, 0.135, 0], [0.06, 0.02, 0.08]),
      ...[-1, 1].map(s => at(G(P(cyl(8), M.steel(), [0, 0, 0], [0.07, 0.04, 0.07]), P(cyl(6), M.gun(), [0.13, 0.015, 0], [0.02, 0.26, 0.02], { r: [0, 0, H] })), 0.14, 0.08, s * 0.08)),
      ...[-1, 1].map(s => P(taper(0.3, 1), M.hull2(), [-0.2, 0, s * 0.17], [0.2, 0.03, 0.16], { r: [0, s * 0.25, 0] })),
      spin(at(P(torus(0.07, 30), M.fold(), [0, 0, 0], [0.36, 0.36, 0.36], { r: [0, H, 0] }), -0.36, 0, 0), 1, 'x'),
      at(engineGlow(0.1, 0.06), -0.44, 0.03, 0), at(antenna(0.12), -0.12, 0.12, 0.04));
    case 'dreadnought': return G(
      P(taper(0.55, 0.35), M.gun(), [0, 0, 0], [1.5, 0.26, 0.42]), P(taper(0.6, 0.6), M.hull(), [-0.2, 0.18, 0], [0.6, 0.14, 0.26]),
      P(rbox(0.3), M.hull2(), [-0.42, 0.32, 0], [0.18, 0.16, 0.14]), P(rbox(0.3), M.glassLit(), [-0.33, 0.35, 0], [0.01, 0.04, 0.1]),
      P(rbox(0.2), M.team(c), [0.1, 0.14, 0], [0.9, 0.02, 0.1]),
      P(cyl(10), M.steel(), [0.5, 0.0, 0], [0.09, 1.0, 0.09], { r: [0, 0, H] }), pulse(P(cyl(10), M.teamGlow(PAL.teal), [1.0, 0, 0], [0.07, 0.03, 0.07], { r: [0, 0, H] }), 1.4),
      ...[-0.1, 0.2, 0.45].flatMap(x => [-1, 1].map(s => at(G(P(cyl(8), M.steel(), [0, 0, 0], [0.09, 0.05, 0.09]), P(cyl(6), M.gun(), [0.12, 0.02, 0], [0.025, 0.22, 0.025], { r: [0, 0, H] })), x, 0.12, s * 0.14))),
      spin(at(P(torus(0.06, 36), M.fold(), [0, 0, 0], [0.7, 0.7, 0.7], { r: [0, H, 0] }), -0.82, 0, 0), 0.6, 'x'),
      ...[-1, 0, 1].map(s => at(engineGlow(0.12, 0.08), -0.84, s * 0.07, s * 0.12)), at(antenna(0.22), -0.46, 0.4, 0.05));
    case 'reaver': return G(
      P(oct(), M.rust(), [0, 0, 0], [0.62, 0.2, 0.32]), P(rbox(0.2), M.rustDark(), [-0.05, 0.08, 0], [0.24, 0.06, 0.12]),
      ...[-1, 1].map(s => P(cone(4), M.steel(), [0.12, 0, s * 0.16], [0.05, 0.32, 0.05], { r: [0, 0, -H] })),
      ...[-1, 1].map(s => P(taper(0.2, 1), M.rustDark(), [-0.08, 0, s * 0.2], [0.18, 0.02, 0.14], { r: [0, s * 0.5, 0] })),
      P(rbox(0.2), M.red(), [0.18, 0.04, 0], [0.04, 0.02, 0.1]), at(engineGlow(0.08, 0.05), -0.32, 0, 0));
    case 'xcruiser': return G(
      P(sph(14, 10), mat(c, { metal: 0.5, rough: 0.35 }), [0, 0, 0], [0.95, 0.24, 0.42]), P(sph(12, 8), mat(c, { metal: 0.5, rough: 0.35 }), [-0.15, 0.1, 0], [0.4, 0.14, 0.22]),
      spin(at(P(torus(0.05, 32), M.teamGlow(c, 2.4), [0, 0, 0], [0.62, 0.62, 0.62], { r: [H, 0, 0] }), -0.08, 0, 0), 0.7, 'z'),
      pulse(P(cone(8), M.teamGlow(c, 3), [0.52, 0, 0], [0.12, 0.42, 0.12], { r: [0, 0, -H] }), 1.2),
      ...[-1, 1].map(s => P(cone(6), mat(c), [-0.1, 0, s * 0.3], [0.08, 0.5, 0.05], { r: [s * 0.4, 0, H + 0.4] })),
      ...[0, 1, 2].map(i => pulse(P(sph(8, 6), M.teamGlow(c, 3), [-0.4, 0, (i - 1) * 0.1], 0.05), 2 + i * 0.3)));
    case 'xtrader': return G(
      P(sph(12, 8), mat(c, { rough: 0.45 }), [0, 0, 0], [0.62, 0.3, 0.3]), P(rbox(0.2), M.gun(), [0, 0, 0], [0.7, 0.06, 0.06]),
      ...[-0.2, 0.04].map(x => P(cyl(10), M.hazard(), [x, 0, 0.22], [0.13, 0.12, 0.13])), ...[-0.2, 0.04].map(x => P(cyl(10), M.olive(), [x, 0, -0.22], [0.13, 0.12, 0.13])),
      pulse(P(sph(8, 6), M.teamGlow(c), [0.32, 0, 0], 0.06), 1.5), at(engineGlow(0.06, 0.045), -0.34, 0, 0));
    default: return G(P(rbox(), M.hull(), [0, 0.15, 0], 0.3));
  }
}

// ------------------------------------------------------------ buildings (fit within a hex of radius ~1)
function windowRow(g: THREE.Group, x: number, y: number, z: number, n: number, dx: number, rotY = 0) {
  for (let i = 0; i < n; i++) {
    const w = P(rbox(0.2), Math.random() < 0.8 ? M.glassLit() : M.dark(), [0, 0, 0], [0.012, 0.035, 0.05]);
    const o = new THREE.Object3D(); o.add(w); w.position.set(0, 0, (i - (n - 1) / 2) * dx);
    o.position.set(x, y, z); o.rotation.y = rotY; g.add(o);
  }
}
function pad(r = 0.5, color: string = PAL.gunmetal) { return P(hex(), mat(color, { rough: 0.9, metal: 0.1 }), [0, 0.015, 0], [r * 2, 0.03, r * 2]); }
function tank(r = 0.12, h = 0.4, color: string = PAL.ceramic) {
  return G(P(cyl(14), mat(color, { rough: 0.5 }), [0, h / 2, 0], [r * 2, h, r * 2]), P(dome(), mat(color, { rough: 0.5 }), [0, h, 0], [r * 2, r * 0.8, r * 2]),
    P(cyl(14), M.gun(), [0, h * 0.7, 0], [r * 2.04, 0.02, r * 2.04]), P(cyl(14), M.gun(), [0, h * 0.3, 0], [r * 2.04, 0.02, r * 2.04]));
}
function pipe(a: [number, number, number], b: [number, number, number], r = 0.025) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const m = new THREE.Mesh(cyl(6), M.steel());
  m.position.copy(A).add(B).multiplyScalar(0.5);
  m.scale.set(r * 2, A.distanceTo(B), r * 2);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  m.castShadow = true;
  return m;
}
function smoke(x: number, y: number, z: number) {
  const g = G();
  for (let i = 0; i < 3; i++) { const p = P(sph(8, 6), mat('#cfc8c0', { opacity: 0.35, rough: 1, metal: 0 }), [0, i * 0.12, 0], 0.08 + i * 0.03, { shadow: false }); p.userData.smoke = { i }; g.add(p); }
  g.position.set(x, y, z);
  return g;
}
function crane(h = 0.8, arm = 0.45) {
  return G(P(rbox(0.1), M.hazard(), [0, h / 2, 0], [0.05, h, 0.05]), P(rbox(0.1), M.hazard(), [arm / 2 - 0.05, h, 0], [arm, 0.04, 0.04]),
    P(rbox(0.1), M.gun(), [-0.1, h, 0], [0.12, 0.08, 0.08]), P(cyl(4), M.steel(), [arm - 0.08, h - 0.15, 0], [0.008, 0.3, 0.008]), P(rbox(0.1), M.gun(), [arm - 0.08, h - 0.3, 0], [0.06, 0.04, 0.06]));
}

// ------------------------------------------------------------ buildings and scenery from Sketchfab (CC BY, docs/CREDITS.md)
const tintMat = new Map<string, THREE.Material>();
/** A world-asset model, optionally tinted (multiplies the baked colours) to fit the wasteland palette. */
export function worldModel(key: string, tint = '#ffffff', bright = 1.35, emissive?: string) {
  const mk = key + tint + bright + (emissive ?? '');
  let m = tintMat.get(mk);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8, metalness: 0.15, side: THREE.DoubleSide,
      color: new THREE.Color(tint).multiplyScalar(bright), emissive: emissive ? new THREE.Color(emissive) : undefined, emissiveIntensity: emissive ? 0.6 : 0 });
    tintMat.set(mk, m);
  }
  const g = new THREE.Group();
  for (const geo of staticGeometries(WORLD, key)) { const mesh = new THREE.Mesh(geo, m); mesh.castShadow = true; mesh.receiveShadow = true; g.add(mesh); }
  return g;
}
export const worldGeometries = (key: string) => staticGeometries(WORLD, key);
const at3 = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number, ry = 0, sc = 1) => { o.position.set(x, y, z); o.rotation.y = ry; o.scale.multiplyScalar(sc); return o; };
const ROCK_TINT = '#b59a80';
const WORLD_BUILDINGS: Record<string, string> = {
  bunker: 'bunker', hub: 'hub', hab: 'hab', reclaimer: 'reclaimer', recycler: 'recycler', smelter: 'smelter', fabricator: 'fabricator',
  refinery: 'refinery', warehouse: 'warehouse', depot: 'depot', distcenter: 'distcenter', barracks: 'barracks', vehiclebay: 'vehiclebay',
  lab: 'lab', observatory: 'observatory', reactor: 'reactor', derrick: 'derrick', geothermal: 'geothermal',
  scavyard: 'scavyard', salvageyard: 'salvageyard', sensor: 'sensor', launch: 'launch', monument: 'monument',
};
function worldBuilding(key: string): THREE.Group | null {
  if (key === 'farm' && WORLD.hydro) return G(worldModel('hydro'));
  if (key === 'well' && WORLD.well) return G(worldModel('well'));
  if (key === 'missile' && WORLD.missile) return G(worldModel('missile', '#c8ccd0'));
  if (key === 'grove' && WORLD.flora) return G(...[[0, 0, 1], [0.25, 0.15, 0.7], [-0.2, 0.2, 0.8], [0.1, -0.25, 0.6]].map(([x, z, sc], i) => at3(worldModel('flora', '#ffffff', 1.5, '#5a1a6a'), x, 0, z, i, sc)));
  const k = WORLD_BUILDINGS[key];
  if (k) return G(worldModel(k, key === 'salvageyard' ? '#8a96a0' : '#ffffff'));
  switch (key) {
    // rows of salvaged panels: a small array for the city, a whole field on its own hex
    case 'solar': return G(...[[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]].map(([x, z]) => { const p = worldModel('solarpanel', '#ffffff', 1.6); p.rotation.z = 0.35; return at3(p, x, 0.08, z, 0, 2.2); }));
    case 'solarfield': return G(...[-0.36, 0, 0.36].flatMap(x => [-0.3, 0, 0.3].map(z => { const p = worldModel('solarpanel', '#ffffff', 1.6); p.rotation.z = 0.35; return at3(p, x, 0.05, z); })));
    // an open-cast pit: a gantry over heaps of ore
    case 'mine': return G(at3(worldModel('mine'), 0, 0, 0, 0.4), at3(worldModel('rock1', '#9a7a5a'), 0.25, 0, 0.2, 1.2, 0.8), at3(worldModel('rock0', '#8a6a4a'), -0.25, 0, -0.2, 2.1, 0.7));
    // terraforming in progress: survey stakes and spoil heaps
    case 'tfjob': return G(at3(worldModel('rock1', '#8a7050'), -0.2, 0, 0.1, 0.4, 0.55), at3(worldModel('rock2', '#9a8060'), 0.18, 0, -0.15, 2, 0.6), at3(worldModel('barrel'), 0.05, 0, 0.25), at3(worldModel('barrier', '#e0c060'), -0.05, 0, -0.3, 0.5, 0.7));
    // field works dug by engineers
    case 'entrench': { const g = G(sandbagRing(0.55), sandbagRing(0.36)); g.children[1].rotation.y = Math.PI; return g; }
    case 'autoturret': { const t = staticModel(VEHICLES, 'mgturret'); t.scale.setScalar(0.42); return G(t, at3(worldModel('barrier', '#a09a90'), 0, 0, 0.18, 0, 0.4)); }
    // concrete barriers along the hex edges
    case 'fence': return G(...[0, 1, 2, 3, 4, 5].map(i => { const a = (i + 0.5) * Math.PI / 3, b = worldModel('barrier', '#c8c0b0'); return at3(b, Math.sin(a) * 0.74, 0, Math.cos(a) * 0.74, a + Math.PI / 2, 0.6); }));
  }
  return null;
}
/** An expedition site: weathered ruins half-buried in the ash (the 'site' model when baked, else rocks and junk). */
export function siteModel(): THREE.Group {
  if (WORLD.site) return G(worldModel('site', '#d8c8b0'));
  return G(at3(worldModel('rock1', '#a89078'), -0.15, 0, 0.05, 0.7, 0.8), at3(worldModel('junkpile', '#b8a890'), 0.15, 0, -0.05, 2, 0.6));
}
/** Deposit markers, raider camps, nests and wrecks on the map (features of a hex). */
export function featureProp(f: string): THREE.Group | null {
  switch (f) {
    case 'ore': return G(at3(worldModel('rock0', '#b0703c'), -0.08, 0, 0, 0.3), at3(worldModel('rock2', '#9a5a30'), 0.14, 0, 0.1, 1.7));
    case 'rare': return G(at3(worldModel('crystal', '#b89cff', 1.4, '#3a1a6a'), 0, 0, 0, 0.2), at3(worldModel('crystal', '#b89cff', 1.4, '#3a1a6a'), 0.14, 0, 0.08, 1.9, 0.6));
    case 'exotic': { const c = worldModel('crystal', '#ff8ae0', 1.6, '#ff5fd2'); c.scale.multiplyScalar(1.5); return G(c, at3(worldModel('crystal', '#ff8ae0', 1.6, '#ff5fd2'), 0.16, 0, 0.1, 2.2, 0.8)); }
    case 'salvage': return G(at3(worldModel('wreck', '#7a8690', 1.1), 0, 0.02, 0, 0.6));
    case 'scrap': return G(worldModel('junkpile', '#c8b8a0'));
    case 'geo': if (!WORLD.geovent) return null; { const g = G(at3(worldModel('geovent', '#7a5a4a'), 0, 0, 0, 0, 1)); const steam = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.3, depthWrite: false })); steam.position.y = 0.35; steam.userData.pulse = { speed: 0.8 }; g.add(steam); return g; }
    case 'flora': if (!WORLD.flora) return null; return G(at3(worldModel('flora', '#ffffff', 1.5, '#5a1a6a'), 0, 0, 0, 0, 0.7), at3(worldModel('flora', '#ffffff', 1.5, '#5a1a6a'), 0.15, 0, 0.12, 2, 0.45));
    case 'fuel': return G(...[[0, 0], [0.09, 0.05], [0.03, 0.11], [-0.07, 0.08]].map(([x, z], i) => at3(worldModel(i % 2 ? 'barrelr' : 'barrel'), x, 0, z, i)));
    case 'nest': return G(...[[0, 0, 1], [0.12, 0.06, 0.8], [-0.08, 0.12, 0.7], [0.05, -0.12, 0.9]].map(([x, z, sc], i) => at3(worldModel('egg', '#9a4a3a', 1.2, '#3a0a04'), x, 0, z, i, sc)));
    case 'camp': return G(at3(worldModel('tent', '#8a7a5a'), 0, 0, 0, 0.5), at3(worldModel('tent', '#7a6a4a'), 0.2, 0, -0.18, 2.2, 0.8),
      at3(worldModel('barrel'), -0.18, 0, 0.12), at3(worldModel('barrelr'), -0.12, 0, 0.18, 1), at3(worldModel('junkpile', '#a89880'), 0.16, 0, 0.2, 0.7, 0.45));
  }
  return null;
}

export function buildingModel(key: string, accent: string): THREE.Group {
  const A = accent;
  const wb = worldBuilding(key);
  if (wb) return wb;
  switch (key) {
    case 'bunker': {
      const g = G(P(dome(), mat('#7d8a8f', { rough: 0.85 }), [0, 0, 0], [1.3, 0.55, 1.3]), P(cyl(16), mat('#5d6a6f', { rough: 0.9 }), [0, 0.02, 0], [1.4, 0.06, 1.4]),
        P(taper(0.85, 1), M.gun(), [0.52, 0.13, 0], [0.32, 0.26, 0.46]), P(rbox(0.1), M.hazard(), [0.69, 0.13, 0], [0.012, 0.22, 0.34]),
        P(rbox(0.1), M.dark(), [0.7, 0.12, 0], [0.012, 0.17, 0.25]), at(beacon(PAL.hazard, 0.03, 1, 0), 0.69, 0.3, 0.2), at(beacon(PAL.hazard, 0.03, 1, 0.5), 0.69, 0.3, -0.2),
        at(dish(0.18), -0.25, 0.42, 0.15), at(antenna(0.55), 0.05, 0.5, -0.3), at(antenna(0.4), -0.1, 0.5, -0.36),
        P(rbox(0.2), M.team(A), [0, 0.53, 0], [0.26, 0.04, 0.26]));
      windowRow(g, 0.36, 0.3, 0.38, 3, 0.07, -0.8); windowRow(g, 0.36, 0.3, -0.38, 3, 0.07, 0.8);
      return g;
    }
    case 'hub': return G(pad(0.48), P(dome(), M.hull(), [0, 0.03, 0], [0.7, 0.42, 0.7]), P(cyl(14), M.team(A), [0, 0.06, 0], [0.72, 0.05, 0.72]),
      P(rbox(0.2), M.glassLit(), [0.33, 0.12, 0], [0.02, 0.05, 0.12]), at(antenna(0.35), -0.15, 0.25, 0), P(hex(), M.hazard(), [0.38, 0.035, 0.32], [0.3, 0.01, 0.3]),
      P(dome(), M.glass(), [-0.3, 0.03, 0.3], [0.22, 0.16, 0.22]));
    case 'hab': {
      const g = G(pad(0.42, PAL.ash), P(rbox(0.12), M.hull(), [0, 0.22, 0], [0.62, 0.4, 0.5]), P(rbox(0.12), M.hull2(), [0.08, 0.53, -0.04], [0.42, 0.24, 0.38]),
        P(rbox(0.1), M.team(A), [0, 0.43, 0], [0.65, 0.025, 0.08]), at(antenna(0.2, false), -0.12, 0.65, 0.1), P(cyl(8), M.steel(), [0.2, 0.7, 0], [0.08, 0.1, 0.08]));
      windowRow(g, 0.315, 0.22, 0, 4, 0.1); windowRow(g, -0.315, 0.22, 0, 4, 0.1); windowRow(g, 0.295, 0.53, -0.04, 3, 0.09);
      return g;
    }
    case 'farm': return G(pad(0.48, '#4a4030'),
      ...[[-0.22, 0.18, 0.42], [0.24, -0.1, 0.48], [0.05, 0.32, 0.3]].flatMap(([x, z, r]) => [
        P(dome(), mat('#bfe8ff', { opacity: 0.45, metal: 0.4, rough: 0.1 }), [x, 0.03, z], [r, r * 0.8, r], { shadow: false }),
        P(sph(10, 6), mat('#4caf50', { emissive: '#1f5a20', glow: 0.6, rough: 0.9 }), [x, 0.05, z], [r * 0.75, r * 0.3, r * 0.75]),
        P(torus(0.06), M.gun(), [x, 0.03, z], [r, r, r], { r: [H, 0, 0] })]),
      P(rbox(0.2), M.team(A), [0.32, 0.08, 0.3], [0.12, 0.1, 0.12]));
    case 'reclaimer': return G(pad(0.42), at(tank(0.14, 0.5, PAL.ceramic), -0.2, 0.03, 0), at(tank(0.12, 0.42, PAL.ceramicDark), 0.18, 0.03, 0.12),
      P(cyl(16), mat('#5fb8ff', { emissive: '#1a5a9a', glow: 0.9, opacity: 0.85 }), [0.1, 0.05, -0.25], [0.36, 0.03, 0.36]),
      pipe([-0.2, 0.3, 0], [0.18, 0.3, 0.12]), pipe([0.18, 0.15, 0.12], [0.1, 0.07, -0.25]), P(rbox(0.1), M.team(A), [-0.2, 0.45, 0], [0.29, 0.03, 0.29]));
    case 'scavyard': return G(pad(0.48, PAL.ash),
      P(cone(7), mat('#6a5a4a', { rough: 1 }), [-0.2, 0.13, 0.18], [0.44, 0.26, 0.44]), P(cone(6), mat('#7a6a5a', { rough: 1 }), [0.22, 0.1, -0.22], [0.32, 0.2, 0.32]),
      ...[0, 1, 2, 3].map(i => P(rbox(0.15), M.rust(), [-0.15 + i * 0.08, 0.27 + (i % 2) * 0.03, 0.15 - i * 0.04], [0.1, 0.03, 0.06], { r: [i, i * 2, 0.3] })),
      at(crane(0.75, 0.42), 0.25, 0.03, 0.2, 2.2), P(rbox(0.2), M.team(A), [0.25, 0.08, 0.2], [0.1, 0.1, 0.1]));
    case 'mine': return G(P(cyl(12), mat('#2e261f', { rough: 1 }), [0, 0.01, 0], [0.95, 0.04, 0.95]), P(cyl(12), mat('#3e342a', { rough: 1 }), [0, 0.03, 0], [0.6, 0.04, 0.6]),
      ...[-1, 1].map(s => P(rbox(0.1), M.steel(), [s * 0.12, 0.45, 0], [0.035, 0.85, 0.035], { r: [0, 0, s * 0.12] })), P(rbox(0.1), M.steel(), [0, 0.85, 0], [0.32, 0.05, 0.06]),
      spin(at(P(cyl(14), M.gun(), [0, 0, 0], [0.18, 0.04, 0.18], { r: [H, 0, 0] }), 0, 0.8, 0), 1.5, 'z'),
      P(cone(6), mat('#c27c4e', { rough: 0.8 }), [-0.3, 0.1, 0.25], [0.26, 0.2, 0.26]), at(G(P(rbox(0.2), M.hazard(), [0, 0.08, 0], [0.22, 0.12, 0.14]), P(rbox(0.2), M.dark(), [0, 0.15, 0], [0.18, 0.04, 0.1])), 0.3, 0.03, -0.2, 0.6),
      P(rbox(0.1), M.team(A), [0, 0.95, 0], [0.1, 0.06, 0.06]));
    case 'extractor': return G(pad(0.4), P(cyl(10, 0.8), mat('#8a7aa0', { rough: 0.5 }), [0, 0.38, 0], [0.26, 0.7, 0.26]),
      pulse(P(oct(), mat('#d58cff', { emissive: '#9a4ad0', glow: 2.6 }), [0, 0.86, 0], [0.18, 0.26, 0.18]), 1), P(torus(0.1), M.gun(), [0, 0.5, 0], [0.3, 0.3, 0.3], { r: [H, 0, 0] }),
      at(tank(0.09, 0.26, PAL.ceramicDark), 0.25, 0.03, 0.12), pipe([0.25, 0.2, 0.12], [0.05, 0.3, 0.03]), P(rbox(0.1), M.team(A), [0, 0.2, 0], [0.28, 0.04, 0.28]));
    case 'salvageyard': return G(pad(0.48, '#2a3a3a'),
      P(oct(), mat('#2a3a3a', { metal: 0.85, rough: 0.3 }), [-0.15, 0.17, 0.1], [0.6, 0.3, 0.4], { r: [0, 0.4, 0.4] }), P(rbox(0.2), M.dark(), [-0.25, 0.3, 0.2], [0.2, 0.06, 0.06], { r: [0, 0, 0.6] }),
      pulse(P(sph(10, 8), mat('#3ef0c0', { emissive: '#3ef0c0', glow: 3.4 }), [-0.12, 0.28, 0.1], 0.1), 0.8),
      at(crane(0.85, 0.48), 0.3, 0.03, -0.12, 2.6), at(beacon(PAL.hazard, 0.035, 1.1), 0.3, 0.92, -0.12), P(rbox(0.2), M.team(A), [0.3, 0.08, -0.12], [0.12, 0.1, 0.12]));
    case 'derrick': {
      const g = G(pad(0.42, '#3a3028'));
      for (const [x, z] of [[0.15, 0.15], [-0.15, 0.15], [0.15, -0.15], [-0.15, -0.15]]) g.add(pipe([x, 0.03, z], [0, 0.95, 0], 0.018));
      g.add(P(rbox(0.1), M.steel(), [0, 0.5, 0], [0.22, 0.02, 0.22]), at(beacon(PAL.red, 0.03, 1), 0, 0.97, 0));
      const jack = G(P(rbox(0.1), M.hazard(), [0, 0, 0], [0.4, 0.04, 0.04]), P(rbox(0.1), M.gun(), [0.2, -0.04, 0], [0.06, 0.1, 0.05]));
      jack.userData.rock = { speed: 1.4, amp: 0.25 };
      g.add(at(G(P(rbox(0.1), M.gun(), [0, -0.08, 0], [0.04, 0.16, 0.04]), jack), 0.32, 0.22, 0.25), at(tank(0.1, 0.24, PAL.thruster), -0.32, 0.03, -0.2), P(rbox(0.1), M.team(A), [0, 0.06, 0], [0.12, 0.06, 0.12]));
      return g;
    }
    case 'exotictap': return G(pad(0.44, PAL.shadow), P(cyl(6, 0.7), M.dark(), [0, 0.32, 0], [0.32, 0.6, 0.32]),
      ...[0, 1, 2].map(i => P(rbox(0.1), M.gun(), [Math.cos(i * 2.1) * 0.3, 0.35, Math.sin(i * 2.1) * 0.3], [0.05, 0.7, 0.05], { r: [Math.sin(i * 2.1) * 0.25, 0, -Math.cos(i * 2.1) * 0.25] })),
      pulse(P(oct(), mat('#ff5fd2', { emissive: '#ff5fd2', glow: 3.5 }), [0, 0.88, 0], [0.22, 0.32, 0.22]), 1.3),
      spin(at(P(torus(0.08), mat('#ff5fd2', { emissive: '#a03a80', glow: 2.2 }), [0, 0, 0], [0.5, 0.5, 0.5], { r: [H, 0, 0] }), 0, 0.65, 0), 1.2, 'z'));
    case 'recycler': return G(pad(0.44, PAL.ash), P(rbox(0.12), mat('#7a7068', { rough: 0.8 }), [0, 0.2, 0], [0.62, 0.36, 0.44]),
      P(taper(0.4, 1), M.gun(), [-0.2, 0.46, 0], [0.18, 0.16, 0.2]), P(cyl(8), M.steel(), [0.2, 0.5, 0.1], [0.09, 0.4, 0.09]), smoke(0.2, 0.75, 0.1),
      P(rbox(0.1), M.hazard(), [0.31, 0.12, 0], [0.01, 0.12, 0.3]), P(cone(6), mat('#a8957a', { rough: 1 }), [-0.36, 0.1, -0.2], [0.22, 0.18, 0.22]), P(rbox(0.1), M.team(A), [0, 0.39, 0], [0.64, 0.025, 0.08]));
    case 'smelter': return G(pad(0.44, '#3a3028'), P(rbox(0.12), mat('#5a5048', { rough: 0.8 }), [-0.05, 0.22, 0], [0.56, 0.4, 0.46]),
      P(cyl(10, 0.8), mat('#4a4038'), [0.2, 0.62, 0.1], [0.16, 0.6, 0.16]), pulse(P(cyl(10), mat('#ff7a20', { emissive: '#ff5a10', glow: 3.4 }), [0.2, 0.93, 0.1], [0.12, 0.02, 0.12]), 2.2), smoke(0.2, 1.05, 0.1),
      pulse(P(rbox(0.1), mat('#ff7a20', { emissive: '#ff5a10', glow: 2.6 }), [0.235, 0.15, -0.1], [0.01, 0.12, 0.16]), 1.6), P(rbox(0.1), M.team(A), [-0.05, 0.43, 0], [0.58, 0.025, 0.08]));
    case 'fabricator': {
      const g = G(pad(0.44), P(rbox(0.12), M.hull(), [0, 0.2, 0], [0.6, 0.36, 0.48]), P(rbox(0.1), M.team(A), [0, 0.39, 0], [0.62, 0.025, 0.08]),
        P(dome(), mat('#ffd166', { emissive: '#8a6a10', glow: 1.4, rough: 0.3 }), [0.05, 0.38, 0], [0.32, 0.18, 0.32]), at(dish(0.1), -0.2, 0.38, 0.12));
      windowRow(g, 0.305, 0.2, 0, 4, 0.1);
      return g;
    }
    case 'refinery': return G(pad(0.46), ...[-0.24, 0, 0.24].map((x, i) => at(tank(0.11, 0.5 + i * 0.08, i === 1 ? PAL.ceramic : PAL.ceramicDark), x, 0.03, (i - 1) * 0.08)),
      pipe([-0.24, 0.4, -0.08], [0.24, 0.45, 0.08]), pipe([0, 0.2, 0], [0.3, 0.15, -0.3]), P(rbox(0.1), M.hazard(), [0, 0.3, 0], [0.62, 0.02, 0.04]),
      at(beacon(PAL.red, 0.03, 1), 0, 0.72, 0), P(rbox(0.1), M.team(A), [0.3, 0.08, -0.3], [0.1, 0.1, 0.1]));
    case 'solar': {
      const g = G(pad(0.48, '#2a2e32'));
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
        const panel = G(P(rbox(0.05), mat('#1d3a6e', { metal: 0.85, rough: 0.2, emissive: '#0a1a40', glow: 0.5 }), [0, 0, 0], [0.26, 0.015, 0.22]), P(rbox(0.05), M.steel(), [0, -0.01, 0], [0.27, 0.01, 0.23]));
        panel.rotation.z = 0.45;
        g.add(at(G(P(cyl(5), M.steel(), [0, 0.07, 0], [0.025, 0.14, 0.025]), at(panel, 0, 0.15, 0)), -0.3 + i * 0.3, 0.03, -0.14 + j * 0.3));
      }
      g.add(P(rbox(0.1), M.team(A), [0.38, 0.06, 0.3], [0.08, 0.06, 0.08]));
      return g;
    }
    case 'geothermal': return G(pad(0.44, '#4a3a2c'), P(cyl(16, 0.72), mat('#b0a090', { rough: 0.85 }), [0, 0.36, 0], [0.56, 0.66, 0.56]), P(cyl(16), M.gun(), [0, 0.7, 0], [0.42, 0.03, 0.42]),
      smoke(0, 0.85, 0), pulse(P(cyl(10), mat('#ffb347', { emissive: '#c05a10', glow: 2 }), [0.3, 0.05, 0.25], [0.18, 0.02, 0.18]), 0.9), P(rbox(0.1), M.team(A), [0, 0.4, 0], [0.51, 0.03, 0.08]));
    case 'reactor': return G(pad(0.48), ...[-0.24, 0.22].map(x => G(P(cyl(16, 0.7), mat('#c8c0b8', { rough: 0.8 }), [x, 0.4, 0.05], [0.36, 0.76, 0.36]), smoke(x, 0.88, 0.05))),
      P(dome(), M.hull2(), [0, 0.03, -0.3], [0.32, 0.3, 0.32]), pulse(P(rbox(0.1), M.teamGlow('#7fd0ff', 2), [0, 0.12, -0.15], [0.12, 0.02, 0.02]), 1),
      P(rbox(0.1), M.hazard(), [-0.24, 0.6, 0.05], [0.3, 0.03, 0.3]), P(rbox(0.1), M.team(A), [0.22, 0.6, 0.05], [0.29, 0.03, 0.29]));
    case 'fusion': return G(pad(0.48), P(torus(0.22, 28), M.steel(), [0, 0.3, 0], [0.7, 0.7, 0.9], { r: [H, 0, 0] }),
      pulse(P(sph(14, 10), mat('#9fe0ff', { emissive: '#4fb0ff', glow: 3.4 }), [0, 0.3, 0], 0.22), 1.6),
      ...[0, 1, 2, 3].map(i => P(rbox(0.1), M.gun(), [Math.cos(i * H) * 0.38, 0.15, Math.sin(i * H) * 0.38], [0.08, 0.3, 0.08])), P(rbox(0.1), M.team(A), [0, 0.06, 0], [0.41, 0.05, 0.08]));
    case 'zpt': return G(pad(0.48, PAL.shadow), P(hex(), M.dark(), [0, 0.15, 0], [0.6, 0.24, 0.6]),
      pulse(P(sph(16, 12), mat('#e0b0ff', { emissive: '#c080ff', glow: 3.6 }), [0, 0.6, 0], 0.32), 0.8),
      ...[0, 1].map(i => spin(at(P(torus(0.04, 32), mat('#e0b0ff', { emissive: '#8a50d0', glow: 2 }), [0, 0, 0], 0.62 + i * 0.12, { r: [H + i * 0.6, i, 0] }), 0, 0.6, 0), 0.8 + i * 0.5, i ? 'x' : 'z')));
    case 'lab': {
      const g = G(pad(0.44), P(rbox(0.12), M.hull(), [0, 0.2, 0], [0.6, 0.36, 0.46]), P(dome(), M.hull2(), [0.08, 0.38, 0], [0.38, 0.3, 0.38]),
        P(rbox(0.05), M.dark(), [0.08, 0.5, 0], [0.04, 0.12, 0.38]), at(dish(0.12), -0.2, 0.38, 0.1), P(rbox(0.1), M.team(A), [0, 0.39, 0], [0.62, 0.025, 0.08]));
      windowRow(g, 0.305, 0.2, 0, 4, 0.1); windowRow(g, -0.305, 0.2, 0, 4, 0.1);
      return g;
    }
    case 'xenolab': return G(pad(0.44, PAL.shadow), P(rbox(0.12), mat('#2a3a3a', { metal: 0.6 }), [0, 0.2, 0], [0.6, 0.36, 0.46]),
      pulse(P(dome(), mat('#3ef0c0', { emissive: '#1a7a60', glow: 1.8, opacity: 0.8 }), [0, 0.38, 0], [0.44, 0.36, 0.44]), 0.7),
      P(oct(), mat('#2a3a3a', { metal: 0.85, rough: 0.3 }), [0, 0.48, 0], [0.16, 0.2, 0.12]), P(rbox(0.1), M.team(A), [0, 0.39, 0], [0.62, 0.025, 0.08]));
    case 'observatory': return G(pad(0.44), P(cyl(16), M.hull(), [0, 0.2, 0], [0.52, 0.36, 0.52]), P(dome(), M.hull(), [0, 0.38, 0], [0.52, 0.42, 0.52]),
      P(rbox(0.05), M.dark(), [0, 0.5, 0], [0.5, 0.06, 0.1], { r: [0, 0, -0.5] }), P(cyl(10), M.gun(), [0.18, 0.62, 0], [0.09, 0.4, 0.09], { r: [0, 0, -0.8] }),
      P(cyl(16), M.team(A), [0, 0.37, 0], [0.54, 0.03, 0.54]));
    case 'warehouse': return G(pad(0.46, PAL.ash), P(rbox(0.08), mat('#8a8070', { rough: 0.8 }), [0, 0.18, 0], [0.82, 0.32, 0.52]),
      P(halfcyl(), mat('#7a7060', { rough: 0.7, metal: 0.5 }), [0, 0.34, 0], [0.52, 0.82, 0.52], { r: [0, H, H] }),
      P(rbox(0.05), M.hazard(), [0.42, 0.12, 0], [0.01, 0.2, 0.26]), P(rbox(0.05), M.team(A), [0, 0.34, 0.265], [0.8, 0.03, 0.01]),
      ...[0, 1, 2].map(i => P(rbox(0.15), M.olive(), [-0.3 + i * 0.12, 0.06, 0.34], [0.1, 0.08, 0.08])));
    case 'depot': return G(pad(0.48), ...[[-0.25, -0.15, PAL.rust], [0.05, -0.15, A], [-0.1, 0.2, PAL.hazard], [0.3, 0.15, PAL.olive], [0.05, -0.15, PAL.ceramicDark]].map(([x, z, c], i) =>
      P(rbox(0.12), M.team(c as string), [x as number, 0.13 + (i === 4 ? 0.22 : 0), z as number], [0.28, 0.21, 0.2])), at(crane(0.85, 0.5), 0.35, 0.03, -0.3, 2.4), at(beacon(PAL.hazard, 0.03, 1.2), 0.35, 0.92, -0.3));
    case 'distcenter': {
      const g = G(pad(0.5), P(rbox(0.1), M.hull(), [0, 0.25, 0], [0.92, 0.46, 0.6]), P(rbox(0.1), M.team(A), [0, 0.49, 0], [0.94, 0.03, 0.08]),
        ...[-0.3, 0, 0.3].map(x => P(rbox(0.05), M.dark(), [x, 0.15, 0.305], [0.2, 0.22, 0.01])), at(antenna(0.3), 0.35, 0.5, 0.2), at(dish(0.12), -0.3, 0.5, -0.1));
      windowRow(g, 0.465, 0.36, 0, 5, 0.1);
      return g;
    }
    case 'barracks': return G(pad(0.46, PAL.ash), P(halfcyl(), M.olive(), [0, 0.02, 0], [0.6, 0.9, 0.6], { r: [0, H, H] }), P(rbox(0.05), M.dark(), [0.45, 0.14, 0], [0.01, 0.2, 0.14]),
      P(rbox(0.05), M.glassLit(), [0.45, 0.25, 0], [0.01, 0.03, 0.14]), at(G(P(cyl(4), M.steel(), [0, 0.25, 0], [0.015, 0.5, 0.015]), P(rbox(0.05), M.team(A), [0.08, 0.44, 0], [0.16, 0.1, 0.005])), -0.38, 0.03, 0.32),
      ...[0, 1, 2].map(i => P(rbox(0.1), M.olive(), [-0.1 + i * 0.12, 0.08, -0.38], [0.08, 0.1, 0.08])));
    case 'vehiclebay': return G(pad(0.5), P(rbox(0.08), mat('#7a7a70', { rough: 0.8 }), [0, 0.26, 0], [0.9, 0.48, 0.62]), P(rbox(0.05), M.dark(), [0.455, 0.2, 0], [0.01, 0.34, 0.42]),
      ...[0, 1, 2, 3, 4].map(i => P(rbox(0.02), M.hazard(), [0.46, 0.06 + i * 0.07, 0], [0.008, 0.03, 0.44])), P(rbox(0.05), M.team(A), [0, 0.51, 0], [0.93, 0.03, 0.08]),
      at(beacon(PAL.hazard, 0.03, 1.5), 0.46, 0.45, 0.25), at(beacon(PAL.hazard, 0.03, 1.5, 0.5), 0.46, 0.45, -0.25));
    case 'navaldock': return G(P(rbox(0.05), mat('#6a5a4a', { rough: 0.9 }), [0, 0.06, 0], [0.9, 0.08, 0.28]), P(rbox(0.05), mat('#6a5a4a'), [0.35, 0.06, 0.3], [0.2, 0.08, 0.5]),
      ...[-0.3, 0, 0.3].map(x => P(cyl(6), mat('#3a2e24'), [x, -0.05, 0.16], [0.05, 0.3, 0.05])), P(rbox(0.1), M.gun(), [-0.22, 0.3, -0.05], [0.3, 0.42, 0.26]),
      P(rbox(0.05), M.team(A), [-0.22, 0.52, -0.05], [0.31, 0.03, 0.27]), at(crane(0.7, 0.4), 0.1, 0.1, -0.05, 0.4), at(beacon(PAL.green, 0.03, 0.9), 0.44, 0.15, 0.53));
    case 'launch': return G(P(hex(), mat('#4a4f55', { rough: 0.9 }), [0, 0.03, 0], [1.5, 0.06, 1.5]), P(cyl(20), M.dark(), [0, 0.065, 0], [0.5, 0.01, 0.5]),
      P(torus(0.05), M.hazard(), [0, 0.07, 0], [0.62, 0.62, 0.62], { r: [H, 0, 0] }),
      P(rbox(0.05), M.gun(), [0.32, 0.6, 0], [0.12, 1.2, 0.12]), ...[0.3, 0.6, 0.9].map(y => P(rbox(0.05), M.gun(), [0.2, y, 0], [0.22, 0.04, 0.05])),
      P(capsule(), M.hull(), [0, 0.55, 0], [0.24, 0.62, 0.24]), P(cone(12), M.team(A), [0, 1.0, 0], [0.24, 0.26, 0.24]),
      ...[0, 1, 2].map(i => P(taper(0.2, 1), M.hull2(), [Math.cos(i * 2.1) * 0.12, 0.26, Math.sin(i * 2.1) * 0.12], [0.12, 0.18, 0.02], { r: [0, -i * 2.1, 0] })),
      at(beacon(PAL.red, 0.04, 1), 0.32, 1.22, 0), at(beacon(PAL.hazard, 0.03, 0.8, 0.3), -0.55, 0.08, 0.3), at(beacon(PAL.hazard, 0.03, 0.8, 0.6), -0.55, 0.08, -0.3));
    case 'turret': { const g = G(P(hex(), mat('#55595e', { rough: 0.85 }), [0, 0.05, 0], [0.62, 0.1, 0.62]), P(rbox(0.1), M.team(A), [0, 0.105, 0], [0.3, 0.012, 0.3]));
      const mg = staticModel(VEHICLES, 'mgturret'); mg.position.y = 0.1; mg.scale.setScalar(1.15); g.add(spin(mg, 0.25)); return g; }
    case 'sensor': return G(pad(0.3), P(cyl(6, 0.4), M.steel(), [0, 0.6, 0], [0.14, 1.2, 0.14]), at(dish(0.28), 0, 1.15, 0), at(beacon(PAL.teal, 0.04, 1.8), 0, 1.45, 0),
      P(rbox(0.1), M.team(A), [0, 0.2, 0], [0.16, 0.06, 0.16]));
    case 'terraformer': return G(pad(0.5, '#3a4a30'), P(cyl(10, 0.6), mat('#9ab0a0', { rough: 0.6 }), [0, 0.85, 0], [0.42, 1.7, 0.42]),
      spin(at(P(torus(0.08, 28), mat('#8fd16a', { emissive: '#4a8a30', glow: 2.4 }), [0, 0, 0], 0.72, { r: [H, 0, 0] }), 0, 1.25, 0), 0.6, 'z'),
      spin(at(P(torus(0.06, 28), mat('#8fd16a', { emissive: '#4a8a30', glow: 2 }), [0, 0, 0], 0.5, { r: [H, 0, 0] }), 0, 0.6, 0), -0.9, 'z'),
      smoke(0, 1.8, 0), ...[0, 1, 2].map(i => P(rbox(0.1), M.gun(), [Math.cos(i * 2.1) * 0.32, 0.2, Math.sin(i * 2.1) * 0.32], [0.1, 0.36, 0.1])));
    case 'xcapital': return G(P(hex(), mat('#3a3a44', { rough: 0.7 }), [0, 0.05, 0], [1.6, 0.1, 1.6]),
      ...[[0, 0, 1.5], [0.38, 0.2, 0.95], [-0.32, 0.25, 1.05], [0.1, -0.38, 0.85], [-0.38, -0.2, 0.75], [0.4, -0.2, 0.6]].map(([x, z, h], i) =>
        G(P(cone(6), mat(A, { metal: 0.5, rough: 0.35 }), [x, h / 2 + 0.1, z], [0.32 - i * 0.02, h, 0.32 - i * 0.02]), pulse(P(sph(8, 6), M.teamGlow(A, 3), [x, h + 0.1, z], 0.05 + (i === 0 ? 0.06 : 0)), 0.8 + i * 0.2))),
      spin(at(P(torus(0.04, 36), M.teamGlow(A, 2), [0, 0, 0], 1.1, { r: [H, 0, 0] }), 0, 0.5, 0), 0.3, 'z'));

    // ---------- defenses
    case 'fence': {
      const g = G();
      for (let i = 0; i < 6; i++) {
        const a0 = i * Math.PI / 3 + Math.PI / 6, a1 = a0 + Math.PI / 3, R = 0.72;
        const x0 = Math.cos(a0) * R, z0 = Math.sin(a0) * R, x1 = Math.cos(a1) * R, z1 = Math.sin(a1) * R;
        const len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(-(z1 - z0), x1 - x0);
        if (i !== 1) g.add(at(G(P(taper(0.6, 1), mat('#8a8478', { rough: 0.9 }), [0, 0.09, 0], [len, 0.18, 0.12]), P(rbox(0.1), M.hazard(), [0, 0.19, 0], [len, 0.025, 0.13])), (x0 + x1) / 2, 0, (z0 + z1) / 2, ang));
        g.add(P(cyl(6), M.steel(), [x0, 0.2, z0], [0.04, 0.4, 0.04]));
        // coiled wire on top
        if (i !== 1) g.add(at(P(torus(0.15, 10), M.steel(), [0, 0, 0], [0.12, 0.12, 0.12], { r: [0, Math.PI / 2, 0] }), (x0 + x1) / 2, 0.27, (z0 + z1) / 2, ang));
      }
      for (const [x, z] of [[0.2, 0.15], [-0.25, -0.1], [0.05, -0.3]]) g.add(...[0, 1, 2].map(k => P(rbox(0.05), M.gun(), [x, 0.1, z], [0.3, 0.04, 0.04], { r: [k ? 0.8 : 0, k * 2.1, k === 2 ? -0.8 : 0] })));   // tank traps
      g.add(P(rbox(0.1), M.team(A), [0.62, 0.1, -0.36], [0.06, 0.2, 0.06]));
      return g;
    }
    case 'missile': {
      const launcher = G(P(rbox(0.12), M.olive(), [0, 0, 0], [0.42, 0.22, 0.34]),
        ...[0, 1, 2].flatMap(i => [-1, 1].map(sd => P(cyl(8), M.gun(), [0.02, 0.08 + i * 0.0, sd * 0.08 + (i - 1) * 0.0], [0.07, 0.4, 0.07], { r: [0, 0, -0.9] }))),
        ...[-1, 1].map(sd => P(cone(8), M.red(), [0.2, 0.25, sd * 0.08], [0.06, 0.1, 0.06], { r: [0, 0, -0.9] })),
        P(rbox(0.1), M.team(A), [-0.05, 0.12, 0], [0.3, 0.02, 0.35]));
      launcher.userData.spin = { speed: 0.2, axis: 'y' };
      return G(P(hex(), mat('#55595e', { rough: 0.85 }), [0, 0.06, 0], [0.9, 0.12, 0.9]), P(cyl(10), M.gun(), [0, 0.2, 0], [0.22, 0.16, 0.22]), at(launcher, 0, 0.36, 0),
        at(dish(0.12), -0.3, 0.12, 0.25), at(beacon(PAL.red, 0.035, 1.6), 0.32, 0.14, -0.28));
    }

    // ---------- wonders
    case 'archive': {
      const g = G(P(hex(), mat('#6a6e74', { rough: 0.8 }), [0, 0.06, 0], [1.5, 0.12, 1.5]), P(hex(), M.hull2(), [0, 0.2, 0], [1.1, 0.16, 1.1]));
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; g.add(P(rbox(0.1), M.hull(), [Math.cos(a) * 0.42, 0.55, Math.sin(a) * 0.42], [0.1, 0.6, 0.1])); }
      g.add(P(cyl(6, 0.7), M.hull(), [0, 0.6, 0], [0.55, 0.7, 0.55]), P(cone(6), M.team(A), [0, 1.12, 0], [0.5, 0.35, 0.5]),
        pulse(P(oct(), mat('#7fd0ff', { emissive: '#4fb0ff', glow: 3 }), [0, 1.45, 0], [0.2, 0.3, 0.2]), 0.9),
        spin(at(P(torus(0.05, 30), mat('#7fd0ff', { emissive: '#3a90d0', glow: 2.2 }), [0, 0, 0], 0.9, { r: [Math.PI / 2, 0, 0] }), 0, 1.0, 0), 0.5, 'z'));
      windowRow(g, 0.27, 0.55, 0, 3, 0.1);
      return g;
    }
    case 'monument': {
      const glass = mat('#b8e8ff', { emissive: '#3a7aa0', glow: 0.8, metal: 0.4, rough: 0.12, opacity: 0.85 });
      const g = G(P(hex(), mat('#8a847a', { rough: 0.9 }), [0, 0.05, 0], [1.4, 0.1, 1.4]), P(hex(), mat('#a49c90', { rough: 0.9 }), [0, 0.14, 0], [0.9, 0.1, 0.9]),
        P(cone(4), glass, [0, 1.05, 0], [0.32, 1.8, 0.32], { r: [0, Math.PI / 4, 0] }), P(cone(4), glass, [0.18, 0.55, 0.1], [0.14, 0.8, 0.14], { r: [0, 0.4, -0.12] }),
        P(cone(4), glass, [-0.16, 0.45, -0.1], [0.12, 0.65, 0.12], { r: [0, 0.9, 0.15] }), pulse(P(sph(10, 8), mat('#fff0c8', { emissive: '#ffd890', glow: 3.4 }), [0, 1.96, 0], 0.08), 0.6));
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + 0.5; g.add(P(rbox(0.1), M.dark(), [Math.cos(a) * 0.55, 0.2, Math.sin(a) * 0.55], [0.14, 0.08, 0.05], { r: [0, -a, 0] }), at(beacon(PAL.lamp, 0.025, 0.4, i / 6), Math.cos(a) * 0.55, 0.27, Math.sin(a) * 0.55)); }
      return g;
    }

    // ---------- tile improvements
    case 'well': return G(pad(0.4, '#3a4a50'), P(cyl(12), mat('#7a8a90', { rough: 0.8 }), [0, 0.12, 0], [0.4, 0.2, 0.4]), P(cyl(12), mat('#4fa8e0', { emissive: '#1a5a8a', glow: 1, opacity: 0.85 }), [0, 0.225, 0], [0.32, 0.01, 0.32]),
      ...[-1, 1].map(sd => P(rbox(0.1), M.steel(), [sd * 0.2, 0.45, 0], [0.04, 0.5, 0.04])), P(rbox(0.1), M.steel(), [0, 0.7, 0], [0.46, 0.05, 0.05]),
      spin(at(P(cyl(10), M.hazard(), [0, 0, 0], [0.12, 0.08, 0.12], { r: [Math.PI / 2, 0, 0] }), 0, 0.7, 0), 1.2, 'z'),
      at(tank(0.1, 0.3, PAL.ceramic), 0.32, 0.03, 0.22), pipe([0.32, 0.15, 0.22], [0.12, 0.15, 0.05]), P(rbox(0.1), M.team(A), [0.32, 0.36, 0.22], [0.2, 0.03, 0.06]));
    case 'grove': {
      const g = G(pad(0.48, '#3a4a2a'));
      const r = (i: number) => ((i * 9301 + 49297) % 233280) / 233280;
      for (let i = 0; i < 7; i++) {
        const a = i * 0.9, d = i ? 0.25 + r(i) * 0.3 : 0;
        const x = Math.cos(a) * d, z = Math.sin(a) * d, h = 0.25 + r(i + 7) * 0.2;
        g.add(P(cyl(5, 0.7), mat('#5a4030', { rough: 0.9 }), [x, h / 2, z], [0.05, h, 0.05]),
          P(ico(), mat(i % 3 ? '#4f9a5a' : '#3f8a7a', { rough: 0.8, emissive: '#10301a', glow: 0.3 }), [x, h + 0.08, z], [0.24, 0.18, 0.24]),
          pulse(P(sph(6, 4), mat('#ffb0f0', { emissive: '#d060c0', glow: 2 }), [x + 0.07, h + 0.1, z], 0.035), 1 + r(i)));
      }
      g.add(at(G(P(rbox(0.1), M.team(A), [0, 0.06, 0], [0.12, 0.12, 0.12])), 0.4, 0, -0.25));
      return g;
    }
    case 'solarfield': {
      const g = G(pad(0.5, '#2a2e32'));
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
        const panel = G(P(rbox(0.05), mat('#1d3a6e', { metal: 0.85, rough: 0.2, emissive: '#0a1a40', glow: 0.5 }), [0, 0, 0], [0.18, 0.012, 0.24]));
        panel.rotation.z = 0.5;
        g.add(at(G(P(cyl(4), M.steel(), [0, 0.05, 0], [0.02, 0.1, 0.02]), at(panel, 0, 0.11, 0)), -0.42 + i * 0.28, 0.03, -0.3 + j * 0.3));
      }
      g.add(P(rbox(0.1), M.team(A), [0.45, 0.05, 0.42], [0.08, 0.08, 0.08]));
      return g;
    }
    case 'road': return G(P(hex(), mat('#3b3834', { rough: 0.95, metal: 0 }), [0, 0.01, 0], [0.5, 0.02, 0.5]), P(rbox(0.05), mat('#3b3834', { rough: 0.95 }), [0, 0.01, 0], [1.6, 0.02, 0.26]), P(rbox(0.05), mat('#d8c48a'), [0, 0.022, 0], [1.3, 0.005, 0.025]));

    // ---------- station modules
    case 'stationcore': return G(P(cyl(12), M.hull(), [0, 0, 0], [0.8, 1.6, 0.8]), P(cyl(12), M.gun(), [0, 0.85, 0], [0.5, 0.1, 0.5]), P(cyl(12), M.gun(), [0, -0.85, 0], [0.5, 0.1, 0.5]),
      spin(P(torus(0.1, 28), M.steel(), [0, 0, 0], 1.6, { r: [H, 0, 0] }), 0.3, 'z'), P(cyl(12), M.team(A), [0, 0.3, 0], [0.82, 0.08, 0.82]),
      ...[-1, 1].map(s => G(P(rbox(0.05), mat('#1d3a6e', { metal: 0.85, rough: 0.2, emissive: '#0a1a40', glow: 0.5 }), [s * 1.7, 0, 0], [1.3, 0.02, 0.55]), P(rbox(0.05), M.steel(), [s * 0.95, 0, 0], [0.3, 0.06, 0.06]))),
      at(beacon(PAL.red, 0.06, 1), 0, 0.95, 0), at(antenna(0.5), 0.2, 0.9, 0.2));
    case 'ring': return spin(G(P(torus(0.12, 48), M.hull(), [0, 0, 0], [5, 5, 6.5], { r: [H, 0, 0] }), ...[0, 1, 2, 3].map(i => P(rbox(0.05), M.steel(), [Math.cos(i * H) * 1.25, 0, Math.sin(i * H) * 1.25], [Math.abs(Math.cos(i * H)) * 2.4 + 0.06, 0.06, Math.abs(Math.sin(i * H)) * 2.4 + 0.06]))), 0.15);
    case 'shipyard': return G(...[0, 0.5].map(y => P(rbox(0.05), M.steel(), [0, y, 0], [1.6, 0.06, 0.06])), ...[-0.8, 0.8].map(x => P(rbox(0.05), M.steel(), [x, 0.25, 0], [0.06, 0.56, 0.06])),
      ...[-0.4, 0, 0.4].map(x => P(rbox(0.05), M.hazard(), [x, 0.25, 0], [0.03, 0.5, 0.03])), at(beacon(PAL.hazard, 0.05, 1.2), 0.8, 0.55, 0), at(beacon(PAL.hazard, 0.05, 1.2, 0.5), -0.8, 0.55, 0));
    case 'foldyard': return G(spin(P(torus(0.07, 40), M.fold(), [0, 0, 0], 2.4), 0.4, 'z'), P(rbox(0.05), M.steel(), [0, 0, 0], [2.2, 0.08, 0.08]), P(rbox(0.05), M.steel(), [0, 0, 0], [0.08, 2.2, 0.08]));
    case 'tether': return G(P(cyl(6), mat('#cfefff', { emissive: '#4a7a9a', glow: 1.5 }), [0, -6, 0], [0.05, 12, 0.05]), ...[1, 3, 5].map(i => blink(P(sph(6, 4), mat(PAL.teal, { emissive: PAL.teal, glow: 3 }), [0, -i * 2, 0], 0.08), 1, i * 0.2)));
    default: return G(P(rbox(), M.hull2(), [0, 0.2, 0], [0.5, 0.4, 0.5]));
  }
}

// ------------------------------------------------------------ humanity's path: how our units and settlements look
export type PathLook = { path: 'purity' | 'hybrid' | 'xeno' | null; tier: number };
const LOOK: Record<string, { tint: string; emissive: string; glow: number; metal: number }> = {
  purity: { tint: '#a8c0e0', emissive: '#10243c', glow: 0.25, metal: 0.45 },
  hybrid: { tint: '#b8f0dc', emissive: '#14a884', glow: 0.3, metal: 0.1 },
  xeno: { tint: '#c8b0e8', emissive: '#5a1a90', glow: 0.25, metal: 0.2 },
};
const lookMats = new Map<string, THREE.Material>();
function lookMaterial(m: THREE.Material, path: string, strength: number) {
  const k = m.uuid + path + strength;
  let out = lookMats.get(k);
  if (!out) {
    const L = LOOK[path], c = (m as THREE.MeshStandardMaterial).clone();
    c.color = c.color.clone().multiply(new THREE.Color(L.tint).lerp(new THREE.Color(1, 1, 1), 1 - 0.7 * strength));   // tint the baked colours, keep their detail
    c.emissive = new THREE.Color(L.emissive); c.emissiveIntensity = L.glow * strength;
    c.metalness = Math.min(1, (c.metalness ?? 0) + L.metal * strength);
    lookMats.set(k, c); out = c;
  }
  return out;
}
/**
 * Restyle one of our unit models for the path humanity has taken. Tier 1: soldiers change colour (steel, teal veins,
 * violet chitin); tier 2: vehicles follow; tier 3: Transcendence replaces our soldiers with xeno warriors.
 */
export function applyUnitLook(model: THREE.Group, look: PathLook, infantry: boolean) {
  if (!look.path || look.tier < 1 || (!infantry && look.tier < 2)) return model;
  if (look.path === 'xeno' && look.tier >= 3 && infantry) {
    const troopers: THREE.Object3D[] = [];
    model.traverse(o => { if (o.userData.trooper && o.userData.bones) troopers.push(o); });
    for (const t of troopers) {
      const x = sf('xinf', 0.85); x.position.copy(t.position); x.rotation.copy(t.rotation);
      x.userData.trooper = { phase: t.userData.trooper.phase, xeno: true };
      t.parent?.add(x); t.parent?.remove(t);
    }
  }
  const strength = Math.min(1, 0.55 + 0.2 * look.tier);
  model.traverse(o => { const mesh = o as THREE.Mesh; if (mesh.isMesh && mesh.material && !(mesh.material as THREE.Material).transparent) mesh.material = lookMaterial(mesh.material as THREE.Material, look.path!, strength); });
  return model;
}
/** Settlements follow from tier 2: steel plating, living tissue glow, or crystal growths and egg clusters. */
export function applyBuildingLook(model: THREE.Group, look: PathLook, seed: number) {
  if (!look.path || look.tier < 2) return model;
  model.traverse(o => { const mesh = o as THREE.Mesh; if (mesh.isMesh && mesh.material && !(mesh.material as THREE.Material).transparent) mesh.material = lookMaterial(mesh.material as THREE.Material, look.path!, 0.7); });
  if (look.path === 'xeno') {
    const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3()), sc = Math.max(size.x, size.z);
    const r = (k: number) => ((Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;
    for (let k = 0; k < 3; k++) {
      const growth = k === 1 ? worldModel('egg', '#9a4ab0', 1.2, '#3a0a5a') : worldModel('crystal', '#d090ff', 1.5, '#7a2ad0');
      growth.scale.multiplyScalar(sc * (0.5 + r(k) * 0.4) / model.scale.x);
      growth.position.set((r(k + 3) - 0.5) * size.x / model.scale.x, 0, (r(k + 6) - 0.5) * size.z / model.scale.x);
      model.add(growth);
    }
  }
  return model;
}

// ------------------------------------------------------------ field fortifications
const bagGeo = (() => { const g = new RoundedBoxGeometry(0.11, 0.045, 0.06, 2, 0.02); return g; })();
const bagMats = [mat('#b8a47a', { rough: 0.95 }), mat('#a8946a', { rough: 0.95 }), mat('#9a8862', { rough: 0.95 })];
/** A low ring of stacked sandbags around a fortified unit (the front left open for the guns). */
export function sandbagRing(radius: number): THREE.Group {
  const g = new THREE.Group(); g.name = 'sandbags';
  const n = Math.round(radius * 34);
  for (let layer = 0; layer < 2; layer++) for (let i = 0; i < n; i++) {
    const a = (i + layer * 0.5) / n * Math.PI * 2;
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.5) continue;   // gap facing the front (+x)
    const b = new THREE.Mesh(bagGeo, bagMats[(i + layer) % 3]);
    b.position.set(Math.cos(a) * radius, 0.025 + layer * 0.042, Math.sin(a) * radius);
    b.rotation.y = -a + Math.PI / 2 + (i % 2) * 0.12;
    b.castShadow = true; g.add(b);
  }
  return g;
}

/** A satellite that came down: a crumpled craft tipped in a scorched crater, still smoking. */
export function satWreck(): THREE.Group {
  const crater = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.02, 16), mat('#3a302a', { rough: 1, opacity: 0.8 }));
  crater.position.y = 0.015;
  const craft = worldModel(['sat1', 'sat2', 'sat3'][Math.floor(Math.random() * 3)], '#8a8278', 1.3);
  craft.scale.setScalar(0.7); craft.rotation.set(0.9, 0.4, 0.6); craft.position.set(0, 0.08, 0);
  const smoke = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), new THREE.MeshBasicMaterial({ color: '#4a4440', transparent: true, opacity: 0.45, depthWrite: false }));
  smoke.position.y = 0.4; smoke.userData.pulse = { speed: 0.7 };
  return G(crater, craft, at3(worldModel('junkpile', '#5a5048'), 0.22, 0, 0.12, 1, 0.35), smoke);
}

/** Tint a model toward a colour (each alien civilization's own troops wear its colour). */
export function tintModel<T extends THREE.Object3D>(model: T, color: string, amount = 0.45): T {
  const c = new THREE.Color(color);
  model.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh || !m.material) return; const mat2 = (m.material as THREE.MeshStandardMaterial).clone(); mat2.color = mat2.color.clone().lerp(c, amount); if (mat2.emissive) { mat2.emissive = c.clone().multiplyScalar(0.15); } m.material = mat2; });
  return model;
}

// ------------------------------------------------------------ alien cities: one architecture per civilization
type CityStyle = 'crystal' | 'hive' | 'grove' | 'coral' | 'fortress' | 'bazaar' | 'machine' | 'precursor' | 'ethereal' | 'lumen' | 'nomad' | 'warren' | 'titan';
const CITY_STYLE: Record<string, { style: CityStyle; base: string; accent: string }> = {
  vharr: { style: 'fortress', base: '#4a2626', accent: '#ff4a3a' }, ossuan: { style: 'crystal', base: '#a8c0ff', accent: '#d8f0ff' },
  talkesh: { style: 'bazaar', base: '#b89a5a', accent: '#ffd27a' }, drenn: { style: 'hive', base: '#5a4a2a', accent: '#c8ff4a' },
  aelith: { style: 'ethereal', base: '#c8b8e8', accent: '#f0c0ff' }, korrgan: { style: 'fortress', base: '#45454e', accent: '#ffb070' },
  synthari: { style: 'machine', base: '#33443f', accent: '#80ffc0' }, myrrhani: { style: 'grove', base: '#4a3a24', accent: '#c8ff9a' },
  ghultar: { style: 'warren', base: '#6a5040', accent: '#ff9a6a' }, pelagi: { style: 'coral', base: '#2a6a8a', accent: '#ff9a8a' },
  quorr: { style: 'crystal', base: '#4a4a5a', accent: '#5fe8ff' }, veyru: { style: 'nomad', base: '#7a5a48', accent: '#ff7a7a' },
  lumen: { style: 'lumen', base: '#22303e', accent: '#fff6a0' }, hruun: { style: 'titan', base: '#6a6250', accent: '#d0c090' },
  sere: { style: 'precursor', base: '#8a9aa0', accent: '#a0ffff' },
};
/** One structure of a civilization's architecture; `big` for the landmark at the centre. */
function cityPiece(style: CityStyle, B: string, A: string, big: boolean, i: number): THREE.Group {
  const k = big ? 1.8 : 1, base = mat(B, { rough: 0.7 }), glow = M.teamGlow(A, 2.2), metal = mat(B, { metal: 0.55, rough: 0.35 });
  switch (style) {
    case 'crystal': return G(...[[0, 0, 1], [0.08, 0.06, 0.65], [-0.07, 0.05, 0.55], [0.02, -0.08, 0.5]].map(([x, z, h], j) =>
      P(oct(), mat(j ? A : B, { metal: 0.3, rough: 0.15, emissive: A, glow: j ? 0.9 : 0.4 }), [x * k, h * 0.42 * k, z * k], [0.16 * k, h * 0.85 * k, 0.16 * k], { r: [0, j, 0.15 * j] })));
    case 'hive': return G(P(sph(10, 8), base, [0, 0.16 * k, 0], [0.42 * k, 0.36 * k, 0.42 * k]), P(sph(8, 6), base, [0.12 * k, 0.32 * k, 0], [0.2 * k, 0.26 * k, 0.2 * k]),
      ...[0, 1, 2].map(j => P(sph(6, 4), glow, [Math.cos(j * 2.1) * 0.19 * k, 0.12 * k, Math.sin(j * 2.1) * 0.19 * k], 0.05 * k)));
    case 'grove': return G(P(cyl(7, 0.6), base, [0, 0.2 * k, 0], [0.09 * k, 0.4 * k, 0.09 * k]),
      ...[[0, 0.48, 0, 0.42], [0.12, 0.38, 0.08, 0.28], [-0.1, 0.36, -0.08, 0.26]].map(([x, y, z, r]) => P(sph(8, 6), mat(A, { rough: 0.8 }), [x * k, y * k, z * k], [r * k, r * 0.7 * k, r * k])),
      pulse(P(sph(6, 4), M.teamGlow('#ffe08a', 2), [0.06 * k, 0.3 * k, 0.1 * k], 0.04 * k), 1.1));
    case 'coral': return G(...[[0, 0, 0.55], [0.1, 0.06, 0.38], [-0.08, -0.05, 0.42], [0.05, -0.1, 0.3]].map(([x, z, h], j) =>
      P(cyl(7, 0.35), mat(j % 2 ? A : B, { rough: 0.6, emissive: A, glow: 0.3 }), [x * k, h * 0.5 * k, z * k], [0.1 * k, h * k, 0.1 * k], { r: [0.2 * j, 0, -0.15 * j] })),
      P(torus(0.12, 16), mat(B, { rough: 0.5 }), [0, 0.04 * k, 0], [0.34 * k, 0.34 * k, 0.34 * k], { r: [H, 0, 0] }));
    case 'fortress': return G(P(rbox(0.05), metal, [0, 0.16 * k, 0], [0.4 * k, 0.32 * k, 0.4 * k]),
      P(taper(0.5, 1), metal, [0, 0.42 * k, 0], [0.22 * k, 0.22 * k, 0.22 * k]), P(cone(4), mat(B, { metal: 0.6 }), [0, 0.64 * k, 0], [0.08 * k, 0.24 * k, 0.08 * k]),
      ...[-1, 1].map(sx => P(cone(4), metal, [sx * 0.22 * k, 0.36 * k, 0.2 * k], [0.05 * k, 0.22 * k, 0.05 * k])), P(rbox(0.05), glow, [0.21 * k, 0.24 * k, 0], [0.01, 0.06 * k, 0.12 * k]));
    case 'bazaar': return G(P(cyl(10), base, [0, 0.1 * k, 0], [0.38 * k, 0.2 * k, 0.38 * k]), P(sph(10, 6), mat(A, { rough: 0.4 }), [0, 0.22 * k, 0], [0.36 * k, 0.24 * k, 0.36 * k]),
      ...[0, 1].map(j => P(rbox(0.04), mat(['#8a6a3a', '#5a7a8a'][j], { rough: 0.6 }), [(j ? -0.26 : 0.28) * k, 0.06 * k, (j ? 0.16 : -0.12) * k], [0.16 * k, 0.12 * k, 0.1 * k], { r: [0, j, 0] })));
    case 'machine': return G(P(rbox(0.02), metal, [0, 0.24 * k, 0], [0.26 * k, 0.48 * k, 0.26 * k]),
      ...[0.12, 0.26, 0.4].map(y => P(rbox(0.01), glow, [0, y * k, 0.135 * k], [0.2 * k, 0.015, 0.01])), P(rbox(0.02), metal, [0.2 * k, 0.1 * k, 0.1 * k], [0.14 * k, 0.2 * k, 0.14 * k]));
    case 'precursor': return G(P(taper(0.3, 1), mat(B, { metal: 0.4, rough: 0.3 }), [0, 0.32 * k, 0], [0.18 * k, 0.64 * k, 0.18 * k]),
      spin(at(P(torus(0.05, 28), glow, [0, 0, 0], 0.36 * k, { r: [H, 0, 0] }), 0, 0.42 * k, 0), 0.4 + i * 0.1, 'z'), P(hex(), base, [0, 0.03, 0], [0.4 * k, 0.06, 0.4 * k]));
    case 'ethereal': return G(P(cone(6), mat(B, { rough: 0.3, opacity: 0.85 }), [0, 0.2 * k, 0], [0.12 * k, 0.4 * k, 0.12 * k], { r: [Math.PI, 0, 0] }),
      bob(at(P(sph(10, 8), M.teamGlow(A, 2.6), [0, 0, 0], 0.16 * k), 0, 0.52 * k, 0), 0.03, 1 + i * 0.2),
      spin(at(P(torus(0.04, 24), mat(A, { emissive: A, glow: 1.2, opacity: 0.8 }), [0, 0, 0], 0.32 * k, { r: [H, 0, 0] }), 0, 0.52 * k, 0), 0.6, 'y'));
    case 'lumen': return G(P(cyl(6, 0.4), base, [0, 0.16 * k, 0], [0.05 * k, 0.32 * k, 0.05 * k]),
      ...[[0, 0.38, 0, 0.18], [0.14, 0.26, 0.06, 0.11], [-0.12, 0.24, -0.08, 0.1]].map(([x, y, z, r], j) => pulse(P(sph(8, 6), M.teamGlow(A, 2.8), [x * k, y * k, z * k], r * k), 0.7 + j * 0.3)));
    case 'nomad': return G(P(cone(6), mat(A, { rough: 0.85 }), [0, 0.16 * k, 0], [0.4 * k, 0.32 * k, 0.4 * k]),
      P(cyl(8), mat('#9a9a9a', { metal: 0.5 }), [0.24 * k, 0.18 * k, 0.12 * k], [0.1 * k, 0.36 * k, 0.1 * k]), P(sph(8, 6), mat('#b0b0b0', { metal: 0.5 }), [0.24 * k, 0.38 * k, 0.12 * k], 0.1 * k));
    case 'warren': return G(P(sph(8, 6), base, [0, 0.08 * k, 0], [0.46 * k, 0.3 * k, 0.46 * k]), P(sph(6, 4), mat('#141010'), [0.18 * k, 0.07 * k, 0], [0.12 * k, 0.12 * k, 0.12 * k]),
      ...[0, 1, 2].map(j => P(oct(), glow, [Math.cos(j * 2.2) * 0.2 * k, 0.2 * k, Math.sin(j * 2.2) * 0.2 * k], 0.06 * k)));
    case 'titan': return G(...[[0, 0], [0.22, 0.1], [-0.2, 0.08]].map(([x, z], j) => P(rbox(0.04), mat(B, { rough: 0.85 }), [x * k, (j ? 0.2 : 0.32) * k, z * k], [0.12 * k, (j ? 0.4 : 0.64) * k, 0.12 * k])),
      P(rbox(0.04), mat(B, { rough: 0.85 }), [0, 0.6 * k, 0.05 * k], [0.56 * k, 0.08 * k, 0.12 * k]), P(rbox(0.02), glow, [0, 0.42 * k, 0.07 * k], [0.06 * k, 0.06 * k, 0.01]));
  }
}
/** A civilization's city on one hex: a landmark, a ring of its own structures, and (capitals) a statue of one of its people. */
export function alienCityModel(fid: string, capital: boolean, seed: number): THREE.Group {
  const S = CITY_STYLE[fid] ?? { style: 'machine', base: '#555', accent: FACTION_MAP[fid]?.color ?? '#fff' };
  const g = G(P(hex(), mat(S.base, { rough: 0.9 }), [0, 0.02, 0], [1.55, 0.04, 1.55]));
  g.add(cityPiece(S.style, S.base, S.accent, true, 0));
  const n = capital ? 7 : 4;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (seed % 7) * 0.3, rr = 0.48 + ((seed + i * 13) % 5) * 0.03;
    const p = cityPiece(S.style, S.base, S.accent, false, i + 1);
    p.scale.setScalar(0.75 + ((seed + i * 7) % 4) * 0.1);
    g.add(at(p, Math.cos(a) * rr, 0, Math.sin(a) * rr, -a));
  }
  if (capital && ALIENS[`a_${fid}_inf`]) {   // a statue of one of their people on a plinth beside the landmark
    const statue = staticModel(ALIENS, `a_${fid}_inf`, 1.1); statue.scale.setScalar(0.55); statue.position.set(0.28, 0.08, 0.28);
    statue.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.material = mat(S.accent, { metal: 0.6, rough: 0.35 }); });
    g.add(P(cyl(8), mat(S.base, { rough: 0.6 }), [0.28, 0.04, 0.28], [0.16, 0.08, 0.16]), statue);
  }
  return g;
}
