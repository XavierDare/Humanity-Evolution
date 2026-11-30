import type { Res, Stock } from '../data/types';
import { UNIT_MAP } from '../data/units';
import { FACTION_MAP } from '../data/factions';
import { TERRAIN } from '../world/terrain';
import { getSurface, lanePath, tileAt } from '../world/gen';
import { findPath, hexDist, neighbors, type Hex } from '../world/hex';
import {
  add, getMods, log, settlementById, uni, unitById,
  type GameState, type ManifestItem, type Route, type RouteKind, type Settlement, type Unit,
} from './state';
import { hasFacility } from './economy';
import { killUnit, moveCost, orderJump, orderTransit, spawnUnit, walk } from './units';

export const PRICES: Record<Res, number> = {
  food: 1, water: 0.8, scrap: 0.6, ore: 1, alloys: 2.5, rare: 5, components: 8, salvage: 6, fuel: 3, exotics: 25, colonists: 0,
};
export const COLONIST_SPACE = 5;
const ROUTE_TRANSPORTS: Record<RouteKind, string[]> = {
  ground: ['hauler'], water: ['barge'], lift: ['lifter'], tether: ['hauler'], space: ['lifter', 'freighter'], ftl: ['foldfreighter'],
};
const ESCORT_CATS: Record<RouteKind, string[]> = {
  ground: ['infantry', 'land'], water: ['water'], lift: ['space'], tether: [], space: ['space', 'ftl'], ftl: ['ftl'],
};

const isForeign = (st: Settlement) => st.owner !== 'player';
const coastal = (s: GameState, st: Settlement) => {
  const surf = getSurface(uni(s), st.body);
  return neighbors(st.c, st.r, surf.w, surf.h).some(n => TERRAIN[tileAt(surf, n.c, n.r).t].water);
};
const spaceport = (st: Settlement) => st.orbital || hasFacility(st, 'launch') || (isForeign(st) && FACTION_MAP[st.owner]?.starfaring);

/** Which kind of route can connect two settlements (or why not). */
export function routeKind(s: GameState, a: Settlement, b: Settlement, preferWater = false): RouteKind | string {
  const U = uni(s);
  if (a.id === b.id) return 'Same settlement';
  const sa = U.bodies[a.body].system, sb = U.bodies[b.body].system;
  if (sa !== sb) {
    if ((a.orbital || spaceport(a)) && (b.orbital || spaceport(b))) return 'ftl';
    return 'Interstellar routes need a station or spaceport at both ends';
  }
  if (a.body === b.body) {
    if (!a.orbital && !b.orbital) {
      if (preferWater) return coastal(s, a) && coastal(s, b) ? 'water' : 'Both settlements must be on the coast';
      return 'ground';
    }
    if (a.orbital && b.orbital) return 'Same station';
    const ground = a.orbital ? b : a, orb = a.orbital ? a : b;
    if (!hasFacility(ground, 'launch')) return `${ground.name} needs a Launch Complex to reach orbit`;
    return hasFacility(orb, 'tether') ? 'tether' : 'lift';
  }
  if (!spaceport(a)) return `${a.name} needs a Launch Complex or station`;
  if (!spaceport(b)) return `${b.name} needs a Launch Complex or station`;
  return 'space';
}

export const transportsFor = (k: RouteKind) => ROUTE_TRANSPORTS[k];

function sameRegion(s: GameState, u: Unit, st: Settlement, k: RouteKind) {
  const U = uni(s);
  if (k === 'ftl') return true;
  if (u.loc.k === 'surf' || u.loc.k === 'orbit') {
    if (k === 'ground' || k === 'water' || k === 'tether') return u.loc.k === 'surf' && u.loc.body === st.body;
    return U.bodies[u.loc.body].system === U.bodies[st.body].system;
  }
  return false;
}

export function idleUnits(s: GameState, type: string, origin: Settlement, k: RouteKind) {
  return s.units.filter(u => u.owner === 'player' && u.type === type && u.route == null && u.escortOf == null && sameRegion(s, u, origin, k));
}
export function idleEscorts(s: GameState, origin: Settlement, k: RouteKind) {
  return s.units.filter(u => {
    const d = UNIT_MAP[u.type];
    return u.owner === 'player' && d.role === 'combat' && ESCORT_CATS[k].includes(d.cat) && u.route == null && u.escortOf == null && sameRegion(s, u, origin, k);
  });
}

export function docksUsed(s: GameState, st: Settlement, except?: number) {
  return s.routes.filter(r => r.id !== except && (r.from === st.id || r.to === st.id)).length;
}

