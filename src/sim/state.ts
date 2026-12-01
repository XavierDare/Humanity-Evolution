import type { Mods, Res, Stock } from '../data/types';
import { BASE_MODS } from '../data/types';
import { BUILDING_MAP as BMAP_S } from '../data/buildings';
import { INNER } from '../data/civics';
import { civicMods, civicsOf, innerBonuses } from './society';
import { BACKGROUNDS, DOCTRINE_MAP, PATHS, PATH_LEVELS, PERKS, TRAITS } from '../data/progression';
import { TECH_MAP } from '../data/techs';
import { FACTIONS } from '../data/factions';
import { BUILDINGS } from '../data/buildings';
import { UNITS } from '../data/units';
const UNITS_ROUTE_ONLY = new Set(UNITS.filter(u => u.routeOnly).map(u => u.id));
import { generateUniverse, useTerraform, type Universe } from '../world/gen';
import type { Hex } from '../world/hex';

export type Owner = string; // 'player' | 'raiders' | 'wild' | faction id

export type Loc =
  | { k: 'surf'; body: string; c: number; r: number }
  | { k: 'orbit'; body: string }
  | { k: 'transit'; system: string; from: string; to: string; t: number; total: number }
  | { k: 'ftl'; path: string[]; leg: number; t: number; legTotal: number; dest: string }
  | { k: 'aboard'; carrier: number };   // riding inside a troop carrier (APC); off the map until unloaded

export interface Unit {
  id: number;
  type: string;
  owner: Owner;
  loc: Loc;
  hp: number;          // 0-10
  mp: number;          // remaining movement this turn
  acted: boolean;      // attacked / used ability this turn
  count: number;       // stacked transports in a convoy
  cargo: Stock;
  route?: number;      // convoy of this route
  escortOf?: number;   // legacy (v2 saves): escorting this convoy unit
  home?: Hex;          // AI leash point (camp, nest, capital)
  dest?: Hex;          // multi-turn surface move order
  waypoints?: Hex[];   // queued move orders after dest
  auto?: 'explore' | 'improve';    // automated behaviour (scouting, or an engineer building on his own)
  refit?: 'energy';
  /** Xeno Auxiliaries: the allied civilization that lent them (picks their look) */
  origin?: string;    // re-armed with energy weapons (Marine Squads after Pulse Lasers)
  surveyed?: string;   // body surveyed last turn
  fortified?: boolean; // player sentry: don't ask for orders
  /** combat experience: 3 = Veteran, 6 = Elite */
  xp?: number;
  /** a deployed satellite: the hex it is parked over and the fuel (turns) it has left */
  orbitSat?: { c: number; r: number; fuel: number; max: number };
  name?: string;
}

export interface Building { type: string; c: number; r: number; left: number } // left = turns of construction remaining

export interface QueueItem { unit: string; left: number; total?: number; paid?: boolean }

export interface Settlement {
  id: number;
  name: string;
  owner: Owner;
  body: string;
  c: number; r: number;   // center hex (orbital: -1,-1)
  orbital: boolean;
  pop: number;
  stock: Stock;
  buildings: Building[];
  queue: QueueItem[];
  radius: number;
  integrity: number;      // 0-100; captured/destroyed at 0
  founded: number;
  stats: SettlementStats;
  /** Settlements linked by working supply routes share one stockpile object; this marks which pool it is. */
  poolId?: number;
  /** Energy ratio of the whole pooled network last turn (power is shared too). */
  poolEnergy?: number;
  /** Power drawn by robotic units homed here (the capital), per turn. */
  unitPower?: number;
  /** 0-100 (society.ts): contentment of the people; low stability means strikes, riots and uprisings */
  stability?: number;
  /** consecutive turns at uprising-level stability */
  unrest?: number;
  /** granted self-rule in a separatist crisis: calmer but produces less */
  autonomy?: boolean;
  /** a settlement that broke away from humanity in an uprising (owner 'raiders'): who it used to belong to */
  rebel?: boolean;
}

export interface SettlementStats {
  housing: number; workers: number; workRatio: number; energyProd: number; energyCons: number; energyRatio: number;
  storage: number; docks: number; research: number; defense: number; net: Stock; starving: boolean;
}

export interface ManifestItem { res: Res; target: number; reserve: number }
export type RouteKind = 'ground' | 'water' | 'lift' | 'tether' | 'space' | 'ftl';

export interface Route {
  id: number;
  name: string;
  from: number; to: number;   // settlement ids
  kind: RouteKind;
  transport: string;
  n: number;
  convoy: number | null;      // unit id
  escorts: number[];          // legacy, always empty
  down?: number;              // turns since the convoy was lost
  out: ManifestItem[];
  back: ManifestItem[];
  active: boolean;
  phase: 'out' | 'back';
  stats: { trips: number; delivered: number; stolen: number; lost: number; ambushes: number };
}

