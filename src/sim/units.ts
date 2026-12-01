import { UNIT_MAP, isSurfaceCat, type UnitDef } from '../data/units';
import { BUILDING_MAP } from '../data/buildings';
import type { Res } from '../data/types';
import { TERRAIN } from '../world/terrain';
import { bodyDistance, getSurface, lanePath, systemDistance, tileAt } from '../world/gen';
import { findPath, hexDist, neighbors, reachable, type Hex } from '../world/hex';
export type { Hex };
import {
  add, diffOf, getMods, hasTech, isHostile, log, rankOf, RANK_NAME, rand, settlementAt, uni, unitsAt,
  type GameState, type Loc, type Owner, type Settlement, type Unit,
} from './state';
import { isExplored, refreshExplored, tileVisible, unitVisible } from './fog';
import { falloutHexes, radProtection } from './fallout';
import { excavate, excavateError, gainXp } from './progression';

// ------------------------------------------------------------ events for the renderer (not saved)
export type SimEvent =
  | { k: 'phase'; owner: Owner }
  | { k: 'move'; unit: number; body: string; path: Hex[] }
  | { k: 'battle'; body: string | null; c: number; r: number; orbit: string | null; attacker: number; defender: number | null; dmgA: number; dmgD: number; killed: number[]; attType?: string; defType?: string; defOwner?: string; attEnergy?: boolean; defEnergy?: boolean }
  | { k: 'spawn'; unit: number }
  | { k: 'shot'; body: string; from: Hex; to: Hex; target: number; dmg: number; killed: boolean; heavy: boolean }
  | { k: 'heal'; unit: number; amount: number }
  | { k: 'crash'; body: string; c: number; r: number; /** shelling from orbit rather than a falling satellite */ bombard?: boolean };
export const EVENTS: SimEvent[] = [];
export const emit = (e: SimEvent) => { EVENTS.push(e); if (EVENTS.length > 3000) EVENTS.splice(0, 1000); };

// ------------------------------------------------------------ creation
export function spawnUnit(s: GameState, type: string, owner: Owner, loc: Unit['loc'], extra: Partial<Unit> = {}): Unit {
  const u: Unit = { id: s.nextId++, type, owner, loc, hp: 10, mp: 0, acted: true, count: 1, cargo: {}, ...extra };
  s.units.push(u);
  emit({ k: 'spawn', unit: u.id });
  return u;
}

export function killUnit(s: GameState, u: Unit) {
  // troops inside a knocked-out carrier are lost with it
  const riders = s.units.filter(x => x.loc.k === 'aboard' && x.loc.carrier === u.id);
  if (riders.length && u.owner === 'player') log(s, `${riders.length} squad${riders.length > 1 ? 's' : ''} lost inside the destroyed ${UNIT_MAP[u.type].name}.`, 'bad');
  s.units = s.units.filter(x => x.id !== u.id && !riders.includes(x));
  for (const r of s.routes) {
    if (r.convoy === u.id) r.convoy = null;
    r.escorts = r.escorts.filter(e => e !== u.id);
  }
}

// ------------------------------------------------------------ troop carriers (APC)
/** Squads riding inside a carrier. */
export const passengers = (s: GameState, carrier: Unit) => s.units.filter(x => x.loc.k === 'aboard' && x.loc.carrier === carrier.id);
/** Own carriers with room that this squad could board (same or a neighbouring hex). */
export function carriersFor(s: GameState, u: Unit) {
  if (u.loc.k !== 'surf' || UNIT_MAP[u.type].cat !== 'infantry') return [];
  const l = u.loc;
  return s.units.filter(c => c.owner === u.owner && c.id !== u.id && (UNIT_MAP[c.type].troops ?? 0) > passengers(s, c).length
    && c.loc.k === 'surf' && c.loc.body === l.body && hexDist(c.loc, l) <= 1);
}
export function boardError(s: GameState, u: Unit, c: Unit): string | null {
  if (UNIT_MAP[u.type].cat !== 'infantry') return 'Only infantry can ride in a carrier';
  if (!carriersFor(s, u).includes(c)) return 'The carrier must be on this or a neighbouring hex, with room inside';
  if (u.mp <= 0) return 'No movement left this turn';
  return null;
}
/** Climb into a carrier: the squad leaves the map and travels with it until unloaded. */
export function boardCarrier(s: GameState, u: Unit, c: Unit): string | null {
  const err = boardError(s, u, c); if (err) return err;
  const from = u.loc as Extract<Loc, { k: 'surf' }>;
  if (from.c !== (c.loc as any).c || from.r !== (c.loc as any).r) emit({ k: 'move', unit: u.id, body: from.body, path: [{ c: from.c, r: from.r }, { c: (c.loc as any).c, r: (c.loc as any).r }] });
  u.loc = { k: 'aboard', carrier: c.id };
  u.dest = undefined; u.waypoints = undefined; u.auto = undefined; u.fortified = false; u.mp = 0;
  return null;
}
export function unloadError(s: GameState, c: Unit): string | null {
  if (!passengers(s, c).length) return 'Nobody aboard';
  if (c.loc.k !== 'surf') return 'Must be on the ground';
  return null;
}
/** Everyone out onto the carrier's hex. Squads that did not ride this turn can still move. */
export function unloadCarrier(s: GameState, c: Unit): string | null {
  const err = unloadError(s, c); if (err) return err;
  const l = c.loc as Extract<Loc, { k: 'surf' }>;
  for (const p of passengers(s, c)) p.loc = { k: 'surf', body: l.body, c: l.c, r: l.r };
  if (c.owner === 'player') refreshExplored(s);
  return null;
}

