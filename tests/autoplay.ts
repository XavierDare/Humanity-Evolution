// Scripted player used by the playtests: makeBot(s).turn() gives this turn's orders through the public sim API
// (it does not end the turn). tests/bot.ts runs it in Node; the browser playtest runs it inside the real game.
import { newGame, endTurn, startResearch, researchable, OBJECTIVES, hqOf, totalPop } from '../src/sim/turn';
import { uni, unitById, isHostile, type GameState, type Settlement, type Unit } from '../src/sim/state';
import { spaceAttack, moveUnitTo, attackHex, foundSettlement, canFoundAt, pathTo, orderTransit, orderJump, reachableHexes } from '../src/sim/units';
import { placeBuilding, validHexes, enqueueUnit, canTrain, foundStation, canFoundStation, improvementSpots, startImprovement, engineerBusy } from '../src/sim/economy';
import { createRoute, reassignConvoy, routeKind, convoyCost } from '../src/sim/logistics';
import { canAfford } from '../src/sim/state';
import { queueMove } from '../src/sim/units';
import { sendEnvoy, signAccord } from '../src/sim/diplomacy';
import { isExplored } from '../src/sim/fog';
import { BUILDING_MAP } from '../src/data/buildings';
import { UNIT_MAP } from '../src/data/units';
import { FACTIONS } from '../src/data/factions';
import { TECHS } from '../src/data/techs';
import { civicError, decide, decisionChoices, offerAmnesty, setCivic, slotsOf } from '../src/sim/society';
import { getSurface, tileAt, lanePath } from '../src/world/gen';
import { hexDist, neighbors, type Hex } from '../src/world/hex';
import { TERRAIN } from '../src/world/terrain';
import type { Res } from '../src/data/types';
import { type GameState as GS } from '../src/sim/state';
import { choosePerk, enactDoctrine, resolveEvent, eventChoiceError } from '../src/sim/progression';
import { answerProposal, proposalAcceptError, allianceError, formAlliance, treatyError, signTreaty } from '../src/sim/diplomacy';

