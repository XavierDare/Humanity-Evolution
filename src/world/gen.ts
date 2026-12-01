// Procedural universe: galaxy → systems → bodies (planets, moons, belts) → hex surfaces.
// Everything is derived deterministically from the game seed, so only player changes need saving.
import { hashStr, irange, makeName, makeNoise, mulberry, pick, range, type Rng } from './rng';
import { TERRAIN, type Feature, type Terrain } from './terrain';
import { hexDist, neighbors, type Hex } from './hex';
import { FACTIONS, FACTION_HOME, LANES, SYSTEMS, laneId } from '../data/factions';

export type BodyKind =
  | 'terran' | 'ruined' | 'ocean' | 'jungle' | 'desert' | 'ice' | 'tundra' | 'lava' | 'barren' | 'toxic' | 'crystal'
  | 'gas' | 'asteroid' | 'jump';

export const BODY_KIND_INFO: Record<BodyKind, { name: string; surface: boolean; colors: [string, string] }> = {
  terran: { name: 'Temperate World', surface: true, colors: ['#3f7a4a', '#2a5f8f'] },
  ruined: { name: 'Scorched World', surface: true, colors: ['#6e5d52', '#24506e'] },
  ocean: { name: 'Ocean World', surface: true, colors: ['#2a6f8f', '#123a5c'] },
  jungle: { name: 'Jungle World', surface: true, colors: ['#2f8a6a', '#1f4f5f'] },
  desert: { name: 'Desert World', surface: true, colors: ['#c9a46a', '#9a7a4a'] },
  ice: { name: 'Ice World', surface: true, colors: ['#dfeef5', '#9fb0c8'] },
  tundra: { name: 'Tundra World', surface: true, colors: ['#9fb0a8', '#6b8090'] },
  lava: { name: 'Volcanic World', surface: true, colors: ['#a33a1a', '#3a2a24'] },
  barren: { name: 'Barren Rock', surface: true, colors: ['#8a847e', '#5a5550'] },
  toxic: { name: 'Toxic World', surface: true, colors: ['#b0a050', '#6a7a30'] },
  crystal: { name: 'Crystal World', surface: true, colors: ['#8fd8e8', '#5a7aa8'] },
  gas: { name: 'Gas Giant', surface: false, colors: ['#d8b080', '#a07050'] },
  asteroid: { name: 'Asteroid Belt', surface: true, colors: ['#7a7068', '#5a5048'] },
  jump: { name: 'Fold Point', surface: false, colors: ['#b48cff', '#5a3aa0'] },
};

export interface SystemDef {
  id: string; name: string;
  pos: [number, number, number];
  star: string; starSize: number;
  faction?: string;
  bodies: string[];
  lanes: string[];
}

export interface BodyDef {
  id: string; system: string; name: string; kind: BodyKind;
  parent: string | null;      // moon of
  orbit: number;              // orbit radius (around star, or around parent for moons)
  phase: number;              // fixed orbital angle
  size: number;               // render radius
  w: number; h: number;       // surface grid (0 if none)
  life: boolean;
  homeworldOf?: string;
}

export interface Tile { t: Terrain; f: Feature | null; e: number }
export interface Surface { body: string; w: number; h: number; tiles: Tile[] }

export interface Universe {
  seed: number;
  systems: Record<string, SystemDef>;
  bodies: Record<string, BodyDef>;
  terraHQ: Hex;          // starting bunker
  homeHex: Record<string, Hex>; // faction capitals
}

// every world is twice as wide and tall as before (4x the area): room to explore, expand and fight
const SIZE_GRID: Record<'L' | 'M' | 'S' | 'XS', [number, number]> = { L: [88, 52], M: [68, 40], S: [48, 30], XS: [32, 20] };