// ------------------------------------------------------------ structures on hexes (walls, roads), cached per turn
let hexCache: { sig: string; map: Map<string, { type: string; owner: Owner }[]> } | null = null;
export function structuresAt(s: GameState, body: string, c: number, r: number) {
  let n = 0; for (const x of s.settlements) n += x.buildings.length;
  const sig = `${s.seed}:${s.turn}:${s.settlements.length}:${n}`;
  if (!hexCache || hexCache.sig !== sig) {
    const map = new Map<string, { type: string; owner: Owner }[]>();
    for (const x of s.settlements) if (!x.orbital) for (const b of x.buildings) {
      if (b.left) continue;
      const d = BUILDING_MAP[b.type];
      if (!d.wall && !d.moveMult && !d.fort) continue;
      const k = `${x.body}:${b.c}:${b.r}`;
      (map.get(k) ?? map.set(k, []).get(k)!).push({ type: b.type, owner: x.owner });
    }
    hexCache = { sig, map };
  }
  return hexCache.map.get(`${body}:${c}:${r}`);
}

export const maxMp = (s: GameState, u: Unit) => UNIT_MAP[u.type].mp + (u.route != null && u.owner === 'player' ? getMods(s).loadMult - 1 : 0);

// ------------------------------------------------------------ surface movement
export function moveCost(s: GameState, u: Unit, body: string, c: number, r: number, ignoreUnits = false): number {
  const d = UNIT_MAP[u.type];
  const tile = tileAt(getSurface(uni(s), body), c, r);
  const T = TERRAIN[tile.t];
  let cost: number;
  if (d.air) cost = 1;   // aircraft fly over everything
  else if (u.type === 'u_ghultar') cost = T.water || !isFinite(T.cost) && tile.t !== 'mountains' ? Infinity : 1;   // tunnel under any ground
  else if (d.cat === 'water') cost = T.water ? 1 : Infinity;
  else if (d.amphib) cost = T.water ? 1 : T.cost;
  else if (T.water) cost = Infinity;
  else if (d.cat === 'land' && tile.t === 'mountains') cost = Infinity;
  else cost = T.cost;
  if (!isFinite(cost)) return cost;
  const here = structuresAt(s, body, c, r);
  if (here) for (const x of here) {
    const bd = BUILDING_MAP[x.type];
    if (bd.wall && isHostile(s, u.owner, x.owner) && d.cat !== 'water') return Infinity;
    if (bd.moveMult && !T.water) cost *= bd.moveMult;
  }
  if (ignoreUnits) return cost;
  // can't walk into hostiles; hostile settlements block too
  for (const o of unitsAt(s, body, c, r)) if (o.id !== u.id && isHostile(s, u.owner, o.owner)) return Infinity;
  const st = settlementAt(s, body, c, r);
  if (st && isHostile(s, u.owner, st.owner)) return Infinity;
  // water units can dock into a friendly coastal settlement hex
  return cost;
}

export function reachableHexes(s: GameState, u: Unit) {
  if (u.loc.k !== 'surf') return new Map<number, number>();
  const l = u.loc;
  const b = uni(s).bodies[l.body];
  return reachable({ c: l.c, r: l.r }, u.mp, b.w, b.h, (c, r) => moveCost(s, u, l.body, c, r));
}

export function pathTo(s: GameState, u: Unit, target: Hex, ignoreUnits = false): Hex[] | null {
  if (u.loc.k !== 'surf') return null;
  const l = u.loc;
  const b = uni(s).bodies[l.body];
  return findPath({ c: l.c, r: l.r }, target, b.w, b.h, (c, r) => moveCost(s, u, l.body, c, r, ignoreUnits));
}

/** Walk along a path as far as movement allows. Returns hexes actually walked (incl. start). */
export function walk(s: GameState, u: Unit, path: Hex[]): Hex[] {
  if (u.loc.k !== 'surf' || path.length < 2) return [];
  const l = u.loc;
  const walked: Hex[] = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const h = path[i];
    const cost = moveCost(s, u, l.body, h.c, h.r);
    if (!isFinite(cost)) break;
    if (u.mp <= 0) break;
    if (cost > u.mp && walked.length > 1) break; // first step always allowed with any mp
    u.mp = Math.max(0, u.mp - cost);
    walked.push(h);
    l.c = h.c; l.r = h.r;
  }
  if (walked.length > 1) {
    emit({ k: 'move', unit: u.id, body: l.body, path: walked });
    if (u.owner === 'player') refreshExplored(s);
  }
  return walked;
}

