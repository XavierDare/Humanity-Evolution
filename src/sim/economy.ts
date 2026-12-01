import type { Mods, Res, Stock } from '../data/types';
import { BUILDING_MAP, bkind, type BuildingDef } from '../data/buildings';
import { UNIT_MAP } from '../data/units';
import { TERRAIN, TILE_YIELD, yieldText, type YieldKey } from '../world/terrain';
import { getSurface, terraformTile, tileAt } from '../world/gen';
import { hexDist, hexesInRange, neighbors, type Hex } from '../world/hex';
import {
  add, canAfford, emptyStats, getMods, hasTech, isHostile, log, paceTurns, pay, rand, uni, unitsAt,
  type GameState, type Owner, type Settlement, type Unit,
} from './state';
import { spawnUnit, moveCost, killUnit, moveUnitTo } from './units';
import { deploySatellite, settlementCovered } from './satellites';
import { settlementFactors } from './society';
import { isExplored, refreshExplored } from './fog';

const RES_MULT: Partial<Record<Res, keyof Mods>> = {
  food: 'foodMult', water: 'waterMult', ore: 'oreMult', alloys: 'alloyMult', rare: 'rareMult',
  salvage: 'salvageMult', fuel: 'fuelMult', scrap: 'scrapMult', components: 'componentMult', exotics: 'exoticMult',
};
export const FOOD_PER_POP = 1;
export const WATER_PER_POP = 1;

export function newSettlement(s: GameState, owner: Owner, body: string, c: number, r: number, name: string, orbital: boolean): Settlement {
  const center = orbital ? 'station_core' : owner === 'player' ? 'hub' : 'xeno_capital';
  const st: Settlement = {
    id: s.nextId++, name, owner, body, c: orbital ? -1 : c, r: orbital ? -1 : r, orbital, pop: 0, stock: {},
    buildings: [{ type: center, c: orbital ? 0 : c, r: orbital ? 0 : r, left: 0 }], queue: [], radius: orbital ? 0 : 1,
    integrity: 100, founded: s.turn, stats: emptyStats(),
  };
  s.settlements.push(st);
  recalcStatic(s, st);
  return st;
}

/** Capacity stats (housing, storage, docks, defense) available immediately, before the next turn's production run. */
export function recalcStatic(s: GameState, st: Settlement) {
  const m = getMods(s);
  const isPlayer = st.owner === 'player';
  let housing = 0, storage = 0, docks = 0, defense = 0;
  for (const b of st.buildings) {
    if (b.left) continue;
    const d = BUILDING_MAP[b.type];
    housing += d.housing ?? 0; storage += d.storage ?? 0; docks += d.docks ?? 0; defense += d.defense ?? 0;
  }
  st.stats.housing = housing * (isPlayer ? m.housingMult : 1);
  st.stats.storage = Math.max(100, storage * (isPlayer ? m.storageMult : 1));
  st.stats.docks = docks; st.stats.defense = defense;
}

export function footprint(s: GameState, st: Settlement): Hex[] {
  if (st.orbital) return [];
  const b = uni(s).bodies[st.body];
  return hexesInRange({ c: st.c, r: st.r }, st.radius, b.w, b.h);
}

export function settlementRadius(st: Settlement) {
  if (st.orbital) return 0;
  const base = st.buildings.some(b => b.type === 'bunker' || b.type === 'xeno_capital') ? 2 : 1;
  return Math.min(4, base + (st.pop >= 25 ? 2 : st.pop >= 10 ? 1 : 0));
}

export const maxModules = (st: Settlement) => 6 + Math.floor(st.pop / 5);
/** City buildings share the settlement tile; how many fit grows with population. */
export const cityCap = (st: Settlement) => 6 + Math.floor(st.pop / 2);
export const cityUsed = (st: Settlement) => st.buildings.filter(b => bkind(b.type) === 'city' && BUILDING_MAP[b.type].buildable !== false).length;
const wonderBuilt = (s: GameState, id: string) => s.settlements.some(x => x.owner === 'player' && x.buildings.some(b => b.type === id));

export function solarFactor(s: GameState, body: string) {
  const U = uni(s);
  let b = U.bodies[body];
  if (b.parent) b = U.bodies[b.parent];
  return Math.max(0.15, Math.min(3, 23 / Math.max(5, b.orbit)));
}

function isCoastal(s: GameState, body: string, c: number, r: number) {
  const surf = getSurface(uni(s), body);
  return neighbors(c, r, surf.w, surf.h).some(n => TERRAIN[tileAt(surf, n.c, n.r).t].water);
}