export function createRoute(s: GameState, fromId: number, toId: number, opts: { water?: boolean; transport: string; n: number; escorts: number[]; out: ManifestItem[]; back: ManifestItem[] }): Route | string {
  const a = settlementById(s, fromId), b = settlementById(s, toId);
  if (!a || !b) return 'Unknown settlement';
  if (a.owner !== 'player') return 'Routes must start at your settlement';
  if (isForeign(b)) {
    const f = s.factions[b.owner];
    if (!f?.contacted || f.status === 'war' || f.relation < -20) return 'They will not trade with us';
  }
  const k = routeKind(s, a, b, opts.water);
  if (!['ground', 'water', 'lift', 'tether', 'space', 'ftl'].includes(k)) return k;
  const kind = k as RouteKind;
  if (!ROUTE_TRANSPORTS[kind].includes(opts.transport)) return `${UNIT_MAP[opts.transport].name} cannot run this route`;
  if (kind === 'space' && opts.transport === 'freighter' && (!a.orbital || !b.orbital)) return 'Bulk Freighters can only dock at stations';
  for (const st of [a, b]) if (!isForeign(st) && docksUsed(s, st) >= st.stats.docks) return `${st.name} has no free dock (build a Supply Depot)`;
  const pool = idleUnits(s, opts.transport, a, kind);
  const have = pool.reduce((x, u) => x + u.count, 0);
  if (have < opts.n) return `Only ${have} idle ${UNIT_MAP[opts.transport].name}s available nearby`;
  const escPool = idleEscorts(s, a, kind).map(u => u.id);
  if (opts.escorts.some(e => !escPool.includes(e))) return 'An escort is not available';
  // consume transports into one convoy stack
  let need = opts.n;
  for (const u of pool) { if (need <= 0) break; const take = Math.min(u.count, need); u.count -= take; need -= take; if (u.count <= 0) killUnit(s, u); }
  const startLoc = a.orbital ? { k: 'orbit' as const, body: a.body } : { k: 'surf' as const, body: a.body, c: a.c, r: a.r };
  const convoy = spawnUnit(s, opts.transport, 'player', startLoc, { count: opts.n, mp: 0 });
  const r: Route = {
    id: s.nextId++, name: `${a.name} → ${b.name}`, from: a.id, to: b.id, kind, transport: opts.transport, n: opts.n,
    convoy: convoy.id, escorts: [...opts.escorts], out: opts.out, back: opts.back, active: true, phase: 'out',
    stats: { trips: 0, delivered: 0, stolen: 0, lost: 0, ambushes: 0 },
  };
  convoy.route = r.id;
  for (const e of opts.escorts) { const eu = unitById(s, e)!; eu.escortOf = convoy.id; eu.loc = { ...startLoc }; eu.dest = undefined; }
  s.routes.push(r);
  loadAt(s, r, convoy, a, b, r.out);
  log(s, `New ${kind} route: ${r.name} (${opts.n}× ${UNIT_MAP[opts.transport].name}${opts.escorts.length ? `, ${opts.escorts.length} escorts` : ', unescorted'}).`);
  return r;
}

export function deleteRoute(s: GameState, id: number) {
  const r = s.routes.find(x => x.id === id);
  if (!r) return;
  const c = unitById(s, r.convoy);
  if (c) { c.route = undefined; const home = settlementById(s, r.from); if (home) for (const [k, v] of Object.entries(c.cargo) as [Res, number][]) add(home.stock, k, v); c.cargo = {}; }
  for (const e of r.escorts) { const eu = unitById(s, e); if (eu) eu.escortOf = undefined; }
  s.routes = s.routes.filter(x => x.id !== id);
}

// ------------------------------------------------------------ cargo handling
function amountAt(st: Settlement, r: Res) { return r === 'colonists' ? st.pop : (st.stock[r] ?? 0); }