/** Walk toward a target; whatever is left becomes a standing order for later turns. */
export function moveUnitTo(s: GameState, u: Unit, target: Hex): string | null {
  if (u.loc.k !== 'surf') return 'Not on a surface';
  if (u.loc.c === target.c && u.loc.r === target.r) { u.dest = undefined; return null; }
  u.fortified = false;
  if (u.mp <= 0) {
    if (!pathTo(s, u, target, true)) return 'No path';
    u.dest = target; return null;
  }
  const path = pathTo(s, u, target);
  if (!path) { if (!pathTo(s, u, target, true)) return 'No path'; u.dest = target; return null; } // blocked by units for now
  const walked = walk(s, u, path);
  const at = walked[walked.length - 1] ?? { c: u.loc.c, r: u.loc.r };
  u.dest = at.c !== target.c || at.r !== target.r ? target : undefined;
  return null;
}

// ------------------------------------------------------------ order queue
/** Give a move order. With `append`, it is added after the unit's current orders (shift-click). */
export function queueMove(s: GameState, u: Unit, to: Hex, append = false): string | null {
  if (u.loc.k !== 'surf') return 'Not on a surface';
  const target = { c: to.c, r: to.r };
  const last = append ? (u.waypoints?.length ? u.waypoints[u.waypoints.length - 1] : u.dest) : undefined;
  const from = last ?? { c: u.loc.c, r: u.loc.r };
  const b = uni(s).bodies[u.loc.body];
  if (!findPath(from, target, b.w, b.h, (c, r) => moveCost(s, u, (u.loc as any).body, c, r, true))) return 'No path';
  u.auto = undefined; u.fortified = false;
  if (append && u.dest) (u.waypoints ??= []).push(target);
  else { u.dest = target; u.waypoints = append ? u.waypoints : undefined; }
  continueOrders(s, u);
  return null;
}

/** Work through dest and queued waypoints with the movement left this turn. */
export function continueOrders(s: GameState, u: Unit) {
  for (let guard = 0; guard < 10; guard++) {
    if (!u.dest) { const n = u.waypoints?.shift(); if (!n) break; u.dest = n; }
    if (u.mp <= 0) break;
    const err = moveUnitTo(s, u, u.dest);
    if (err) {
      if (u.owner === 'player') log(s, `${unitLabel(s, u)} cannot reach its destination: orders cancelled.`, 'info', u.loc.k === 'surf' ? { body: u.loc.body, c: u.loc.c, r: u.loc.r } : undefined);
      u.dest = undefined; u.waypoints = undefined; break;
    }
    if (u.dest) break; // still on the way
  }
  if (u.waypoints && !u.waypoints.length) u.waypoints = undefined;
}

export const clearOrders = (u: Unit) => { u.dest = undefined; u.waypoints = undefined; u.auto = undefined; };

// ------------------------------------------------------------ automation
/** Head for the nearest place that will reveal unexplored ground, avoiding known hostiles. */
export function autoExplore(s: GameState, u: Unit): boolean {
  for (let leg = 0; leg < 4; leg++) {
    if (u.loc.k !== 'surf' || u.mp <= 0) return true;
    const l = u.loc;
    const b = uni(s).bodies[l.body];
    const danger = new Set<string>();
    for (const o of s.units) if (o.loc.k === 'surf' && o.loc.body === l.body && isHostile(s, u.owner, o.owner) && unitVisible(s, o))
      for (const h of [{ c: o.loc.c, r: o.loc.r }, ...neighbors(o.loc.c, o.loc.r, b.w, b.h)]) danger.add(`${h.c},${h.r}`);
    if (radProtection(s, u) < 1) for (const h of falloutHexes(s, l.body)) danger.add(`${h.c},${h.r}`);   // don't wander into fallout unprotected
    const costs = reachable({ c: l.c, r: l.r }, 40, b.w, b.h, (c, r) => moveCost(s, u, l.body, c, r));
    // scouts on automatic go for known expedition sites first, and dig in when they get there
    if (u.owner === 'player' && UNIT_MAP[u.type].role === 'scout') {
      const here = s.sites?.find(x => x.body === l.body && x.c === l.c && x.r === l.r);
      if (here) { if (!excavateError(s, u)) excavate(s, u); return true; }
      let site: Hex | null = null, sc = Infinity;
      for (const x of s.sites ?? []) {
        if (x.body !== l.body || !isExplored(s, l.body, x.c, x.r) || danger.has(`${x.c},${x.r}`)) continue;
        const cost = costs.get(x.r * b.w + x.c);
        if (cost !== undefined && cost < sc) { sc = cost; site = { c: x.c, r: x.r }; }
      }
      if (site) {
        const before = u.mp;
        u.dest = undefined; u.waypoints = undefined;
        moveUnitTo(s, u, site);
        u.dest = undefined;
        const at = u.loc as Hex;
        if (at.c === site.c && at.r === site.r && !excavateError(s, u)) { excavate(s, u); return true; }
        if (u.mp >= before) break;
        continue;
      }
    }
    let best: Hex | null = null, bestScore = Infinity;
    const sight = UNIT_MAP[u.type].sight;
    for (const [k, cost] of costs) {
      const c = k % b.w, r = Math.floor(k / b.w);
      if ((c === l.c && r === l.r) || danger.has(`${c},${r}`)) continue;
      let unknown = 0;
      for (let dr = -sight; dr <= sight; dr++) for (let dc = -sight; dc <= sight; dc++) {
        const cc = c + dc, rr = r + dr;
        if (cc < 0 || rr < 0 || cc >= b.w || rr >= b.h || hexDist({ c, r }, { c: cc, r: rr }) > sight) continue;
        if (!isExplored(s, l.body, cc, rr)) unknown++;
      }
      if (!unknown) continue;
      const score = cost - Math.min(unknown, 12) * 0.35;
      if (score < bestScore) { bestScore = score; best = { c, r }; }
    }
    if (!best) {
      u.auto = undefined; u.dest = undefined;
      if (u.owner === 'player') log(s, `${unitLabel(s, u)} has nothing left to explore nearby and awaits orders.`, 'info', { body: l.body, c: l.c, r: l.r });
      return false;
    }
    u.dest = undefined; u.waypoints = undefined;
    const before = u.mp;
    moveUnitTo(s, u, best);
    u.dest = undefined; // re-plan every leg: what we saw may change the best target
    if (u.mp >= before) break;
  }
  return true;
}