/** Why a building can't go on this hex (or null if it can). Orbital: c/r ignored. */
export function canPlace(s: GameState, st: Settlement, def: BuildingDef, c: number, r: number): string | null {
  if (def.buildable === false) return 'Cannot be built';
  if (def.tech && !hasTech(s, def.tech)) return 'Requires research';
  const kind = def.kind ?? 'city';
  if (kind === 'improvement') return 'Built in the field by an Engineer crew';
  if (def.wonder && wonderBuilt(s, def.id)) return 'Wonder already built';
  const nOf = st.buildings.filter(b => b.type === def.id).length;
  if (def.max && nOf >= def.max) return 'Limit reached';
  if (st.orbital) {
    if (def.where === 'surface') return 'Surface only';
    if (st.buildings.length >= maxModules(st)) return 'Station needs more population for new modules';
    return null;
  }
  if (def.where === 'orbital') return 'Station module';
  if (kind === 'city') {
    if (cityUsed(st) >= cityCap(st)) return 'No room left in the settlement: grow the population';
    if (def.coastal && !isCoastal(s, st.body, st.c, st.r)) return 'The settlement must be next to water';
    return null;
  }
  if (hexDist(st, { c, r }) > st.radius) return 'Outside the settlement footprint';
  if (c === st.c && r === st.r) return 'That is the settlement itself';
  if (structureOnHex(s, st.body, c, r, true)) return 'Hex already built on';
  const tile = tileAt(getSurface(uni(s), st.body), c, r);
  const T = TERRAIN[tile.t];
  if (T.water) return 'Cannot build on water';
  if (!isFinite(T.cost)) return 'Impassable terrain';
  if (tile.t === 'mountains' && !def.needFeature) return 'Too steep';
  if (def.needFeature || def.needTerrain) {
    const featOk = def.needFeature?.includes(tile.f as any) ?? false;
    const terrOk = def.needTerrain?.includes(tile.t) ?? false;
    if (!featOk && !terrOk) return `Needs ${def.needFeature ? def.needFeature.join(' or ') + ' deposit' : ''}${def.needFeature && def.needTerrain && !def.needTerrain.includes('plains') ? ' or ' + def.needTerrain.join('/') : def.needTerrain && !def.needFeature ? 'flat ground' : ''}`;
  }
  if (def.coastal && !isCoastal(s, st.body, c, r)) return 'Must be next to water';
  if (unitsAt(s, st.body, c, r).some(u => u.owner !== st.owner)) return 'Hex occupied';
  return null;
}

/** Hexes in the footprint where a special building could be placed. */
export function validHexes(s: GameState, st: Settlement, def: BuildingDef): Hex[] {
  return footprint(s, st).filter(h => !canPlace(s, st, def, h.c, h.r));
}

/** Is there a structure on this hex (roads ignored unless asked)? */
export function structureOnHex(s: GameState, body: string, c: number, r: number, ignoreRoads = false) {
  return s.settlements.some(x => !x.orbital && x.body === body && x.buildings.some(b => b.c === c && b.r === r && bkind(b.type) !== 'city' && !(ignoreRoads && b.type === 'road')));
}

// ------------------------------------------------------------ tile improvements (Engineers)
/** The player settlement that would own an improvement on this hex. */
export function improvementOwner(s: GameState, def: BuildingDef, body: string, c: number, r: number): Settlement | undefined {
  const mine = s.settlements.filter(x => x.owner === 'player' && !x.orbital && x.body === body);
  const inside = mine.filter(x => hexDist(x, { c, r }) <= x.radius).sort((a, b) => hexDist(a, { c, r }) - hexDist(b, { c, r }))[0];
  if (inside || !def.anywhere) return inside;
  return mine.sort((a, b) => hexDist(a, { c, r }) - hexDist(b, { c, r }))[0];
}

export function improveSiteError(s: GameState, def: BuildingDef, body: string, c: number, r: number): string | null {
  if (def.tech && !hasTech(s, def.tech)) return 'Requires research';
  const st = improvementOwner(s, def, body, c, r);
  if (!st) return def.anywhere ? 'We have no settlement on this world' : 'Must be inside one of our settlements\' footprint';
  if (c === st.c && r === st.r) return 'That is the settlement itself';
  if (s.settlements.some(x => !x.orbital && x.body === body && x.c === c && x.r === r)) return 'A settlement stands here';
  if (def.id === 'road' ? s.settlements.some(x => x.body === body && x.buildings.some(b => b.type === 'road' && b.c === c && b.r === r)) : structureOnHex(s, body, c, r, true)) return 'Already improved';
  const tile = tileAt(getSurface(uni(s), body), c, r);
  const T = TERRAIN[tile.t];
  if (T.water) return 'Cannot build on water';
  if (!isFinite(T.cost)) return 'Impassable terrain';
  if (tile.t === 'mountains' && !def.needFeature) return 'Too steep';
  if (tile.f && s.cleared.includes(`${body}:${c}:${r}`) && def.needFeature?.includes(tile.f as any)) return 'Deposit exhausted';
  if (def.needFeature || def.needTerrain) {
    const featOk = def.needFeature?.includes(tile.f as any) ?? false;
    const terrOk = def.needTerrain?.includes(tile.t) ?? false;
    if (!featOk && !terrOk) return def.needFeature ? `Needs a ${def.needFeature.join(' or ')} deposit` : 'Needs open, flat ground';
  }
  if (unitsAt(s, body, c, r).some(u => u.owner !== 'player')) return 'Hex occupied';
  return null;
}

/** Footprint hexes where an improvement could go (used at game start and by the city screen). */
export function improvementSpots(s: GameState, st: Settlement, def: BuildingDef): Hex[] {
  return footprint(s, st).filter(h => !improveSiteError(s, def, st.body, h.c, h.r) && improvementOwner(s, def, st.body, h.c, h.r)?.id === st.id);
}

