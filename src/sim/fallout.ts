// Radioactive fallout: drifting clouds over Terra's wasteland that damage unprotected units.
import { UNIT_MAP } from '../data/units';
import { TERRAIN } from '../world/terrain';
import { getSurface, tileAt } from '../world/gen';
import { hexDist, hexesInRange } from '../world/hex';
import { getMods, log, rand, uni, type GameState, type Unit } from './state';
import { killUnit } from './units';
import { coverage } from './satellites';

export interface Cloud { id: number; body: string; c: number; r: number; rad: number; dc: number; dr: number; life: number }

const BODIES = ['sol:terra'];

function spawnCloud(s: GameState, body: string, avoidHq = true): Cloud | null {
  const surf = getSurface(uni(s), body);
  const hq = s.settlements.find(x => x.id === s.hq) ?? { body: 'sol:terra', ...uni(s).terraHQ };
  // fallout boils off the glassed craters and dead cities
  const sources = surf.tiles.map((t, i) => ({ t, c: i % surf.w, r: Math.floor(i / surf.w) }))
    .filter(x => (x.t.t === 'glass' || x.t.t === 'ash' || x.t.t === 'ruins') && (!avoidHq || !hq || hq.body !== body || hexDist(hq, x) > 6));
  if (!sources.length) return null;
  const at = sources[Math.floor(rand(s) * sources.length)];
  const ang = rand(s) * Math.PI * 2;
  const cl: Cloud = { id: s.nextId++, body, c: at.c, r: at.r, rad: rand(s) < 0.35 ? 2 : 1, dc: Math.cos(ang), dr: Math.sin(ang), life: 14 + Math.floor(rand(s) * 20) };
  (s.fallout ??= []).push(cl);
  return cl;
}

export function initFallout(s: GameState) {
  s.fallout = [];
  for (const b of BODIES) for (let i = 0; i < 18; i++) spawnCloud(s, b);
}

/** Fallout intensity on a hex, 0 (clean) to 1 (heart of a cloud). */
export function falloutAt(s: GameState, body: string, c: number, r: number) {
  let v = 0;
  for (const cl of s.fallout ?? []) {
    if (cl.body !== body) continue;
    const d = hexDist(cl, { c, r });
    if (d <= cl.rad) v = Math.max(v, d === 0 ? 1 : 0.6);
  }
  return v;
}

/** How much of the fallout damage a unit shrugs off, 0..1. */
export function radProtection(s: GameState, u: Unit) {
  const d = UNIT_MAP[u.type];
  if (d.radProof || d.robot) return 1;
  if (u.owner !== 'player') return 0.5;   // natives and xeno troops have some local hardening
  const m = getMods(s);
  if (d.cat === 'infantry') return Math.min(1, m.radProtectInf);
  if (d.cat === 'land' || d.cat === 'water') return Math.min(1, m.radProtectVeh);
  return 1;
}

/** Each turn: clouds drift with the wind, fade and reform; units caught in them take radiation damage. */
export function tickFallout(s: GameState) {
  const U = uni(s);
  for (const cl of [...(s.fallout ?? [])]) {
    const surf = getSurface(U, cl.body);
    // drift: about one hex every two turns, wandering
    if (rand(s) < 0.5) {
      const ang = Math.atan2(cl.dr, cl.dc) + (rand(s) - 0.5) * 0.8;
      cl.dc = Math.cos(ang); cl.dr = Math.sin(ang);
      cl.c = Math.max(0, Math.min(surf.w - 1, Math.round(cl.c + cl.dc)));
      cl.r = Math.max(1, Math.min(surf.h - 2, Math.round(cl.r + cl.dr)));
    }
    if (--cl.life <= 0 || TERRAIN[tileAt(surf, cl.c, cl.r).t].water && rand(s) < 0.3) s.fallout = s.fallout!.filter(x => x !== cl);
  }
  for (const b of BODIES) while ((s.fallout ?? []).filter(x => x.body === b).length < 16) if (!spawnCloud(s, b)) break;
  // radiation damage
  let hurt = 0, dead = 0;
  for (const u of [...s.units]) {
    if (u.loc.k !== 'surf') continue;
    const f = falloutAt(s, u.loc.body, u.loc.c, u.loc.r);
    if (!f) continue;
    if (u.owner === 'player' && coverage(s, 'weather', u.loc.body, u.loc.c, u.loc.r)) continue;   // weather satellite warned them in time
    const l = u.loc;
    if (s.settlements.some(x => !x.orbital && x.body === l.body && x.c === l.c && x.r === l.r)) continue;   // sheltered
    const prot = radProtection(s, u);
    const dmg = Math.round(2 * f * (1 - prot) + (rand(s) < 0.5 ? 0.4 : 0));
    if (dmg <= 0) continue;
    u.hp -= dmg;
    if (u.owner === 'player') hurt++;
    if (u.hp <= 0) { if (u.owner === 'player') dead++; killUnit(s, u); }
  }
  if (hurt) log(s, `☢ Radioactive fallout: ${hurt} of our units took radiation damage${dead ? `, ${dead} lost` : ''}. NBC suits, sealed cabins or Hazmat units protect against it.`, 'bad');
}

/** Hexes currently under fallout on a body (for the renderer and pathing hints). */
export function falloutHexes(s: GameState, body: string) {
  const b = uni(s).bodies[body];
  const out: { c: number; r: number; v: number; cloud: number }[] = [];
  for (const cl of s.fallout ?? []) if (cl.body === body) for (const h of hexesInRange(cl, cl.rad, b.w, b.h)) out.push({ ...h, v: hexDist(cl, h) === 0 ? 1 : 0.6, cloud: cl.id });
  return out;
}