// ------------------------------------------------------------ combat
export function attackPower(s: GameState, u: Unit, enemyShield: number) {
  const d = UNIT_MAP[u.type];
  const human = u.owner === 'player';
  const m = getMods(s);
  const pierce = human ? Math.min(0.9, m.shieldPierce) : 0;
  if (u.refit === 'energy') {
    // M13 Gauss rifles: the squad's whole firepower is now energy, strong against shields
    return (d.atk + d.nrg) * 1.15 * (human ? m.energyWeaponMult * m.attackMult : 1) * (0.6 + 0.6 * enemyShield) * (1 + 0.1 * rankOf(u));
  }
  const kin = d.atk * (human ? m.ballisticMult : 1) * (1 - enemyShield * 0.6 * (1 - pierce));
  const nrgOn = !human || m.energyWeapons > 0;
  const nrg = nrgOn ? d.nrg * (human ? m.energyWeaponMult : 1) * (0.6 + 0.6 * enemyShield) : 0;
  const wings = d.id === 'carrier' && u.loc.k === 'orbit' ? 1.3 : 1;   // fighter wings strike first
  return (kin + nrg) * (d.robot && human ? m.robotMult : 1) * (human ? m.attackMult : 1) * (1 + 0.1 * rankOf(u)) * wings;
}

export function defensePower(s: GameState, u: Unit) {
  const d = UNIT_MAP[u.type];
  const human = u.owner === 'player';
  let def = d.def * (human ? getMods(s).hullMult : 1);
  if (u.loc.k === 'surf') {
    const t = tileAt(getSurface(uni(s), u.loc.body), u.loc.c, u.loc.r).t;
    def *= t === 'mountains' ? 1.5 : t === 'hills' ? 1.25 : t === 'forest' || t === 'jungle' || t === 'ruins' ? 1.15 : 1;
    if (settlementAt(s, u.loc.body, u.loc.c, u.loc.r)) def *= 1.25;
    if (structuresAt(s, u.loc.body, u.loc.c, u.loc.r)?.some(x => BUILDING_MAP[x.type].wall && x.owner === u.owner)) def *= 1.5;
    const fort = structuresAt(s, u.loc.body, u.loc.c, u.loc.r)?.find(x => BUILDING_MAP[x.type].fort && x.owner === u.owner);
    if (fort) def *= BUILDING_MAP[fort.type].fort!;
  }
  if (human && u.route != null) def *= getMods(s).escortMult; // convoy armor research
  if (u.fortified && u.loc.k === 'surf') def *= 1.25;          // dug in behind sandbags
  def *= 1 + 0.1 * rankOf(u);                                  // veterans know how to take cover
  if (human) { const m = getMods(s); def *= (1 + (d.cat === 'infantry' ? m.infantryArmor : d.cat === 'land' || d.cat === 'water' ? m.vehicleArmor : 0)) * m.defenseMult; }
  return def;
}

function strength(s: GameState, u: Unit, vsShield: number, defending: boolean) {
  const hpf = 0.4 + 0.6 * (u.hp / 10);
  const atk = attackPower(s, u, vsShield);
  return (defending ? defensePower(s, u) * 0.7 + atk * 0.5 : atk + defensePower(s, u) * 0.2) * hpf;
}