export function canImprove(s: GameState, u: Unit, id: string): string | null {
  const def = BUILDING_MAP[id];
  if (!def || def.kind !== 'improvement') return 'Not an improvement';
  if (UNIT_MAP[u.type].role !== 'worker') return 'Only Engineer crews build improvements';
  if (u.loc.k !== 'surf') return 'Must be on a planet surface';
  const err = improveSiteError(s, def, u.loc.body, u.loc.c, u.loc.r); if (err) return err;
  const st = improvementOwner(s, def, u.loc.body, u.loc.c, u.loc.r)!;
  if (!canAfford(st.stock, def.cost)) return `${st.name} lacks the materials`;
  return null;
}

export function startImprovement(s: GameState, u: Unit, id: string): string | null {
  const err = canImprove(s, u, id); if (err) return err;
  const def = BUILDING_MAP[id];
  const l = u.loc as Extract<Unit['loc'], { k: 'surf' }>;
  const st = improvementOwner(s, def, l.body, l.c, l.r)!;
  pay(st.stock, def.cost);
  st.buildings.push({ type: id, c: l.c, r: l.r, left: Math.max(1, Math.ceil(paceTurns(s, def.turns) / getMods(s).constructionMult)) });
  u.dest = undefined; u.waypoints = undefined; u.auto = undefined; u.fortified = false; u.mp = 0;
  return null;
}

/** An engineer standing on an unfinished improvement is busy building it. */
export function engineerBusy(s: GameState, u: Unit) {
  if (UNIT_MAP[u.type].role !== 'worker' || u.loc.k !== 'surf') return false;
  const l = u.loc;
  return s.settlements.some(x => x.body === l.body && x.buildings.some(b => b.left > 0 && b.c === l.c && b.r === l.r && bkind(b.type) === 'improvement'));
}
const engineerOn = (s: GameState, body: string, c: number, r: number) =>
  s.units.some(u => u.owner === 'player' && UNIT_MAP[u.type].role === 'worker' && u.loc.k === 'surf' && u.loc.body === body && u.loc.c === c && u.loc.r === r);

export function placeBuilding(s: GameState, st: Settlement, id: string, c: number, r: number): string | null {
  const def = BUILDING_MAP[id];
  const err = canPlace(s, st, def, c, r); if (err) return err;
  if (!canAfford(st.stock, def.cost)) return `${st.name} lacks the materials (ship them in)`;
  pay(st.stock, def.cost);
  if (st.orbital) { c = st.buildings.length; r = 0; }
  else if ((def.kind ?? 'city') === 'city') { c = st.c; r = st.r; }
  st.buildings.push({ type: id, c, r, left: Math.max(1, Math.ceil(paceTurns(s, def.turns) / getMods(s).constructionMult)) });
  return null;
}

export function demolish(s: GameState, st: Settlement, idx: number) {
  const b = st.buildings[idx];
  if (!b || BUILDING_MAP[b.type].buildable === false) return;
  for (const [r, v] of Object.entries(BUILDING_MAP[b.type].cost) as [Res, number][]) add(st.stock, r, v * (b.left ? 0.9 : 0.4));
  st.buildings.splice(idx, 1);
}

export function hasFacility(st: Settlement, f: string) {
  return st.buildings.some(b => !b.left && BUILDING_MAP[b.type].facility === f);
}

const FACILITY_HINT: Record<string, string> = {
  barracks: 'Needs a Barracks', vehiclebay: 'Needs a Vehicle Bay', naval: 'Needs a Naval Dock (coastal)',
  launch: 'Needs a Launch Complex in a surface settlement',
  orbitalyard: 'Needs an Orbital Shipyard on a station in orbit (build a Launch Complex, found a station, then add the shipyard)',
  foldyard: 'Needs a Fold Drive Yard on a station in orbit',
};
export function canTrain(s: GameState, st: Settlement, unitId: string): string | null {
  const u = UNIT_MAP[unitId];
  if (!u.human) return 'Not buildable';
  if (u.tech && !hasTech(s, u.tech)) return 'Requires research';
  if (u.doctrine && !s.paths?.doctrines.includes(u.doctrine)) return 'Requires a path doctrine';
  if (u.needsAlly && !Object.values(s.factions).some(f => f.status === 'alliance' || f.status === 'vassal')) return 'Needs an alien ally or vassal';
  if (u.faction && !['alliance', 'vassal', 'occupied'].includes(s.factions[u.faction]?.status)) return 'Needs this civilization as an ally or vassal, or conquered';
  if (u.routeOnly) return 'Supply vehicles are bought by supply routes';
  if (u.facility === 'none') return st.orbital ? 'Surface settlements only' : u.sat && !hasTech(s, 'p_thrusters') ? 'Requires rockets (Sub-Light Thrusters)' : null;
  if (hasFacility(st, u.facility)) return null;
  // spacecraft: a surface city with a Launch Complex and the station above it build together (either can order)
  if (u.cat === 'space' || u.cat === 'ftl') {
    const partner = s.settlements.find(x => x.owner === st.owner && x.body === st.body && x.orbital !== st.orbital);
    const pads = st.orbital || hasFacility(st, 'launch');
    if (partner && pads && hasFacility(partner, u.facility)) return null;
  }
  // name the settlements that do have the facility, so the player knows where to order from
  const elsewhere = s.settlements.filter(x => x.owner === st.owner && x.id !== st.id && hasFacility(x, u.facility)).map(x => x.name);
  if (elsewhere.length) return `Order it from ${elsewhere.join(' or ')} (its ${u.facility === 'naval' ? 'Naval Dock' : FACILITY_HINT[u.facility]?.replace(/^Needs an? /, '').split(' (')[0] ?? u.facility} is there)`;
  if (u.facility === 'naval' && !st.orbital && !isCoastal(s, st.body, st.c, st.r)) return 'This settlement is not on the coast: build a Naval Dock in a settlement whose hex touches water';
  return FACILITY_HINT[u.facility] ?? `Needs a ${u.facility}`;
}

