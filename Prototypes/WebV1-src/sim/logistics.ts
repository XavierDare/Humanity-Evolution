import type { LegType, Res, Stock } from '../data/types';
import { RES_INFO } from '../data/types';
import { UNIT_MAP } from '../data/units';
import { BUILDING_MAP } from '../data/buildings';
import { FACTION_MAP, LANES, SOL_JUMP, SOL_TERRA, SYSTEM_MAP, laneId } from '../data/galaxy';
import {
  REGION_MAP, SITE_MAP, add, getMods, log, rand, unitsFree,
  type GameState, type ManifestItem, type Route, type SiteState,
} from './state';
import { groupPower } from './combat';

export interface Leg {
  type: LegType;
  region: string | null;
  dist: number;          // map units (lift/tether: fixed)
  view: string;
  ax: number; ay: number; bx: number; by: number;
}

export const COLONIST_SPACE = 5;
export const PRICES: Record<Res, number> = {
  food: 1, water: 0.8, scrap: 0.6, ore: 1, alloys: 2.5, rare: 5, components: 8, salvage: 6, fuel: 3, exotics: 25, colonists: 0,
};

// ------------------------------------------------------------ path finding
function lanePath(a: string, b: string): string[] | null {
  if (a === b) return [a];
  const prev: Record<string, string> = {};
  const seen = new Set([a]);
  const q = [a];
  while (q.length) {
    const c = q.shift()!;
    for (const [x, y] of LANES) {
      const n = x === c ? y : y === c ? x : null;
      if (!n || seen.has(n)) continue;
      seen.add(n); prev[n] = c; q.push(n);
      if (n === b) {
        const path = [b];
        while (path[0] !== a) path.unshift(prev[path[0]]);
        return path;
      }
    }
  }
  return null;
}

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(bx - ax, by - ay);
const level = (view: string) => (view === 'terra' ? 'terra' : view === 'sol' ? 'sol' : 'sys');

function threatier(a: string, b: string) {
  return (REGION_MAP[a].baseThreat >= REGION_MAP[b].baseThreat) ? a : b;
}

export function hasFacility(s: GameState, siteId: string, f: string): boolean {
  const st = s.sites[siteId];
  return Object.entries(st.buildings).some(([b, n]) => n > 0 && BUILDING_MAP[b]?.facility === f);
}

export function tetherActive(s: GameState) { return hasFacility(s, 'haven', 'tether') && s.sites['saltflats'].owned; }

