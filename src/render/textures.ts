import * as THREE from 'three';
import { BODY_KIND_INFO, getSurface, type BodyDef, type Universe } from '../world/gen';
import { TERRAIN } from '../world/terrain';
import { hashStr, mulberry } from '../world/rng';

const texCache = new Map<string, THREE.Texture>();

function shade(hex: string, f: number) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return `rgb(${Math.round(Math.min(1, c.r) * 255)},${Math.round(Math.min(1, c.g) * 255)},${Math.round(Math.min(1, c.b) * 255)})`;
}

/** Equirectangular planet texture painted from the body's hex surface (fogged where unexplored). */
export function planetTexture(u: Universe, b: BodyDef, explored: (i: number) => boolean, fogKey: string): THREE.Texture {
  const key = `${u.seed}:${b.id}:${fogKey}`;
  const hit = texCache.get(key);
  if (hit) return hit;
  const W = 256, H = 128;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!;
  const rr = mulberry(hashStr(b.id));
  if (!b.w) {
    // gas giant bands
    const [a, z] = BODY_KIND_INFO[b.kind].colors;
    for (let y = 0; y < H; y++) {
      const t = Math.sin(y * 0.18 + rr() * 0.4) * 0.5 + 0.5;
      g.fillStyle = shade(t > 0.5 ? a : z, 0.8 + rr() * 0.35);
      g.fillRect(0, y, W, 1);
    }
    for (let i = 0; i < 3; i++) { g.fillStyle = 'rgba(160,80,50,0.5)'; g.beginPath(); g.ellipse(rr() * W, H * (0.3 + rr() * 0.4), 14, 6, 0, 0, 7); g.fill(); }
  } else {
    const s = getSurface(u, b.id);
    const cw = W / s.w, ch = H / s.h;
    for (let r = 0; r < s.h; r++) for (let c = 0; c < s.w; c++) {
      const i = r * s.w + c;
      const t = s.tiles[i];
      g.fillStyle = explored(i) ? shade(TERRAIN[t.t].color, 0.85 + rr() * 0.3) : shade(TERRAIN[t.t].color, 0.28);
      g.fillRect(Math.floor(c * cw + ((r & 1) ? cw / 2 : 0)) - 1, Math.floor(r * ch), Math.ceil(cw) + 2, Math.ceil(ch) + 1);
    }
    // soften the pixel grid
    g.filter = 'blur(1.5px)';
    g.drawImage(cv, 0, 0);
    g.filter = 'none';
    if (b.id === 'sol:terra') { // smoke and scorch clouds
      for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(60,50,45,${0.15 + rr() * 0.2})`; g.beginPath(); g.ellipse(rr() * W, rr() * H, 6 + rr() * 18, 3 + rr() * 6, 0, 0, 7); g.fill(); }
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  texCache.set(key, tex);
  if (texCache.size > 80) { const first = texCache.keys().next().value!; texCache.get(first)!.dispose(); texCache.delete(first); }
  return tex;
}

let glowTex: THREE.Texture | null = null;
export function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.2, 'rgba(255,255,255,0.6)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.15)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(cv);
  return glowTex;
}

export function starfield(count = 2500, radius = 900): THREE.Points {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
  const r = mulberry(99);
  for (let i = 0; i < count; i++) {
    const th = r() * Math.PI * 2, ph = Math.acos(2 * r() - 1);
    pos.set([radius * Math.sin(ph) * Math.cos(th), radius * Math.cos(ph), radius * Math.sin(ph) * Math.sin(th)], i * 3);
    const b = 0.5 + r() * 0.5;
    col.set([b, b, b * (0.9 + r() * 0.2)], i * 3);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.6, vertexColors: true, sizeAttenuation: false }));
}