/** Resolve one attack. Returns damage dealt. */
export function battle(s: GameState, att: Unit, defenders: Unit[], dist = 1): { dmgA: number; dmgD: number; def: Unit } | null {
  if (!defenders.length) return null;
  const ad = UNIT_MAP[att.type];
  // best defender takes the hit; others in the stack add support
  const ranked = [...defenders].sort((a, b) => strength(s, b, ad.shield, true) - strength(s, a, ad.shield, true));
  const def = ranked[0];
  const dd = UNIT_MAP[def.type];
  const A = strength(s, att, dd.shield, false);
  let D = strength(s, def, ad.shield, true);
  for (const o of ranked.slice(1)) D += strength(s, o, ad.shield, true) * 0.3;
  const roll = () => 0.75 + rand(s) * 0.5;
  const total = A + D || 1;
  const convoyArmor = def.owner === 'player' && def.route != null ? Math.max(0.25, getMods(s).escortLossMult) : 1;
  // difficulty: hostiles hit our units harder (or softer)
  const hurtUs = (victim: Unit, by: Unit) => victim.owner === 'player' && by.owner !== 'player' ? diffOf(s).enemyDmg : 1;
  const dmgD = Math.min(10, Math.round(7 * (A / total) * roll() * convoyArmor * hurtUs(def, att)));
  // fired on from beyond its own reach, the defender cannot answer
  const answers = dist <= 1 || (UNIT_MAP[def.type].range ?? 1) >= dist;
  const dmgA = answers ? Math.min(10, Math.round(5 * (D / total) * roll() * (ad.atk + ad.nrg > 0 ? 1 : 1.5) * hurtUs(att, def))) : 0;
  def.hp -= dmgD; att.hp -= dmgA;
  att.acted = true; att.mp = 0;
  const killed: number[] = [];
  const where = att.loc;
  // Convoy losses: a "killed" transport stack loses one vehicle and its share of cargo
  if (def.hp <= 0 && def.count > 1) {
    def.count--; def.hp = 10;
    if (def.owner === 'player') { s.routes.find(r => r.convoy === def.id) && (s.routes.find(r => r.convoy === def.id)!.stats.lost++); }
  }
  if (UNIT_MAP[def.type].role === 'transport' && dmgD > 0) stealCargo(s, att, def, Math.min(1, dmgD / 10 + (def.hp <= 0 ? 1 : 0)));
  // survivors learn: +1 experience for a fight, +2 for a kill
  for (const [u, foe] of [[att, def], [def, att]] as const) if (u.hp > 0) {
    const before = rankOf(u); u.xp = (u.xp ?? 0) + (foe.hp <= 0 ? 2 : 1);
    if (rankOf(u) > before && u.owner === 'player') log(s, `${unitLabel(s, u)} is now ${RANK_NAME[rankOf(u)]}: +${rankOf(u) * 10}% attack and defense.`, 'good');
  }
  for (const u of [def, att]) if (u.hp <= 0) { killed.push(u.id); killUnit(s, u); }
  if (killed.includes(def.id) && att.owner === 'player') gainXp(s, 3);   // the leader learns from every victory
  emit({ k: 'battle', body: where.k === 'surf' ? where.body : null, c: where.k === 'surf' ? where.c : 0, r: where.k === 'surf' ? where.r : 0,
    orbit: where.k === 'orbit' ? where.body : null, attacker: att.id, defender: def.id, dmgA, dmgD, killed, attType: att.type, defType: def.type, defOwner: def.owner, attEnergy: usesEnergy(att), defEnergy: usesEnergy(def) });
  const an = unitLabel(s, att), dn = unitLabel(s, def);
  if (att.owner === 'player' || def.owner === 'player') {
    const at = where.k === 'surf' ? { body: where.body, c: where.c, r: where.r } : undefined;
    const outcome = killed.includes(def.id) ? `${dn} destroyed` : killed.includes(att.id) ? `${an} destroyed` : `${dmgD} vs ${dmgA} damage`;
    log(s, `⚔ ${an} attacked ${dn}: ${outcome}.`, def.owner === 'player' && killed.includes(def.id) ? 'bad' : 'combat', at);
  }
  return { dmgA, dmgD, def };
}

function stealCargo(s: GameState, thief: Unit, victim: Unit, frac: number) {
  const recov = victim.owner === 'player' ? Math.min(0.9, getMods(s).stolenRecovery) : 0;
  let total = 0;
  for (const [r, v] of Object.entries(victim.cargo) as [Res, number][]) {
    const take = Math.floor((v ?? 0) * frac);
    if (take <= 0) continue;
    victim.cargo[r] = (v ?? 0) - take + Math.floor(take * recov);
    total += take - Math.floor(take * recov);
    add(thief.cargo, r, take);
  }
  const route = s.routes.find(r => r.convoy === victim.id);
  if (route) { route.stats.stolen += total; route.stats.ambushes++; }
  if (total > 0 && victim.owner === 'player') log(s, `☠ Raiders stole ${total} cargo from ${unitLabel(s, victim)}.`, 'bad');
}

export const usesEnergy = (u: Unit) => u.refit === 'energy' || UNIT_MAP[u.type].nrg > UNIT_MAP[u.type].atk;

export const REFIT_COST: Partial<Record<Res, number>> = { alloys: 15, components: 10, salvage: 5 };
/** Re-arm a Marine Squad with M13 Gauss rifles (after Pulse Lasers), inside one of our settlements. */
export function refitError(s: GameState, u: Unit): string | null {
  if (u.type !== 'marines') return 'Only Marine Squads can be refit';
  if (u.refit === 'energy') return 'Already carrying Gauss rifles';
  if (!hasTech(s, 'w_laser')) return 'Requires Pulse Lasers';
  if (u.loc.k !== 'surf') return 'Must be on a planet surface';
  const l = u.loc;
  const st = s.settlements.find(x => x.owner === 'player' && !x.orbital && x.body === l.body && x.c === l.c && x.r === l.r);
  if (!st) return 'Move the squad into one of our settlements to refit';
  for (const [r, v] of Object.entries(REFIT_COST) as [Res, number][]) if ((st.stock[r] ?? 0) < v) return `${st.name} lacks the materials`;
  return null;
}
export function refitUnit(s: GameState, u: Unit): string | null {
  const err = refitError(s, u); if (err) return err;
  const l = u.loc as Extract<Unit['loc'], { k: 'surf' }>;
  const st = s.settlements.find(x => x.owner === 'player' && !x.orbital && x.body === l.body && x.c === l.c && x.r === l.r)!;
  for (const [r, v] of Object.entries(REFIT_COST) as [Res, number][]) st.stock[r] = (st.stock[r] ?? 0) - v;
  u.refit = 'energy'; u.mp = 0;
  log(s, `${st.name}: a Marine Squad is now armed with M13 Gauss rifles (energy weapons).`, 'good', { body: l.body, c: l.c, r: l.r });
  return null;
}