/** Compute the legs a convoy travels from A to B, or an error string. */
export function computeLegs(s: GameState, fromId: string, toId: string): Leg[] | string {
  const A = SITE_MAP[fromId], B = SITE_MAP[toId];
  if (!A || !B) return 'Unknown site';
  if (fromId === toId) return 'Origin and destination are the same';
  const legs: Leg[] = [];
  const la = level(A.view), lb = level(B.view);

  // Terra <-> Terra
  if (la === 'terra' && lb === 'terra') {
    legs.push({ type: 'ground', region: threatier(A.region, B.region), dist: dist(A.x, A.y, B.x, B.y), view: 'terra', ax: A.x, ay: A.y, bx: B.x, by: B.y });
    return legs;
  }
  // Space-side endpoints: convert Terra end into a lift/tether leg to Haven.
  const haven = SITE_MAP['haven'];
  const liftLeg = (terraSite: string, reverse: boolean): Leg | string => {
    const tether = terraSite === 'saltflats' && tetherActive(s);
    if (!tether && !hasFacility(s, terraSite, 'launch')) return `${SITE_MAP[terraSite].name} needs a Launch Complex (or the Orbital Tether) to reach orbit`;
    const l: Leg = { type: tether ? 'tether' : 'lift', region: tether ? null : 'terra_orbit', dist: tether ? 1 : 3, view: 'sol',
      ax: SOL_TERRA.x, ay: SOL_TERRA.y, bx: haven.x, by: haven.y };
    if (reverse) [l.ax, l.ay, l.bx, l.by] = [l.bx, l.by, l.ax, l.ay];
    return l;
  };

  type P = { view: string; x: number; y: number; region: string };
  let start: P, end: P;
  const pre: Leg[] = [], post: Leg[] = [];
  if (la === 'terra') {
    const l = liftLeg(fromId, false); if (typeof l === 'string') return l; pre.push(l);
    start = { view: 'sol', x: haven.x, y: haven.y, region: 'terra_orbit' };
  } else start = { view: A.view, x: A.x, y: A.y, region: A.region };
  if (lb === 'terra') {
    const l = liftLeg(toId, true); if (typeof l === 'string') return l; post.push(l);
    end = { view: 'sol', x: haven.x, y: haven.y, region: 'terra_orbit' };
  } else end = { view: B.view, x: B.x, y: B.y, region: B.region };

  legs.push(...pre);
  if (start.view === end.view) {
    if (start.x !== end.x || start.y !== end.y) {
      legs.push({ type: 'space', region: threatier(start.region, end.region), dist: dist(start.x, start.y, end.x, end.y), view: start.view,
        ax: start.x, ay: start.y, bx: end.x, by: end.y });
    }
  } else {
    // Interstellar: start -> jump point -> lanes -> jump point -> end
    const sa = start.view, sb = end.view;
    const path = lanePath(sa, sb);
    if (!path) return 'No fold-lane path';
    for (const sys of path) if (!s.surveyed.includes(sys)) return `${SYSTEM_MAP[sys].name} has not been surveyed`;
    const ja = SYSTEM_MAP[sa].jump, jb = SYSTEM_MAP[sb].jump;
    legs.push({ type: 'space', region: start.region, dist: dist(start.x, start.y, ja.x, ja.y), view: sa, ax: start.x, ay: start.y, bx: ja.x, by: ja.y });
    for (let i = 0; i < path.length - 1; i++) {
      const p = SYSTEM_MAP[path[i]], q = SYSTEM_MAP[path[i + 1]];
      legs.push({ type: 'ftl', region: laneId(p.id, q.id), dist: dist(p.x, p.y, q.x, q.y), view: 'galaxy', ax: p.x, ay: p.y, bx: q.x, by: q.y });
    }
    legs.push({ type: 'space', region: end.region, dist: dist(jb.x, jb.y, end.x, end.y), view: sb, ax: jb.x, ay: jb.y, bx: end.x, by: end.y });
  }
  legs.push(...post);
  return legs;
}

export function legDays(s: GameState, leg: Leg, unitId: string): number {
  const u = UNIT_MAP[unitId];
  const m = getMods(s);
  switch (leg.type) {
    case 'ground': return Math.max(0.5, leg.dist / (u.speed * m.groundSpeedMult));
    case 'tether': return 1;
    case 'lift': return 3;
    case 'space': return Math.max(0.5, leg.dist / (u.speed * m.spaceSpeedMult));
    case 'ftl': return Math.max(1, leg.dist / (u.speed * 0.4 * m.ftlSpeedMult));
  }
}

export function routeLegs(s: GameState, r: Route): Leg[] {
  const l = computeLegs(s, r.from, r.to);
  return typeof l === 'string' ? [] : l;
}

export function tripDays(s: GameState, legs: Leg[], unitId: string) {
  return legs.reduce((a, l) => a + legDays(s, l, unitId), 0);
}

export function validTransportsFor(legs: Leg[]): string[] {
  return Object.values(UNIT_MAP).filter(u => u.role === 'transport' && legs.every(l => u.legs.includes(l.type))).map(u => u.id);
}
export function validEscortsFor(legs: Leg[]): string[] {
  return Object.values(UNIT_MAP).filter(u => u.role === 'escort' && legs.every(l => u.legs.includes(l.type))).map(u => u.id);
}

export function siteDocksUsed(s: GameState, siteId: string, exceptRoute?: number) {
  return s.routes.filter(r => r.id !== exceptRoute && (r.from === siteId || r.to === siteId)).length;
}

export function isFactionSite(siteId: string) { return !!SITE_MAP[siteId]?.faction; }

export function canRouteTo(s: GameState, siteId: string): string | null {
  const d = SITE_MAP[siteId];
  const st = s.sites[siteId];
  if (d.faction) {
    const f = s.factions[d.faction];
    if (st.owned) return null;
    if (!f.contacted) return 'No contact with this faction';
    if (f.status === 'war') return `At war with the ${FACTION_MAP[d.faction].name}`;
    if (f.relation < -20) return 'Relations too poor to trade';
    return null;
  }
  if (siteId === 'haven' && !st.owned) return s.research.done.includes('p_orbital') ? null : 'Research Orbital Construction first';
  if (!st.owned) return 'Not an owned site';
  return null;
}

