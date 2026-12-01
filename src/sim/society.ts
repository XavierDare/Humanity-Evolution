// Society: settlement stability, civics, humanity's internal factions, mid-game crises and the alien survey ship.
// tickSociety runs once a turn after the settlements produce; settlementFactors feeds stability and crises back into
// production (economy.ts tickSettlement).
import { BUILDING_MAP } from '../data/buildings';
import { CIVICS, CIVIC_MAP, DEFAULT_CIVICS, FREE_SLOT_TECH, INNER, type Civic, type CivicCat, type InnerFaction } from '../data/civics';
import { FACTION_MAP } from '../data/factions';
import { hexDist, hexesInRange } from '../world/hex';
import { getMods, hasTech, log, rand, uni, canAfford, pay, type GameState, type Settlement } from './state';
import { falloutAt } from './fallout';
import { spawnUnit } from './units';
import { freeHexNear } from './ai';
import { addAffinity, addResearch } from './progression';

const mine = (s: GameState) => s.settlements.filter(x => x.owner === 'player');
const capitalOf = (s: GameState) => s.settlements.find(x => x.id === s.hq && x.owner === 'player') ?? mine(s)[0];
const has = (s: GameState, id: string) => civicsOf(s).includes(id);

// ------------------------------------------------------------ civics
export function slotsOf(s: GameState): string[] { return [...Object.keys(DEFAULT_CIVICS), ...(hasTech(s, FREE_SLOT_TECH) ? ['free'] : [])]; }
export function civicsOf(s: GameState): string[] {
  const c = (s.civics ??= { ...DEFAULT_CIVICS });
  return slotsOf(s).map(k => c[k]).filter((x): x is string => !!x);
}
export function civicError(s: GameState, slot: string, id: string): string | null {
  const c = CIVIC_MAP[id]; if (!c) return 'Unknown civic';
  if (!slotsOf(s).includes(slot)) return 'That slot is not open yet';
  if (slot !== 'free' && c.cat !== slot) return 'Wrong category';
  if (civicsOf(s).includes(id)) return 'Already enacted';
  if (c.tech && !hasTech(s, c.tech)) return 'Needs research';
  const chosen = s.paths?.chosen;
  if (c.path && chosen !== c.path) return 'Needs a different humanity path';
  if (c.notPath && chosen === c.notPath) return 'Forbidden on our path';
  if (s.credits < civicCost(s)) return `Needs ${civicCost(s)} credits`;
  return null;
}
export const civicCost = (s: GameState) => 30 + mine(s).length * 10;
/** Enact a civic: costs credits and a few turns of unrest while the colonies adjust. */
export function setCivic(s: GameState, slot: string, id: string): string | null {
  const err = civicError(s, slot, id); if (err) return err;
  s.credits -= civicCost(s);
  (s.civics ??= { ...DEFAULT_CIVICS })[slot] = id;
  s.civicUnrest = s.turn + 5;
  log(s, `Civic enacted: ${CIVIC_MAP[id].name}. The colonies take a few turns to adjust.`, 'info');
  return null;
}
export const civicMods = (s: GameState) => civicsOf(s).map(id => CIVIC_MAP[id]?.mods);