export function makeBot(s: GS, opts: { path?: 'purity' | 'hybrid' | 'xeno' } = {}) {
const U = uni(s);

const ORDER = ['s_hydro', 'e_solar', 'w_md1', 'l_convoy', 's_purify', 's_salvage', 'x_analysis', 's_mining', 's_fab', 'e_fission', 'x_drive', 'p_thrusters',
  'l_distcenter', 'x_alloys', 'x_power', 'p_orbital', 'c_hab', 'l_container', 'c_luna', 'w_laser', 's_naval', 'e_fusion', 'l_bulk', 'x_fold', 'p_torch',
  'p_ftl', 'c_mars', 'w_md2', 'w_pd', 'c_exo', 'l_sensors', 'l_tether', 's_automation', 'e_grid', 'e_exotic', 'l_ai', 'w_penetrator', 'w_plasma', 'p_ftl2'];
if (!s.research.current && !s.research.queue.length) s.research.queue = [...ORDER];

const mine = () => s.settlements.filter(x => x.owner === 'player');
const units = (type?: string) => s.units.filter(u => u.owner === 'player' && (!type || u.type === type));
const surf = getSurface(U, 'sol:terra');
const tile = (h: Hex) => tileAt(surf, h.c, h.r);

function build(st: Settlement, id: string, n = 1, prefer?: (h: Hex) => number) {
  const have = st.buildings.filter(b => b.type === id).length;
  if (have >= n) return;
  const def = BUILDING_MAP[id];
  if (st.orbital || (def.kind ?? 'city') === 'city') { placeBuilding(s, st, id, st.c, st.r); return; }
  if (def.kind === 'improvement') { improve(st, id, prefer); return; }
  const spots = validHexes(s, st, def);
  if (!spots.length) return;
  if (prefer) spots.sort((a, b) => prefer(b) - prefer(a));
  placeBuilding(s, st, id, spots[0].c, spots[0].r);
}
/** Send an idle engineer to build an improvement in this settlement's footprint. */
function improve(st: Settlement, id: string, prefer?: (h: Hex) => number) {
  const spots = improvementSpots(s, st, BUILDING_MAP[id]);
  if (!spots.length) return;
  if (prefer) spots.sort((a, b) => prefer(b) - prefer(a));
  const crew = units('engineer').filter(u => u.loc.k === 'surf' && u.loc.body === st.body && !engineerBusy(s, u) && !(u as any).job);
  if (!crew.length) { train(st, 'engineer', units('engineer').length + 1); return; }
  const e = crew.sort((a, b) => hexDist(a.loc as Hex, spots[0]) - hexDist(b.loc as Hex, spots[0]))[0];
  (e as any).job = { id, c: spots[0].c, r: spots[0].r };
}
function runEngineers() {
  for (const e of units('engineer')) {
    const j = (e as any).job; if (!j || e.loc.k !== 'surf') continue;
    if (e.loc.c === j.c && e.loc.r === j.r) { if (startImprovement(s, e, j.id) && !engineerBusy(s, e)) (e as any).job = null; else if (engineerBusy(s, e)) (e as any).job = null; }
    else if (queueMove(s, e, { c: j.c, r: j.r })) (e as any).job = null;
  }
}
function train(st: Settlement, id: string, want: number) {
  const have = units(id).reduce((a, u) => a + u.count, 0) + s.settlements.reduce((a, x) => a + x.queue.filter(q => q.unit === id).length, 0);
  if (have < want && !canTrain(s, st, id) && st.queue.length < 3) enqueueUnit(s, st, id);
}
function ensureStock(st: Settlement, res: Res, amt: number, from: Settlement) {
  if ((st.stock[res] ?? 0) >= amt) return;
  const take = Math.min(amt, (from.stock[res] ?? 0) * 0);
  void take;
}

// ------------------------------------------------------------ exploration & fighting
function nearestUnexplored(body: string, from: Hex): Hex | null {
  const b = U.bodies[body];
  let best: Hex | null = null, bd = 1e9;
  for (let r = 1; r < b.h - 1; r++) for (let c = 1; c < b.w - 1; c++) {
    if (isExplored(s, body, c, r)) continue;
    if (!neighbors(c, r, b.w, b.h).some(n => isExplored(s, body, n.c, n.r))) continue;
    const d = hexDist(from, { c, r });
    if (d < bd) { bd = d; best = { c, r }; }
  }
  return best;
}
function scout(u: Unit) {
  if (u.loc.k !== 'surf' || u.mp <= 0) return;
  const t = nearestUnexplored(u.loc.body, u.loc);
  if (!t) return;
  const near = [t, ...neighbors(t.c, t.r, surf.w, surf.h)].find(h => pathTo(s, u, h));
  if (near) moveUnitTo(s, u, near);
}
function hostilesNear(body: string, h: Hex, rad: number) {
  return s.units.filter(o => o.loc.k === 'surf' && o.loc.body === body && isHostile(s, 'player', o.owner) && hexDist(o.loc, h) <= rad && isExplored(s, body, o.loc.c, o.loc.r));
}
function fight(u: Unit, home: Hex, range: number) {
  if (u.loc.k !== 'surf' || u.acted) return;
  const l = u.loc;
  if (u.hp <= 4) { if (hexDist(l, home) > 0) moveUnitTo(s, u, home); return; }
  const foes = hostilesNear(l.body, home, range).filter(f => UNIT_MAP[f.type].cat !== 'water').sort((a, b) => hexDist(a.loc as Hex, l) - hexDist(b.loc as Hex, l));
  const f = foes[0];
  if (!f || f.loc.k !== 'surf') return;
  if (hexDist(l, f.loc) > 1) {
    const adj = neighbors(f.loc.c, f.loc.r, surf.w, surf.h).filter(h => reachableHexes(s, u).has(h.r * surf.w + h.c) || pathTo(s, u, h)).sort((a, b) => hexDist(a, l) - hexDist(b, l))[0];
    if (adj) moveUnitTo(s, u, adj);
  }
  if (f.loc.k === 'surf' && hexDist(l, f.loc) === 1 && !u.acted && s.units.includes(f)) attackHex(s, u, f.loc.c, f.loc.r);
}

function exoticSite(): Hex | null {
  const i = surf.tiles.findIndex(t => t.f === 'exotic');
  return i < 0 ? null : { c: i % surf.w, r: Math.floor(i / surf.w) };
}
// ------------------------------------------------------------ settlement sites
function scoreSite(h: Hex) {
  let sc = 0;
  for (const n of [h, ...neighbors(h.c, h.r, surf.w, surf.h)]) {
    const t = tile(n);
    if (t.f === 'salvage') sc += 6; if (t.f === 'exotic') sc += 30; if (t.f === 'ore') sc += 3; if (t.f === 'rare') sc += 14;
    if (t.f === 'scrap') sc += 2; if (t.f === 'aquifer') sc += 2; if (t.f === 'fuel') sc += 2; if (t.f === 'geo') sc += 1;
    if (t.t === 'ruins') sc += 1;
  }
  return sc;
}
function bestSite(from: Hex, maxDist = 24): Hex | null {
  let best: Hex | null = null, bs = 0;
  for (let r = 1; r < surf.h - 1; r++) for (let c = 1; c < surf.w - 1; c++) {
    const h = { c, r };
    if (!isExplored(s, 'sol:terra', c, r) || hexDist(h, from) > maxDist || canFoundAt(s, 'sol:terra', c, r)) continue;
    if (hostilesNear('sol:terra', h, 2).length) continue;
    const sc = scoreSite(h) - hexDist(h, from) * 0.2;
    if (sc > bs) { bs = sc; best = h; }
  }
  return best;
}

// ------------------------------------------------------------ main loop
const reached: Record<string, number> = {};
let lastObj = 0;
{ const cv = s.units.find(u => u.owner === 'player' && u.type === 'settler'); if (cv && cv.loc.k === 'surf' && !s.settlements.some(x => x.owner === 'player')) foundSettlement(s, cv, cv.loc.body, cv.loc.c, cv.loc.r, 'Cheyenne Deep'); }
const path = opts.path ?? 'hybrid';
function decisions() {
  // the choices a player is asked to make: perks, events, proposals, doctrines, treaties
  if (s.leader?.offer?.length) choosePerk(s, s.leader.offer[0]);
  if (s.pendingEvent) { for (let i = 0; i < 4; i++) if (!eventChoiceError(s, i) && !resolveEvent(s, i)) break; }
  if (s.proposal) answerProposal(s, s.proposal.kind !== 'tribute' && !proposalAcceptError(s));
  for (const t of [1, 2, 3]) enactDoctrine(s, path[0] + t);
  // crises and faction demands: the first choice the capital can afford
  if (s.decision) { const ch = decisionChoices(s); const i = ch.findIndex(c => !c.dis); decide(s, i < 0 ? ch.length - 1 : i); }
  // civics: research, trade and stability as they unlock
  const want: Record<string, string[]> = { government: ['assembly', 'technocracy'], labour: ['markets', 'charters'], society: ['circuses', 'faith', 'frontier'], free: ['xenostudies', 'frontier', 'technocracy'] };
  if (s.turn % 10 === 0) for (const slot of slotsOf(s)) for (const id of want[slot] ?? []) { if ((s.civics ?? {})[slot] === id) break; if (!civicError(s, slot, id)) { setCivic(s, slot, id); break; } }
  // breakaway cities: buy them back
  for (const st of s.settlements.filter(x => x.rebel)) offerAmnesty(s, st.id);
  for (const f of FACTIONS) {
    if (!s.factions[f.id].contacted) continue;
    if (!allianceError(s, f.id)) formAlliance(s, f.id);
    for (const k of ['trade', 'research', 'nap'] as const) if (!treatyError(s, f.id, k)) signTreaty(s, f.id, k);
  }
}
function turn() {
  if (s.victory || s.defeat) return;
  decisions();
  // scouts explore on their own and excavate expedition sites (objective 'Into the Ash')
  for (const u of s.units) if (u.owner === 'player' && UNIT_MAP[u.type].role === 'scout' && !u.auto) u.auto = 'explore';
  const hq = hqOf(s);
  const terraHQ = s.settlements.find(x => x.owner === 'player' && x.body === 'sol:terra' && !x.orbital)!;
  if (!s.research.current) for (const q of s.research.queue) if (researchable(s, q) && !startResearch(s, q)) break;
  // a player whose next pick is unaffordable picks something else: the cheapest project that can start
  if (!s.research.current) for (const t of TECHS.filter(x => researchable(s, x.id)).sort((a, b) => a.cost - b.cost)) if (!startResearch(s, t.id)) break;

  // --- HQ economy
  const C = terraHQ;
  const pref = (f: string) => (h: Hex) => (tile(h).f === f ? 10 : 0);
  // recreation where the people are restless
  for (const st of mine()) { if ((st.stability ?? 60) < 60) build(st, 'commons', 1); if ((st.stability ?? 60) < 50) build(st, 'holoplex', 1); }
  // bootstrap: scrap and alloys first (scavenger yards on the scrap fields, a smelter for the ore)
  build(C, 'scavyard', 2); if ((C.stock.ore ?? 0) > 60 || s.turn > 15) build(C, 'smelter', 1); if ((C.stock.ore ?? 0) > 300) build(C, 'smelter', 2);
  // a production order stuck for lack of materials for 10 turns is dropped so the rest of the queue can move
  for (const st of mine()) { const q = st.queue[0] as any; if (q && !q.paid && !canAfford(st.stock, UNIT_MAP[q.unit].cost)) { q.wait = (q.wait ?? 0) + 1; if (q.wait > 10) st.queue.shift(); } }
  build(C, 'solar', 2); build(C, 'recycler', 1); build(C, 'hab', 1);
  build(C, 'geothermal', 1); build(C, 'hydro', 3, pref('flora')); build(C, 'reclaimer', 3, pref('aquifer'));
  build(C, 'lab', 2); build(C, 'scavyard', 2); build(C, 'mine', 1); build(C, 'hab', 2); build(C, 'warehouse', 1);
  build(C, 'depot', 1); build(C, 'xenolab', 1); build(C, 'fabricator', 1); build(C, 'rare_ext', 1); build(C, 'recycler', 2);
  build(C, 'fission', 1); build(C, 'lab', 3); build(C, 'turret', 1); build(C, 'smelter', 1); build(C, 'hab', 4); build(C, 'xenolab', 2);
  // water: wells on the aquifers in reach, more reclaimers when the tanks run low
  build(C, 'well', 2, pref('aquifer')); if ((C.stock.water ?? 0) < 250) build(C, 'reclaimer', 5);
  for (const st of mine().filter(x => !x.orbital)) build(st, 'well', 1, pref('aquifer'));
  build(C, 'fabricator', 2); build(C, 'launch', 1); build(C, 'refinery', 1); build(C, 'derrick', 1); build(C, 'fission', 2); build(C, 'solar', 4);
  train(C, 'marines', s.turn > 30 ? 5 : 3); train(C, 'guntruck', s.turn > 40 ? 4 : 2); train(C, 'recon', 2); train(C, 'engineer', s.turn > 40 ? 3 : 2);
  if (mine().filter(x => !x.orbital && x.body === 'sol:terra').length < (s.turn > 80 ? 5 : 4) && s.turn > 10) train(C, 'settler', 1);
  if (s.turn > 60) train(C, 'tank', 3);

  // --- other Terra settlements: build on their deposits
  for (const st of mine().filter(x => !x.orbital && x.id !== C.id)) {
    build(st, 'salvageyard', 2); build(st, 'mine', 1); build(st, 'rare_ext', 1); build(st, 'derrick', 1); build(st, 'scavyard', 1);
    build(st, 'solar', 2); build(st, 'hab', 1); build(st, 'reclaimer', 1, pref('aquifer')); build(st, 'hydro', 1); build(st, 'turret', 1);
    if (st.body !== 'sol:terra') { build(st, 'solar', 3); build(st, 'smelter', 1); }
  }
  // --- units
  for (const u of units()) {
    if (u.route != null || u.type === 'engineer') continue;
    const d = UNIT_MAP[u.type];
    if (u.loc.k === 'surf' && (d.role === 'scout')) scout(u);
    else if (u.loc.k === 'surf' && d.role === 'combat') {
      // guard home, push out to clear camps/drones near settlements
      const anchor = mine().filter(x => !x.orbital && x.body === (u.loc as any).body).sort((a, b) => hexDist(a, u.loc as Hex) - hexDist(b, u.loc as Hex))[0] ?? C;
      const ex = exoticSite();
      if (ex && s.turn > 70 && ['marines', 'tank', 'exo'].includes(u.type) && !mine().some(x => hexDist(x, ex) <= 1)) {
        const foes = hostilesNear('sol:terra', ex, 3);
        if (foes.length) { fight(u, ex, 4); if (!u.acted && u.mp > 0 && hexDist(u.loc as Hex, ex) > 3) moveUnitTo(s, u, ex); }
        else if (hexDist(u.loc as Hex, ex) > 2) moveUnitTo(s, u, ex);
        continue;
      }
      fight(u, anchor, s.turn > 25 ? 9 : 5);
      if (!u.acted && u.mp > 0 && u.type !== 'guntruck' && s.turn > 15) scout(u);
    } else if (u.type === 'settler' && u.loc.k === 'surf') {
      const site = (u as any).target ?? ((u as any).target = bestSite(u.loc));
      if (!site) { scout(u); continue; }
      if (u.loc.c === site.c && u.loc.r === site.r) { foundSettlement(s, u, 'sol:terra', site.c, site.r, `Outpost ${mine().length}`); }
      else if (moveUnitTo(s, u, site)) (u as any).target = null;
    }
  }
  runEngineers();
  // --- routes from HQ to outposts (bring back salvage/ore/rare/exotics, send supplies)
  for (const st of mine().filter(x => !x.orbital && x.body === 'sol:terra' && x.id !== C.id)) {
    const existing = s.routes.find(r => r.to === st.id);
    if (existing) continue; // lost convoys are rebuilt by the origin automatically
    if (!canAfford(C.stock, convoyCost('hauler', 2))) continue;
    createRoute(s, C.id, st.id, { transport: 'hauler', n: 2,
      out: [{ res: 'food', target: 60, reserve: 80 }, { res: 'water', target: 60, reserve: 80 }, { res: 'scrap', target: 80, reserve: 60 }, { res: 'alloys', target: 80, reserve: 60 }, { res: 'colonists', target: 10, reserve: 14 }],
      back: [{ res: 'salvage', target: 400, reserve: 0 }, { res: 'exotics', target: 200, reserve: 0 }, { res: 'ore', target: 300, reserve: 0 }, { res: 'rare', target: 200, reserve: 0 }, { res: 'fuel', target: 200, reserve: 0 }, { res: 'alloys', target: 400, reserve: 40 }] });
  }
  // --- space programme
  if (s.research.done.includes('p_thrusters')) {
    train(C, 'probe', 2); train(C, 'corvette', 4);
    for (const cv of units('corvette')) if (cv.loc.k === 'orbit') { const foe = s.units.find(o => o.loc.k === 'orbit' && (o.loc as any).body === (cv.loc as any).body && isHostile(s, 'player', o.owner)); if (foe) { cv.acted = false; spaceAttack(s, cv, foe); } }
    for (const p of units('probe')) if (p.loc.k === 'orbit' && s.surveyed.includes(p.loc.body)) {
      const next = ['sol:luna', 'sol:mars', 'sol:venus', 'sol:mercury', 'sol:ceres', 'sol:europa', 'sol:ganymede', 'sol:titan'].find(b => !s.surveyed.includes(b) && !units('probe').some(o => (o.loc as any).to === b || (o.loc as any).body === b));
      if (next) orderTransit(s, p, next);
    } else if (p.loc.k === 'orbit' && p.loc.body === 'sol:terra' && !s.surveyed.includes('sol:terra')) { /* surveys Terra */ }
    if (!canFoundStation(s, C)) foundStation(s, C, 'Haven Station');
  }
  const haven = mine().find(x => x.orbital);
  if (haven) {
    build(haven, 'turret', 2); build(haven, 'ring', 1); build(haven, 'orbitalyard', 1); build(haven, 'foldyard', 1); build(haven, 'lab', 2); build(haven, 'hydro', 2); build(haven, 'reclaimer', 1);
    if (!s.routes.some(r => r.to === haven.id) && canAfford(C.stock, convoyCost('lifter', 1))) {
      createRoute(s, C.id, haven.id, { transport: 'lifter', n: 1, escorts: [], out: [{ res: 'food', target: 120, reserve: 100 }, { res: 'water', target: 150, reserve: 100 }, { res: 'colonists', target: 20, reserve: 12 }, { res: 'alloys', target: 400, reserve: 100 }, { res: 'components', target: 200, reserve: 40 }, { res: 'exotics', target: 60, reserve: 0 }], back: [] });
    }
    if (s.research.done.includes('c_hab')) train(C, 'lander', mine().some(x => x.body === 'sol:luna') ? 0 : 1);
    for (const l of units('lander')) if (l.loc.k === 'orbit') {
      if (l.loc.body !== 'sol:luna') orderTransit(s, l, 'sol:luna');
      else if (s.surveyed.includes('sol:luna')) {
        const ls = getSurface(U, 'sol:luna');
        const spot = ls.tiles.map((x, i) => ({ c: i % ls.w, r: Math.floor(i / ls.w), sc: x.f ? 3 : 0 })).filter(h => !canFoundAt(s, 'sol:luna', h.c, h.r)).sort((a, b) => b.sc - a.sc)[0];
        if (spot) foundSettlement(s, l, 'sol:luna', spot.c, spot.r, 'Tycho Base');
      }
    }
    if (s.research.done.includes('p_ftl')) {
      train(haven, 'foldscout', 2);
      for (const sc of units('foldscout')) if (sc.loc.k === 'orbit') {
        // in a system with an uncontacted civilization: fly to its world to meet them, then move on
        const here = U.bodies[sc.loc.body].system;
        const home = Object.values(U.bodies).find(b => b.system === here && b.homeworldOf && !s.factions[b.homeworldOf].contacted);
        if (home) { if (sc.loc.body !== home.id) orderTransit(s, sc, home.id); continue; }
        const target = s.knownSystems.find(x => !s.exploredSystems.includes(x) && !units('foldscout').some(o => o.loc.k === 'ftl' && o.loc.dest === x) && lanePath(U, here, x))
          ?? s.knownSystems.find(x => Object.values(U.bodies).some(b => b.system === x && b.homeworldOf && !s.factions[b.homeworldOf].contacted) && x !== here && lanePath(U, here, x));
        if (target) orderJump(s, sc, target);
      }
    }
  }
  // diplomacy: sign accords wherever relations allow; spend envoys only where an accord is still missing,
  // star-faring powers first (the Concord victory), keeping a reserve of credits
  for (const f of FACTIONS) if (s.factions[f.id].contacted && s.factions[f.id].relation >= 60) signAccord(s, f.id);
  const courting = FACTIONS.filter(f => { const fs = s.factions[f.id]; return fs.contacted && f.id !== 'vharr' && fs.status === 'contact'; })
    .sort((a, b) => Number(b.starfaring) - Number(a.starfaring) || s.factions[b.id].relation - s.factions[a.id].relation);
  for (const f of courting.slice(0, 2)) if (s.credits > 250) sendEnvoy(s, f.id);
}
function afterTurn() { while (s.objective > lastObj) { reached[OBJECTIVES[lastObj].title] = s.turn; lastObj++; } }
return { turn, afterTurn, reached, mine, units, exoticSite };
}