export function cargoCapacity(s: GameState, r: Route) {
  const u = UNIT_MAP[r.transport];
  return Math.floor(r.transports * (u.cargo ?? 0) * getMods(s).cargoMult);
}

// ------------------------------------------------------------ stock helpers
export function siteAmount(s: GameState, siteId: string, res: Res): number {
  const st = s.sites[siteId];
  return res === 'colonists' ? st.pop : (st.stock[res] ?? 0);
}

function freeHousing(st: SiteState) { return Math.max(0, st.stats.housing - st.pop); }

/** Amount of `res` en route to `siteId` on other convoys (prevents over-shipping). */
function inbound(s: GameState, siteId: string, res: Res, except: number) {
  let n = 0;
  for (const r of s.routes) {
    if (r.id === except) continue;
    if (r.to === siteId && r.convoy.phase === 'go') n += r.convoy.cargo[res] ?? 0;
    if (r.from === siteId && r.convoy.phase === 'return') n += r.convoy.cargo[res] ?? 0;
  }
  return n;
}

/**
 * Fill a convoy at `origin` for delivery to `dest` according to the manifest.
 * Manifest semantics: keep destination stocked at `target`, never draw origin below `reserve`.
 * Buying from / selling to a faction homeworld: target = amount per trip.
 */
function loadCargo(s: GameState, r: Route, origin: string, dest: string, manifest: ManifestItem[]): Stock {
  const cargo: Stock = {};
  let cap = cargoCapacity(s, r);
  const oDef = SITE_MAP[origin], dDef = SITE_MAP[dest];
  const oSt = s.sites[origin], dSt = s.sites[dest];
  const buyingFromFaction = !!oDef.faction && !oSt.owned;
  const sellingToFaction = !!dDef.faction && !dSt.owned;
  const m = getMods(s);
  for (const item of manifest) {
    if (cap <= 0) break;
    const space = item.res === 'colonists' ? COLONIST_SPACE : 1;
    let want: number;
    if (sellingToFaction || buyingFromFaction) want = item.target;
    else if (item.res === 'colonists') want = Math.min(item.target - dSt.pop, freeHousing(dSt)) - inbound(s, dest, item.res, r.id);
    else want = item.target - (dSt.stock[item.res] ?? 0) - inbound(s, dest, item.res, r.id);
    if (want <= 0.5) continue;
    let avail: number;
    if (buyingFromFaction) {
      const fd = FACTION_MAP[oDef.faction!];
      if (!fd.offers.includes(item.res)) continue;
      const price = PRICES[item.res] * 1.5 / Math.max(0.5, m.tradeMult);
      avail = Math.floor(s.credits / price);
    } else {
      avail = siteAmount(s, origin, item.res) - Math.max(item.reserve, item.res === 'colonists' ? 2 : 0);
    }
    const amt = Math.floor(Math.min(want, avail, cap / space));
    if (amt <= 0) continue;
    if (buyingFromFaction) {
      s.credits -= amt * PRICES[item.res] * 1.5 / Math.max(0.5, m.tradeMult);
    } else if (item.res === 'colonists') oSt.pop -= amt;
    else oSt.stock[item.res] = (oSt.stock[item.res] ?? 0) - amt;
    cargo[item.res] = (cargo[item.res] ?? 0) + amt;
    cap -= amt * space;
  }
  return cargo;
}

/** Unload cargo at a site. Returns what could not be accepted (no space). */
function unloadCargo(s: GameState, r: Route, siteId: string, cargo: Stock): Stock {
  const d = SITE_MAP[siteId];
  const st = s.sites[siteId];
  const left: Stock = {};
  const m = getMods(s);
  if (d.faction && !st.owned) {
    const fd = FACTION_MAP[d.faction];
    const fs = s.factions[d.faction];
    let total = 0;
    for (const [res, amt] of Object.entries(cargo) as [Res, number][]) {
      if (!amt) continue;
      if (res === 'colonists') { left[res] = amt; continue; }
      const wanted = fd.wants.includes(res);
      const income = amt * PRICES[res] * (wanted ? 1.6 : 0.6) * m.tradeMult;
      s.credits += income;
      if (wanted) {
        fs.relation = Math.min(100, fs.relation + amt * 0.015);
        fs.knowledge = Math.min(100, fs.knowledge + amt * 0.008 * m.studyMult);
      }
      total += amt;
      fs.traded += amt;
    }
    if (total > 0) s.stats.deliveredTotal += total;
    return left;
  }
  const cap = st.stats.storage || 200;
  for (const [res, amt] of Object.entries(cargo) as [Res, number][]) {
    if (!amt) continue;
    let accept: number;
    if (res === 'colonists') {
      accept = Math.min(amt, Math.max(0, Math.floor(freeHousing(st))));
      st.pop += accept;
    } else {
      accept = Math.min(amt, Math.max(0, cap - (st.stock[res] ?? 0)));
      add(st.stock, res, accept);
    }
    r.stats.delivered += accept;
    s.stats.deliveredTotal += accept;
    if (amt - accept > 0) left[res] = amt - accept;
  }
  return left;
}