// ------------------------------------------------------------ per-turn update
export function tickSettlement(s: GameState, st: Settlement) {
  const m = getMods(s);
  const isPlayer = st.owner === 'player';
  const mm = (k: keyof Mods) => (isPlayer ? m[k] : 1);
  const stats = emptyStats();
  const net: Stock = {};
  const surf = st.orbital ? null : getSurface(uni(s), st.body);
  const active = st.buildings.filter(b => !b.left);
  const F = settlementFactors(s, st);   // stability and crises (society.ts)
  let workers = 0, eProd = 0, eCons = (isPlayer ? st.unitPower ?? 0 : 0);
  for (const b of active) {
    const d = BUILDING_MAP[b.type];
    stats.housing += d.housing ?? 0; stats.storage += d.storage ?? 0; stats.docks += d.docks ?? 0;
    workers += d.workers; if (d.energy < 0) eCons += -d.energy;
    if (d.defense) stats.defense += d.defense;
  }
  stats.housing *= mm('housingMult');
  stats.storage = Math.max(100, stats.storage * mm('storageMult'));
  stats.workers = workers * Math.max(0.2, mm('workerMult'));
  stats.workRatio = stats.workers > 0 ? Math.min(1, st.pop / stats.workers) : 1;
  const solar = solarFactor(s, st.body);
  for (const b of active) {
    const d = BUILDING_MAP[b.type]; if (d.energy <= 0) continue;
    let p = d.energy * (d.solar ? solar * mm('solarMult') : 1) * (d.workers ? stats.workRatio : 1);
    if (d.inputs) {
      let f = 1;
      for (const [r, v] of Object.entries(d.inputs) as [Res, number][]) f = Math.min(f, (st.stock[r] ?? 0) / v);
      f = Math.max(0, Math.min(1, f));
      for (const [r, v] of Object.entries(d.inputs) as [Res, number][]) { add(st.stock, r, -v * f); add(net, r, -v * f); }
      p *= f;
    }
    eProd += p;
  }
  // what the land itself gives: double on the city hex, full on improved hexes, a quarter elsewhere in the footprint
  const tileYield: Partial<Record<YieldKey, number>> = {};
  if (surf) {
    const improved = new Set(active.filter(b => bkind(b.type) === 'improvement').map(b => `${b.c},${b.r}`));
    for (const h of footprint(s, st)) {
      const y = TILE_YIELD[tileAt(surf, h.c, h.r).t]; if (!y) continue;
      const w = h.c === st.c && h.r === st.r ? 2 : improved.has(`${h.c},${h.r}`) ? 1 : 0.25;
      for (const [k, v] of Object.entries(y) as [YieldKey, number][]) tileYield[k] = (tileYield[k] ?? 0) + v * w;
    }
  }
  eProd += (tileYield.energy ?? 0);
  if (isPlayer && !st.orbital) eProd += 6 * settlementCovered(s, 'solar', st);   // beamed down by solar collector satellites
  const weather = isPlayer ? settlementCovered(s, 'weather', st) : 0;
  eProd *= mm('energyMult');
  stats.energyProd = eProd; stats.energyCons = eCons;
  stats.energyRatio = eCons > 0 ? Math.min(1, eProd / eCons) : 1;
  if (st.poolEnergy !== undefined && st.owner === 'player') stats.energyRatio = st.poolEnergy;   // shared grid
  for (const b of active) {
    const d = BUILDING_MAP[b.type];
    if (d.energy > 0 && !d.research && !d.outputs) continue;
    let eff = 1;
    if (d.workers > 0) eff *= stats.workRatio;
    if (d.energy < 0) eff *= stats.energyRatio;
    if (d.inputs && d.energy <= 0) {
      let f = 1;
      for (const [r, v] of Object.entries(d.inputs) as [Res, number][]) f = Math.min(f, (st.stock[r] ?? 0) / (v * eff || 1));
      eff *= Math.max(0, Math.min(1, f));
      for (const [r, v] of Object.entries(d.inputs) as [Res, number][]) { add(st.stock, r, -v * eff); add(net, r, -v * eff); }
    }
    const tile = surf ? tileAt(surf, b.c, b.r) : null;
    const bonus = tile?.f && d.featureBonus?.[tile.f] ? d.featureBonus[tile.f]! : 1;
    const ground = tile ? TILE_YIELD[tile.t] ?? {} : {};
    if (d.outputs) for (const [r, v] of Object.entries(d.outputs) as [Res, number][]) {
      // an improvement on ground that yields the same resource works 25% better
      const amt = v * eff * bonus * F.output * (r === 'food' ? F.food : 1) * (ground[r as YieldKey] ? 1.25 : 1) * (RES_MULT[r] ? mm(RES_MULT[r]!) : 1) * (weather && (r === 'food' || r === 'water') ? 1.15 : 1);
      add(st.stock, r, amt); add(net, r, amt);
    }
    // Salvage yards on the exotic anomaly also recover exotic matter once drive cores are understood
    if (b.type === 'salvageyard' && (hasTech(s, 'x_drive') || !isPlayer)) {
      const ex = (tile?.f === 'exotic' ? 0.6 : 0.15) * eff; // intact drive cores
      add(st.stock, 'exotics', ex); add(net, 'exotics', ex);
    }
    // ruins hide fragments of the alien bombardment
    if (b.type === 'scavyard' && tile?.t === 'ruins') { add(st.stock, 'salvage', 0.8 * eff); add(net, 'salvage', 0.8 * eff); }
    if (d.research) stats.research += d.research * eff * F.research;
  }
  stats.research *= mm('researchMult') * (isPlayer && settlementCovered(s, 'comms', st) ? 1.15 : 1);
  for (const [k, v] of Object.entries(tileYield) as [YieldKey, number][]) {
    if (k === 'energy' || !v) continue;
    const amt = v * (RES_MULT[k as Res] ? mm(RES_MULT[k as Res]!) : 1);
    add(st.stock, k as Res, amt); add(net, k as Res, amt);
  }

  // population upkeep (xeno capitals are self-sufficient)
  if (st.owner === 'player') {
    const fNeed = st.pop * FOOD_PER_POP * F.need, wNeed = st.pop * WATER_PER_POP * F.need;
    const fs = fNeed > 0 ? Math.min(1, (st.stock.food ?? 0) / fNeed) : 1;
    const ws = wNeed > 0 ? Math.min(1, (st.stock.water ?? 0) / wNeed) : 1;
    add(st.stock, 'food', -fNeed * fs); add(net, 'food', -fNeed * fs);
    add(st.stock, 'water', -wNeed * ws); add(net, 'water', -wNeed * ws);
    const sat = Math.min(fs, ws);
    stats.starving = sat < 0.999 && st.pop > 0;
    if (stats.starving) {
      st.pop = Math.max(0, st.pop * (1 - 0.15 * (1 - sat)) - 0.3 * (1 - sat));
      if (s.turn % 4 === 0 || !st.stats.starving) log(s, `${st.name}: people are dying of ${fs < ws ? 'starvation' : 'thirst'}!`, 'bad');
    } else if (st.pop > 0 && st.pop < stats.housing) {
      st.pop = Math.min(stats.housing, st.pop + (st.pop * 0.03 + 0.15) * mm('growthMult') * F.growth);
    } else if (st.pop > stats.housing + 0.5) st.pop -= (st.pop - stats.housing) * 0.1;
  } else {
    st.pop = Math.min(stats.housing, st.pop + 0.2);
  }
  for (const r of Object.keys(st.stock) as Res[]) {
    const v = st.stock[r] ?? 0;
    if (v < 0) st.stock[r] = 0;   // storage caps are applied per pool in settlePools
  }
  // maintenance: spare parts for everything that stands
  if (isPlayer) for (const b of active) for (const [r, v] of Object.entries(buildingUpkeep(b.type)) as [Res, number][]) {
    const pay = Math.min(v, st.stock[r] ?? 0); add(st.stock, r, -pay); add(net, r, -pay);
  }
  stats.net = net;
  st.stats = stats;
  st.integrity = Math.min(100, st.integrity + 5);
  const nr = settlementRadius(st);
  if (nr > st.radius) { st.radius = nr; if (isPlayer) log(s, `${st.name} has grown: its footprint expanded.`, 'good'); }

  // construction
  for (const b of st.buildings) if (b.left > 0) {
    if (isPlayer && bkind(b.type) === 'improvement' && !engineerOn(s, st.body, b.c, b.r)) continue; // needs a crew on site
    b.left--;
    const bd = BUILDING_MAP[b.type];
    if (!b.left && bd.terraform && !st.orbital) {
      // the land itself changes; the job is done and leaves nothing behind
      terraformTile(uni(s), st.body, b.c, b.r, bd.terraform);
      b.left = -1;
      if (isPlayer) log(s, `${st.name}: ${bd.name} finished. The hex is now ${TERRAIN[bd.terraform].name} (${yieldText(bd.terraform) || 'no yield'}).`, 'good', { body: st.body, c: b.c, r: b.r });
      continue;
    }
    if (!b.left && isPlayer) log(s, `${st.name}: ${bd.name} completed.`, 'good', st.orbital ? undefined : { body: st.body, c: b.c, r: b.r });
  }
  st.buildings = st.buildings.filter(b => b.left >= 0);
  tickQueue(s, st);
}