// ------------------------------------------------------------ internal factions
/** How much of humanity each faction speaks for (0-1), from the affinity each path has earned. */
export function innerShare(s: GameState): Record<InnerFaction, number> {
  const P = s.paths, w = (f: InnerFaction) => 8 + (P ? (P as any)[INNER[f].path] ?? 0 : 0);
  const tot = w('purists') + w('hybridists') + w('transcendents');
  return { purists: w('purists') / tot, hybridists: w('hybridists') / tot, transcendents: w('transcendents') / tot };
}
/** Approval 0-100 with what makes it up. */
export function innerApproval(s: GameState, f: InnerFaction): { value: number; parts: [string, number][] } {
  const parts: [string, number][] = [['Base', 50]];
  const chosen = s.paths?.chosen;
  if (chosen) parts.push([chosen === INNER[f].path ? 'Our path is theirs' : 'Our path is not theirs', chosen === INNER[f].path ? 20 : -10]);
  for (const id of civicsOf(s)) { const a = CIVIC_MAP[id]?.approval?.[f]; if (a) parts.push([CIVIC_MAP[id].name, a]); }
  const mood = s.inner?.mood[f] ?? 0; if (Math.abs(mood) >= 1) parts.push(['Recent events', Math.round(mood)]);
  const value = Math.max(0, Math.min(100, parts.reduce((t, p) => t + p[1], 0)));
  return { value, parts };
}
/** Factions that are both large and pleased grant their bonus. */
export function innerBonuses(s: GameState): InnerFaction[] {
  const sh = innerShare(s);
  return (Object.keys(INNER) as InnerFaction[]).filter(f => sh[f] >= 0.25 && innerApproval(s, f).value >= 70);
}
function innerStability(s: GameState) {
  const sh = innerShare(s);
  return (Object.keys(INNER) as InnerFaction[]).reduce((t, f) => t + sh[f] * (innerApproval(s, f).value - 50) / 4, 0);
}
const moodAdd = (s: GameState, f: InnerFaction, v: number) => { const m = (s.inner ??= { mood: {}, nextDemand: 0 }).mood; m[f] = Math.max(-50, Math.min(50, (m[f] ?? 0) + v)); };

// ------------------------------------------------------------ stability
/** Target stability of a settlement and the reasons for it; actual stability moves toward it each turn. */
export function stabilityOf(s: GameState, st: Settlement): { value: number; parts: [string, number][] } {
  const parts: [string, number][] = [['Base', 55]];
  const p = (label: string, v: number) => { if (Math.abs(v) >= 0.5) parts.push([label, Math.round(v)]); };
  const cap = capitalOf(s), m = getMods(s);
  if (st.id === cap?.id) p('Capital', 10);
  else if (cap) {
    const far = st.body !== cap.body || st.orbital ? 8 : Math.min(8, hexDist(st, cap) / 3);
    p('Distance from the capital', -far * (has(s, 'frontier') ? 0.5 : 1));
  }
  p('City size', -Math.min(15, st.pop / 6));
  p('Number of settlements', -Math.max(0, mine(s).length - 4) * 2);
  if (st.pop > st.stats.housing * 0.97 && st.pop > 3) p('Overcrowding', -10);
  const short = has(s, 'markets') ? 2 : 1;
  if (st.stats.starving) p('Hunger and thirst', -25 * short);
  if (st.stats.energyRatio < 0.95) p('Power shortage', -20 * (1 - st.stats.energyRatio) * short);
  if (!st.orbital && falloutAt(s, st.body, st.c, st.r) > 0) p('Fallout nearby', -8);
  const wars = Object.entries(s.factions).filter(([id, f]) => f.status === 'war' && f.contacted && id !== 'vharr').length;
  p('War weariness', -wars * 5);
  const recreation = st.buildings.filter(b => !b.left).reduce((t, b) => t + (BUILDING_MAP[b.type]?.stability ?? 0), 0);
  p('Recreation', recreation);
  const megas = s.settlements.filter(x => x.owner === 'player').flatMap(x => x.buildings).filter(b => !b.left).reduce((t, b) => t + (BUILDING_MAP[b.type]?.empireStability ?? 0), 0);
  p('Megaprojects', megas);
  if (!st.orbital) {
    const guards = s.units.filter(u => u.owner === 'player' && u.loc.k === 'surf' && u.loc.body === st.body && hexDist(u.loc, st) <= 1 && u.type !== 'engineer' && u.type !== 'settler').length;
    p('Garrison', Math.min(9, guards * 3));
  }
  const trade = Object.values(s.factions).filter(f => (f.treaties?.trade ?? 0) > s.turn).length;
  p('Alien luxuries (trade agreements)', Math.min(6, trade * 2));
  p('Civics and policies', m.stability);
  p("Humanity's factions", innerStability(s));
  if ((s.civicUnrest ?? 0) > s.turn) p('Civics changing', -10);
  if (st.autonomy) p('Self-rule', 10);
  for (const c of s.crises ?? []) {
    const d = CRISES[c.id]; if (!d) continue;
    const v = d.stability?.(s, st, c) ?? 0; if (v) p(d.name, v);
  }
  let value = Math.max(0, Math.min(100, parts.reduce((t, x) => t + x[1], 0)));
  if (has(s, 'martial')) value = Math.max(25, value);
  return { value, parts };
}
export const stabilityLabel = (v: number) => v >= 70 ? 'Content' : v >= 40 ? 'Stable' : v >= 25 ? 'Unrest' : v >= 10 ? 'Strikes' : 'Uprising';
export const stabilityColor = (v: number) => v >= 70 ? '#8fd16a' : v >= 40 ? '#d9b46a' : v >= 25 ? '#ff9a5a' : '#ff5a4a';