function cargoTotal(c: Stock) {
  let n = 0;
  for (const [r, v] of Object.entries(c)) n += (v ?? 0) * (r === 'colonists' ? COLONIST_SPACE : 1);
  return n;
}

function loadTime(s: GameState, a: string, b: string, amount: number) {
  const ra = s.sites[a].stats.loadRate || 1000, rb = s.sites[b].stats.loadRate || 1000;
  return 0.5 + amount / (Math.max(10, Math.min(ra, rb)) * getMods(s).loadMult);
}

function returnCargoHome(s: GameState, r: Route, cargo: Stock) {
  const st = s.sites[r.from];
  for (const [res, amt] of Object.entries(cargo) as [Res, number][]) {
    if (!amt) continue;
    if (res === 'colonists') st.pop += amt; else add(st.stock, res, amt);
  }
}

// ------------------------------------------------------------ raids
/** Visual effects queue consumed by the renderer (not saved). */
export const fxQueue: { view: string; x: number; y: number; kind: 'raid' | 'repel'; t: number }[] = [];

function raidCheck(s: GameState, r: Route, leg: Leg) {
  if (!leg.region) return;
  const reg = REGION_MAP[leg.region];
  const rs = s.regions[leg.region];
  const m = getMods(s);
  const days = legDays(s, leg, r.transport);
  const chance = Math.min(0.85, (rs.threat / 100) * (0.25 + days / 25)) * Math.max(0.1, m.raidChanceMult);
  if (rand(s) >= chance) return;
  r.stats.raids++;
  const raider = rs.threat * reg.scale * (0.6 + rand(s) * 0.8);
  const escortPow = groupPower(s, r.escorts, reg.shield, true);
  const cargo = r.convoy.cargo;
  const total = cargoTotal(cargo);
  const where = `${reg.name}`;
  fxQueue.push({ view: leg.view, x: (leg.ax + leg.bx) / 2, y: (leg.ay + leg.by) / 2, kind: escortPow >= raider ? 'repel' : 'raid', t: performance.now() });
  if (fxQueue.length > 50) fxQueue.shift();
  if (escortPow >= raider) {
    r.stats.repelled++;
    rs.notoriety = Math.max(0, rs.notoriety - 3);
    const lossChance = (raider / Math.max(1, escortPow)) * 0.4 * Math.max(0.1, m.escortLossMult);
    if (rand(s) < lossChance) {
      const killed = destroyEscorts(s, r, 1);
      if (killed) log(s, `⚔ ${r.name}: ${reg.raiders} repelled in ${where}, but we lost a ${UNIT_MAP[killed].name}.`, 'combat');
    } else {
      log(s, `⚔ ${r.name}: escorts drove off ${reg.raiders} in ${where}.`, 'combat');
    }
    return;
  }
  const severity = 1 - escortPow / raider;
  const frac = Math.min(1, severity * (0.6 + rand(s) * 0.6));
  let stolen = 0;
  const recovery = Math.min(0.9, m.stolenRecovery);
  for (const res of Object.keys(cargo) as Res[]) {
    const take = Math.floor((cargo[res] ?? 0) * frac);
    const kept = Math.floor(take * recovery);
    cargo[res] = (cargo[res] ?? 0) - take + kept;
    stolen += take - kept;
  }
  r.stats.stolen += stolen;
  s.stats.stolenTotal += stolen;
  rs.notoriety = Math.min(30, rs.notoriety + stolen / 60 + 0.5);
  const shipsLost = Math.min(r.transports, Math.floor(r.transports * Math.max(0, severity - 0.3) * rand(s)) + (severity > 0.8 && rand(s) < 0.3 ? 1 : 0));
  if (shipsLost > 0) {
    r.transports -= shipsLost;
    s.units[r.transport] -= shipsLost;
    r.stats.lostShips += shipsLost;
    s.stats.shipsLost += shipsLost;
  }
  const escortsN = Object.values(r.escorts).reduce((a, b) => a + b, 0);
  const escLost = Math.round(escortsN * severity * 0.5 * Math.max(0.1, m.escortLossMult));
  if (escLost > 0) destroyEscorts(s, r, escLost);
  const parts = [];
  if (stolen > 0) parts.push(`${stolen} cargo stolen`);
  if (shipsLost > 0) parts.push(`${shipsLost} ${UNIT_MAP[r.transport].name}${shipsLost > 1 ? 's' : ''} destroyed`);
  if (escLost > 0) parts.push(`${escLost} escort${escLost > 1 ? 's' : ''} lost`);
  log(s, `☠ ${r.name} ambushed by ${reg.raiders} in ${where}! ${parts.join(', ') || 'Convoy scattered but intact'}.`, 'bad');
  if (r.transports <= 0) {
    log(s, `☠ ${r.name}: the entire convoy was lost. Assign new transports to resume the route.`, 'bad');
    r.convoy = { phase: 'idle', t: 0, dur: 3, cargo: {}, legIdx: 0, legT: 0, raidedLeg: -1 };
  }
}