// ------------------------------------------------------------------ universe
export function generateUniverse(seed: number): Universe {
  const systems: Record<string, SystemDef> = {};
  const bodies: Record<string, BodyDef> = {};
  const r = mulberry(seed ^ 0x9e3779b9);
  for (const s of SYSTEMS) {
    systems[s.id] = {
      id: s.id, name: s.name,
      pos: [(s.x - 500) / 9, s.id === 'sol' ? 0 : range(r, -8, 8), (s.y - 300) / 9],
      star: s.star, starSize: s.id === 'sol' ? 3 : range(r, 2, 4.5), faction: s.faction, bodies: [], lanes: [],
    };
  }
  for (const [a, b] of LANES) { systems[a].lanes.push(b); systems[b].lanes.push(a); }

  const add = (b: BodyDef) => { bodies[b.id] = b; systems[b.system].bodies.push(b.id); };
  const grid = (sz: keyof typeof SIZE_GRID) => SIZE_GRID[sz];

  // --- Sol (hand-authored)
  const sol: [string, string, BodyKind, number, keyof typeof SIZE_GRID | null, number, string | null, number][] = [
    ['sol:mercury', 'Mercury', 'barren', 10, 'S', 0.9, null, 0.4],
    ['sol:venus', 'Venus', 'toxic', 16, 'M', 1.5, null, 2.2],
    ['sol:terra', 'Terra', 'ruined', 23, 'L', 1.7, null, 4.1],
    ['sol:luna', 'Luna', 'barren', 3.6, 'S', 0.6, 'sol:terra', 1.2],
    ['sol:mars', 'Mars', 'desert', 31, 'M', 1.2, null, 5.6],
    ['sol:ceres', 'Ceres & the Belt', 'asteroid', 39, 'XS', 0.5, null, 0.9],
    ['sol:jupiter', 'Jupiter', 'gas', 50, null, 4.2, null, 2.9],
    ['sol:europa', 'Europa', 'ice', 7, 'S', 0.55, 'sol:jupiter', 0.3],
    ['sol:ganymede', 'Ganymede', 'barren', 9, 'S', 0.65, 'sol:jupiter', 3.3],
    ['sol:saturn', 'Saturn', 'gas', 62, null, 3.6, null, 1.6],
    ['sol:titan', 'Titan', 'tundra', 6.5, 'S', 0.7, 'sol:saturn', 4.6],
  ];
  for (const [id, name, kind, orbit, sz, size, parent, phase] of sol) {
    const [w, h] = sz ? grid(sz) : [0, 0];
    add({ id, system: 'sol', name, kind, parent, orbit, phase, size, w, h, life: id === 'sol:terra' });
  }
  add({ id: 'sol:jump', system: 'sol', name: 'Sol Fold Point', kind: 'jump', parent: null, orbit: 74, phase: 5.4, size: 1, w: 0, h: 0, life: false });

  // --- Other systems (procedural)
  for (const sys of Object.values(systems)) {
    if (sys.id === 'sol') continue;
    const rr = mulberry(seed ^ hashStr(sys.id));
    const fac = FACTIONS.find(f => f.system === sys.id)!;
    const n = irange(rr, 3, 6);
    const homeIdx = irange(rr, 1, Math.min(3, n - 1));
    for (let i = 0; i < n; i++) {
      const orbit = 10 + i * range(rr, 7, 10);
      let kind: BodyKind;
      if (i === homeIdx) kind = FACTION_HOME[fac.id].kind;
      else if (orbit < 15) kind = pick(rr, ['lava', 'barren', 'toxic'] as BodyKind[]);
      else if (orbit > 40) kind = pick(rr, ['gas', 'gas', 'ice', 'asteroid'] as BodyKind[]);
      else kind = pick(rr, ['desert', 'barren', 'tundra', 'ocean', 'toxic', 'asteroid', 'crystal'] as BodyKind[]);
      const id = `${sys.id}:${i}`;
      const sz: keyof typeof SIZE_GRID = kind === 'asteroid' ? 'XS' : i === homeIdx ? 'L' : pick(rr, ['M', 'S'] as const);
      const [w, h] = kind === 'gas' ? [0, 0] : grid(sz);
      const name = i === homeIdx ? FACTION_HOME[fac.id].world : `${sys.name} ${['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'][i]}`;
      add({ id, system: sys.id, name, kind, parent: null, orbit, phase: range(rr, 0, Math.PI * 2),
        size: kind === 'gas' ? range(rr, 2.8, 4.2) : kind === 'asteroid' ? 0.5 : i === homeIdx ? 1.6 : range(rr, 0.6, 1.2),
        w, h, life: i === homeIdx || kind === 'jungle' || kind === 'ocean', homeworldOf: i === homeIdx ? fac.id : undefined });
      const moons = kind === 'gas' ? irange(rr, 1, 2) : kind === 'asteroid' ? 0 : rr() < 0.3 ? 1 : 0;
      for (let m = 0; m < moons; m++) {
        const mk = pick(rr, ['barren', 'ice', 'tundra', 'lava'] as BodyKind[]);
        const [mw, mh] = grid('S');
        add({ id: `${id}m${m}`, system: sys.id, name: `${makeName(rr)}`, kind: mk, parent: id, orbit: (kind === 'gas' ? 6 : 3.5) + m * 2.5,
          phase: range(rr, 0, Math.PI * 2), size: range(rr, 0.4, 0.7), w: mw, h: mh, life: false });
      }
    }
    add({ id: `${sys.id}:jump`, system: sys.id, name: `${sys.name} Fold Point`, kind: 'jump', parent: null, orbit: 10 + n * 9 + 6,
      phase: range(rr, 0, Math.PI * 2), size: 1, w: 0, h: 0, life: false });
  }

  const u: Universe = { seed, systems, bodies, terraHQ: { c: 0, r: 0 }, homeHex: {} };
  const terra = getSurface(u, 'sol:terra');
  u.terraHQ = (terra as any).hq;
  for (const f of FACTIONS) {
    const hb = Object.values(bodies).find(b => b.homeworldOf === f.id)!;
    u.homeHex[f.id] = (getSurface(u, hb.id) as any).hq;
  }
  return u;
}