export interface FactionState {
  id: string;
  contacted: boolean;
  relation: number;
  knowledge: number;
  status: 'unknown' | 'contact' | 'accord' | 'alliance' | 'war' | 'occupied' | 'vassal';
  envoyCooldown: number;
  traded: number;
  /** active treaties and the turn each ends */
  treaties?: Partial<Record<'research' | 'trade' | 'nap', number>>;
  raidTimer: number;
}

export interface LogEntry { turn: number; text: string; kind: 'info' | 'good' | 'bad' | 'combat' | 'story'; at?: { body: string; c: number; r: number } }

export type Difficulty = 'easy' | 'normal' | 'hard' | 'brutal';
export type Pace = 'quick' | 'standard' | 'epic';
export interface GameOptions { difficulty: Difficulty; pace: Pace }
export const DIFFICULTY: Record<Difficulty, { name: string; enemyDmg: number; spawn: number; desc: string }> = {
  easy: { name: 'Easy', enemyDmg: 0.7, spawn: 0.6, desc: 'Fewer raiders and beasts, and they hit softer.' },
  normal: { name: 'Normal', enemyDmg: 1, spawn: 1, desc: 'The intended challenge.' },
  hard: { name: 'Hard', enemyDmg: 1.3, spawn: 1.4, desc: 'More hostiles that hit harder and come back sooner.' },
  brutal: { name: 'Brutal', enemyDmg: 1.6, spawn: 1.8, desc: 'The wasteland wants you dead.' },
};
export const PACE: Record<Pace, { name: string; mult: number; desc: string }> = {
  quick: { name: 'Quick', mult: 0.5, desc: 'Building and research take half as long.' },
  standard: { name: 'Standard', mult: 1, desc: 'The intended pace.' },
  epic: { name: 'Epic', mult: 1.5, desc: 'Everything takes 50% longer: a long campaign.' },
};
export const diffOf = (s: GameState) => DIFFICULTY[s.options?.difficulty ?? 'normal'];
export const paceOf = (s: GameState) => PACE[s.options?.pace ?? 'standard'].mult;
/** Turns for something with this base duration at the game's pace. */
export const paceTurns = (s: GameState, base: number) => Math.max(1, Math.round(base * paceOf(s)));

export interface Leader { name: string; portrait: string; color: string; background: string; traits: string[]; perks: string[]; xp: number; level: number; /** perks offered at a level-up, awaiting a choice */ offer?: string[] }
export interface PathState { purity: number; hybrid: number; xeno: number; /** the path humanity committed to by enacting a doctrine */ chosen: 'purity' | 'hybrid' | 'xeno' | null; doctrines: string[] }
export interface Site { id: number; body: string; c: number; r: number }

export interface GameState {
  /** chosen on the new-game screen */
  options?: GameOptions;
  /** when this state was last written to a save slot (ms since epoch) */
  savedAt?: number;
  /** civics (data/civics.ts): enacted policy per slot ('free' opens with the Fold Drive) */
  civics?: Record<string, string | null>;
  /** stability penalty from a recent change of civics lasts until this turn */
  civicUnrest?: number;
  /** humanity's internal factions: lasting mood from events and demands (-50..50), next demand turn */
  inner?: { mood: Record<string, number>; nextDemand: number };
  /** running crises (society.ts) and the next turn one may start */
  crises?: { id: string; target?: number; left: number; mode?: string }[];
  nextCrisis?: number;
  /** a decision waiting for the player: a crisis that just broke out, or a faction's demand */
  decision?: { kind: 'crisis' | 'demand'; id: string; target?: number } | null;
  /** the alien survey ship that brings first contact once humanity holds orbit has come */
  surveyShip?: boolean;
  /** guided first game (ui/tutorial.ts): current step, the turn it started, finished, Civilopedia opened */
  tutorial?: { step: number; t0: number; done?: boolean; pedia?: boolean; /** first unit id created after the game began */ base?: number };
  leader?: Leader;
  paths?: PathState;
  /** artifacts recovered by expeditions (ids from data/progression) */
  artifacts?: string[];
  /** unexcavated expedition sites */
  sites?: Site[];
  /** random event waiting for the player's choice, and the turn the next one may fire */
  pendingEvent?: string | null;
  nextEvent?: number;
  eventsSeen?: string[];
  /** a proposal from an alien civilization waiting for our answer, and when the next may come */
  proposal?: { fid: string; kind: 'accord' | 'alliance' | 'peace' | 'help' | 'research' | 'trade' | 'nap' | 'tribute'; target?: string } | null;
  nextProposal?: number;
  /** wars between alien factions: "a|b" pairs (alphabetical) */
  factionWars?: string[];
  /** fallen satellites waiting for an engineer crew to salvage them */
  debris?: { id: number; body: string; c: number; r: number; name: string; loot: Partial<Record<import('../data/types').Res, number>> }[];
  /** terraformed hexes: "body:c:r" -> terrain */
  terraformed?: Record<string, import('../world/terrain').Terrain>;
  /** expedition sites excavated so far */
  expeditions?: number;
  version: 3;
  seed: number;
  turn: number;
  rng: number;
  hq: number;                       // settlement id
  units: Unit[];
  settlements: Settlement[];
  routes: Route[];
  nextId: number;
  research: { current: string | null; progress: number; done: string[]; queue: string[] };
  credits: number;
  factions: Record<string, FactionState>;
  explored: Record<string, string>; // body -> '0'/'1' per tile
  surveyed: string[];               // bodies fully mapped from orbit
  knownSystems: string[];
  exploredSystems: string[];
  cleared: string[];                // "body:c:r" camps/nests destroyed
  fallout?: { id: number; body: string; c: number; r: number; rad: number; dc: number; dr: number; life: number }[];
  log: LogEntry[];
  objective: number;
  victory: string | null;
  defeat: boolean;
}

