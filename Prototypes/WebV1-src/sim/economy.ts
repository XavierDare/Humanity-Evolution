import type { Mods, Res, Stock } from '../data/types';
import { BUILDING_MAP, type BuildingDef } from '../data/buildings';
import { UNIT_MAP } from '../data/units';
import { SITE_MAP, add, canAfford, getMods, hasTech, log, pay, type GameState, type QueueItem, type SiteState } from './state';
import { siteDocksUsed } from './logistics';

const RES_MULT: Partial<Record<Res, keyof Mods>> = {
  food: 'foodMult', water: 'waterMult', ore: 'oreMult', alloys: 'alloyMult', rare: 'rareMult',
  salvage: 'salvageMult', fuel: 'fuelMult', scrap: 'scrapMult', components: 'componentMult', exotics: 'exoticMult',
};

export const FOOD_PER_POP = 0.1;
export const WATER_PER_POP = 0.1;

function depositFactor(site: string, b: BuildingDef, res: Res): number {
  if (b.deposit !== res) return 1;
  const d = SITE_MAP[site].deposits[res] ?? 0;
  if (b.id === 'reclaimer') return Math.max(0.35, d); // closed-loop recycling works anywhere
  return d;
}

/** Can this building be constructed at this site? Returns reason if not. */
export function canBuildHere(s: GameState, siteId: string, b: BuildingDef): string | null {
  const def = SITE_MAP[siteId];
  const st = s.sites[siteId];
  if (b.buildable === false) return 'Cannot be built';
  if (b.tech && !hasTech(s, b.tech)) return 'Requires research';
  if (b.tags.length && !b.tags.some(t => def.tags.includes(t))) return 'Wrong environment';
  if (b.notTags?.some(t => def.tags.includes(t))) return 'Wrong environment';
  if (b.deposit && b.id !== 'reclaimer' && !(def.deposits[b.deposit] ?? 0)) return `No ${b.deposit} deposit here`;
  const queued = st.queue.filter(q => q.kind === 'building' && q.id === b.id).length;
  if (b.max && (st.buildings[b.id] ?? 0) + queued >= b.max) return 'Limit reached';
  return null;
}

export function siteHasFacility(st: SiteState, f: string) {
  return Object.entries(st.buildings).some(([id, n]) => n > 0 && BUILDING_MAP[id]?.facility === f);
}

export function canBuildUnit(s: GameState, siteId: string, unitId: string): string | null {
  const u = UNIT_MAP[unitId];
  if (u.tech && !hasTech(s, u.tech)) return 'Requires research';
  if (!siteHasFacility(s.sites[siteId], u.facility)) return `Needs a ${facilityName(u.facility)}`;
  return null;
}

export function facilityName(f: string) {
  return ({ vehiclebay: 'Vehicle Bay', launch: 'Launch Complex', shipyard: 'Shipyard', observatory: 'Observation Post', tether: 'Tether', hq: 'HQ' } as Record<string, string>)[f] ?? f;
}

