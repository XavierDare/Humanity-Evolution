// Satellites: launched to orbit, parked over a hex, they act on the area beneath them until their fuel runs out
// and they fall out of the sky onto that hex.
import { UNIT_MAP, type SatKind } from '../data/units';
import type { Res } from '../data/types';
import { hexDist, hexesInRange, type Hex } from '../world/hex';
import { add, hasTech, log, settlementAt, uni, unitsAt, type GameState, type Settlement, type Unit } from './state';
import { emit, killUnit } from './units';
import { refreshExplored } from './fog';

export const SAT_INFO: Record<SatKind, { radius: number; fuel: number; color: string; short: string }> = {
  solar: { radius: 4, fuel: 30, color: '#ffd166', short: '+6 energy for settlements beneath' },
  comms: { radius: 6, fuel: 30, color: '#5fd3e6', short: '+15% research, +2 credits, +30% route cargo for settlements beneath' },
  weather: { radius: 7, fuel: 25, color: '#8fd16a', short: 'fallout harmless beneath; +15% food and water' },
  spy: { radius: 6, fuel: 20, color: '#ff8a5e', short: 'full vision of the area beneath' },
  nav: { radius: 8, fuel: 30, color: '#c48bff', short: '+1 movement for ground units beneath' },
};
export const REPOSITION_FUEL = 2;
export const satKind = (u: Unit) => UNIT_MAP[u.type].sat;
export const maxFuel = (s: GameState, kind: SatKind) => Math.round(SAT_INFO[kind].fuel * (hasTech(s, 'o_station') ? 1.5 : 1));

/** Deployed player satellites over a world. */
export function satellitesOver(s: GameState, body: string) {
  return s.units.filter(u => u.owner === 'player' && u.orbitSat && u.loc.k === 'orbit' && u.loc.body === body && satKind(u));
}
/** How many satellites of a kind cover this hex. */
export function coverage(s: GameState, kind: SatKind, body: string, c: number, r: number) {
  let n = 0;
  for (const u of satellitesOver(s, body)) if (satKind(u) === kind && hexDist(u.orbitSat!, { c, r }) <= SAT_INFO[kind].radius) n++;
  return n;
}
export const settlementCovered = (s: GameState, kind: SatKind, st: Settlement) => !st.orbital && st.owner === 'player' ? coverage(s, kind, st.body, st.c, st.r) : 0;

export function deployError(s: GameState, u: Unit, h: Hex): string | null {
  const kind = satKind(u); if (!kind) return 'Not a satellite';
  if (u.loc.k !== 'orbit') return 'Must be in orbit of the world';
  const b = uni(s).bodies[u.loc.body];
  if (!b.w) return 'This world has no surface to cover';
  if (h.c < 0 || h.r < 0 || h.c >= b.w || h.r >= b.h) return 'Off the map';
  if (u.orbitSat && u.orbitSat.fuel <= REPOSITION_FUEL) return 'Not enough fuel left to reposition';
  return null;
}
/** Park the satellite over a hex (moving it later costs fuel). */
export function deploySatellite(s: GameState, u: Unit, h: Hex): string | null {
  const err = deployError(s, u, h); if (err) return err;
  const kind = satKind(u)!;
  if (u.orbitSat) { u.orbitSat.fuel -= REPOSITION_FUEL; u.orbitSat.c = h.c; u.orbitSat.r = h.r; }
  else { const f = maxFuel(s, kind); u.orbitSat = { c: h.c, r: h.r, fuel: f, max: f }; }
  u.mp = 0; u.fortified = true;
  refreshExplored(s);   // a reconnaissance satellite reveals its area at once
  return null;
}

