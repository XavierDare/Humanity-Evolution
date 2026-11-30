// Procedural low-poly models for every unit, building and station module.
import * as THREE from 'three';

const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function mat(color: string | number, opts: { emissive?: string | number; metal?: number; rough?: number; opacity?: number } = {}) {
  const key = `${color}|${opts.emissive ?? ''}|${opts.metal ?? ''}|${opts.rough ?? ''}|${opts.opacity ?? ''}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color, flatShading: true, metalness: opts.metal ?? 0.25, roughness: opts.rough ?? 0.7,
      emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.emissive ? 1.2 : 0,
      transparent: opts.opacity !== undefined, opacity: opts.opacity ?? 1,
    });
    matCache.set(key, m);
  }
  return m;
}

const g = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
  cyl6: new THREE.CylinderGeometry(0.5, 0.5, 1, 6),
  cone: new THREE.ConeGeometry(0.5, 1, 8),
  sph: new THREE.SphereGeometry(0.5, 10, 8),
  dome: new THREE.SphereGeometry(0.5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
  torus: new THREE.TorusGeometry(0.5, 0.08, 6, 20),
  oct: new THREE.OctahedronGeometry(0.5),
  capsule: new THREE.CapsuleGeometry(0.25, 0.5, 3, 6),
  halfcyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10, 1, false, 0, Math.PI),
};

type Geo = keyof typeof g;
function part(geo: Geo, color: string | number, x: number, y: number, z: number, sx: number, sy: number, sz: number, opts: Parameters<typeof mat>[1] & { rx?: number; ry?: number; rz?: number } = {}) {
  const m = new THREE.Mesh(g[geo], mat(color, opts));
  m.position.set(x, y, z); m.scale.set(sx, sy, sz);
  if (opts.rx) m.rotation.x = opts.rx; if (opts.ry) m.rotation.y = opts.ry; if (opts.rz) m.rotation.z = opts.rz;
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
const grp = (...parts: THREE.Object3D[]) => { const G = new THREE.Group(); for (const p of parts) G.add(p); return G; };

const DARK = '#2a2f36', METAL = '#8b939c', GLASS = '#9fe0ff', RUST = '#8a5a3a', GLOW = '#4fe3ff';

// ------------------------------------------------------------ people & vehicles
function soldier(color: string, x: number, z: number, bulky = false) {
  const s = bulky ? 1.4 : 1;
  return grp(
    part('capsule', color, x, 0.17 * s, z, 0.22 * s, 0.22 * s, 0.22 * s),
    part('sph', '#e0c8a8', x, 0.34 * s, z, 0.09 * s, 0.09 * s, 0.09 * s),
    part('box', DARK, x + 0.06 * s, 0.2 * s, z, 0.03, 0.03, 0.18 * s),
  );
}
function wheels(G: THREE.Group, len: number, wid: number, n: number, y = 0.05, r = 0.06) {
  for (let i = 0; i < n; i++) for (const side of [-1, 1]) {
    G.add(part('cyl', '#1b1d20', -len / 2 + (len * i) / Math.max(1, n - 1), y, (side * wid) / 2, r * 2, 0.04, r * 2, { rx: Math.PI / 2 }));
  }
}
function truck(color: string, cargo: boolean, gun: boolean) {
  const G = grp(
    part('box', color, -0.12, 0.1, 0, 0.45, 0.1, 0.2),
    part('box', color, 0.14, 0.15, 0, 0.14, 0.14, 0.19),
    part('box', GLASS, 0.21, 0.18, 0, 0.02, 0.06, 0.16),
  );
  if (cargo) G.add(part('box', '#6b7a5a', -0.12, 0.2, 0, 0.36, 0.14, 0.2));
  if (gun) G.add(part('cyl', DARK, -0.1, 0.22, 0, 0.08, 0.08, 0.08), part('box', DARK, 0.02, 0.24, 0, 0.26, 0.025, 0.025));
  wheels(G, 0.4, 0.22, 3);
  return G;
}

export function unitModel(key: string, color: string): THREE.Group {
  switch (key) {
    case 'infantry': return grp(soldier(color, 0.12, 0), soldier(color, -0.08, 0.12), soldier(color, -0.08, -0.12));
    case 'recon': { const G = grp(soldier(color, 0.08, 0.05), soldier(color, -0.08, -0.06)); G.add(part('box', '#ccc', 0.08, 0.5, 0.05, 0.01, 0.2, 0.01)); return G; }
    case 'exo': return grp(soldier(color, 0.1, 0.05, true), soldier(color, -0.12, -0.08, true));
    case 'xinfantry': return grp(...[[0.12, 0], [-0.08, 0.12], [-0.08, -0.12]].map(([x, z]) => grp(
      part('cone', color, x, 0.22, z, 0.14, 0.4, 0.14), part('sph', color, x, 0.46, z, 0.12, 0.08, 0.12, { emissive: color }))));
    case 'rover': { const G = grp(part('box', color, 0, 0.12, 0, 0.36, 0.08, 0.22), part('box', GLASS, 0.08, 0.19, 0, 0.12, 0.06, 0.16),
      part('cyl', '#ccc', -0.1, 0.3, 0.06, 0.012, 0.2, 0.012), part('sph', '#ccc', -0.1, 0.4, 0.06, 0.05, 0.05, 0.05)); wheels(G, 0.3, 0.26, 3, 0.06, 0.06); return G; }
    case 'hauler': return truck(color, true, false);
    case 'guntruck': return truck(color, false, true);
    case 'technical': return truck(RUST, false, true);
    case 'settler': { const G = grp(part('box', color, 0.2, 0.14, 0, 0.16, 0.16, 0.2), part('box', '#d8d0c0', -0.08, 0.15, 0, 0.38, 0.16, 0.22),
      part('dome', GLASS, -0.08, 0.23, 0, 0.18, 0.12, 0.18)); wheels(G, 0.5, 0.24, 4); return G; }
    case 'tank': { const G = grp(part('box', color, 0, 0.1, 0, 0.46, 0.12, 0.28), part('box', color, -0.02, 0.2, 0, 0.22, 0.09, 0.2),
      part('cyl', DARK, 0.22, 0.21, 0, 0.03, 0.4, 0.03, { rz: Math.PI / 2 }), part('box', '#1b1d20', 0, 0.05, 0.15, 0.48, 0.08, 0.05), part('box', '#1b1d20', 0, 0.05, -0.15, 0.48, 0.08, 0.05)); return G; }
    case 'boat': return grp(part('box', color, 0, 0.06, 0, 0.5, 0.08, 0.18), part('cone', color, 0.3, 0.06, 0, 0.18, 0.12, 0.08, { rz: -Math.PI / 2 }),
      part('box', '#ddd', -0.05, 0.14, 0, 0.16, 0.08, 0.12), part('box', DARK, 0.12, 0.13, 0, 0.16, 0.025, 0.025));
    case 'barge': return grp(part('box', color, 0, 0.05, 0, 0.62, 0.06, 0.24), ...[-0.18, 0, 0.18].map((x, i) => part('box', ['#c0392b', '#2980b9', '#d4ac0d'][i], x, 0.13, 0, 0.15, 0.1, 0.18)),
      part('box', '#ddd', -0.3, 0.14, 0, 0.06, 0.14, 0.12));
    case 'hover': return grp(part('cyl', DARK, 0, 0.05, 0, 0.5, 0.06, 0.34), part('box', color, 0, 0.14, 0, 0.36, 0.1, 0.24), part('box', DARK, 0.12, 0.22, 0, 0.18, 0.025, 0.025),
      part('cyl', '#555', -0.18, 0.22, 0, 0.12, 0.04, 0.12, { rz: Math.PI / 2 }));
    case 'beast': return grp(part('sph', color, 0, 0.2, 0, 0.38, 0.2, 0.2), part('sph', color, 0.22, 0.26, 0, 0.14, 0.12, 0.12),
      ...[[0.1, 0.08], [0.1, -0.08], [-0.12, 0.08], [-0.12, -0.08]].map(([x, z]) => part('cyl', color, x, 0.08, z, 0.04, 0.16, 0.04)),
      part('cone', '#eee', 0.3, 0.27, 0.04, 0.03, 0.08, 0.03, { rz: -1.2 }), part('cone', '#eee', 0.3, 0.27, -0.04, 0.03, 0.08, 0.03, { rz: -1.2 }));
    case 'drone': return grp(part('oct', '#3a3f48', 0, 0.35, 0, 0.26, 0.3, 0.26, { metal: 0.8 }), part('sph', '#3ef0c0', 0.1, 0.38, 0, 0.07, 0.07, 0.07, { emissive: '#3ef0c0' }),
      part('torus', '#3ef0c0', 0, 0.2, 0, 0.3, 0.3, 0.3, { emissive: '#1a8a70', rx: Math.PI / 2 }));
    case 'leviathan': return grp(...[0, 1, 2, 3].map(i => part('sph', color, 0.24 - i * 0.16, 0.05 + (i % 2) * 0.04, 0, 0.2 - i * 0.03, 0.14, 0.16 - i * 0.02)),
      part('cone', color, 0.36, 0.08, 0, 0.08, 0.16, 0.1, { rz: -Math.PI / 2 }));
    case 'walker': return grp(part('box', color, 0, 0.32, 0, 0.26, 0.14, 0.2, { metal: 0.6 }), part('sph', color, 0.12, 0.34, 0, 0.08, 0.08, 0.08, { emissive: color }),
      ...[[0.08, 0.08], [0.08, -0.08], [-0.08, 0.08], [-0.08, -0.08]].map(([x, z]) => part('cyl', DARK, x, 0.13, z, 0.03, 0.26, 0.03)));
    case 'xboat': return grp(part('sph', color, 0, 0.06, 0, 0.5, 0.1, 0.18), part('cone', color, 0, 0.18, 0, 0.1, 0.24, 0.1, { emissive: color }));
    // ---------------- spacecraft (scaled up by the space views)
    case 'probe': return grp(part('sph', METAL, 0, 0, 0, 0.12, 0.12, 0.12, { metal: 0.8 }), part('box', '#2a4a8a', 0.2, 0, 0, 0.24, 0.01, 0.1), part('box', '#2a4a8a', -0.2, 0, 0, 0.24, 0.01, 0.1),
      part('cone', '#ddd', 0, 0.12, 0, 0.12, 0.06, 0.12, { rx: Math.PI }));
    case 'lifter': return grp(part('cyl', '#e8e8e8', 0, 0, 0, 0.16, 0.42, 0.16, { rz: Math.PI / 2 }), part('cone', color, 0.3, 0, 0, 0.16, 0.18, 0.16, { rz: -Math.PI / 2 }),
      part('box', color, -0.18, 0, 0, 0.1, 0.02, 0.32), part('sph', '#ff9a40', -0.24, 0, 0, 0.08, 0.08, 0.08, { emissive: '#ff7a20' }));
    case 'lander': return grp(part('dome', '#e8e8e8', 0, 0, 0, 0.36, 0.26, 0.36), part('cyl', color, 0, -0.03, 0, 0.38, 0.06, 0.38),
      ...[0, 1, 2, 3].map(i => part('cyl', METAL, Math.cos(i * 1.57) * 0.18, -0.1, Math.sin(i * 1.57) * 0.18, 0.02, 0.16, 0.02)));
    case 'corvette': return grp(part('box', color, 0, 0, 0, 0.5, 0.08, 0.14, { metal: 0.6 }), part('cone', color, 0.3, 0, 0, 0.1, 0.14, 0.08, { rz: -Math.PI / 2 }),
      part('cyl', DARK, 0.1, 0.07, 0, 0.02, 0.5, 0.02, { rz: Math.PI / 2 }), part('sph', GLOW, -0.27, 0, 0, 0.06, 0.06, 0.06, { emissive: GLOW }));
    case 'freighter': return grp(part('box', METAL, 0, 0, 0, 0.7, 0.04, 0.04), ...[-0.2, -0.05, 0.1].map((x, i) => part('box', ['#c0392b', '#2980b9', '#d4ac0d'][i], x, 0, 0, 0.13, 0.14, 0.14)),
      part('box', color, 0.3, 0, 0, 0.12, 0.1, 0.1), part('sph', '#ff9a40', -0.36, 0, 0, 0.07, 0.07, 0.07, { emissive: '#ff7a20' }));
    case 'gunship': return grp(part('cone', color, 0, 0, 0, 0.3, 0.7, 0.16, { rz: -Math.PI / 2, metal: 0.6 }), part('box', DARK, 0.05, 0.08, 0, 0.3, 0.03, 0.03),
      part('box', DARK, 0.05, -0.08, 0, 0.3, 0.03, 0.03), part('sph', GLOW, -0.36, 0, 0, 0.08, 0.08, 0.08, { emissive: GLOW }));
    case 'foldscout': return grp(part('cone', '#e0e0e0', 0, 0, 0, 0.12, 0.5, 0.12, { rz: -Math.PI / 2 }), part('torus', '#b48cff', -0.08, 0, 0, 0.3, 0.3, 0.3, { emissive: '#6a3aa0', ry: Math.PI / 2 }));
    case 'foldfreighter': return grp(part('box', METAL, 0, 0, 0, 0.8, 0.05, 0.05), ...[-0.25, -0.08, 0.09].map(x => part('box', '#d4ac0d', x, 0, 0, 0.15, 0.16, 0.16)),
      part('torus', '#b48cff', 0.3, 0, 0, 0.3, 0.3, 0.3, { emissive: '#6a3aa0', ry: Math.PI / 2 }));
    case 'colonyship': return grp(part('cyl', '#e8e8e8', 0, 0, 0, 0.3, 0.8, 0.3, { rz: Math.PI / 2 }), part('torus', color, 0, 0, 0, 0.5, 0.5, 0.5, { ry: Math.PI / 2 }),
      part('dome', GLASS, 0.4, 0, 0, 0.26, 0.2, 0.26, { rz: -Math.PI / 2 }), part('torus', '#b48cff', -0.4, 0, 0, 0.36, 0.36, 0.36, { emissive: '#6a3aa0', ry: Math.PI / 2 }));
    case 'frigate': return grp(part('cone', color, 0, 0, 0, 0.36, 0.9, 0.2, { rz: -Math.PI / 2, metal: 0.6 }), part('box', DARK, 0.1, 0.1, 0.06, 0.5, 0.03, 0.03), part('box', DARK, 0.1, 0.1, -0.06, 0.5, 0.03, 0.03),
      part('torus', '#b48cff', -0.36, 0, 0, 0.36, 0.36, 0.36, { emissive: '#6a3aa0', ry: Math.PI / 2 }));
    case 'dreadnought': return grp(part('box', color, 0, 0, 0, 1.4, 0.24, 0.36, { metal: 0.6 }), part('cone', color, 0.84, 0, 0, 0.3, 0.3, 0.24, { rz: -Math.PI / 2 }),
      part('cyl', DARK, 0.3, 0.16, 0, 0.06, 1.3, 0.06, { rz: Math.PI / 2 }), part('box', '#555', -0.3, 0.2, 0, 0.3, 0.16, 0.2),
      part('torus', '#b48cff', -0.76, 0, 0, 0.6, 0.6, 0.6, { emissive: '#6a3aa0', ry: Math.PI / 2 }));
    case 'reaver': return grp(part('oct', RUST, 0, 0, 0, 0.6, 0.2, 0.3, { metal: 0.5 }), ...[-0.15, 0.15].map(z => part('cone', '#444', 0.1, 0, z, 0.05, 0.3, 0.05, { rz: -Math.PI / 2 })),
      part('sph', '#ff4020', -0.3, 0, 0, 0.08, 0.08, 0.08, { emissive: '#ff4020' }));
    case 'xcruiser': return grp(part('sph', color, 0, 0, 0, 0.9, 0.24, 0.4, { metal: 0.5 }), part('torus', color, -0.1, 0, 0, 0.6, 0.6, 0.6, { emissive: color, rx: Math.PI / 2 }),
      part('cone', color, 0.5, 0, 0, 0.12, 0.4, 0.12, { rz: -Math.PI / 2, emissive: color }));
    case 'xtrader': return grp(part('sph', color, 0, 0, 0, 0.6, 0.3, 0.3), ...[-0.2, 0.05].map(x => part('cyl', '#d4ac0d', x, 0, 0.22, 0.12, 0.12, 0.12)));
    default: return grp(part('box', color, 0, 0.15, 0, 0.3, 0.3, 0.3));
  }
}

// ------------------------------------------------------------ buildings (fit within a hex of radius 1)
export function buildingModel(key: string, accent: string): THREE.Group {
  const C = accent;
  switch (key) {
    case 'bunker': return grp(part('dome', '#7d8a8f', 0, 0, 0, 1.2, 0.55, 1.2), part('box', '#5d6a6f', 0.45, 0.12, 0, 0.3, 0.24, 0.5),
      part('box', DARK, 0.6, 0.1, 0, 0.02, 0.18, 0.3), part('cyl', METAL, -0.2, 0.6, 0.1, 0.03, 0.6, 0.03), part('sph', C, -0.2, 0.92, 0.1, 0.07, 0.07, 0.07, { emissive: C }));
    case 'hub': return grp(part('dome', '#d8d8d0', 0, 0, 0, 0.7, 0.4, 0.7), part('cyl6', '#555', 0.42, 0.02, 0.3, 0.42, 0.04, 0.42), part('cyl', C, 0, 0.35, 0, 0.12, 0.08, 0.12, { emissive: C }));
    case 'hab': return grp(part('box', '#b8b4aa', 0, 0.22, 0, 0.6, 0.44, 0.5), part('box', '#a8a49a', 0.1, 0.55, 0, 0.4, 0.22, 0.4), part('box', GLASS, 0.31, 0.25, 0, 0.01, 0.06, 0.4, { emissive: '#ffd27a' }));
    case 'farm': return grp(part('dome', GLASS, -0.22, 0, 0.18, 0.4, 0.32, 0.4, { opacity: 0.7 }), part('dome', GLASS, 0.24, 0, -0.1, 0.46, 0.36, 0.46, { opacity: 0.7 }),
      part('sph', '#4caf50', -0.22, 0.05, 0.18, 0.3, 0.12, 0.3), part('sph', '#4caf50', 0.24, 0.05, -0.1, 0.34, 0.14, 0.34));
    case 'reclaimer': return grp(...[[-0.2, 0], [0.2, 0.1]].map(([x, z]) => part('cyl', '#9ab0c0', x, 0.28, z, 0.3, 0.56, 0.3)), part('cyl', '#5fb8ff', 0, 0.12, -0.25, 0.4, 0.04, 0.4, { opacity: 0.8 }));
    case 'scavyard': return grp(part('cone', '#7a6a5a', -0.2, 0.12, 0.15, 0.4, 0.24, 0.4), part('cone', '#8a7a6a', 0.2, 0.1, -0.2, 0.3, 0.2, 0.3),
      part('box', '#d4ac0d', 0.25, 0.4, 0.2, 0.04, 0.8, 0.04), part('box', '#d4ac0d', 0.05, 0.78, 0.2, 0.45, 0.04, 0.04));
    case 'mine': return grp(part('cyl', '#3a3028', 0, 0.02, 0, 0.9, 0.04, 0.9), part('box', METAL, 0.1, 0.4, 0, 0.04, 0.8, 0.04), part('box', METAL, -0.1, 0.4, 0, 0.04, 0.8, 0.04),
      part('box', METAL, 0, 0.8, 0, 0.3, 0.05, 0.06), part('cyl', '#555', 0, 0.75, 0, 0.12, 0.06, 0.12, { rx: Math.PI / 2 }), part('cone', '#c27c4e', -0.3, 0.1, 0.25, 0.25, 0.2, 0.25));
    case 'extractor': return grp(part('cyl', '#8a7aa0', 0, 0.35, 0, 0.24, 0.7, 0.24), part('cone', '#d58cff', 0, 0.8, 0, 0.18, 0.2, 0.18, { emissive: '#7a3aa0' }), part('box', '#666', 0.25, 0.1, 0, 0.3, 0.2, 0.3));
    case 'salvageyard': return grp(part('oct', '#2a3a3a', -0.15, 0.2, 0.1, 0.5, 0.3, 0.35, { metal: 0.8 }), part('sph', '#3ef0c0', -0.15, 0.25, 0.1, 0.1, 0.1, 0.1, { emissive: '#3ef0c0' }),
      part('box', '#d4ac0d', 0.3, 0.45, -0.1, 0.04, 0.9, 0.04), part('box', '#d4ac0d', 0.1, 0.88, -0.1, 0.45, 0.04, 0.04));
    case 'derrick': return grp(part('cone', '#4a4a4a', 0, 0.45, 0, 0.36, 0.9, 0.36, { opacity: 0.9 }), part('cyl', '#ff8a4c', 0.3, 0.15, 0.2, 0.25, 0.3, 0.25));
    case 'exotictap': return grp(part('cyl', DARK, 0, 0.3, 0, 0.3, 0.6, 0.3), part('oct', '#ff5fd2', 0, 0.85, 0, 0.22, 0.3, 0.22, { emissive: '#ff5fd2' }), part('torus', '#ff5fd2', 0, 0.6, 0, 0.5, 0.5, 0.5, { emissive: '#a03a80', rx: Math.PI / 2 }));
    case 'recycler': return grp(part('box', '#7a7068', 0, 0.2, 0, 0.6, 0.4, 0.45), part('cyl', '#555', 0.2, 0.55, 0.1, 0.1, 0.4, 0.1), part('cone', '#a8957a', -0.35, 0.1, -0.2, 0.2, 0.2, 0.2));
    case 'smelter': return grp(part('box', '#5a5048', 0, 0.22, 0, 0.6, 0.44, 0.5), part('cyl', '#4a4038', 0.2, 0.7, 0.1, 0.14, 0.6, 0.14), part('sph', '#ff7a20', 0.2, 1.0, 0.1, 0.1, 0.1, 0.1, { emissive: '#ff5a10' }));
    case 'fabricator': return grp(part('box', '#c0c8d0', 0, 0.2, 0, 0.6, 0.4, 0.5), part('dome', '#ffd166', 0, 0.4, 0, 0.3, 0.2, 0.3, { emissive: '#7a5a10' }));
    case 'refinery': return grp(...[-0.25, 0, 0.25].map(x => part('cyl', '#d0d0d0', x, 0.3, 0, 0.18, 0.6, 0.18)), part('box', '#ff8a4c', 0, 0.45, 0, 0.6, 0.03, 0.03));
    case 'solar': { const G = grp(); for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) G.add(part('box', '#1d3a6e', -0.3 + i * 0.3, 0.18, -0.15 + j * 0.3, 0.26, 0.02, 0.24, { rz: 0.4, metal: 0.8, rough: 0.3 }));
      G.add(part('box', METAL, 0, 0.08, 0, 0.8, 0.02, 0.02)); return G; }
    case 'geothermal': return grp(part('cyl', '#b0a090', 0, 0.35, 0, 0.5, 0.7, 0.5), part('sph', '#ffffff', 0, 0.85, 0, 0.5, 0.25, 0.5, { opacity: 0.4 }));
    case 'reactor': return grp(...[-0.22, 0.22].map(x => part('cyl', '#c8c0b8', x, 0.4, 0, 0.36, 0.8, 0.36)), part('dome', '#999', 0, 0, 0.3, 0.3, 0.3, 0.3), part('sph', '#fff', 0.22, 0.9, 0, 0.3, 0.2, 0.3, { opacity: 0.4 }));
    case 'fusion': return grp(part('torus', METAL, 0, 0.25, 0, 0.9, 0.9, 1.6, { rx: Math.PI / 2 }), part('sph', '#9fe0ff', 0, 0.25, 0, 0.2, 0.2, 0.2, { emissive: '#4fb0ff' }));
    case 'zpt': return grp(part('cyl6', DARK, 0, 0.2, 0, 0.6, 0.4, 0.6), part('sph', '#e0b0ff', 0, 0.7, 0, 0.35, 0.35, 0.35, { emissive: '#c080ff' }));
    case 'lab': return grp(part('box', '#d8dce0', 0, 0.2, 0, 0.6, 0.4, 0.5), part('dome', '#c0c8d0', 0.1, 0.4, 0, 0.36, 0.3, 0.36), part('cyl', '#ccc', -0.2, 0.6, 0, 0.02, 0.4, 0.02));
    case 'xenolab': return grp(part('box', '#2a3a3a', 0, 0.2, 0, 0.6, 0.4, 0.5), part('dome', '#3ef0c0', 0, 0.4, 0, 0.44, 0.34, 0.44, { emissive: '#1a7a60', opacity: 0.85 }));
    case 'observatory': return grp(part('cyl', '#e0e0e0', 0, 0.2, 0, 0.5, 0.4, 0.5), part('dome', '#e0e0e0', 0, 0.4, 0, 0.5, 0.4, 0.5), part('cyl', '#333', 0.15, 0.6, 0, 0.08, 0.4, 0.08, { rz: -0.8 }));
    case 'warehouse': return grp(part('box', '#8a8070', 0, 0.2, 0, 0.8, 0.4, 0.5), part('halfcyl', '#7a7060', 0, 0.4, 0, 0.5, 0.8, 0.5, { rz: Math.PI / 2, ry: Math.PI / 2 }));
    case 'depot': return grp(...[[-0.25, -0.15, '#c0392b'], [0.05, -0.15, '#2980b9'], [-0.1, 0.2, '#d4ac0d'], [0.3, 0.15, '#27ae60']].map(([x, z, c]) => part('box', c as string, x as number, 0.11, z as number, 0.28, 0.22, 0.2)),
      part('box', '#d4ac0d', 0.35, 0.4, -0.25, 0.04, 0.8, 0.04));
    case 'distcenter': return grp(part('box', '#5fb8ff', 0, 0.25, 0, 0.9, 0.5, 0.6), part('box', '#2a5a8a', 0, 0.55, 0, 0.7, 0.1, 0.4), part('cyl', '#ccc', 0.4, 0.7, 0.2, 0.02, 0.4, 0.02));
    case 'barracks': return grp(part('halfcyl', '#6b7a5a', 0, 0, 0, 0.6, 0.9, 0.6, { rz: Math.PI / 2, ry: Math.PI / 2 }), part('box', '#555', 0, 0.45, 0.3, 0.02, 0.3, 0.02), part('box', C, 0.08, 0.55, 0.3, 0.16, 0.1, 0.01));
    case 'vehiclebay': return grp(part('box', '#7a7a70', 0, 0.25, 0, 0.9, 0.5, 0.6), part('box', DARK, 0.46, 0.18, 0, 0.02, 0.3, 0.4), part('box', '#d4ac0d', 0, 0.52, 0, 0.92, 0.04, 0.62));
    case 'navaldock': return grp(part('box', '#7a6a5a', 0, 0.06, 0, 0.9, 0.08, 0.3), part('box', '#7a6a5a', 0.35, 0.06, 0.3, 0.2, 0.08, 0.5), part('box', '#555', -0.2, 0.3, 0, 0.3, 0.4, 0.3));
    case 'launch': return grp(part('cyl6', '#555', 0, 0.04, 0, 1.4, 0.08, 1.4), part('box', '#c0392b', 0.3, 0.7, 0, 0.1, 1.4, 0.1), part('box', '#c0392b', 0.18, 1.0, 0, 0.25, 0.04, 0.04),
      part('cyl', '#eee', 0, 0.55, 0, 0.16, 0.9, 0.16), part('cone', C, 0, 1.12, 0, 0.16, 0.25, 0.16));
    case 'turret': return grp(part('cyl6', '#555', 0, 0.12, 0, 0.5, 0.24, 0.5), part('box', '#6a6a6a', 0, 0.3, 0, 0.28, 0.14, 0.24), part('box', DARK, 0.28, 0.32, 0, 0.5, 0.05, 0.05));
    case 'sensor': return grp(part('cyl', METAL, 0, 0.6, 0, 0.06, 1.2, 0.06), part('dome', '#ddd', 0, 1.2, 0, 0.36, 0.2, 0.36, { rx: 0.6 }), part('sph', C, 0, 1.3, 0, 0.05, 0.05, 0.05, { emissive: C }));
    case 'terraformer': return grp(part('cyl', '#9ab0a0', 0, 0.8, 0, 0.4, 1.6, 0.4), part('torus', '#8fd16a', 0, 1.3, 0, 0.7, 0.7, 0.7, { emissive: '#4a8a30', rx: Math.PI / 2 }),
      part('sph', '#cfefff', 0, 1.8, 0, 0.6, 0.3, 0.6, { opacity: 0.4 }));
    case 'xcapital': return grp(...[[0, 0, 1.4], [0.35, 0.2, 0.9], [-0.3, 0.25, 1.0], [0.1, -0.35, 0.8], [-0.35, -0.2, 0.7]].map(([x, z, h]) =>
      part('cone', C, x, h / 2, z, 0.3, h, 0.3, { metal: 0.4 })), part('sph', C, 0, 1.45, 0, 0.14, 0.14, 0.14, { emissive: C }), part('cyl6', '#444', 0, 0.05, 0, 1.6, 0.1, 1.6));
    // ---------------- station modules (used around a station core)
    case 'stationcore': return grp(part('cyl', '#d8d8d8', 0, 0, 0, 0.8, 1.6, 0.8, { metal: 0.6 }), part('torus', METAL, 0, 0, 0, 1.4, 1.4, 1.4, { rx: Math.PI / 2 }),
      part('box', '#1d3a6e', 1.6, 0, 0, 1.2, 0.02, 0.5, { metal: 0.8 }), part('box', '#1d3a6e', -1.6, 0, 0, 1.2, 0.02, 0.5, { metal: 0.8 }), part('sph', C, 0, 0.9, 0, 0.12, 0.12, 0.12, { emissive: C }));
    case 'ring': return grp(part('torus', '#e0e0e0', 0, 0, 0, 5, 5, 8, { rx: Math.PI / 2 }));
    case 'shipyard': return grp(part('box', METAL, 0, 0, 0, 1.6, 0.06, 0.06), part('box', METAL, 0, 0.5, 0, 1.6, 0.06, 0.06), part('box', METAL, 0.8, 0.25, 0, 0.06, 0.56, 0.06), part('box', METAL, -0.8, 0.25, 0, 0.06, 0.56, 0.06));
    case 'foldyard': return grp(part('torus', '#b48cff', 0, 0, 0, 2.4, 2.4, 2.4, { emissive: '#6a3aa0' }), part('box', METAL, 0, 0, 0, 2.2, 0.08, 0.08));
    case 'tether': return grp(part('cyl', '#cfefff', 0, -6, 0, 0.05, 12, 0.05, { emissive: '#4a7a9a' }));
    default: return grp(part('box', '#999', 0, 0.2, 0, 0.5, 0.4, 0.5));
  }
}