// ------------------------------------------------------------ universe (derived, not saved)
let U: Universe | null = null;
let Useed = -1;
export function uni(s: GameState): Universe {
  useTerraform(s, s.terraformed ??= {});
  if (!U || Useed !== s.seed) { U = generateUniverse(s.seed); Useed = s.seed; }
  return U;
}

// ------------------------------------------------------------ helpers
export function rand(s: GameState): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function log(s: GameState, text: string, kind: LogEntry['kind'] = 'info', at?: LogEntry['at']) {
  s.log.push({ turn: s.turn, text, kind, at });
  if (s.log.length > 400) s.log.splice(0, s.log.length - 400);
}

export const hasTech = (s: GameState, id: string) => s.research.done.includes(id);

let modsCache: { key: string; mods: Mods } | null = null;
export function getMods(s: GameState): Mods {
  const L = s.leader, P = s.paths;
  const allies = Object.values(s.factions ?? {}).filter(f => f.status === 'alliance').length;
  const pacts = Object.values(s.factions ?? {}).filter(f => (f.treaties?.research ?? 0) > s.turn).length;
  const wonders = s.settlements.filter(x => x.owner === 'player').flatMap(x => x.buildings).filter(b => !b.left && BMAP_S[b.type]?.mods).map(b => b.type);
  const inner = innerBonuses(s);
  const key = civicsOf(s).join() + '/' + wonders.join() + '/' + inner.join() + '/' + allies + ':' + pacts + ':' + s.research.done.join(',') + '|' + (L ? L.background + L.traits.join() + L.perks.join() : '') + '|' + (P ? [pathLevel(P.purity), pathLevel(P.hybrid), pathLevel(P.xeno), P.doctrines.join()].join() : '');
  if (modsCache && modsCache.key === key) return modsCache.mods;
  const m: Mods = { ...BASE_MODS };
  const addMods = (mods?: Partial<Mods>, times = 1) => { if (mods) for (const [k, v] of Object.entries(mods)) (m as any)[k] += (v as number) * times; };
  for (const id of s.research.done) addMods(TECH_MAP[id]?.mods);
  if (L) {
    addMods(BACKGROUNDS.find(b => b.id === L.background)?.mods);
    for (const t of L.traits) addMods(TRAITS.find(x => x.id === t)?.mods);
    for (const p of L.perks) addMods(PERKS.find(x => x.id === p)?.mods);
  }
  if (P) {
    for (const id of ['purity', 'hybrid', 'xeno'] as const) addMods(PATHS[id].perLevel, pathLevel(P[id]));
    for (const d of P.doctrines) addMods(DOCTRINE_MAP[d]?.mods);
  }
  m.researchMult += 0.05 * allies + 0.08 * pacts;
  for (const mods of civicMods(s)) addMods(mods);
  for (const w of wonders) addMods(BMAP_S[w].mods);
  for (const f of inner) addMods(INNER[f].bonusMods);   // allied scientists and research agreements share their work
  modsCache = { key, mods: m };
  return m;
}
/** Path level (0-5) for a number of path points. */
export const pathLevel = (pts: number) => PATH_LEVELS.filter(t => pts >= t).length;