export const laneKey = laneId;

// ------------------------------------------------------------------ surfaces
const surfaceCache = new Map<string, Surface>();

// ------------------------------------------------------------ terraforming overrides
/** Hexes the player has terraformed ("body:c:r" -> terrain), owned by the current game state. */
let overrides: Record<string, Terrain> = {};
let overrideOwner: object | null = null;
/** Point surfaces at a game's terraformed hexes; switching games regenerates the pristine worlds. */
export function useTerraform(owner: object, map: Record<string, Terrain>) {
  if (owner === overrideOwner) return;
  overrideOwner = owner; overrides = map; surfaceCache.clear();
}
export function terraformTile(u: Universe, body: string, c: number, r: number, t: Terrain) {
  overrides[`${body}:${c}:${r}`] = t;
  const tile = tileAt(getSurface(u, body), c, r);
  tile.t = t; tile.e = TERRAIN[t].h;
}
export function getSurface(u: Universe, bodyId: string): Surface {
  const key = u.seed + ':' + bodyId;
  const hit = surfaceCache.get(key);
  if (hit) return hit;
  const b = u.bodies[bodyId];
  const s = generateSurface(u.seed, b);
  for (const [k, t] of Object.entries(overrides)) {
    const [bd, c, r] = k.split(':').length === 4 ? [k.split(':').slice(0, 2).join(':'), +k.split(':')[2], +k.split(':')[3]] : [k, -1, -1];
    if (bd === bodyId && c >= 0) { const tile = s.tiles[(r as number) * s.w + (c as number)]; if (tile) { tile.t = t; tile.e = TERRAIN[t].h; } }
  }
  surfaceCache.set(key, s);
  return s;
}

export const tileAt = (s: Surface, c: number, r: number) => s.tiles[r * s.w + c];