/** Recompute derived stats & run one day of production for an owned site. */
export function tickSite(s: GameState, siteId: string, dt: number) {
  const st = s.sites[siteId];
  const def = SITE_MAP[siteId];
  const m = getMods(s);
  const stats = st.stats;
  const net: Stock = {};

  let housing = 0, storage = 0, docks = 0, loadRate = 0, workers = 0, eProd = 0, eCons = 0;
  for (const [id, n] of Object.entries(st.buildings)) {
    const b = BUILDING_MAP[id]; if (!b || !n) continue;
    housing += (b.housing ?? 0) * n;
    storage += (b.storage ?? 0) * n;
    docks += (b.docks ?? 0) * n;
    loadRate += (b.loadRate ?? 0) * n;
    workers += b.workers * n;
    if (b.energy < 0) eCons += -b.energy * n;
  }
  // Haven before completion acts as a construction depot.
  if (siteId === 'haven' && !st.owned) { storage = Math.max(storage, 1500); docks = Math.max(docks, 3); loadRate = Math.max(loadRate, 40); }
  stats.housing = housing * m.housingMult;
  stats.storage = Math.max(100, storage * m.storageMult);
  stats.docks = docks;
  stats.docksUsed = siteDocksUsed(s, siteId);
  stats.loadRate = Math.max(10, loadRate);
  stats.workersNeeded = workers * Math.max(0.2, m.workerMult);
  stats.workRatio = stats.workersNeeded > 0 ? Math.min(1, st.pop / stats.workersNeeded) : 1;

  for (const [id, n] of Object.entries(st.buildings)) {
    const b = BUILDING_MAP[id]; if (!b || !n || b.energy <= 0) continue;
    const solar = b.solar ? def.solar * m.solarMult : 1;
    const workFactor = b.workers > 0 ? stats.workRatio : 1;
    let p = b.energy * n * solar * workFactor;
    if (b.inputs) { // fuel-burning reactors
      let f = 1;
      for (const [r, v] of Object.entries(b.inputs) as [Res, number][]) {
        const need = v * n * dt; if (need > 0) f = Math.min(f, (st.stock[r] ?? 0) / need);
      }
      f = Math.max(0, Math.min(1, f));
      for (const [r, v] of Object.entries(b.inputs) as [Res, number][]) { add(st.stock, r, -v * n * dt * f); add(net, r, -v * n * f); }
      p *= f;
    }
    eProd += p;
  }
  eProd *= m.energyMult;
  stats.energyProd = eProd; stats.energyCons = eCons;
  stats.energyRatio = eCons > 0 ? Math.min(1, eProd / eCons) : 1;

  // Production
  let research = 0;
  for (const [id, n] of Object.entries(st.buildings)) {
    const b = BUILDING_MAP[id]; if (!b || !n) continue;
    if (b.energy > 0 && !b.research && !b.outputs) continue;
    let eff = n;
    if (b.workers > 0) eff *= stats.workRatio;
    if (b.energy < 0) eff *= stats.energyRatio;
    if (eff <= 0) continue;
    if (b.inputs && b.energy <= 0) {
      let f = 1;
      for (const [r, v] of Object.entries(b.inputs) as [Res, number][]) {
        const need = v * eff * dt; if (need > 0) f = Math.min(f, (st.stock[r] ?? 0) / need);
      }
      eff *= Math.max(0, Math.min(1, f));
      for (const [r, v] of Object.entries(b.inputs) as [Res, number][]) { add(st.stock, r, -v * eff * dt); add(net, r, -v * eff); }
    }
    if (b.outputs) {
      for (const [r, v] of Object.entries(b.outputs) as [Res, number][]) {
        const mult = RES_MULT[r] ? m[RES_MULT[r]!] : 1;
        const amt = v * eff * mult * depositFactor(siteId, b, r);
        add(st.stock, r, amt * dt); add(net, r, amt);
      }
    }
    if (b.research) research += b.research * eff;
  }
  stats.research = research * m.researchMult;

  // Population upkeep
  const foodNeed = st.pop * FOOD_PER_POP * dt, waterNeed = st.pop * WATER_PER_POP * dt;
  const fs = foodNeed > 0 ? Math.min(1, (st.stock.food ?? 0) / foodNeed) : 1;
  const ws = waterNeed > 0 ? Math.min(1, (st.stock.water ?? 0) / waterNeed) : 1;
  add(st.stock, 'food', -foodNeed * fs); add(net, 'food', -st.pop * FOOD_PER_POP * fs);
  add(st.stock, 'water', -waterNeed * ws); add(net, 'water', -st.pop * WATER_PER_POP * ws);
  const sat = Math.min(fs, ws);
  stats.starving = sat < 0.999 && st.pop > 0;
  if (stats.starving) {
    const before = st.pop;
    st.pop = Math.max(0, st.pop * (1 - 0.03 * (1 - sat) * dt) - 0.05 * dt * (1 - sat));
    if (Math.floor(before) !== Math.floor(st.pop) && s.day % 5 === 0) log(s, `${def.name}: people are dying of ${fs < ws ? 'starvation' : 'thirst'}!`, 'bad');
  } else if (st.pop > 0 && st.pop < stats.housing) {
    st.pop = Math.min(stats.housing, st.pop + (st.pop * 0.004 + 0.02) * m.growthMult * dt);
  } else if (st.pop > stats.housing + 0.5) {
    st.pop -= (st.pop - stats.housing) * 0.01 * dt; // overcrowding: people leave / die
  }
  stats.pop = st.pop;

  // Storage cap
  for (const r of Object.keys(st.stock) as Res[]) {
    const v = st.stock[r] ?? 0;
    if (v > stats.storage) st.stock[r] = stats.storage;
    if (v < 0) st.stock[r] = 0;
  }
  stats.net = net;
  const nf = net.food ?? 0, nw = net.water ?? 0;
  stats.foodDays = nf < 0 ? (st.stock.food ?? 0) / -nf : Infinity;
  stats.waterDays = nw < 0 ? (st.stock.water ?? 0) / -nw : Infinity;

  tickQueue(s, siteId, dt);
}