function destroyEscorts(s: GameState, r: Route, n: number): string | null {
  let last: string | null = null;
  for (let i = 0; i < n; i++) {
    const ids = Object.keys(r.escorts).filter(k => r.escorts[k] > 0);
    if (!ids.length) break;
    const id = ids[Math.floor(rand(s) * ids.length)];
    r.escorts[id]--; s.units[id]--; s.stats.shipsLost++; r.stats.lostShips++;
    last = id;
  }
  return last;
}

// ------------------------------------------------------------ convoy tick
export function tickRoute(s: GameState, r: Route, dt: number) {
  const c = r.convoy;
  if (!r.active && (c.phase === 'load' || c.phase === 'idle')) return;
  const legs = routeLegs(s, r);
  if (!legs.length) return;
  if (r.transports <= 0) { c.phase = 'idle'; return; }
  c.t += dt;
  switch (c.phase) {
    case 'idle':
      if (c.t >= c.dur) { c.phase = 'load'; c.t = 0; c.dur = 0; }
      return;
    case 'load': {
      if (c.dur === 0) {
        c.cargo = loadCargo(s, r, r.from, r.to, r.out);
        const amount = cargoTotal(c.cargo);
        if (amount === 0 && !r.back.length) { c.phase = 'idle'; c.t = 0; c.dur = 2; return; }
        if (amount === 0 && r.back.length && !backHasDemand(s, r)) { c.phase = 'idle'; c.t = 0; c.dur = 2; return; }
        c.dur = loadTime(s, r.from, r.to, amount);
      }
      if (c.t >= c.dur) { c.phase = 'go'; c.t = 0; c.legIdx = 0; c.legT = 0; c.raidedLeg = -1; }
      return;
    }
    case 'go':
    case 'return': {
      const seq = c.phase === 'go' ? legs : [...legs].reverse();
      let remaining = dt;
      while (remaining > 0 && c.legIdx < seq.length) {
        const leg = seq[c.legIdx];
        if (c.raidedLeg !== c.legIdx) {
          c.raidedLeg = c.legIdx;
          raidCheck(s, r, leg);
          if ((c.phase as string) === 'idle') return;
        }
        const d = legDays(s, leg, r.transport);
        const step = Math.min(remaining, d - c.legT);
        c.legT += step; remaining -= step;
        if (c.legT >= d - 1e-9) { c.legIdx++; c.legT = 0; }
      }
      if (c.legIdx >= seq.length) {
        if (c.phase === 'go') {
          const left = unloadCargo(s, r, r.to, c.cargo);
          const back = loadCargo(s, r, r.to, r.from, r.back);
          c.cargo = { ...left };
          for (const [k, v] of Object.entries(back) as [Res, number][]) c.cargo[k] = (c.cargo[k] ?? 0) + v;
          c.phase = 'unload'; c.t = 0; c.dur = loadTime(s, r.from, r.to, cargoTotal(c.cargo) + 20);
        } else {
          const left = unloadCargo(s, r, r.from, c.cargo);
          returnCargoHome(s, r, left); // couldn't fit: stays in the convoy's home yard (over cap)
          c.cargo = {};
          r.stats.trips++;
          c.phase = 'load'; c.t = 0; c.dur = 0;
        }
      }
      return;
    }
    case 'unload':
      if (c.t >= c.dur) { c.phase = 'return'; c.t = 0; c.legIdx = 0; c.legT = 0; c.raidedLeg = -1; }
      return;
  }
}