function classify(kind: BodyKind, e: number, m: number, lat: number, rr: Rng): Terrain {
  const polar = lat > (kind === 'ruined' || kind === 'terran' ? 0.92 : 0.82);
  switch (kind) {
    case 'ruined':
      // a scorched desert world: the seas shrank, most of the land is sand, ash and glass around the dead cities
      if (e < -0.2) return e < -0.32 ? 'deep' : 'shallow';
      if (lat > 0.97) return 'ice';
      if (e > 0.56) return 'mountains';
      if (e > 0.4) return 'hills';
      if (m > 0.42) return 'ruins';
      if (m < -0.52) return 'glass';
      if (m > 0.24) return 'ash';
      if (lat > 0.9) return 'tundra';
      return m > 0.02 && rr() < 0.25 ? 'plains' : 'desert';
    case 'terran':
      if (e < -0.05) return e < -0.2 ? 'deep' : 'shallow';
      if (polar) return 'ice';
      if (e > 0.45) return 'mountains';
      if (e > 0.28) return 'hills';
      if (m > 0.2) return 'forest';
      if (m < -0.25) return 'desert';
      return lat > 0.65 ? 'tundra' : 'grass';
    case 'ocean':
      if (e < 0.2) return e < 0.05 ? 'deep' : 'shallow';
      if (polar) return 'ice';
      return e > 0.4 ? 'hills' : m > 0 ? 'jungle' : 'grass';
    case 'jungle':
      if (e < -0.15) return e < -0.28 ? 'deep' : 'shallow';
      if (e > 0.45) return 'mountains';
      if (e > 0.3) return 'hills';
      return m > -0.2 ? 'jungle' : 'grass';
    case 'desert':
      if (e < -0.35) return 'shallow';
      if (e > 0.42) return 'mountains';
      if (e > 0.22) return 'hills';
      if (polar) return 'ice';
      return m < -0.2 ? 'rock' : 'desert';
    case 'ice': case 'tundra':
      if (kind === 'tundra' && e < -0.25) return 'shallow';
      if (e > 0.42) return 'mountains';
      if (e > 0.25) return 'hills';
      return kind === 'ice' ? (m > -0.1 ? 'ice' : 'tundra') : (m > 0.25 ? 'ice' : 'tundra');
    case 'lava':
      if (e < -0.15) return 'lava';
      if (e > 0.4) return 'mountains';
      return m > 0.2 ? 'crater' : 'rock';
    case 'toxic':
      if (e > 0.4) return 'mountains';
      if (e > 0.22) return 'hills';
      return m > 0 ? 'toxic' : 'rock';
    case 'crystal':
      if (e < -0.2) return 'shallow';
      if (e > 0.35) return 'crystal';
      return m > 0.1 ? 'crystal' : m > -0.2 ? 'desert' : 'rock';
    default:
      if (e > 0.45) return 'mountains';
      if (e > 0.25) return 'hills';
      return m > 0.25 || rr() < 0.1 ? 'crater' : 'rock';
  }
}