/** Production, research and growth multipliers from stability and crises (economy.ts). */
export function settlementFactors(s: GameState, st: Settlement) {
  const f = { output: 1, research: 1, growth: 1, food: 1, need: 1 };
  if (st.owner !== 'player') return f;
  const v = st.stability ?? 60;
  const k = v >= 70 ? 1.1 : v >= 40 ? 1 : v >= 25 ? 0.85 : 0.6;
  f.output = k; f.research = k; f.growth = v >= 70 ? 1.2 : v >= 25 ? 1 : 0.5;
  if (st.autonomy) f.output *= 0.85;
  if (has(s, 'rationing')) f.need = 0.8;
  for (const c of s.crises ?? []) CRISES[c.id]?.factors?.(s, st, c, f);
  return f;
}

// ------------------------------------------------------------ crises
interface CrisisDef {
  name: string; title: string; text: string; art: 'raid' | 'contact' | 'tech' | 'intro' | 'objective';
  minTurn: number; can: (s: GameState) => Settlement | true | null;
  choices: { label: string; sub: string; cost?: Partial<Record<string, number>>; credits?: number; run: (s: GameState, c: Crisis) => void }[];
  stability?: (s: GameState, st: Settlement, c: Crisis) => number;
  factors?: (s: GameState, st: Settlement, c: Crisis, f: ReturnType<typeof settlementFactors>) => void;
  end?: (s: GameState, c: Crisis) => void;
}
type Crisis = NonNullable<GameState['crises']>[number];
const target = (s: GameState, c: Crisis) => s.settlements.find(x => x.id === c.target);
const byPop = (s: GameState) => [...mine(s)].sort((a, b) => b.pop - a.pop);
export const CRISES: Record<string, CrisisDef> = {
  plague: { name: 'Plague', title: 'Plague Outbreak', art: 'raid', minTurn: 90, text: 'A fever spreads through the crowded halls of {target}. The sick fill the corridors.',
    can: s => byPop(s).find(x => x.pop >= 12 && !x.orbital) ?? null,
    choices: [
      { label: 'Medical response', sub: 'Over in 3 turns', cost: { components: 30, food: 60 }, run: (_s, c) => { c.left = 3; } },
      { label: 'Quarantine the city', sub: '6 turns, deeper unrest there', run: (_s, c) => { c.left = 6; c.mode = 'quarantine'; } },
      { label: 'Let it run its course', sub: '12 turns', run: (_s, c) => { c.left = 12; } }],
    stability: (_s, st, c) => st.id === c.target ? (c.mode === 'quarantine' ? -25 : -15) : 0,
    factors: (_s, st, c, f) => { if (st.id === c.target) { f.growth = 0; f.output *= c.mode === 'quarantine' ? 0.8 : 1; } } },
  strike: { name: 'General strike', title: 'General Strike', art: 'raid', minTurn: 100, text: 'The workers of {target} have put down their tools. They want shorter shifts and better rations.',
    can: s => byPop(s)[0] ?? null,
    choices: [
      { label: 'Meet their demands', sub: 'Ends now; Hybridists approve', credits: 150, run: (s, c) => { c.left = 0; moodAdd(s, 'hybridists', 10); } },
      { label: 'Break the strike', sub: 'Ends now; every faction disapproves', run: (s, c) => { c.left = 4; c.mode = 'broken'; for (const f of Object.keys(INNER) as InnerFaction[]) moodAdd(s, f, f === 'purists' ? 3 : -12); } },
      { label: 'Wait it out', sub: '8 turns at half output', run: (_s, c) => { c.left = 8; } }],
    stability: (_s, st, c) => st.id === c.target ? (c.mode === 'broken' ? -15 : -10) : 0,
    factors: (_s, st, c, f) => { if (st.id === c.target && c.mode !== 'broken') { f.output *= 0.5; f.research *= 0.5; } } },
  rogueai: { name: 'Rogue AI', title: 'A Mind in the Machines', art: 'tech', minTurn: 110, text: 'Something is thinking inside our automated networks. It answers questions nobody asked and reroutes power on its own.',
    can: s => hasTech(s, 's_automation') || hasTech(s, 'l_ai') ? true : null,
    choices: [
      { label: 'Purge the networks', sub: 'Ends now; lose current research progress', run: (s, c) => { c.left = 0; s.research.progress = 0; moodAdd(s, 'purists', 8); } },
      { label: 'Negotiate with it', sub: '5 turns of disruption, then it shares what it learned', run: (s, c) => { c.left = 5; c.mode = 'talk'; moodAdd(s, 'transcendents', 10); } },
      { label: 'Isolate it', sub: '10 turns of slower research', run: (_s, c) => { c.left = 10; } }],
    factors: (_s, _st, _c, f) => { f.research *= 0.8; },
    end: (s, c) => { if (c.mode === 'talk') { addResearch(s, 120); addAffinity(s, { xeno: 6 }); log(s, 'The machine mind leaves us a gift before it goes quiet: +120 research.', 'good'); } } },
  spyring: { name: 'Vharr spy ring', title: 'Spies Among Us', art: 'raid', minTurn: 120, text: 'Vharr agents have been found in our orbital yards. How many more are there?',
    can: s => hasTech(s, 'p_orbital') ? true : null,
    choices: [
      { label: 'Hunt them down', sub: 'Ends now', credits: 120, run: (s, c) => { c.left = 0; moodAdd(s, 'purists', 5); } },
      { label: 'Feed them lies', sub: '6 turns of suspicion, then the ring is turned', run: (_s, c) => { c.left = 6; c.mode = 'turn'; } },
      { label: 'Ignore it', sub: '12 turns of fear', run: (_s, c) => { c.left = 12; } }],
    stability: () => -6,
    end: (s, c) => { if (c.mode === 'turn') { addResearch(s, 60); log(s, 'The turned spies report Vharr fleet movements: +60 research.', 'good'); } } },
  separatists: { name: 'Separatist movement', title: 'Separatists', art: 'raid', minTurn: 120, text: 'Settlers in distant {target} say the capital has forgotten them. They talk of going it alone.',
    can: s => { const cap = capitalOf(s); if (!cap || mine(s).length < 4) return null; return [...mine(s)].filter(x => x.id !== cap.id && !x.autonomy).sort((a, b) => (b.body !== cap.body ? 99 : hexDist(b, cap)) - (a.body !== cap.body ? 99 : hexDist(a, cap)))[0] ?? null; },
    choices: [
      { label: 'Grant self-rule', sub: 'Ends now; calmer for good, 15% less output', run: (s, c) => { c.left = 0; const t = target(s, c); if (t) t.autonomy = true; moodAdd(s, 'purists', -8); moodAdd(s, 'hybridists', 5); } },
      { label: 'Crack down', sub: 'Ends now; Hybridists and Transcendents disapprove', run: (s, c) => { c.left = 5; c.mode = 'crack'; moodAdd(s, 'hybridists', -10); moodAdd(s, 'transcendents', -10); moodAdd(s, 'purists', 5); } },
      { label: 'Ignore them', sub: '15 turns of agitation', run: (_s, c) => { c.left = 15; } }],
    stability: (_s, st, c) => st.id === c.target ? (c.mode === 'crack' ? -10 : -20) : 0 },
  duststorm: { name: 'Dust storm', title: 'The Long Storm', art: 'intro', minTurn: 95, text: 'A continent-wide storm of ash rolls over Terra. The greenhouses go dark.',
    can: s => mine(s).some(x => x.body === 'sol:terra' && !x.orbital) ? true : null,
    choices: [
      { label: 'Open the reserves', sub: 'Over in 2 turns', cost: { food: 150 }, run: (_s, c) => { c.left = 2; } },
      { label: 'Ration everything', sub: '6 turns, less unrest than going hungry', run: (_s, c) => { c.left = 6; c.mode = 'ration'; } },
      { label: 'Endure', sub: '10 turns of poor harvests', run: (_s, c) => { c.left = 10; } }],
    stability: (_s, st, c) => st.body === 'sol:terra' && c.mode === 'ration' ? -5 : 0,
    factors: (_s, st, _c, f) => { if (st.body === 'sol:terra' && !st.orbital) f.food *= 0.6; } },
};