function tickQueue(s: GameState, siteId: string, dt: number) {
  const st = s.sites[siteId];
  if (!st.queue.length) return;
  const m = getMods(s);
  const costOf = (q: QueueItem) => (q.kind === 'building' ? BUILDING_MAP[q.id].cost : UNIT_MAP[q.id].cost);
  // Work on the first paid item; otherwise start the first item we can afford (skip ahead of blocked ones).
  let idx = st.queue.findIndex(q => q.paid);
  if (idx < 0) {
    idx = st.queue.findIndex(q => canAfford(st.stock, costOf(q)));
    if (idx < 0) return; // everything waiting for materials
    pay(st.stock, costOf(st.queue[idx]));
    st.queue[idx].paid = true;
  }
  const q = st.queue[idx];
  const days = q.kind === 'building' ? BUILDING_MAP[q.id].days : UNIT_MAP[q.id].days;
  // Construction speed scales with available workforce
  const crew = Math.max(0.25, Math.min(1, st.pop / Math.max(1, st.stats.workersNeeded + 1)));
  q.progress += dt * m.constructionMult * crew;
  if (q.progress >= days) {
    st.queue.splice(idx, 1);
    if (q.kind === 'building') {
      st.buildings[q.id] = (st.buildings[q.id] ?? 0) + 1;
      log(s, `${SITE_MAP[siteId].name}: ${BUILDING_MAP[q.id].name} completed.`, 'good');
    } else {
      s.units[q.id] = (s.units[q.id] ?? 0) + 1;
      log(s, `${SITE_MAP[siteId].name}: ${UNIT_MAP[q.id].name} ready for duty.`, 'good');
    }
  }
}

export function enqueue(s: GameState, siteId: string, kind: 'building' | 'unit', id: string) {
  s.sites[siteId].queue.push({ kind, id, progress: 0, paid: false });
}

export function cancelQueue(s: GameState, siteId: string, idx: number) {
  const st = s.sites[siteId];
  const q = st.queue[idx];
  if (!q) return;
  if (q.paid) {
    const cost = q.kind === 'building' ? BUILDING_MAP[q.id].cost : UNIT_MAP[q.id].cost;
    for (const [r, v] of Object.entries(cost) as [Res, number][]) add(st.stock, r, v * 0.75);
  }
  st.queue.splice(idx, 1);
}

export function demolish(s: GameState, siteId: string, bId: string) {
  const st = s.sites[siteId];
  if (!st.buildings[bId] || BUILDING_MAP[bId].buildable === false) return;
  st.buildings[bId]--;
  for (const [r, v] of Object.entries(BUILDING_MAP[bId].cost) as [Res, number][]) add(st.stock, r, v * 0.4);
}