function loadAt(s: GameState, route: Route, c: Unit, origin: Settlement, dest: Settlement, manifest: ManifestItem[]) {
  let cap = Math.floor(c.count * (UNIT_MAP[c.type].cargo ?? 0) * getMods(s).cargoMult);
  const m = getMods(s);
  for (const it of manifest) {
    if (cap <= 0) break;
    const space = it.res === 'colonists' ? COLONIST_SPACE : 1;
    let want: number;
    if (isForeign(dest) || isForeign(origin)) want = it.target;
    else if (it.res === 'colonists') want = Math.min(it.target - dest.pop, Math.max(0, dest.stats.housing - dest.pop));
    else want = it.target - amountAt(dest, it.res);
    if (want <= 0.5) continue;
    let avail: number;
    if (isForeign(origin)) {
      if (!FACTION_MAP[origin.owner]?.offers.includes(it.res)) continue;
      avail = Math.floor(s.credits / (PRICES[it.res] * 1.5 / Math.max(0.5, m.tradeMult)));
    } else avail = amountAt(origin, it.res) - Math.max(it.reserve, it.res === 'colonists' ? 2 : 0);
    const amt = Math.floor(Math.min(want, avail, cap / space));
    if (amt <= 0) continue;
    if (isForeign(origin)) s.credits -= amt * PRICES[it.res] * 1.5 / Math.max(0.5, m.tradeMult);
    else if (it.res === 'colonists') origin.pop -= amt;
    else origin.stock[it.res] = (origin.stock[it.res] ?? 0) - amt;
    add(c.cargo, it.res, amt);
    cap -= amt * space;
  }
}

function unloadAt(s: GameState, route: Route, c: Unit, st: Settlement) {
  const m = getMods(s);
  if (isForeign(st)) {
    const d = FACTION_MAP[st.owner], f = s.factions[st.owner];
    if (!d || !f) return;
    for (const [res, amt] of Object.entries(c.cargo) as [Res, number][]) {
      if (!amt || res === 'colonists') continue;
      const wanted = d.wants.includes(res);
      s.credits += amt * PRICES[res] * (wanted ? 1.6 : 0.6) * m.tradeMult;
      if (wanted) { f.relation = Math.min(100, f.relation + amt * 0.03); f.knowledge = Math.min(100, f.knowledge + amt * 0.02 * m.studyMult); }
      f.traded += amt; route.stats.delivered += amt;
      delete c.cargo[res];
    }
    return;
  }
  for (const [res, amt] of Object.entries(c.cargo) as [Res, number][]) {
    if (!amt) continue;
    let accept: number;
    if (res === 'colonists') { accept = Math.min(amt, Math.max(0, Math.floor(st.stats.housing - st.pop))); st.pop += accept; }
    else { accept = Math.min(amt, Math.max(0, st.stats.storage - (st.stock[res] ?? 0))); add(st.stock, res, accept); }
    route.stats.delivered += accept;
    c.cargo[res] = amt - accept;
    if (!c.cargo[res]) delete c.cargo[res];
  }
}

// ------------------------------------------------------------ movement per turn
function surfaceTarget(s: GameState, route: Route, st: Settlement, c: Unit): Hex {
  if (route.kind !== 'water') return { c: st.c, r: st.r };
  const surf = getSurface(uni(s), st.body);
  const water = neighbors(st.c, st.r, surf.w, surf.h).filter(n => isFinite(moveCost(s, c, st.body, n.c, n.r, true)));
  return water.sort((a, b) => hexDist(a, c.loc as any) - hexDist(b, c.loc as any))[0] ?? { c: st.c, r: st.r };
}

function atSettlement(c: Unit, st: Settlement, kind: RouteKind) {
  const l = c.loc;
  if (st.orbital || kind === 'space' || kind === 'ftl') return l.k === 'orbit' && l.body === st.body;
  if (l.k !== 'surf' || l.body !== st.body) return false;
  return kind === 'water' ? hexDist(l, st) <= 1 : l.c === st.c && l.r === st.r;
}

function syncEscorts(s: GameState, c: Unit) {
  for (const e of s.units) if (e.escortOf === c.id && e.loc.k !== 'surf') e.loc = JSON.parse(JSON.stringify(c.loc));
}