function tickQueue(s: GameState, st: Settlement) {
  const q = st.queue[0];
  if (!q) return;
  const def = UNIT_MAP[q.unit];
  const paid = q.paid ?? q.left < (q.total ?? def.turns);
  if (!paid) { if (!canAfford(st.stock, def.cost)) return; pay(st.stock, def.cost); q.paid = true; }   // waits for materials, then pays once
  q.left--;
  if (q.left > 0) return;
  st.queue.shift();
  const u = deployUnit(s, st, q.unit);
  log(s, `${st.name}: ${def.name} ready.`, 'good', u.loc.k === 'surf' ? { body: u.loc.body, c: u.loc.c, r: u.loc.r } : undefined);
}

export function deployUnit(s: GameState, st: Settlement, unitId: string) {
  const def = UNIT_MAP[unitId];
  if (unitId === 'marines' && st.owner === 'player' && hasTech(s, 'w_laser')) {   // new squads come with Gauss rifles
    const u = deployUnitRaw(s, st, unitId); u.refit = 'energy'; return u;
  }
  const u = deployUnitRaw(s, st, unitId);
  // a satellite goes up into orbit of its own world and starts out parked over the city that launched it
  if (def.sat && !st.orbital) deploySatellite(s, u, { c: st.c, r: st.r });
  if (def.needsAlly) {   // auxiliaries come from one of the civilizations that lend us troops
    const lenders = Object.keys(s.factions).filter(f => ['alliance', 'vassal'].includes(s.factions[f].status));
    if (lenders.length) u.origin = lenders[Math.floor(rand(s) * lenders.length)];
  }
  return u;
}
function deployUnitRaw(s: GameState, st: Settlement, unitId: string) {
  const def = UNIT_MAP[unitId];
  if (def.cat === 'space' || def.cat === 'ftl') {
    return spawnUnit(s, unitId, st.owner, { k: 'orbit', body: st.body }, { mp: 0 });
  }
  const tmp = { id: -1, type: unitId, owner: st.owner, loc: { k: 'surf', body: st.body, c: st.c, r: st.r } } as any;
  const b = uni(s).bodies[st.body];
  let spot: Hex = { c: st.c, r: st.r };
  if (def.cat === 'water' || !isFinite(moveCost(s, tmp, st.body, st.c, st.r))) {
    const dock = st.buildings.find(x => BUILDING_MAP[x.type].facility === 'naval') ?? st;
    const cands = [...neighbors(dock.c, dock.r, b.w, b.h), ...hexesInRange({ c: st.c, r: st.r }, st.radius + 1, b.w, b.h)];
    spot = cands.find(h => isFinite(moveCost(s, tmp, st.body, h.c, h.r))) ?? spot;
  }
  return spawnUnit(s, unitId, st.owner, { k: 'surf', body: st.body, c: spot.c, r: spot.r }, { mp: 0 });
}