export function crisisText(s: GameState, id: string, tgt?: number) {
  const st = s.settlements.find(x => x.id === tgt);
  return CRISES[id].text.replace('{target}', st?.name ?? 'the colony');
}
export function decisionChoices(s: GameState) {
  const d = s.decision; if (!d) return [];
  if (d.kind === 'crisis') return CRISES[d.id].choices.map(c => ({ label: c.label, sub: c.sub + (c.cost ? ` (${Object.entries(c.cost).map(([r, v]) => `${v} ${r}`).join(', ')})` : '') + (c.credits ? ` (${c.credits} credits)` : ''), dis: choiceError(s, c) }));
  return demandChoices(s, d.id as InnerFaction).map(c => ({ label: c.label, sub: c.sub, dis: c.cost && !canAfford(capitalOf(s)?.stock ?? {}, c.cost) ? 'The capital cannot afford it' : c.credits && s.credits < c.credits ? `Needs ${c.credits} credits` : null }));
}
function choiceError(s: GameState, c: CrisisDef['choices'][number]) {
  if (c.cost && !canAfford(capitalOf(s)?.stock ?? {}, c.cost as any)) return 'The capital cannot afford it';
  if (c.credits && s.credits < c.credits) return `Needs ${c.credits} credits`;
  return null;
}
export function decisionTitle(s: GameState) {
  const d = s.decision; if (!d) return '';
  return d.kind === 'crisis' ? CRISES[d.id].title : `The ${INNER[d.id as InnerFaction].name} Demand`;
}
export function decisionText(s: GameState) {
  const d = s.decision; if (!d) return '';
  return d.kind === 'crisis' ? crisisText(s, d.id, d.target) : DEMAND_TEXT[d.id as InnerFaction];
}
/** Answer the pending crisis or demand with choice i. */
export function decide(s: GameState, i: number): string | null {
  const d = s.decision; if (!d) return 'Nothing to decide';
  const hq = capitalOf(s);
  if (d.kind === 'crisis') {
    const def = CRISES[d.id], ch = def.choices[i]; if (!ch) return 'No such choice';
    const err = choiceError(s, ch); if (err) return err;
    if (ch.cost && hq) pay(hq.stock, ch.cost as any);
    if (ch.credits) s.credits -= ch.credits;
    const c: Crisis = { id: d.id, target: d.target, left: 0 };
    ch.run(s, c);
    s.decision = null;
    if (c.left > 0) (s.crises ??= []).push(c); else def.end?.(s, c);
    log(s, `${def.title}: ${ch.label}.`, 'story');
    return null;
  }
  const f = d.id as InnerFaction, ch = demandChoices(s, f)[i]; if (!ch) return 'No such choice';
  if (ch.cost && (!hq || !canAfford(hq.stock, ch.cost))) return 'The capital cannot afford it';
  if (ch.credits && s.credits < ch.credits) return `Needs ${ch.credits} credits`;
  if (ch.cost && hq) pay(hq.stock, ch.cost);
  if (ch.credits) s.credits -= ch.credits;
  ch.run(s);
  s.decision = null;
  log(s, `${INNER[f].name}: ${ch.label}.`, 'story');
  return null;
}

