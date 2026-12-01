// Leader experience and perks, humanity's three paths, expedition sites and artifacts, random events.
import {
  ARTIFACTS, ARTIFACT_MAP, BACKGROUNDS, DOCTRINE_MAP, EVENTS_DATA, EVENT_MAP, LEADER_XP, PATHS, PERKS, TRAITS, techAffinity,
  type EventEffect, type PathId,
} from '../data/progression';
import { UNIT_MAP } from '../data/units';
import type { Res, Stock } from '../data/types';
import { TERRAIN } from '../world/terrain';
import { getSurface, tileAt } from '../world/gen';
import { hexDist } from '../world/hex';
import { add, canAfford, getMods, log, pathLevel, pay, rand, uni, type GameState, type Leader, type Unit } from './state';
import { spawnUnit } from './units';
import { freeHexNear } from './ai';

const capital = (s: GameState) => s.settlements.find(x => x.id === s.hq && x.owner === 'player') ?? s.settlements.find(x => x.owner === 'player');

// ------------------------------------------------------------ setup
export interface LeaderSetup { name: string; portrait: string; color: string; background: string; traits: string[] }
export const DEFAULT_LEADER: LeaderSetup = { name: 'Commander Hale', portrait: 'star', color: '#5fd3e6', background: 'engineer', traits: ['frugal', 'curious'] };

export function initProgression(s: GameState, setup: LeaderSetup = DEFAULT_LEADER) {
  const L: Leader = { name: setup.name.trim().slice(0, 28) || DEFAULT_LEADER.name, portrait: setup.portrait, color: setup.color, background: setup.background, traits: setup.traits.slice(0, 2), perks: [], xp: 0, level: 1 };
  s.leader = L;
  s.paths = { purity: 0, hybrid: 0, xeno: 0, chosen: null, doctrines: [] };
  for (const b of [BACKGROUNDS.find(x => x.id === L.background), ...L.traits.map(t => TRAITS.find(x => x.id === t))]) {
    if (!b) continue;
    for (const [p, v] of Object.entries(b.aff ?? {})) s.paths[p as PathId] += v as number;
    if (b.credits) s.credits += b.credits;
  }
  s.artifacts = [];
  s.sites = [];
  addSites(s, 'sol:terra', 22);
  s.pendingEvent = null; s.nextEvent = 6; s.eventsSeen = [];
}
/** Older saves get a default leader and empty paths. */
export function ensureProgression(s: GameState) { if (!s.leader || !s.paths) initProgression(s); }

// ------------------------------------------------------------ leader
export function gainXp(s: GameState, n: number) {
  const L = s.leader; if (!L || n <= 0) return;
  L.xp += Math.round(n);
  while (L.level < LEADER_XP.length && L.xp >= LEADER_XP[L.level]) {
    L.level++;
    const pool = PERKS.filter(p => !L.perks.includes(p.id));
    const offer: string[] = [];
    while (offer.length < 3 && pool.length) offer.push(pool.splice(Math.floor(rand(s) * pool.length), 1)[0].id);
    L.offer = [...(L.offer ?? []), ...offer].slice(0, 3);
    log(s, `★ ${L.name} reaches level ${L.level}: choose a new perk on the Leader screen.`, 'story');
  }
}
export function choosePerk(s: GameState, id: string): string | null {
  const L = s.leader; if (!L?.offer?.includes(id)) return 'Not on offer';
  L.perks.push(id); L.offer = undefined;
  log(s, `${L.name} gains the ${PERKS.find(p => p.id === id)!.name} perk.`, 'good');
  return null;
}