export function unitLabel(s: GameState, u: Unit) {
  const d = UNIT_MAP[u.type];
  const who = u.owner === 'player' ? '' : u.owner === 'raiders' ? 'Raider ' : u.owner === 'wild' ? '' : (s.factions[u.owner] ? u.owner[0].toUpperCase() + u.owner.slice(1) + ' ' : '');
  return `${who}${d.name}${u.refit === 'energy' ? ' (Gauss)' : ''}${u.count > 1 ? ` ×${u.count}` : ''}`;
}

/** Player/AI attack on a surface hex: units first, then the settlement itself. */
export function attackHex(s: GameState, att: Unit, c: number, r: number): string | null {
  if (att.loc.k !== 'surf') return 'Not on a surface';
  const d = UNIT_MAP[att.type];
  if (d.atk + d.nrg <= 0) return 'This unit cannot attack';
  if (att.acted) return 'Already attacked this turn';
  const dist = hexDist(att.loc, { c, r }), reach = d.range ?? 1;
  if (dist < 1 || dist > reach) return reach > 1 ? `Target must be within ${reach} hexes` : 'Target must be adjacent';
  if (dist > 1 && att.owner === 'player' && !tileVisible(s, att.loc.body, c, r)) return 'Cannot see the target';
  const body = att.loc.body;
  const enemies = unitsAt(s, body, c, r).filter(o => isHostile(s, att.owner, o.owner));
  const isWaterTarget = TERRAIN[tileAt(getSurface(uni(s), body), c, r).t].water;
  if (enemies.length) {
    if (d.cat !== 'water' && !d.amphib && isWaterTarget && d.cat !== 'land') return 'Cannot reach targets on water';
    battle(s, att, enemies, dist);
    afterSurfaceAttack(s, att, body, c, r);
    return null;
  }
  const st = settlementAt(s, body, c, r);
  if (st && isHostile(s, att.owner, st.owner)) { assaultSettlement(s, att, st, dist); return null; }
  return 'Nothing hostile there';
}

function afterSurfaceAttack(s: GameState, att: Unit, body: string, c: number, r: number) {
  // Clearing camps/nests: winning a fight on an emptied lair destroys it
  const tile = tileAt(getSurface(uni(s), body), c, r);
  const key = `${body}:${c}:${r}`;
  if ((tile.f === 'camp' || tile.f === 'nest') && !s.cleared.includes(key) && att.hp > 0 && att.owner === 'player') {
    const left = unitsAt(s, body, c, r).filter(o => o.owner === 'raiders' || o.owner === 'wild');
    if (!left.length) {
      s.cleared.push(key);
      const loot = tile.f === 'camp' ? 40 : 0;
      log(s, tile.f === 'camp' ? `★ Raider camp destroyed! Recovered ${loot} alloys of stolen goods (sent to HQ).` : '★ Creature nest burned out.', 'good', { body, c, r });
      const hq = s.settlements.find(x => x.id === s.hq);
      if (hq && loot) add(hq.stock, 'alloys', loot);
    }
  }
}

// ------------------------------------------------------------ razing lairs
/** A raider camp or creature nest on or next to this squad that it could burn out (none defending it). */
export function lairFor(s: GameState, u: Unit): Hex | null {
  const d = UNIT_MAP[u.type];
  if (u.loc.k !== 'surf' || d.cat !== 'infantry' || d.role !== 'combat' || d.atk + d.nrg <= 0) return null;
  const l = u.loc, surf = getSurface(uni(s), l.body);
  for (const h of [{ c: l.c, r: l.r }, ...neighbors(l.c, l.r, surf.w, surf.h)]) {
    const f = tileAt(surf, h.c, h.r).f;
    if ((f === 'camp' || f === 'nest') && !s.cleared.includes(`${l.body}:${h.c}:${h.r}`)) return h;
  }
  return null;
}
export function razeError(s: GameState, u: Unit): string | null {
  const h = lairFor(s, u);
  if (!h) return 'Infantry must stand on or next to a raider camp or creature nest';
  if (u.acted || u.mp <= 0) return 'No action left this turn';
  if (unitsAt(s, (u.loc as any).body, h.c, h.r).some(o => isHostile(s, u.owner, o.owner))) return 'Defenders still hold it: clear them out first';
  return null;
}
/** Burn out a lair for good: nothing spawns there again, and raider camps give up their stolen goods. */
export function razeLair(s: GameState, u: Unit): string | null {
  const err = razeError(s, u); if (err) return err;
  const h = lairFor(s, u)!, body = (u.loc as any).body as string;
  const camp = tileAt(getSurface(uni(s), body), h.c, h.r).f === 'camp';
  s.cleared.push(`${body}:${h.c}:${h.r}`);
  u.acted = true; u.mp = 0;
  const loot: Partial<Record<Res, number>> = camp ? { alloys: 30, scrap: 40, food: 15 } : { food: 10 };
  const hq = s.settlements.find(x => x.id === s.hq) ?? s.settlements.find(x => x.owner === 'player');
  if (hq) for (const [r, v] of Object.entries(loot) as [Res, number][]) add(hq.stock, r, v);
  emit({ k: 'shot', body, from: { c: (u.loc as any).c, r: (u.loc as any).r }, to: h, target: -1, dmg: 0, killed: false, heavy: true });   // the blaze
  log(s, camp ? `★ Raider camp razed and pillaged: ${hq ? '30 alloys, 40 scrap and 15 food recovered. ' : ''}No more bands will gather there.`
    : '★ Creature nest burned out. Nothing will breed there again.', 'good', { body, c: h.c, r: h.r });
  return null;
}