function generateSurface(seed: number, b: BodyDef): Surface {
  const { w, h } = b;
  const rr = mulberry(seed ^ hashStr(b.id + ':surf'));
  const n1 = makeNoise(hashStr(b.id + 'e') ^ seed), n2 = makeNoise(hashStr(b.id + 'm') ^ seed);
  const tiles: Tile[] = [];
  const scale = 7;
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const lat = Math.abs(r / (h - 1) - 0.5) * 2;
      const x = (c / w) * scale, y = (r / h) * scale * 0.6;
      let e = n1(x, y, scale, 5) * 1.2;
      const m = n2(x * 1.3 + 9, y * 1.3, scale * 1.3, 3);
      e += 0.08 - lat * lat * 0.05;
      const t = classify(b.kind, e, m, lat, rr);
      tiles.push({ t, f: null, e: Math.max(0, TERRAIN[t].h + (TERRAIN[t].water ? 0 : Math.max(0, e) * 0.5)) });
    }
  }
  const surf: Surface & { hq?: Hex } = { body: b.id, w, h, tiles };
  const land = (c: number, r: number) => !TERRAIN[tiles[r * w + c].t].water && isFinite(TERRAIN[tiles[r * w + c].t].cost);
  const allLand: Hex[] = [];
  for (let r = 1; r < h - 1; r++) for (let c = 1; c < w - 1; c++) if (land(c, r)) allLand.push({ c, r });
  if (!allLand.length) { // all-water world: raise an island at the center
    const c0 = Math.floor(w / 2), r0 = Math.floor(h / 2);
    for (const n of [{ c: c0, r: r0 }, ...neighbors(c0, r0, w, h)]) { tiles[n.r * w + n.c] = { t: 'grass', f: null, e: 0.3 }; allLand.push(n); }
  }
  const put = (hx: Hex, f: Feature) => { const t = tiles[hx.r * w + hx.c]; if (!t.f) t.f = f; };
  const placeNear = (center: Hex, dmin: number, dmax: number, ok: (t: Tile) => boolean = () => true): Hex | null => {
    const cands = allLand.filter(x => { const d = hexDist(x, center); return d >= dmin && d <= dmax && !tiles[x.r * w + x.c].f && ok(tiles[x.r * w + x.c]); });
    return cands.length ? pick(rr, cands) : null;
  };
  // Starting/capital location: a land tile with land neighbours near the middle-west
  const open = (c: number, r: number) => land(c, r) && tiles[r * w + c].t !== 'mountains';
  /** Ground vehicles must be able to drive out: count the open land reachable within a few hexes. */
  const roomy = (x: Hex) => {
    const seen = new Set([x.r * w + x.c]); let frontier = [x];
    for (let step = 0; step < 6 && frontier.length; step++) {
      const next: Hex[] = [];
      for (const f of frontier) for (const n of neighbors(f.c, f.r, w, h)) { const k = n.r * w + n.c; if (!seen.has(k) && open(n.c, n.r)) { seen.add(k); next.push(n); } }
      frontier = next;
    }
    return seen.size >= 45;
  };
  const isGoodHome = (x: Hex) => open(x.c, x.r) && neighbors(x.c, x.r, w, h).filter(n => open(n.c, n.r)).length >= 5 && !['ice', 'crystal'].includes(tiles[x.r * w + x.c].t) && roomy(x);
  const needsHome = b.id === 'sol:terra' || !!b.homeworldOf;
  if (needsHome) {
    const target = { c: Math.floor(w * (b.id === 'sol:terra' ? 0.35 : 0.5)), r: Math.floor(h * 0.5) };
    const sorted = allLand.filter(isGoodHome).sort((a, z) => hexDist(a, target) - hexDist(z, target));
    surf.hq = sorted[0] ?? allLand[0];
    // make capital surroundings buildable
    for (const n of [surf.hq, ...neighbors(surf.hq.c, surf.hq.r, w, h)]) {
      const t = tiles[n.r * w + n.c];
      if (TERRAIN[t.t].water || t.t === 'mountains') { t.t = b.id === 'sol:terra' ? 'plains' : 'grass'; t.e = 0.3; }
    }
  }
  // Resource features scaled by body kind
  const count = Math.round(allLand.length / 14);
  const weights: [Feature, number][] =
    b.kind === 'ruined' ? [['scrap', 4], ['ore', 3], ['rare', 1], ['fuel', 2], ['aquifer', 2], ['flora', 1], ['geo', 1]] :
    b.kind === 'gas' ? [] :
    b.kind === 'asteroid' ? [['ore', 5], ['rare', 3], ['exotic', 1]] :
    b.kind === 'ice' || b.kind === 'tundra' ? [['aquifer', 4], ['fuel', 2], ['ore', 2], ['rare', 1]] :
    b.kind === 'lava' ? [['geo', 4], ['ore', 3], ['rare', 2], ['exotic', 1]] :
    b.kind === 'crystal' ? [['rare', 4], ['exotic', 2], ['ore', 1]] :
    b.kind === 'barren' || b.kind === 'toxic' || b.kind === 'desert' ? [['ore', 4], ['rare', 2], ['fuel', 1], ['exotic', b.kind === 'toxic' ? 1 : 0.3]] :
    [['flora', 4], ['ore', 2], ['aquifer', 2], ['rare', 1], ['fuel', 1]];
  const tot = weights.reduce((a, [, x]) => a + x, 0);
  for (let i = 0; i < count && weights.length; i++) {
    let roll = rr() * tot, f: Feature = weights[0][0];
    for (const [ft, wt] of weights) { roll -= wt; if (roll <= 0) { f = ft; break; } }
    const hx = pick(rr, allLand);
    if (!tiles[hx.r * w + hx.c].f && !(surf.hq && hexDist(hx, surf.hq) < 2)) put(hx, f);
  }
  if (b.id === 'sol:terra') {
    const hq = surf.hq!;
    // guaranteed early resources near home
    const near: [Feature, number, number][] = [['scrap', 2, 3], ['aquifer', 2, 3], ['ore', 3, 5], ['scrap', 3, 6], ['fuel', 4, 7], ['rare', 4, 8], ['geo', 2, 4]];
    for (const [f, a, z] of near) { const x = placeNear(hq, a, z); if (x) put(x, f); }
    // alien wrecks: one close-ish, one far (the mothership: exotics)
    const wreck0 = placeNear(hq, 3, 4); if (wreck0) { put(wreck0, 'salvage'); tiles[wreck0.r * w + wreck0.c].t = 'glass'; }
    const wreck1 = placeNear(hq, 6, 9); if (wreck1) { put(wreck1, 'salvage'); tiles[wreck1.r * w + wreck1.c].t = 'glass'; }
    const wreck2 = placeNear(hq, 9, 14); if (wreck2) { put(wreck2, 'salvage'); tiles[wreck2.r * w + wreck2.c].t = 'glass'; }
    const mother = placeNear(hq, 15, 26); if (mother) { put(mother, 'exotic'); tiles[mother.r * w + mother.c].t = 'glass';
      for (const n of neighbors(mother.c, mother.r, w, h)) if (land(n.c, n.r) && rr() < 0.6) put(n, 'salvage'); }
    for (let i = 0; i < 10; i++) { const x = placeNear(hq, 6 + i * 2, 12 + i * 3); if (x) put(x, 'camp'); }
    for (let i = 0; i < 8; i++) { const x = placeNear(hq, 7, 40); if (x) put(x, 'nest'); }
    // the wider wasteland: more wrecks and deposits further out
    for (let i = 0; i < 5; i++) { const x = placeNear(hq, 12, 40); if (x) { put(x, 'salvage'); tiles[x.r * w + x.c].t = 'glass'; } }
    for (let k = 0; k < 3; k++) for (const f of ['ore', 'scrap', 'fuel', 'rare', 'aquifer', 'geo', 'ore', 'scrap'] as Feature[]) { const x = placeNear(hq, 8, 40); if (x) put(x, f); }
    // ruined cities cluster
    for (let i = 0; i < 11; i++) {
      const x = placeNear(hq, 3, i < 4 ? 16 : 40, t => t.t !== 'ice'); if (!x) continue;
      for (const n of [x, ...neighbors(x.c, x.r, w, h)]) if (land(n.c, n.r) && rr() < 0.7) { const t = tiles[n.r * w + n.c]; t.t = 'ruins'; t.e = 0.34; if (!t.f && rr() < 0.4) t.f = 'scrap'; }
    }
    tiles[hq.r * w + hq.c].f = 'geo';
  } else if (b.life && !b.homeworldOf) {
    for (let i = 0; i < 8; i++) { const x = pick(rr, allLand); if (!tiles[x.r * w + x.c].f) put(x, 'nest'); }
  } else if (b.homeworldOf) {
    for (let i = 0; i < 2; i++) { const x = placeNear(surf.hq!, 6, 20); if (x) put(x, 'nest'); }
    for (const f of ['ore', 'rare', 'flora'] as Feature[]) { const x = placeNear(surf.hq!, 2, 4); if (x) put(x, f); }
  }
  return surf;
}