// ------------------------------------------------------------ paths
export function addAffinity(s: GameState, gains: Partial<Record<PathId, number>>) {
  const P = s.paths; if (!P) return;
  const mult = getMods(s).affinityMult;
  for (const [p, v] of Object.entries(gains) as [PathId, number][]) {
    if (!v) continue;
    const before = pathLevel(P[p]);
    P[p] = Math.max(0, P[p] + v * (v > 0 ? mult : 1));
    const after = pathLevel(P[p]);
    if (after > before) log(s, `◆ ${PATHS[p].name} reaches level ${after}. ${PATHS[p].levelDesc}.${after <= 3 ? ' New doctrines may be enacted on the Leader screen.' : ''}`, 'story');
  }
}
export function onTechDone(s: GameState, id: string) {
  addAffinity(s, techAffinity(id));
  if (id.startsWith('a_')) { const a = ARTIFACT_MAP[id.slice(2)]; if (a?.tech.aff) addAffinity(s, a.tech.aff); }
  gainXp(s, 4);
}
/** The path humanity has committed to and how far (doctrines enacted): drives unit and building looks. */
export function pathStyle(s: GameState): { path: PathId | null; tier: number } {
  const P = s.paths; if (!P?.chosen) return { path: null, tier: 0 };
  return { path: P.chosen, tier: P.doctrines.length };
}
export function doctrineError(s: GameState, id: string): string | null {
  const d = DOCTRINE_MAP[id], P = s.paths; if (!d || !P) return 'Unknown doctrine';
  if (P.doctrines.includes(id)) return 'Already enacted';
  if (P.chosen && P.chosen !== d.path) return `Humanity has chosen ${PATHS[P.chosen].name}`;
  if (P.doctrines.length !== d.tier - 1) return `Enact the tier ${d.tier - 1} doctrine first`;
  if (pathLevel(P[d.path]) < d.tier) return `Needs ${PATHS[d.path].short} level ${d.tier}`;
  const hq = capital(s); if (!hq) return 'Found the capital first';
  if (!canAfford(hq.stock, d.cost)) return 'The capital lacks the materials';
  return null;
}
export function enactDoctrine(s: GameState, id: string): string | null {
  const err = doctrineError(s, id); if (err) return err;
  const d = DOCTRINE_MAP[id], P = s.paths!;
  pay(capital(s)!.stock, d.cost);
  if (!P.chosen) { P.chosen = d.path; log(s, `◆ Humanity commits to ${PATHS[d.path].name}. ${PATHS[d.path].desc}`, 'story'); }
  P.doctrines.push(id);
  log(s, `◆ Doctrine enacted: ${d.name}. ${d.desc} ${d.look}`, 'story');
  gainXp(s, 12);
  return null;
}

// ------------------------------------------------------------ expedition sites
/** Scatter expedition sites over a world's dry land, away from our capital and each other. */
export function addSites(s: GameState, body: string, n: number) {
  const surf = getSurface(uni(s), body), start = uni(s).terraHQ;
  const sites = (s.sites ??= []);
  for (let tries = 0, made = 0; made < n && tries < 400; tries++) {
    const c = Math.floor(rand(s) * surf.w), r = 1 + Math.floor(rand(s) * (surf.h - 2));
    const t = tileAt(surf, c, r), T = TERRAIN[t.t];
    if (T.water || !isFinite(T.cost) || t.t === 'mountains' || t.f) continue;
    if (body === 'sol:terra' && hexDist({ c, r }, start) < 4) continue;
    if (sites.some(x => x.body === body && hexDist(x, { c, r }) < 4) || s.settlements.some(x => x.body === body && hexDist(x, { c, r }) < 2)) continue;
    sites.push({ id: s.nextId++, body, c, r }); made++;
  }
}
export const siteAt = (s: GameState, body: string, c: number, r: number) => s.sites?.find(x => x.body === body && x.c === c && x.r === r);
export function excavateError(s: GameState, u: Unit): string | null {
  if (u.loc.k !== 'surf') return 'Must be on a planet surface';
  if (!siteAt(s, u.loc.body, u.loc.c, u.loc.r)) return 'No expedition site here';
  if (UNIT_MAP[u.type].role !== 'scout') return 'Only scouts (Recon Teams, Scout Rovers) can lead an expedition';
  if (u.mp <= 0 || u.acted) return 'No action left this turn';
  return null;
}
/** A scout excavates the site it stands on: research, an artifact, supplies, a path discovery, or an ambush. */
export function excavate(s: GameState, u: Unit): string {
  const err = excavateError(s, u); if (err) return err;
  const l = u.loc as Extract<Unit['loc'], { k: 'surf' }>;
  s.sites = s.sites!.filter(x => !(x.body === l.body && x.c === l.c && x.r === l.r));
  u.mp = 0; u.acted = true;
  const m = getMods(s).expeditionMult, hq = capital(s);
  const left = ARTIFACTS.filter(a => !s.artifacts?.includes(a.id));
  const roll = rand(s);
  let msg: string;
  if (left.length && roll < 0.3) {
    const a = left[Math.floor(rand(s) * left.length)];
    (s.artifacts ??= []).push(a.id);
    msg = `found the ${a.name}! ${a.desc} It can now be researched (Technology → Artifacts).`;
  } else if (roll < 0.6) {
    const pts = Math.round((25 + rand(s) * 30) * m);
    addResearch(s, pts);
    msg = `recovered pre-war records: +${pts} research.`;
  } else if (roll < 0.78) {
    const loot: Stock = { scrap: Math.round(30 * m), alloys: Math.round(15 * m), salvage: Math.round(6 * m) };
    if (hq) for (const [r, v] of Object.entries(loot) as [Res, number][]) add(hq.stock, r, v);
    msg = `hauled out supplies: ${loot.scrap} scrap, ${loot.alloys} alloys, ${loot.salvage} alien salvage.`;
  } else if (roll < 0.9) {
    const p = (['purity', 'hybrid', 'xeno'] as PathId[])[Math.floor(rand(s) * 3)];
    addAffinity(s, { [p]: 5 * m });
    msg = { purity: 'found a pre-war military archive that hardens our resolve', hybrid: 'found a garden where human and alien plants grow as one', xeno: 'found a Vharr chrysalis chamber, and something in it called to them' }[p] + ` (+${PATHS[p].short}).`;
  } else {
    const at = freeHexNear(s, 'raiders', 'raiders', l.body, l);
    if (at) spawnUnit(s, 'raiders', 'raiders', { k: 'surf', body: l.body, c: at.c, r: at.r }, { home: { c: l.c, r: l.r } });
    const pts = Math.round(15 * m); addResearch(s, pts);
    msg = `walked into an ambush! Raiders were waiting in the ruins. (+${pts} research from what they grabbed)`;
  }
  gainXp(s, 10);
  s.expeditions = (s.expeditions ?? 0) + 1;
  log(s, `⛏ Expedition: ${UNIT_MAP[u.type].name} ${msg}`, 'story', { body: l.body, c: l.c, r: l.r });
  return msg;
}
/** Research points from expeditions and events: into the current project, or banked for the next one. */
export function addResearch(s: GameState, pts: number) {
  if (s.research.current) s.research.progress += pts;
  else (s.research as any).bank = ((s.research as any).bank ?? 0) + pts;
}