export function settlementDefense(s: GameState, st: Settlement) {
  let d = 4 + st.pop * 0.3;
  for (const b of st.buildings) if (!b.left && BUILDING_MAP[b.type].defense) d += BUILDING_MAP[b.type].defense!;
  return d;
}

export function assaultSettlement(s: GameState, att: Unit, st: Settlement, dist = 1) {
  const A = strength(s, att, 0, false);
  const D = settlementDefense(s, st);
  const roll = 0.75 + rand(s) * 0.5;
  const dmg = Math.round(12 * (A / (A + D)) * roll * (st.owner === 'player' && att.owner !== 'player' ? diffOf(s).enemyDmg : 1));
  const back = dist > 1 ? 0 : Math.round(5 * (D / (A + D)) * (0.75 + rand(s) * 0.5));   // shelling from range: the garrison can't reply
  att.hp -= back; att.acted = true; att.mp = 0;
  st.integrity -= dmg;
  const killed: number[] = [];
  if (att.hp <= 0) { killed.push(att.id); killUnit(s, att); }
  emit({ k: 'battle', body: st.orbital ? null : st.body, c: st.c, r: st.r, orbit: st.orbital ? st.body : null, attacker: att.id, defender: null, dmgA: back, dmgD: dmg, killed, attType: att.type });
  // raiders and beasts plunder
  if (att.owner === 'raiders' || att.owner === 'wild') {
    for (const r of ['food', 'alloys', 'scrap', 'fuel', 'components'] as Res[]) {
      const v = st.stock[r] ?? 0; const take = Math.floor(v * 0.1 * dmg / 6);
      st.stock[r] = v - take; if (att.owner === 'raiders' && att.hp > 0) add(att.cargo, r, take);
    }
    st.pop = Math.max(0, st.pop - dmg * 0.05);
  }
  if (st.owner === 'player') log(s, `⚠ ${st.name} attacked by ${unitLabel(s, att)}! Integrity ${Math.max(0, Math.round(st.integrity))}%.`, 'bad', st.orbital ? undefined : { body: st.body, c: st.c, r: st.r });
  if (st.integrity <= 0) settlementFalls(s, st, att.owner);
}

import { captureCapital } from './diplomacy';
import { rejoin } from './society';
function settlementFalls(s: GameState, st: Settlement, by: Owner) {
  if (by === 'player' && st.rebel) { rejoin(s, st); log(s, `${st.name} has been retaken and rejoins humanity.`, 'good'); return; }
  if (by === 'player' && st.owner !== 'player') { captureCapital(s, st); return; }
  if (st.owner === 'player') {
    if (st.id === s.hq) { st.integrity = 10; st.pop *= 0.7; log(s, `☠ ${st.name} was overrun! Defenders barely held the core.`, 'bad'); return; }
    log(s, `☠ ${st.name} has fallen. The outpost is lost.`, 'bad');
    s.settlements = s.settlements.filter(x => x.id !== st.id);
    s.routes = s.routes.filter(r => r.from !== st.id && r.to !== st.id);
  }
}

// ------------------------------------------------------------ space movement
export function orderTransit(s: GameState, u: Unit, toBody: string): string | null {
  if (u.loc.k !== 'orbit') return 'Ship must be in orbit';
  if (UNIT_MAP[u.type].sat) return 'Satellites stay in orbit of the world they were launched from';
  if (UNIT_MAP[u.type].mp <= 0) return 'This platform cannot move';
  const from = u.loc.body;
  const U = uni(s);
  if (U.bodies[from].system !== U.bodies[toBody].system) return 'Different system';
  if (from === toBody) return 'Already there';
  const dist = bodyDistance(U, from, toBody);
  const speed = UNIT_MAP[u.type].mp * (u.owner === 'player' ? getMods(s).spaceSpeedMult : 1);
  const total = Math.max(1, Math.ceil(dist / speed));
  u.loc = { k: 'transit', system: U.bodies[from].system, from, to: toBody, t: 0, total };
  u.mp = 0;
  return null;
}

export function ftlLegTurns(s: GameState, u: Unit, a: string, b: string) {
  const speed = UNIT_MAP[u.type].mp * (u.owner === 'player' ? getMods(s).ftlSpeedMult : 1);
  return Math.max(1, Math.ceil(systemDistance(uni(s), a, b) / speed));
}