// ------------------------------------------------------------------ geometry helpers
/** Position of a body in its system scene (moons orbit their parent). */
export function bodyPos(u: Universe, id: string): [number, number, number] {
  const b = u.bodies[id];
  const local: [number, number, number] = [Math.cos(b.phase) * b.orbit, 0, Math.sin(b.phase) * b.orbit];
  if (!b.parent) return local;
  const p = bodyPos(u, b.parent);
  return [p[0] + local[0], 0.3, p[2] + local[2]];
}

export function systemDistance(u: Universe, a: string, b: string) {
  const A = u.systems[a].pos, B = u.systems[b].pos;
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
}

export function bodyDistance(u: Universe, a: string, b: string) {
  const A = bodyPos(u, a), B = bodyPos(u, b);
  return Math.hypot(A[0] - B[0], A[2] - B[2]);
}

export function lanePath(u: Universe, a: string, b: string): string[] | null {
  if (a === b) return [a];
  const prev: Record<string, string> = {};
  const seen = new Set([a]);
  const q = [a];
  while (q.length) {
    const c = q.shift()!;
    for (const n of u.systems[c].lanes) {
      if (seen.has(n)) continue;
      seen.add(n); prev[n] = c; q.push(n);
      if (n === b) { const p = [b]; while (p[0] !== a) p.unshift(prev[p[0]]); return p; }
    }
  }
  return null;
}