// ------------------------------------------------------------ faction demands
const DEMAND_TEXT: Record<InnerFaction, string> = {
  purists: 'The Purists march in the streets. They demand soldiers on the walls and an end to alien influence.',
  hybridists: 'The Hybridists are organising. They want food for the hungry and open doors to alien knowledge.',
  transcendents: 'The Transcendents gather in the old chapels. They want resources for their experiments, now.',
};
function demandChoices(s: GameState, f: InnerFaction): { label: string; sub: string; cost?: Record<string, number>; credits?: number; run: (s: GameState) => void }[] {
  const give: Record<string, number> | undefined = f === 'purists' ? { alloys: 80 } : f === 'hybridists' ? { food: 120 } : undefined;
  return [
    { label: 'Give them what they want', sub: f === 'transcendents' ? '150 credits; big approval gain' : `${Object.entries(give!).map(([r, v]) => `${v} ${r}`).join(', ')}; big approval gain`, cost: give, credits: f === 'transcendents' ? 150 : undefined, run: s => moodAdd(s, f, 30) },
    { label: 'Promise reforms', sub: 'A small gain now; they will ask again sooner', run: s => { moodAdd(s, f, 10); s.inner!.nextDemand = s.turn + 8; } },
    { label: 'Refuse', sub: 'They riot: approval falls, unrest in every settlement for 5 turns', run: s => { moodAdd(s, f, -15); s.civicUnrest = Math.max(s.civicUnrest ?? 0, s.turn + 5); } },
  ];
}