export function enqueueUnit(s: GameState, st: Settlement, unitId: string): string | null {
  const err = canTrain(s, st, unitId); if (err) return err;
  if (st.queue.length >= 6) return 'Queue full';
  const t = paceTurns(s, UNIT_MAP[unitId].turns);
  st.queue.push({ unit: unitId, left: t, total: t, paid: false });
  return null;
}

export function cancelQueue(s: GameState, st: Settlement, idx: number) {
  const q = st.queue[idx];
  if (!q) return;
  const def = UNIT_MAP[q.unit];
  if (q.paid ?? q.left < (q.total ?? def.turns)) for (const [r, v] of Object.entries(def.cost) as [Res, number][]) add(st.stock, r, v * 0.75);
  st.queue.splice(idx, 1);
}

// ------------------------------------------------------------ orbital stations
export const STATION_COST: Stock = { alloys: 300, components: 80, fuel: 60 };
export function canFoundStation(s: GameState, st: Settlement): string | null {
  if (st.orbital || st.owner !== 'player') return 'Not a surface settlement';
  if (!hasTech(s, 'p_orbital')) return 'Requires Orbital Construction';
  if (!hasFacility(st, 'launch')) return 'Needs a completed Launch Complex';
  if (s.settlements.some(x => x.orbital && x.body === st.body)) return 'This world already has a station';
  if (!canAfford(st.stock, STATION_COST)) return 'Not enough materials here';
  return null;
}
export function foundStation(s: GameState, st: Settlement, name: string): string | null {
  const err = canFoundStation(s, st); if (err) return err;
  pay(st.stock, STATION_COST);
  const o = newSettlement(s, 'player', st.body, -1, -1, name, true);
  o.pop = 1; st.pop = Math.max(1, st.pop - 1);
  o.stock = { food: 30, water: 30 };
  refreshExplored(s);
  log(s, `★ ${name} is in orbit above ${uni(s).bodies[st.body].name}! Ship colonists and supplies up with Lifters.`, 'story');
  return null;
}

export const isExploredHex = isExplored;