// ------------------------------------------------------------ random events
export function tickEvents(s: GameState) {
  if (s.pendingEvent || !capital(s) || s.turn < (s.nextEvent ?? 6)) return;
  const seen = (s.eventsSeen ??= []);
  let pool = EVENTS_DATA.filter(e => e.minTurn <= s.turn && !seen.includes(e.id));
  if (!pool.length) { s.eventsSeen = []; pool = EVENTS_DATA.filter(e => e.minTurn <= s.turn); }
  if (!pool.length) return;
  const e = pool[Math.floor(rand(s) * pool.length)];
  s.pendingEvent = e.id; s.eventsSeen!.push(e.id);
  s.nextEvent = s.turn + 7 + Math.floor(rand(s) * 7);
}
export function eventChoiceError(s: GameState, i: number): string | null {
  const e = s.pendingEvent ? EVENT_MAP[s.pendingEvent] : null; if (!e || !e.choices[i]) return 'No event';
  const c = e.choices[i], hq = capital(s);
  if (c.cost && (!hq || !canAfford(hq.stock, c.cost))) return 'Cannot afford';
  return null;
}
export function resolveEvent(s: GameState, i: number): string | null {
  const err = eventChoiceError(s, i); if (err) return err;
  const e = EVENT_MAP[s.pendingEvent!], c = e.choices[i];
  applyEffect(s, c.effect);
  s.pendingEvent = null;
  gainXp(s, 6 + (c.effect.xp ?? 0));
  log(s, `${e.title}: ${c.result}`, 'story');
  return null;
}
function applyEffect(s: GameState, f: EventEffect) {
  const hq = capital(s);
  if (f.res && hq) for (const [r, v] of Object.entries(f.res) as [Res, number][]) hq.stock[r] = Math.max(0, (hq.stock[r] ?? 0) + v);
  if (f.aff) addAffinity(s, f.aff);
  if (f.research) addResearch(s, f.research);
  if (f.pop && hq) hq.pop = Math.max(1, hq.pop + f.pop);
  if (f.credits) s.credits += f.credits;
  if (f.unit && hq && !hq.orbital) { const at = freeHexNear(s, f.unit, 'player', hq.body, hq) ?? hq; spawnUnit(s, f.unit, 'player', { k: 'surf', body: hq.body, c: at.c, r: at.r }, { mp: 0 }); }
  if (f.hostile && hq && !hq.orbital) {
    const owner = f.hostile === 'raiders' ? 'raiders' : 'wild';
    for (let k = 0; k < 2; k++) {
      const ring = { c: hq.c + (k ? 4 : -4), r: hq.r + (k ? 1 : -1) };
      const at = freeHexNear(s, f.hostile, owner, hq.body, ring);
      if (at) spawnUnit(s, f.hostile, owner, { k: 'surf', body: hq.body, c: at.c, r: at.r }, { home: { c: hq.c, r: hq.r } });
    }
  }
}