export function tickRoutes(s: GameState) {
  for (const r of [...s.routes]) {
    const c = unitById(s, r.convoy);
    const from = settlementById(s, r.from), to = settlementById(s, r.to);
    if (!from || !to) { deleteRoute(s, r.id); continue; }
    if (!c) continue; // convoy destroyed; route waits for a new one
    if (!r.active && r.phase === 'out' && atSettlement(c, from, r.kind)) continue;
    const dest = r.phase === 'out' ? to : from;
    const origin = r.phase === 'out' ? from : to;
    if (c.loc.k === 'transit' || c.loc.k === 'ftl') { syncEscorts(s, c); continue; } // in flight; advanced by the space tick
    if (atSettlement(c, dest, r.kind)) {
      unloadAt(s, r, c, dest);
      if (r.phase === 'out') { loadAt(s, r, c, to, from, r.back); r.phase = 'back'; }
      else {
        r.stats.trips++;
        // leftover cargo the origin couldn't store stays aboard
        loadAt(s, r, c, from, to, r.out); r.phase = 'out';
        if (!Object.keys(c.cargo).length && !r.back.length) continue; // nothing to haul: wait at home
      }
      continue;
    }
    c.mp = UNIT_MAP[c.type].mp + (getMods(s).loadMult - 1);
    switch (r.kind) {
      case 'ground': case 'water': {
        const target = surfaceTarget(s, r, dest, c);
        const path = findPath(c.loc as Hex, target, uni(s).bodies[dest.body].w, uni(s).bodies[dest.body].h, (cc, rr) => moveCost(s, c, dest.body, cc, rr));
        if (path) walk(s, c, path);
        if (atSettlement(c, dest, r.kind)) { unloadAt(s, r, c, dest); if (r.phase === 'out') { loadAt(s, r, c, to, from, r.back); r.phase = 'back'; } else { r.stats.trips++; loadAt(s, r, c, from, to, r.out); r.phase = 'out'; } }
        break;
      }
      case 'tether': {
        // round trip within the turn, no risk
        unloadAt(s, r, c, to); loadAt(s, r, c, to, from, r.back); unloadAt(s, r, c, from); loadAt(s, r, c, from, to, r.out);
        r.stats.trips++;
        break;
      }
      case 'lift': {
        c.loc = dest.orbital ? { k: 'orbit', body: dest.body } : { k: 'surf', body: dest.body, c: dest.c, r: dest.r };
        for (const e of s.units) if (e.escortOf === c.id) e.loc = JSON.parse(JSON.stringify(dest.orbital ? c.loc : { k: 'orbit', body: dest.body }));
        break;
      }
      case 'space': {
        if (c.loc.k === 'surf') c.loc = { k: 'orbit', body: c.loc.body };
        if (c.loc.k === 'orbit' && c.loc.body === dest.body) break;
        orderTransit(s, c, dest.body);
        for (const e of s.units) if (e.escortOf === c.id) e.loc = JSON.parse(JSON.stringify(c.loc));
        break;
      }
      case 'ftl': {
        if (c.loc.k !== 'orbit') break;
        const U = uni(s);
        const destSys = U.bodies[dest.body].system;
        if (U.bodies[c.loc.body].system === destSys) { orderTransit(s, c, dest.body); }
        else if (lanePath(U, U.bodies[c.loc.body].system, destSys)) { orderJump(s, c, destSys); }
        for (const e of s.units) if (e.escortOf === c.id) e.loc = JSON.parse(JSON.stringify(c.loc));
        break;
      }
    }
  }
}

/** After FTL arrival at a jump point, convoys continue to their destination body. */
export function continueFtlConvoys(s: GameState) {
  for (const r of s.routes) {
    if (r.kind !== 'ftl') continue;
    const c = unitById(s, r.convoy);
    const dest = settlementById(s, r.phase === 'out' ? r.to : r.from);
    if (!c || !dest || c.loc.k !== 'orbit') continue;
    if (c.loc.body.endsWith(':jump') && uni(s).bodies[c.loc.body].system === uni(s).bodies[dest.body].system && c.loc.body !== dest.body) {
      orderTransit(s, c, dest.body);
      for (const e of s.units) if (e.escortOf === c.id) e.loc = JSON.parse(JSON.stringify(c.loc));
    }
  }
}

export function reassignConvoy(s: GameState, r: Route, n: number): string | null {
  const from = settlementById(s, r.from);
  if (!from) return 'Origin lost';
  const pool = idleUnits(s, r.transport, from, r.kind);
  const have = pool.reduce((x, u) => x + u.count, 0);
  if (have < n) return `Only ${have} idle ${UNIT_MAP[r.transport].name}s nearby`;
  let need = n;
  for (const u of pool) { if (need <= 0) break; const take = Math.min(u.count, need); u.count -= take; need -= take; if (u.count <= 0) killUnit(s, u); }
  const existing = unitById(s, r.convoy);
  if (existing) { existing.count += n; return null; }
  const loc = from.orbital ? { k: 'orbit' as const, body: from.body } : { k: 'surf' as const, body: from.body, c: from.c, r: from.r };
  const c = spawnUnit(s, r.transport, 'player', loc, { count: n, route: r.id });
  r.convoy = c.id; r.phase = 'out'; r.n = n;
  return null;
}

export const cargoTotal = (c: Stock) => Object.entries(c).reduce((a, [k, v]) => a + (v ?? 0) * (k === 'colonists' ? COLONIST_SPACE : 1), 0);