export function orderJump(s: GameState, u: Unit, toSystem: string): string | null {
  const d = UNIT_MAP[u.type];
  if (d.cat !== 'ftl') return 'No fold drive';
  if (u.loc.k !== 'orbit') return 'Ship must be in orbit';
  const U = uni(s);
  const from = U.bodies[u.loc.body].system;
  const path = lanePath(U, from, toSystem);
  if (!path || path.length < 2) return 'No route';
  if (u.owner === 'player' && !path.every(p => s.knownSystems.includes(p))) return 'Route passes through undiscovered space';
  u.loc = { k: 'ftl', path, leg: 0, t: 0, legTotal: ftlLegTurns(s, u, path[0], path[1]), dest: toSystem };
  u.mp = 0;
  return null;
}

/** Advance in-flight ships by one turn. */
export function advanceSpace(s: GameState, u: Unit) {
  const l = u.loc;
  if (l.k === 'transit') {
    l.t++;
    if (l.t >= l.total) { u.loc = { k: 'orbit', body: l.to }; arrivedAt(s, u, l.to); }
  } else if (l.k === 'ftl') {
    l.t++;
    if (l.t >= l.legTotal) {
      l.leg++; l.t = 0;
      const sys = l.path[l.leg];
      if (u.owner === 'player') discoverSystem(s, sys);
      if (l.leg >= l.path.length - 1) { u.loc = { k: 'orbit', body: `${sys}:jump` }; arrivedAt(s, u, `${sys}:jump`); }
      else l.legTotal = ftlLegTurns(s, u, l.path[l.leg], l.path[l.leg + 1]);
    }
  }
}

function arrivedAt(s: GameState, u: Unit, body: string) {
  if (u.owner === 'player' && u.route == null) log(s, `${unitLabel(s, u)} arrived at ${uni(s).bodies[body].name}.`, 'info');
}

import { discoverSystem } from './diplomacy';

export function spaceAttack(s: GameState, att: Unit, target: Unit): string | null {
  if (att.loc.k !== 'orbit' || target.loc.k !== 'orbit' || att.loc.body !== target.loc.body) return 'Target must share your orbit';
  const d = UNIT_MAP[att.type];
  if (d.atk + d.nrg <= 0) return 'Unarmed';
  if (att.acted) return 'Already attacked this turn';
  const tb = (target.loc as { body: string }).body;
  const stack = s.units.filter(o => o.loc.k === 'orbit' && o.loc.body === tb && o.owner === target.owner);
  battle(s, att, stack);
  return null;
}

// ------------------------------------------------------------ founding settlements
export function canFoundAt(s: GameState, body: string, c: number, r: number): string | null {
  const surf = getSurface(uni(s), body);
  const t = tileAt(surf, c, r);
  if (TERRAIN[t.t].water || !isFinite(TERRAIN[t.t].cost) || t.t === 'mountains') return 'Needs buildable land';
  for (const st of s.settlements) if (!st.orbital && st.body === body && hexDist(st, { c, r }) < 4) return 'Too close to another settlement';
  if (unitsAt(s, body, c, r).some(u => u.owner !== 'player')) return 'Hex occupied';
  return null;
}

export function colonyTechFor(s: GameState, body: string): string | null {
  const b = uni(s).bodies[body];
  if (body === 'sol:terra') return null;
  if (b.system !== 'sol') return 'c_exo';
  if (b.kind === 'asteroid') return 'c_belt';
  if (b.parent) return b.kind === 'ice' || b.kind === 'tundra' ? (hasTech(s, 'c_luna') ? null : 'c_luna') : 'c_luna';
  return 'c_mars';
}

import { newSettlement, setupCapital } from './economy';
export function foundSettlement(s: GameState, u: Unit, body: string, c: number, r: number, name: string): string | null {
  const d = UNIT_MAP[u.type];
  if (d.role !== 'colony') return 'Only settler units can found settlements';
  const err = canFoundAt(s, body, c, r); if (err) return err;
  if (d.cat === 'land' || d.cat === 'infantry') {
    if (u.loc.k !== 'surf' || u.loc.body !== body || u.loc.c !== c || u.loc.r !== r) return 'Move the convoy onto the site first';
  } else {
    if (u.loc.k !== 'orbit' || u.loc.body !== body) return 'Lander must be in orbit of that world';
    const tech = colonyTechFor(s, body);
    if (tech && !hasTech(s, tech)) return 'Requires colonization research for this kind of world';
  }
  const capital = !s.settlements.some(x => x.owner === 'player');
  killUnit(s, u);
  const st = newSettlement(s, 'player', body, c, r, name, false);
  st.pop = 2;
  st.stock = { food: 40, water: 40, scrap: 40, alloys: 30 };
  if (capital) setupCapital(s, st);
  log(s, capital ? `★ ${name} founded: the survivors dig in and the capital rises.` : `★ ${name} founded on ${uni(s).bodies[body].name}.`, 'good', { body, c, r });
  refreshExplored(s);
  return null;
}

export const surfaceUnit = (d: UnitDef) => isSurfaceCat(d.cat);
export function freeAdjacent(s: GameState, body: string, c: number, r: number, u: Unit): Hex {
  const b = uni(s).bodies[body];
  if (isFinite(moveCost(s, u, body, c, r))) return { c, r };
  for (const n of neighbors(c, r, b.w, b.h)) if (isFinite(moveCost(s, u, body, n.c, n.r))) return n;
  return { c, r };
}
