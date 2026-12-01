import { UNIT_MAP } from '../data/units';
import { BUILDING_MAP } from '../data/buildings';
import { getSurface, tileAt } from '../world/gen';
import { hexesInRange } from '../world/hex';
import { getMods, systemOfLoc, uni, type GameState, type Loc } from './state';

export function exploredStr(s: GameState, body: string): string {
  const b = uni(s).bodies[body];
  let e = s.explored[body];
  if (!e || e.length !== b.w * b.h) { e = '0'.repeat(b.w * b.h); s.explored[body] = e; }
  return e;
}
export function isExplored(s: GameState, body: string, c: number, r: number) {
  if (s.surveyed.includes(body)) return true;
  const e = s.explored[body];
  return !!e && e[r * uni(s).bodies[body].w + c] === '1';
}
export function markExplored(s: GameState, body: string, idx: Iterable<number>) {
  const arr = exploredStr(s, body).split('');
  let changed = false;
  for (const i of idx) if (arr[i] !== '1') { arr[i] = '1'; changed = true; }
  if (changed) s.explored[body] = arr.join('');
}

const visCache = new Map<string, Set<number>>();
let visKey = '';
export function invalidateVision() { visCache.clear(); }

function sightAt(s: GameState, body: string, c: number, r: number, base: number) {
  const t = tileAt(getSurface(uni(s), body), c, r).t;
  return base + getMods(s).sightBonus + (t === 'mountains' ? 2 : t === 'hills' ? 1 : 0);
}

/** Tiles currently in player line of sight on a body. */
export function visibleTiles(s: GameState, body: string): Set<number> {
  const key = `${s.turn}:${s.units.length}:${s.settlements.length}:${s.units.filter(u => u.orbitSat).map(u => u.orbitSat!.c * 1000 + u.orbitSat!.r).join(',')}`;
  if (key !== visKey) { visCache.clear(); visKey = key; }
  const hit = visCache.get(body);
  if (hit) return hit;
  const b = uni(s).bodies[body];
  const set = new Set<number>();
  if (!b.w) { visCache.set(body, set); return set; }
  const addRange = (c: number, r: number, rad: number) => { for (const h of hexesInRange({ c, r }, rad, b.w, b.h)) set.add(h.r * b.w + h.c); };
  for (const u of s.units) {
    if (u.owner !== 'player' || u.loc.k !== 'surf' || u.loc.body !== body) continue;
    addRange(u.loc.c, u.loc.r, sightAt(s, body, u.loc.c, u.loc.r, UNIT_MAP[u.type].sight));
  }
  for (const st of s.settlements) {
    if (st.owner !== 'player' || st.orbital || st.body !== body) continue;
    let sight = st.radius + 2;
    for (const bl of st.buildings) if (!bl.left && BUILDING_MAP[bl.type].sight) sight = Math.max(sight, BUILDING_MAP[bl.type].sight! + (BUILDING_MAP[bl.type].facility === 'hq' ? st.radius : 0));
    addRange(st.c, st.r, sight + getMods(s).sightBonus);
  }
  // allies share their scouting around their capitals
  for (const st of s.settlements) if (!st.orbital && st.body === body && s.factions[st.owner]?.status === 'alliance') addRange(st.c, st.r, st.radius + 4);
  // reconnaissance satellites see everything beneath them
  for (const u of s.units) if (u.owner === 'player' && u.orbitSat && u.loc.k === 'orbit' && u.loc.body === body && UNIT_MAP[u.type].sat === 'spy') addRange(u.orbitSat.c, u.orbitSat.r, 6);
  visCache.set(body, set);
  return set;
}

export function refreshExplored(s: GameState) {
  invalidateVision();
  const bodies = new Set<string>();
  for (const u of s.units) if (u.owner === 'player' && u.loc.k === 'surf') bodies.add(u.loc.body);
  for (const st of s.settlements) if (st.owner === 'player' && !st.orbital) bodies.add(st.body);
  for (const u of s.units) if (u.owner === 'player' && u.orbitSat && u.loc.k === 'orbit') bodies.add(u.loc.body);
  for (const st of s.settlements) if (!st.orbital && s.factions[st.owner]?.status === 'alliance') bodies.add(st.body);
  for (const b of bodies) markExplored(s, b, visibleTiles(s, b));
}

export function tileVisible(s: GameState, body: string, c: number, r: number) {
  const b = uni(s).bodies[body];
  return visibleTiles(s, body).has(r * b.w + c);
}

/** Does the player have eyes in this system (any unit or settlement there)? */
export function systemWatched(s: GameState, sys: string) {
  if (s.units.some(u => u.owner === 'player' && systemOfLoc(s, u.loc) === sys)) return true;
  return s.settlements.some(st => st.owner === 'player' && uni(s).bodies[st.body].system === sys);
}

/** Should the player see this unit right now? */
export function unitVisible(s: GameState, u: { owner: string; loc: Loc }) {
  if (u.owner === 'player') return true;
  const l = u.loc;
  if (l.k === 'surf') return tileVisible(s, l.body, l.c, l.r);
  if (l.k === 'orbit' || l.k === 'transit') return systemWatched(s, systemOfLoc(s, l)!);
  if (l.k === 'ftl') return systemWatched(s, l.path[l.leg]) || systemWatched(s, l.path[l.leg + 1]);
  return false;
}
