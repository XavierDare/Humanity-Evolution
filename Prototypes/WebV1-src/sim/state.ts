import type { Mods, Res, Stock } from '../data/types';
import { BASE_MODS } from '../data/types';
import {
  FACTIONS, REGIONS, SOL_SITES, TERRA_SITES, systemRegions, systemSites,
  type RegionDef, type SiteDef,
} from '../data/galaxy';
import { TECH_MAP } from '../data/techs';

export interface QueueItem {
  kind: 'building' | 'unit';
  id: string;
  progress: number;   // days completed
  paid: boolean;
}

export interface SiteStats {
  pop: number; housing: number; workersNeeded: number; workRatio: number;
  energyProd: number; energyCons: number; energyRatio: number;
  storage: number; docks: number; docksUsed: number; loadRate: number; research: number;
  net: Stock;           // net change per day (production - consumption)
  foodDays: number; waterDays: number;
  starving: boolean;
}

export interface SiteState {
  id: string;
  owned: boolean;
  pop: number;
  stock: Stock;
  buildings: Record<string, number>;
  queue: QueueItem[];
  stats: SiteStats;
  occupiedFaction?: string;
}

export interface ManifestItem { res: Res; target: number; reserve: number }

export interface Convoy {
  phase: 'load' | 'go' | 'unload' | 'return' | 'idle';
  t: number;            // elapsed days in phase
  dur: number;          // duration of phase (load/unload/idle)
  cargo: Stock;
  legIdx: number;
  legT: number;         // elapsed days in current leg
  raidedLeg: number;    // leg index where raid check already happened (per direction)
}

export interface Route {
  id: number;
  name: string;
  from: string;
  to: string;
  transport: string;
  transports: number;
  escorts: Record<string, number>;
  out: ManifestItem[];
  back: ManifestItem[];
  active: boolean;
  convoy: Convoy;
  stats: { trips: number; delivered: number; stolen: number; lostShips: number; raids: number; repelled: number };
}

export interface RegionState {
  id: string;
  threat: number;
  notoriety: number;   // extra base threat from successful raids
  pressure: number;    // extra base threat from hostile factions / events
}

export interface FactionState {
  id: string;
  contacted: boolean;
  relation: number;
  knowledge: number;
  status: 'unknown' | 'contact' | 'accord' | 'war' | 'occupied';
  envoyCooldown: number;
  traded: number;
}

export interface Mission {
  id: number;
  type: 'scout';
  unit: string;
  target: string;
  daysLeft: number;
  total: number;
}

export interface Project {
  id: string;            // 'haven' | 'restore'
  site: string;
  stage: number;
  delivered: Stock;      // progress on the current stage
}

export interface LogEntry { day: number; text: string; kind: 'info' | 'good' | 'bad' | 'combat' | 'story' }

export interface GameState {
  version: number;
  day: number;
  rng: number;
  hq: string;
  sites: Record<string, SiteState>;
  regions: Record<string, RegionState>;
  routes: Route[];
  nextId: number;
  units: Record<string, number>;
  patrols: Record<string, Record<string, number>>;
  research: { current: string | null; progress: number; done: string[]; queue: string[] };
  credits: number;
  factions: Record<string, FactionState>;
  knownSystems: string[];    // detected (visible on map)
  surveyed: string[];        // scouted (sites visible, faction contacted)
  missions: Mission[];
  projects: Project[];
  log: LogEntry[];
  objective: number;
  victory: string | null;
  defeat: boolean;
  nextEventDay: number;
  stats: { stolenTotal: number; deliveredTotal: number; shipsLost: number };
}

// ------------------------------------------------------------ static lookups
export const ALL_SITES: SiteDef[] = [...TERRA_SITES, ...SOL_SITES, ...systemSites()];
export const SITE_MAP: Record<string, SiteDef> = Object.fromEntries(ALL_SITES.map(s => [s.id, s]));
export const ALL_REGIONS: RegionDef[] = [...REGIONS, ...systemRegions()];
export const REGION_MAP: Record<string, RegionDef> = Object.fromEntries(ALL_REGIONS.map(r => [r.id, r]));

export function regionKind(regionId: string): 'ground' | 'space' | 'deep' {
  if (regionId === 'wastes' || regionId === 'ruins' || regionId === 'exclusion') return 'ground';
  if (regionId.startsWith('sys:') || regionId.startsWith('lane:')) return 'deep';
  return 'space';
}