// ------------------------------------------------------------ upkeep
/** Per-turn maintenance of a finished building (scrap for spare parts unless the building says otherwise). */
export function buildingUpkeep(type: string): Stock {
  const d = BUILDING_MAP[type];
  if (d.upkeep) return d.upkeep;
  if (d.buildable === false) return {};
  if (type === 'road') return { scrap: 0.02 };
  if (d.wonder) return { scrap: 0.5 };
  if (d.facility && ['barracks', 'vehiclebay', 'naval', 'launch', 'orbitalyard', 'foldyard'].includes(d.facility)) return { scrap: 0.3 };
  if (d.defense) return { scrap: 0.25 };
  return { scrap: 0.1 };
}

/**
 * Army upkeep, paid from the capital's network every turn: soldiers eat, vehicles need parts, aircraft and ships
 * burn fuel, robots draw power from the capital's grid. Shortfalls wear units down.
 */
export function unitUpkeep(s: GameState) {
  const hq = s.settlements.find(x => x.id === s.hq && x.owner === 'player') ?? s.settlements.find(x => x.owner === 'player');
  if (!hq) return;
  const units = s.units.filter(u => u.owner === 'player' && u.route == null);
  const need: Stock = {};
  let power = 0;
  for (const u of units) {
    const d = UNIT_MAP[u.type];
    for (const [r, v] of Object.entries(d.upkeep ?? {}) as [Res, number][]) add(need, r, v * u.count * getMods(s).upkeepMult);
    power += (d.power ?? 0) * u.count;
  }
  hq.unitPower = power;
  const ratio: Partial<Record<Res, number>> = {};
  for (const [r, v] of Object.entries(need) as [Res, number][]) {
    const have = hq.stock[r] ?? 0;
    ratio[r] = v > 0 ? Math.min(1, have / v) : 1;
    hq.stock[r] = Math.max(0, have - v);
  }
  const grid = hq.stats.energyRatio ?? 1;
  let hurt = 0; const short = new Set<string>();
  for (const u of units) {
    const d = UNIT_MAP[u.type];
    let worst = 1;
    for (const r of Object.keys(d.upkeep ?? {}) as Res[]) if ((ratio[r] ?? 1) < worst) { worst = ratio[r]!; if (worst < 1) short.add(RES_LABEL[r] ?? r); }
    if (d.power && grid < 1) { worst = Math.min(worst, grid); short.add('power'); }
    if (worst < 1 && rand(s) < 1 - worst) { u.hp -= 1; hurt++; if (u.hp <= 0) killUnit(s, u); }
  }
  if (hurt) log(s, `Supply shortage (${[...short].join(', ')}): ${hurt} unit${hurt > 1 ? 's are' : ' is'} worn down. Produce more or disband some units.`, 'bad');
}
const RES_LABEL: Partial<Record<Res, string>> = { food: 'food', water: 'water', scrap: 'spare parts', fuel: 'fuel', components: 'components' };

// ------------------------------------------------------------ pooled supply networks
/** Player settlements that share this settlement's stockpile. */
export const poolOf = (s: GameState, st: Settlement) => s.settlements.filter(x => x.stock === st.stock);

/**
 * Settlements connected by an active supply route whose convoy is on the road form one network and share a single
 * stockpile (the same object). Call after routes change, after loading, and every turn. When a link breaks (convoy
 * destroyed, route paused or deleted) the pool is split by each member's share of the network's storage.
 */
export function poolNetworks(s: GameState) {
  const mine = s.settlements.filter(x => x.owner === 'player');
  const up = new Map<number, number>(mine.map(x => [x.id, x.id]));
  const find = (a: number): number => { while (up.get(a) !== a) a = up.get(a)!; return a; };
  for (const r of s.routes) {
    if (!r.active || r.convoy == null || !up.has(r.from) || !up.has(r.to)) continue;
    const a = find(r.from), b = find(r.to); if (a !== b) up.set(Math.max(a, b), Math.min(a, b));
  }
  // existing pools: members that were sharing (same object, or same poolId after a save/load round trip)
  const groups = new Map<string, { stock: Stock; members: Settlement[] }>();
  for (const x of mine) {
    const key = x.poolId != null ? `p${x.poolId}` : `s${x.id}`;
    const g = groups.get(key);
    if (g) g.members.push(x); else groups.set(key, { stock: x.stock, members: [x] });
  }
  const cap = (x: Settlement) => Math.max(100, x.stats.storage || 100);
  const comps = new Map<number, Settlement[]>();
  for (const x of mine) { const r = find(x.id); (comps.get(r) ?? comps.set(r, []).get(r)!).push(x); }
  const fresh = new Map<number, Stock>();
  for (const [root] of comps) fresh.set(root, {});
  for (const g of groups.values()) {
    const total = g.members.reduce((a, x) => a + cap(x), 0);
    const byComp = new Map<number, number>();
    for (const x of g.members) byComp.set(find(x.id), (byComp.get(find(x.id)) ?? 0) + cap(x));
    for (const [root, w] of byComp) for (const [r, v] of Object.entries(g.stock) as [Res, number][]) add(fresh.get(root)!, r, v * w / total);
  }
  for (const [root, members] of comps) for (const x of members) { x.stock = fresh.get(root)!; x.poolId = members.length > 1 ? root : undefined; }
}