/** Each turn: fuel burns, comms satellites earn credits, and spent satellites fall. */
export function tickSatellites(s: GameState) {
  for (const u of [...s.units]) {
    const o = u.orbitSat; if (!o || u.loc.k !== 'orbit') continue;
    const kind = satKind(u)!, body = u.loc.body;
    if (kind === 'comms') for (const st of s.settlements) if (st.owner === 'player' && !st.orbital && st.body === body && hexDist(st, o) <= SAT_INFO.comms.radius) s.credits += 2;
    o.fuel--;
    if (o.fuel === 3) log(s, `${UNIT_MAP[u.type].name}: station-keeping fuel low, 3 turns until it falls.`, 'bad', { body, c: o.c, r: o.r });
    if (o.fuel > 0) continue;
    crash(s, u, body, o.c, o.r);
  }
}
/** Out of fuel: the satellite burns in and strikes the hex it was parked over. */
function crash(s: GameState, u: Unit, body: string, c: number, r: number) {
  const name = UNIT_MAP[u.type].name;
  // about half of what it cost survives the fall as recoverable wreckage
  const loot: Partial<Record<Res, number>> = {};
  for (const [r, v] of Object.entries(UNIT_MAP[u.type].cost) as [Res, number][]) if (r !== 'fuel') loot[r] = Math.round(v * 0.5);
  (s.debris ??= []).push({ id: s.nextId++, body, c, r, name, loot });
  killUnit(s, u);
  const b = uni(s).bodies[body];
  let hurt = 0;
  for (const h of hexesInRange({ c, r }, 1, b.w, b.h)) {
    const dmg = h.c === c && h.r === r ? 5 : 2;
    for (const v of [...unitsAt(s, body, h.c, h.r)]) { v.hp -= dmg; hurt++; if (v.hp <= 0) killUnit(s, v); }
  }
  const st = settlementAt(s, body, c, r);
  if (st) st.integrity = Math.max(1, st.integrity - 10);
  emit({ k: 'crash', body, c, r });
  log(s, `☄ ${name} ran out of fuel and fell on ${b.name}${st ? `, hitting ${st.name}` : ''}${hurt ? `: ${hurt} unit${hurt > 1 ? 's' : ''} caught in the impact` : ''}. Send an engineer crew to salvage the wreck.`, 'bad', { body, c, r });
}

// ------------------------------------------------------------ satellite wrecks
export const debrisAt = (s: GameState, body: string, c: number, r: number) => s.debris?.find(d => d.body === body && d.c === c && d.r === r);
export function salvageError(s: GameState, u: Unit): string | null {
  if (u.loc.k !== 'surf') return 'Must be on a planet surface';
  if (UNIT_MAP[u.type].role !== 'worker') return 'Only engineer crews can salvage a satellite wreck';
  if (!debrisAt(s, u.loc.body, u.loc.c, u.loc.r)) return 'No satellite wreck here';
  if (u.mp <= 0 || u.acted) return 'No action left this turn';
  if (!s.settlements.some(x => x.owner === 'player')) return 'No settlement to send the salvage to';
  return null;
}
/** An engineer crew strips a fallen satellite: its materials go to the nearest of our settlements on that world (else the capital). */
export function salvageWreck(s: GameState, u: Unit): string | null {
  const err = salvageError(s, u); if (err) return err;
  const l = u.loc as Extract<Unit['loc'], { k: 'surf' }>;
  const d = debrisAt(s, l.body, l.c, l.r)!;
  const mine = s.settlements.filter(x => x.owner === 'player');
  const dest = mine.filter(x => !x.orbital && x.body === l.body).sort((a, b) => hexDist(a, l) - hexDist(b, l))[0] ?? mine.find(x => x.id === s.hq) ?? mine[0];
  for (const [r, v] of Object.entries(d.loot) as [Res, number][]) add(dest.stock, r, v);
  s.debris = s.debris!.filter(x => x !== d);
  u.mp = 0; u.acted = true;
  log(s, `Engineers salvaged the ${d.name} wreck: ${Object.entries(d.loot).map(([r, v]) => `${v} ${r}`).join(', ')} sent to ${dest.name}.`, 'good', { body: l.body, c: l.c, r: l.r });
  return null;
}