// ------------------------------------------------------------ the turn
export function tickSociety(s: GameState) {
  const ours = mine(s); if (!ours.length) return;
  s.inner ??= { mood: {}, nextDemand: 0 };
  // moods fade back toward neutral
  for (const f of Object.keys(s.inner.mood)) s.inner.mood[f] *= 0.97;
  // Bread and Circuses costs credits
  if (has(s, 'circuses')) s.credits = Math.max(0, s.credits - 2 * ours.length);
  for (const st of ours) {
    const target = stabilityOf(s, st).value;
    const cur = st.stability ?? target;
    st.stability = cur + Math.max(-8, Math.min(8, target - cur));
    const v = st.stability;
    if (has(s, 'martial')) { st.unrest = 0; continue; }
    if (v < 25 && rand(s) < (v < 10 ? 0.35 : 0.15)) riot(s, st);
    st.unrest = v < 10 ? (st.unrest ?? 0) + 1 : 0;
    if ((st.unrest ?? 0) >= 4) uprising(s, st);
  }
  // demands from unhappy factions
  if (!s.decision && s.turn >= s.inner.nextDemand && s.turn > 40) {
    const sh = innerShare(s);
    const angry = (Object.keys(INNER) as InnerFaction[]).filter(f => sh[f] >= 0.2 && innerApproval(s, f).value < 30).sort((a, b) => innerApproval(s, a).value - innerApproval(s, b).value)[0];
    if (angry) { s.decision = { kind: 'demand', id: angry }; s.inner.nextDemand = s.turn + 20; }
  }
  // crises run their course
  for (const c of [...(s.crises ?? [])]) {
    if (c.target != null && !target(s, c)) c.left = 0;
    if (c.id === 'plague') { const t = target(s, c); if (t) t.pop = Math.max(1, t.pop * 0.985); }
    if (--c.left <= 0) { s.crises = s.crises!.filter(x => x !== c); CRISES[c.id]?.end?.(s, c); log(s, `The ${CRISES[c.id].name.toLowerCase()} is over.`, 'good'); }
  }
  // a new crisis now and then in the middle years
  if (!s.decision && !(s.crises ?? []).length && s.turn >= (s.nextCrisis ?? 90)) {
    const pool = Object.entries(CRISES).filter(([, d]) => d.minTurn <= s.turn && d.can(s));
    if (pool.length) {
      const [id, d] = pool[Math.floor(rand(s) * pool.length)], t = d.can(s);
      s.decision = { kind: 'crisis', id, target: t && t !== true ? t.id : undefined };
      log(s, `⚠ ${d.title}! ${crisisText(s, id, s.decision.target)}`, 'bad', t && t !== true && !t.orbital ? { body: t.body, c: t.c, r: t.r } : undefined);
    }
    s.nextCrisis = s.turn + 28 + Math.floor(rand(s) * 14);
  }
  surveyShip(s);
}