export const emptyStats = (): SiteStats => ({
  pop: 0, housing: 0, workersNeeded: 0, workRatio: 1, energyProd: 0, energyCons: 0, energyRatio: 1,
  storage: 0, docks: 0, docksUsed: 0, loadRate: 0, research: 0, net: {}, foodDays: 0, waterDays: 0, starving: false,
});

export function newGame(seed = Date.now() % 2147483647): GameState {
  const sites: Record<string, SiteState> = {};
  for (const d of ALL_SITES) {
    sites[d.id] = { id: d.id, owned: false, pop: 0, stock: {}, buildings: {}, queue: [], stats: emptyStats() };
  }
  const home = sites['cheyenne'];
  home.owned = true;
  home.pop = 12;
  home.buildings = { bunker: 1, hydro: 2, reclaimer: 2, scavenger: 1, lab: 1 };
  home.stock = { food: 150, water: 120, scrap: 100, alloys: 120 };

  const regions: Record<string, RegionState> = {};
  for (const r of ALL_REGIONS) regions[r.id] = { id: r.id, threat: r.baseThreat, notoriety: 0, pressure: 0 };

  const factions: Record<string, FactionState> = {};
  for (const f of FACTIONS) {
    factions[f.id] = { id: f.id, contacted: false, relation: f.baseRelation, knowledge: 0,
      status: f.id === 'vharr' ? 'war' : 'unknown', envoyCooldown: 0, traded: 0 };
  }

  const s: GameState = {
    version: 1, day: 0, rng: seed || 1, hq: 'cheyenne', sites, regions, routes: [], nextId: 1,
    units: { hauler: 2, guntruck: 1 }, patrols: {},
    research: { current: null, progress: 0, done: [], queue: [] },
    credits: 0, factions, knownSystems: ['sol'], surveyed: ['sol'], missions: [], projects: [],
    log: [], objective: 0, victory: null, defeat: false, nextEventDay: 45,
    stats: { stolenTotal: 0, deliveredTotal: 0, shipsLost: 0 },
  };
  return s;
}

// ------------------------------------------------------------ helpers
export function rand(s: GameState): number {
  // mulberry32
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function log(s: GameState, text: string, kind: LogEntry['kind'] = 'info') {
  s.log.push({ day: s.day, text, kind });
  if (s.log.length > 300) s.log.splice(0, s.log.length - 300);
}

export const hasTech = (s: GameState, id: string) => s.research.done.includes(id);

let modsCache: { key: string; mods: Mods } | null = null;
export function getMods(s: GameState): Mods {
  const key = s.research.done.join(',');
  if (modsCache && modsCache.key === key) return modsCache.mods;
  const m: Mods = { ...BASE_MODS };
  for (const id of s.research.done) {
    const t = TECH_MAP[id];
    if (!t?.mods) continue;
    for (const [k, v] of Object.entries(t.mods)) (m as any)[k] += v as number;
  }
  modsCache = { key, mods: m };
  return m;
}

export function canAfford(stock: Stock, cost: Stock, mult = 1): boolean {
  for (const [r, v] of Object.entries(cost)) if ((stock[r as Res] ?? 0) + 1e-9 < (v as number) * mult) return false;
  return true;
}
export function pay(stock: Stock, cost: Stock, mult = 1) {
  for (const [r, v] of Object.entries(cost)) stock[r as Res] = (stock[r as Res] ?? 0) - (v as number) * mult;
}
export function add(stock: Stock, r: Res, v: number) { stock[r] = (stock[r] ?? 0) + v; }

export function unitsAssigned(s: GameState): Record<string, number> {
  const a: Record<string, number> = {};
  for (const r of s.routes) {
    a[r.transport] = (a[r.transport] ?? 0) + r.transports;
    for (const [u, n] of Object.entries(r.escorts)) a[u] = (a[u] ?? 0) + n;
  }
  for (const p of Object.values(s.patrols)) for (const [u, n] of Object.entries(p)) a[u] = (a[u] ?? 0) + n;
  for (const m of s.missions) a[m.unit] = (a[m.unit] ?? 0) + 1;
  return a;
}
export function unitsFree(s: GameState, unit: string): number {
  return (s.units[unit] ?? 0) - (unitsAssigned(s)[unit] ?? 0);
}

export function factionOfSystem(sysId: string) {
  return FACTIONS.find(f => f.system === sysId);
}