export function canAfford(stock: Stock, cost: Stock, mult = 1) {
  for (const [r, v] of Object.entries(cost)) if ((stock[r as Res] ?? 0) + 1e-9 < (v as number) * mult) return false;
  return true;
}
export function pay(stock: Stock, cost: Stock, mult = 1) {
  for (const [r, v] of Object.entries(cost)) stock[r as Res] = (stock[r as Res] ?? 0) - (v as number) * mult;
}
export const add = (stock: Stock, r: Res, v: number) => { stock[r] = (stock[r] ?? 0) + v; };

export const unitById = (s: GameState, id: number | null | undefined) => (id == null ? undefined : s.units.find(u => u.id === id));
export const settlementById = (s: GameState, id: number) => s.settlements.find(x => x.id === id);

export function bodyOfLoc(l: Loc): string | null {
  return l.k === 'surf' || l.k === 'orbit' ? l.body : null;
}
export function systemOfLoc(s: GameState, l: Loc): string | null {
  if (l.k === 'surf' || l.k === 'orbit') return uni(s).bodies[l.body].system;
  if (l.k === 'transit') return l.system;
  return null;
}

export function unitsAt(s: GameState, body: string, c: number, r: number) {
  return s.units.filter(u => u.loc.k === 'surf' && u.loc.body === body && u.loc.c === c && u.loc.r === r);
}
export function settlementAt(s: GameState, body: string, c: number, r: number) {
  return s.settlements.find(x => !x.orbital && x.body === body && x.c === c && x.r === r);
}
/** Settlement whose footprint contains this hex. */
export function settlementCovering(s: GameState, body: string, c: number, r: number) {
  return s.settlements.find(x => !x.orbital && x.body === body && x.buildings.some(b => b.c === c && b.r === r));
}

/** 0 recruit, 1 veteran, 2 elite */
export const rankOf = (u: { xp?: number }) => (u.xp ?? 0) >= 6 ? 2 : (u.xp ?? 0) >= 3 ? 1 : 0;
export const RANK_NAME = ['', 'Veteran', 'Elite'];
export const isHostile = (s: GameState, a: Owner, b: Owner) => {
  if (a === b) return false;
  if (a === 'raiders' || b === 'raiders' || a === 'wild' || b === 'wild') return true;
  const other = a === 'player' ? b : b === 'player' ? a : null;
  if (!other) return !!s.factionWars?.includes([a, b].sort().join('|'));   // aliens at war with each other
  return s.factions[other]?.status === 'war';
};

export const emptyStats = (): SettlementStats => ({
  housing: 0, workers: 0, workRatio: 1, energyProd: 0, energyCons: 0, energyRatio: 1,
  storage: 0, docks: 0, research: 0, defense: 0, net: {}, starving: false,
});

export function makeFactionStates(): Record<string, FactionState> {
  const out: Record<string, FactionState> = {};
  for (const f of FACTIONS) out[f.id] = { id: f.id, contacted: false, relation: f.baseRelation, knowledge: 0,
    status: f.id === 'vharr' ? 'war' : 'unknown', envoyCooldown: 0, traded: 0, raidTimer: 40 };
  return out;
}

export function baseState(seed: number): GameState {
  return {
    version: 3, seed, turn: 1, rng: seed || 1, hq: 0, units: [], settlements: [], routes: [], nextId: 1,
    research: { current: null, progress: 0, done: [], queue: [] }, credits: 0, factions: makeFactionStates(),
    explored: {}, surveyed: [], knownSystems: ['sol'], exploredSystems: ['sol'], cleared: [],
    log: [], objective: 0, victory: null, defeat: false,
  };
}

/** Upgrade an older save in place. Returns null if it can't be used. */
export function migrate(g: any): GameState | null {
  if (!g || typeof g !== 'object') return null;
  if (g.version === 3) return g;
  if (g.version !== 2) return null;
  // v2 → v3: city buildings move onto the settlement tile, escorts and player-commanded supply trucks are retired.
  const KIND: Record<string, string> = Object.fromEntries(BUILDINGS.map(b => [b.id, b.kind ?? 'city']));
  for (const st of g.settlements) if (!st.orbital) for (const b of st.buildings) if ((KIND[b.type] ?? 'city') === 'city') { b.c = st.c; b.r = st.r; }
  for (const r of g.routes) r.escorts = [];
  g.units = g.units.filter((u: Unit) => u.route != null || !(UNITS_ROUTE_ONLY.has(u.type) && u.owner === 'player'));
  for (const u of g.units) delete u.escortOf;
  g.version = 3;
  return g;
}

export const START_YEAR = 2031;
export function turnDate(turn: number) {
  const d = new Date(Date.UTC(START_YEAR, 5, 1) + (turn - 1) * 10 * 86400000);
  return d.toISOString().slice(0, 10);
}