/** After production: cap each pool at the network's combined storage and share power across the network. */
export function settlePools(s: GameState) {
  const seen = new Set<Stock>();
  for (const st of s.settlements) {
    if (st.owner !== 'player' || seen.has(st.stock)) continue;
    seen.add(st.stock);
    const members = poolOf(s, st);
    const storage = members.reduce((a, x) => a + x.stats.storage, 0);
    for (const r of Object.keys(st.stock) as Res[]) st.stock[r] = Math.max(0, Math.min(storage, st.stock[r] ?? 0));
    const prod = members.reduce((a, x) => a + x.stats.energyProd, 0), cons = members.reduce((a, x) => a + x.stats.energyCons, 0);
    const ratio = cons > 0 ? Math.min(1, prod / cons) : 1;
    for (const x of members) x.poolEnergy = members.length > 1 ? ratio : undefined;
  }
  // non-player settlements keep their own caps
  for (const st of s.settlements) if (st.owner !== 'player') for (const r of Object.keys(st.stock) as Res[]) st.stock[r] = Math.max(0, Math.min(st.stats.storage, st.stock[r] ?? 0));
}

// ------------------------------------------------------------ automated engineers
/** Rough value of an improvement for its settlement: deposits first, then ruins, then open-ground farms of power. */
function improvementValue(s: GameState, st: Settlement, def: BuildingDef): number {
  if (def.id === 'road') return 0;
  if (def.id === 'solarfield') return st.buildings.filter(b => b.type === 'solarfield').length < 2 + Math.floor(st.pop / 10) ? 3 : 0;
  if (def.id === 'scavyard') return 6;
  if (def.id === 'grove') return 5;
  if (def.needFeature) return 10;
  return def.needTerrain ? 2 : 4;
}

/**
 * An engineer on automatic: finish what he is building, otherwise walk to the most valuable free, affordable
 * improvement site in our settlements on this world (away from visible hostiles) and start it there.
 * Returns false when there is nothing worth doing right now (he waits and tries again next turn).
 */
export function autoImprove(s: GameState, u: Unit): boolean {
  if (u.loc.k !== 'surf' || UNIT_MAP[u.type].role !== 'worker') return false;
  if (engineerBusy(s, u)) return true;
  const l = u.loc;
  const hostiles = s.units.filter(o => o.loc.k === 'surf' && o.loc.body === l.body && isHostile(s, 'player', o.owner) && isExplored(s, l.body, o.loc.c, o.loc.r));
  // sites other automated crews are already heading for
  const claimed = new Set(s.units.filter(o => o !== u && o.auto === 'improve' && o.dest).map(o => `${o.dest!.c},${o.dest!.r}`));
  let best: { h: Hex; def: BuildingDef; score: number } | null = null;
  for (const st of s.settlements) {
    if (st.owner !== 'player' || st.orbital || st.body !== l.body) continue;
    for (const def of Object.values(BUILDING_MAP)) {
      if (def.kind !== 'improvement') continue;   // tech is checked with the site
      const v = improvementValue(s, st, def); if (!v || !canAfford(st.stock, def.cost)) continue;
      for (const h of improvementSpots(s, st, def)) {
        const k = `${h.c},${h.r}`;
        if (claimed.has(k) || hostiles.some(o => hexDist(o.loc as Hex, h) <= 2)) continue;
        if (engineerOn(s, l.body, h.c, h.r) && !(h.c === l.c && h.r === l.r)) continue;
        const d = hexDist(l, h);
        if (d > 0 && !isFinite(moveCost(s, u, l.body, h.c, h.r))) continue;
        const score = v - d * 0.7;
        if (!best || score > best.score) best = { h, def, score };
      }
    }
  }
  if (!best) { u.dest = undefined; return false; }
  if (best.h.c === l.c && best.h.r === l.r) {
    if (!startImprovement(s, u, best.def.id)) { u.auto = 'improve'; log(s, `Engineers began a ${best.def.name} on their own.`, 'info', { body: l.body, c: l.c, r: l.r }); }
    return true;
  }
  u.waypoints = undefined;
  const err = moveUnitTo(s, u, best.h);
  if (err) { u.dest = undefined; return false; }
  const at = u.loc as Hex;
  if (at.c === best.h.c && at.r === best.h.r && !startImprovement(s, u, best.def.id)) { u.auto = 'improve'; log(s, `Engineers began a ${best.def.name} on their own.`, 'info', { body: l.body, c: at.c, r: at.r }); }
  return true;
}

/** The first settlement becomes the capital: the survivors' bunker, their farms, labs and workshops, and the convoy's stores. */
export function setupCapital(s: GameState, st: Settlement) {
  st.buildings[0].type = 'bunker';
  st.radius = 2; st.pop = 12;
  st.stock = { food: 120, water: 120, scrap: 120, alloys: 100 };
  s.hq = st.id;
  for (const id of ['hydro', 'hydro', 'reclaimer', 'reclaimer', 'lab', 'solar', 'barracks', 'vehiclebay']) st.buildings.push({ type: id, c: st.c, r: st.r, left: 0 });
  // a scavenger yard already working the nearest ruins
  const yard = improvementSpots(s, st, BUILDING_MAP.scavyard)[0];
  if (yard) st.buildings.push({ type: 'scavyard', c: yard.c, r: yard.r, left: 0 });
  tickSettlement(s, st);
}