function riot(s: GameState, st: Settlement) {
  const victims = st.buildings.filter((b, i) => i > 0 && !b.left && BUILDING_MAP[b.type]?.kind !== 'improvement');
  const b = victims[Math.floor(rand(s) * victims.length)];
  if (b) { b.left = 2; log(s, `🔥 Riots in ${st.name}: the ${BUILDING_MAP[b.type].name} was wrecked and must be rebuilt (2 turns).`, 'bad', st.orbital ? undefined : { body: st.body, c: st.c, r: st.r }); }
  else log(s, `🔥 Riots in ${st.name}.`, 'bad');
}
function uprising(s: GameState, st: Settlement) {
  st.unrest = 0;
  if (st.id === s.hq) {   // the capital does not break away: rebels take to the streets instead
    log(s, `☠ Uprising in ${st.name}! Armed rebels are fighting in the streets.`, 'bad', st.orbital ? undefined : { body: st.body, c: st.c, r: st.r });
  } else {
    st.owner = 'raiders'; st.rebel = true; st.queue = []; st.name = `Free ${st.name}`; st.stability = 50;
    s.routes = s.routes.filter(r => r.from !== st.id && r.to !== st.id);
    log(s, `☠ ${st.name.slice(5)} has risen up and broken away from humanity! Retake it by force, or offer amnesty from the Civics screen.`, 'bad', st.orbital ? undefined : { body: st.body, c: st.c, r: st.r });
  }
  if (st.orbital) return;
  const b = uni(s).bodies[st.body];
  for (const h of hexesInRange(st, 2, b.w, b.h).slice(3, 9).filter((_, i) => i % 3 === 0)) {
    const at = freeHexNear(s, 'raiders', 'raiders', st.body, h);
    if (at) spawnUnit(s, 'raiders', 'raiders', { k: 'surf', body: st.body, c: at.c, r: at.r }, { home: { c: st.c, r: st.r } });
  }
}
export const amnestyCost = (st: Settlement) => Math.round(100 + st.pop * 5);
/** Win a breakaway settlement back peacefully. */
export function offerAmnesty(s: GameState, id: number): string | null {
  const st = s.settlements.find(x => x.id === id && x.rebel); if (!st) return 'No such settlement';
  const cost = amnestyCost(st); if (s.credits < cost) return `Needs ${cost} credits`;
  s.credits -= cost;
  rejoin(s, st);
  log(s, `${st.name} accepts the amnesty and rejoins humanity.`, 'good');
  return null;
}
export function rejoin(s: GameState, st: Settlement) {
  st.owner = 'player'; st.rebel = false; st.name = st.name.replace(/^Free /, ''); st.stability = 45; st.unrest = 0; st.integrity = Math.max(st.integrity, 40);
}

/** Once humanity holds Terra's orbit, a Tal'Kesh survey ship comes to look: first contact before the Fold Drive. */
function surveyShip(s: GameState) {
  if (s.surveyShip || Object.values(s.factions).some(f => f.contacted)) return;
  const station = s.settlements.some(x => x.owner === 'player' && x.orbital && x.body === 'sol:terra');
  if (!station) return;
  s.surveyShip = true;
  spawnUnit(s, 'x_trader', 'talkesh', { k: 'orbit', body: 'sol:terra' }, { name: 'visit', home: { c: s.turn + 15, r: 0 } });
  log(s, `👁 An alien ship has dropped out of fold space into Terran orbit. It hails Haven Station in a dozen languages. We are not alone.`, 'story');
}

export const CIVIC_LIST: Civic[] = CIVICS;
export type { CivicCat };
void FACTION_MAP;