function backHasDemand(s: GameState, r: Route) {
  for (const it of r.back) {
    const have = siteAmount(s, r.from, it.res);
    if (SITE_MAP[r.to].faction && !s.sites[r.to].owned) return true;
    if (it.target - have > 0.5 && siteAmount(s, r.to, it.res) - it.reserve > 0.5) return true;
  }
  return false;
}

/** Map-space position of a convoy for rendering. */
export function convoyPosition(s: GameState, r: Route): { view: string; x: number; y: number; dir: number } | null {
  const c = r.convoy;
  if (c.phase !== 'go' && c.phase !== 'return') return null;
  const legs = routeLegs(s, r);
  const seq = c.phase === 'go' ? legs : legs.map(l => ({ ...l, ax: l.bx, ay: l.by, bx: l.ax, by: l.ay })).reverse();
  const leg = seq[Math.min(c.legIdx, seq.length - 1)];
  if (!leg) return null;
  const f = Math.min(1, c.legT / legDays(s, leg, r.transport));
  return { view: leg.view, x: leg.ax + (leg.bx - leg.ax) * f, y: leg.ay + (leg.by - leg.ay) * f, dir: Math.atan2(leg.by - leg.ay, leg.bx - leg.ax) };
}

// ------------------------------------------------------------ route management
export function createRoute(s: GameState, from: string, to: string, transport: string, transports: number,
  escorts: Record<string, number>, out: ManifestItem[], back: ManifestItem[]): string | Route {
  const legs = computeLegs(s, from, to);
  if (typeof legs === 'string') return legs;
  const fromErr = canRouteTo(s, from); if (fromErr || SITE_MAP[from].faction) return fromErr ?? 'Routes must start at one of your sites';
  const toErr = canRouteTo(s, to); if (toErr) return toErr;
  if (!validTransportsFor(legs).includes(transport)) return `${UNIT_MAP[transport].name} cannot travel this route`;
  for (const id of Object.keys(escorts)) if (escorts[id] > 0 && !validEscortsFor(legs).includes(id)) return `${UNIT_MAP[id].name} cannot escort this route`;
  if (transports < 1) return 'Assign at least one transport';
  if (unitsFree(s, transport) < transports) return `Not enough idle ${UNIT_MAP[transport].name}s`;
  for (const [id, n] of Object.entries(escorts)) if (n > 0 && unitsFree(s, id) < n) return `Not enough idle ${UNIT_MAP[id].name}s`;
  for (const site of [from, to]) {
    if (SITE_MAP[site].faction && !s.sites[site].owned) continue;
    if (siteDocksUsed(s, site) >= s.sites[site].stats.docks) return `${SITE_MAP[site].name} has no free route docks — build a Supply Depot`;
  }
  const r: Route = {
    id: s.nextId++, name: `${SITE_MAP[from].name} → ${SITE_MAP[to].name}`, from, to, transport, transports,
    escorts: Object.fromEntries(Object.entries(escorts).filter(([, n]) => n > 0)), out, back, active: true,
    convoy: { phase: 'load', t: 0, dur: 0, cargo: {}, legIdx: 0, legT: 0, raidedLeg: -1 },
    stats: { trips: 0, delivered: 0, stolen: 0, lostShips: 0, raids: 0, repelled: 0 },
  };
  s.routes.push(r);
  log(s, `New supply route: ${r.name} (${transports}× ${UNIT_MAP[transport].name}).`, 'info');
  return r;
}

export function deleteRoute(s: GameState, id: number) {
  const r = s.routes.find(x => x.id === id);
  if (!r) return;
  // Cargo in transit is returned to origin (abstracted)
  if (r.convoy.cargo) returnCargoHome(s, r, r.convoy.cargo);
  s.routes = s.routes.filter(x => x.id !== id);
}

export function describeLegs(legs: Leg[]) {
  return legs.map(l => `${l.type}${l.region ? ` (${REGION_MAP[l.region].name})` : ''}`).join(' → ');
}

export const resName = (r: Res) => RES_INFO[r].name;
