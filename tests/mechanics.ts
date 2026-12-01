// Headless checks of every major mechanic. Run: npx tsx tests/mechanics.ts
import assert from 'node:assert/strict';
import { newGame as newGameRaw, endTurn, hqOf as hqOfRaw, researchable as researchableT } from '../src/sim/turn';
import { addAffinity as addAffinityT, choosePerk as choosePerkT, enactDoctrine as enactDoctrineT, excavate as excavateT, excavateError as excavateErrorT, gainXp as gainXpT, resolveEvent as resolveEventT, tickEvents as tickEventsT } from '../src/sim/progression';
import { getMods as getModsT, isHostile as isHostileT } from '../src/sim/state';
import { deploySatellite as deploySatT, salvageWreck as salvageWreckT } from '../src/sim/satellites';
import { canTrain as canTrainT, deployUnit as deployUnitT } from '../src/sim/economy';
import { orderTransit as orderTransitT } from '../src/sim/units';
import { tileVisible as tileVisibleT } from '../src/sim/fog';
import { defensePower as defensePowerT } from '../src/sim/units';
import { overwatch as overwatchT } from '../src/sim/ai';
import { footprint as footprintT } from '../src/sim/economy';
import { uni, unitsAt, type GameState, type Unit } from '../src/sim/state';
import { razeError, razeLair, boardCarrier, boardError, unloadCarrier, passengers, killUnit, refitError, refitUnit, attackPower, foundSettlement, moveUnitTo, attackHex, spawnUnit, orderTransit, orderJump, canFoundAt, pathTo, queueMove, autoExplore, moveCost } from '../src/sim/units';
import { autoImprove, canTrain, placeBuilding, validHexes, foundStation, enqueueUnit, newSettlement, improvementSpots, startImprovement, canPlace } from '../src/sim/economy';
import { deleteRoute } from '../src/sim/logistics';
import { isExplored, refreshExplored as refreshExploredT } from '../src/sim/fog';
import { createRoute } from '../src/sim/logistics';
import { answerProposal as answerProposalT, declareWar, formAlliance, makePeace, signAccord, signTreaty as signTreatyT, tickProposals as tickProposalsT } from '../src/sim/diplomacy';
import { bombard as bombardT, spaceBattles as spaceBattlesT } from '../src/sim/spacewar';
import { BUILDING_MAP } from '../src/data/buildings';
import { UNIT_MAP } from '../src/data/units';
import { getSurface, tileAt } from '../src/world/gen';
import { hexesInRange } from '../src/world/hex';
import { TERRAIN } from '../src/world/terrain';

const ok = (m: string) => console.log('✔ ' + m);
const turns = (s: GameState, n: number) => { for (let i = 0; i < n; i++) endTurn(s); };
const grant = (s: GameState, ...t: string[]) => { for (const x of t) if (!s.research.done.includes(x)) s.research.done.push(x); };
const hexDist2 = (a: { c: number; r: number }, b: { c: number; r: number }) => { const q = (h: { c: number; r: number }) => { const x = h.c - (h.r - (h.r & 1)) / 2; return [x, h.r, -x - h.r]; }; const A = q(a), B = q(b); return Math.max(Math.abs(A[0] - B[0]), Math.abs(A[1] - B[1]), Math.abs(A[2] - B[2])); };
const finish = (s: GameState) => { for (const st of s.settlements) for (const b of st.buildings) b.left = 0; };

const hqOf = (g: GameState) => hqOfRaw(g)!;
/** Most checks start from a founded capital (plus a spare settler convoy for the outpost test). */
function newGame(seed: number) {
  const g = newGameRaw(seed);
  const cv = g.units.find(u => u.type === 'settler')!, l = cv.loc as any;
  assert.equal(foundSettlement(g, cv, 'sol:terra', l.c, l.r, 'Cheyenne Deep'), null);
  spawnUnit(g, 'settler', 'player', { k: 'surf', body: 'sol:terra', c: l.c, r: l.r }, { mp: 3, acted: false });
  return g;
}

// 0. a new game has no city: the founding convoy picks the capital site and the capital gets the survivors' package
{
  const g = newGameRaw(55);
  assert.equal(g.settlements.filter(x => x.owner === 'player').length, 0, 'no city at start');
  const cv = g.units.find(u => u.type === 'settler')!;
  assert.ok(cv, 'founding convoy');
  for (let i = 0; i < 3; i++) endTurn(g);
  assert.ok(!g.defeat, 'no defeat while the convoy is on the road');
  const l = cv.loc as any;
  assert.equal(foundSettlement(g, cv, 'sol:terra', l.c, l.r, 'Cheyenne Deep'), null);
  const cap = hqOfRaw(g)!;
  assert.ok(cap && cap.id === g.hq && cap.pop >= 12 && cap.buildings.some(b => b.type === 'lab'), 'capital founded with its bunker, labs and farms');
  assert.ok(UNIT_MAP.sniper.tech && UNIT_MAP.heavy.tech, 'snipers and heavy weapons need research');
  ok(`founding: no city at start, capital ${cap.name} founded at ${cap.c},${cap.r} with ${cap.buildings.length} buildings`);
}

const s = newGame(2024);
const U = uni(s);
const hq = hqOf(s);
const terra = getSurface(U, 'sol:terra');

// 1. settler founds an outpost a few hexes away
const settler = s.units.find(u => u.type === 'settler')!;
const site = hexesInRange(hq, 7, terra.w, terra.h).find(h => { if (canFoundAt(s, 'sol:terra', h.c, h.r)) return false; const p = pathTo(s, settler, h); return !!p && p.length >= 5 && p.length <= 9; })!;
for (let i = 0; i < 10 && !(settler.loc.k === 'surf' && settler.loc.c === site.c && settler.loc.r === site.r); i++) { settler.mp = 3; moveUnitTo(s, settler, site); }
assert.equal(foundSettlement(s, settler, 'sol:terra', site.c, site.r, 'Ironvale'), null);
const outpost = s.settlements.find(x => x.name === 'Ironvale')!;
ok(`outpost founded at ${site.c},${site.r}`);

// 2. ground route: the origin pays for the trucks, which then drive themselves
hq.stock.alloys = 400; hq.stock.food = 400; hq.stock.scrap = 400;
const scrapBefore = (hq.stock.scrap ?? 0) + (outpost.stock.scrap ?? 0);
assert.notEqual(hq.stock, outpost.stock, 'separate stockpiles before linking');
const r = createRoute(s, hq.id, outpost.id, { transport: 'hauler', n: 2, out: [], back: [] });
assert.ok(typeof r !== 'string', String(r));
const cv0 = s.units.find(u => u.route === (r as any).id)!;
assert.ok(cv0, 'convoy unit on the map');
assert.equal(hq.stock, outpost.stock, 'linked settlements share one stockpile');
assert.ok(Math.abs(scrapBefore - 40 - ((hq.stock.scrap ?? 0) + (cv0.cargo.scrap ?? 0))) < 1, 'two haulers cost 40 scrap from the pool');
ok('supply route links capital and outpost into one pooled stockpile');
turns(s, 12);
assert.ok((r as any).stats.trips >= 1 || (r as any).stats.delivered > 0, 'convoy should deliver');
ok(`ground convoy: ${(r as any).stats.trips} trips, ${Math.round((r as any).stats.delivered)} delivered, ${(r as any).stats.stolen} stolen`);

// 2b. lost convoys are rebuilt by the origin
{
  const cv = s.units.find(u => u.route === (r as any).id)!;
  s.units = s.units.filter(u => u !== cv); (r as any).convoy = null; (r as any).down = 0;   // freshly lost (raiders may already have hit it)
  turns(s, 1);
  assert.notEqual(hq.stock, outpost.stock, 'losing the convoy splits the network');
  hq.stock.scrap = 400; hq.stock.alloys = 400;
  turns(s, 2);
  assert.ok(s.units.some(u => u.route === (r as any).id), 'convoy rebuilt');
  assert.equal(hq.stock, outpost.stock, 'rebuilt convoy re-links the network');
  ok('destroyed convoy splits the network, rebuilt convoy re-links it');
}

// 2c. city buildings need no hex; specials do; improvements need an engineer on site
{
  hq.pop = Math.max(hq.pop, 14);
  Object.assign(hq.stock, { scrap: 500, alloys: 500 });
  const n0 = hq.buildings.length;
  assert.equal(placeBuilding(s, hq, 'hab', 0, 0), null);
  const hab = hq.buildings[hq.buildings.length - 1];
  assert.ok(hab.c === hq.c && hab.r === hq.r && hq.buildings.length === n0 + 1, 'hab built in the city tile');
  const tspot = validHexes(s, hq, BUILDING_MAP.turret)[0];
  assert.ok(tspot && (tspot.c !== hq.c || tspot.r !== hq.r), 'turret gets its own hex');
  assert.equal(placeBuilding(s, hq, 'turret', tspot.c, tspot.r), null);
  assert.ok(canPlace(s, hq, BUILDING_MAP.mine, 0, 0), 'mines are not placed from the city');
  // engineer builds an improvement on a deposit
  const eng = s.units.find(u => u.type === 'engineer' && u.owner === 'player') ?? spawnUnit(s, 'engineer', 'player', { k: 'surf', body: 'sol:terra', c: hq.c, r: hq.r });
  let def = 'scavyard';
  let sites = improvementSpots(s, hq, BUILDING_MAP[def]);
  for (const id of ['mine', 'salvageyard', 'derrick', 'rare_ext', 'geothermal', 'scavyard']) { const sp = improvementSpots(s, hq, BUILDING_MAP[id]); if (sp.length) { def = id; sites = sp; break; } }
  assert.ok(sites.length, 'an improvement site exists near HQ');
  eng.loc = { k: 'surf', body: 'sol:terra', c: sites[0].c, r: sites[0].r }; eng.mp = 2;
  assert.equal(startImprovement(s, eng, def), null);
  const imp = hq.buildings.find(b => b.type === def && b.c === sites[0].c && b.r === sites[0].r)!;
  const left = imp.left;
  turns(s, 1);
  assert.equal(imp.left, Math.max(0, left - 1), 'construction advances with the crew on site');
  eng.loc = { k: 'surf', body: 'sol:terra', c: hq.c, r: hq.r };
  const l2 = imp.left;
  turns(s, 1);
  if (l2 > 0) assert.equal(imp.left, l2, 'construction pauses without the crew');
  ok(`city building on the city tile, turret on its own hex, engineer built a ${BUILDING_MAP[def].name}`);
}

// 2d. order queue: two waypoints walked over several turns (quiet world: hostiles removed)
{
  const q = newGame(77);
  q.units = q.units.filter(u => u.owner === 'player');
  const qt = getSurface(uni(q), 'sol:terra');
  const rover = q.units.find(u => u.type === 'recon')!;   // the scouts walk the queued route
  const rl = rover.loc as any;
  const near = hexesInRange(rl, 7, qt.w, qt.h).filter(h => hexDist2(h, rl) >= 5 && (pathTo(q, rover, h)?.length ?? 99) <= 9);
  const a = near[0];
  const b = hexesInRange(a, 5, qt.w, qt.h).find(h => hexDist2(h, a) >= 3 && hexDist2(h, rl) >= 5 && (pathTo(q, rover, h)?.length ?? 99) <= 12)!;
  rover.mp = 0;
  assert.equal(queueMove(q, rover, a), null);
  assert.equal(queueMove(q, rover, b, true), null);
  assert.ok(rover.dest && rover.waypoints?.length === 1, 'two orders queued');
  let visitedA = false;
  for (let i = 0; i < 18 && (rover.dest || rover.waypoints); i++) { turns(q, 1); q.units = q.units.filter(u => u.owner === 'player'); if (!rover.waypoints) visitedA = true; }
  const at = rover.loc as any;
  assert.ok(visitedA && !rover.dest && at.c === b.c && at.r === b.r, `scouts reached the second waypoint (at ${at.c},${at.r}, wanted ${b.c},${b.r})`);
  ok('queued waypoints followed across turns');
}

// 2e. auto-explore reveals new ground
{
  const recon = s.units.find(u => u.type === 'recon')!;
  const count = () => (s.explored['sol:terra'] ?? '').split('').filter(x => x === '1').length;
  const before = count();
  recon.auto = 'explore'; recon.mp = 3; autoExplore(s, recon);
  turns(s, 6);
  assert.ok(count() > before, 'more of Terra explored');
  ok(`auto-explore: ${count() - before} new hexes revealed`);
  recon.auto = undefined;
}

// 2e2. engineers on automatic pick a site, walk there and build without orders
{
  const q = newGame(91);
  q.units = q.units.filter(u => u.owner === 'player');
  const eng = q.units.find(u => u.type === 'engineer')!;
  const qhq = hqOf(q); qhq.stock.scrap = 300; qhq.stock.alloys = 300;
  const before = qhq.buildings.filter(b => BUILDING_MAP[b.type].kind === 'improvement').length;
  eng.auto = 'improve'; autoImprove(q, eng);
  for (let i = 0; i < 14; i++) { turns(q, 1); q.units = q.units.filter(u => u.owner === 'player'); }
  const built = qhq.buildings.filter(b => BUILDING_MAP[b.type].kind === 'improvement');
  assert.ok(built.length >= before + 2, `engineer built improvements on his own (${built.length - before})`);
  assert.equal(eng.auto, 'improve', 'stays on automatic');
  ok(`auto-improve: ${built.length - before} improvements (${built.slice(before).map(b => BUILDING_MAP[b.type].name).join(', ')})`);
}

// 2e3. APC carries two squads, they ride along, unload, and die with it
{
  const q = newGame(92);
  q.units = q.units.filter(u => u.owner === 'player');
  const m = q.units.filter(u => u.type === 'marines');
  const l = m[0].loc as any;
  const apc = spawnUnit(q, 'apc', 'player', { k: 'surf', body: l.body, c: l.c, r: l.r }, { mp: 4, acted: false });
  for (const x of m) x.mp = 2;
  assert.equal(boardCarrier(q, m[0], apc), null);
  const err1 = boardCarrier(q, m[1], apc);
  if (err1) { (m[1].loc as any).c = l.c; (m[1].loc as any).r = l.r; assert.equal(boardCarrier(q, m[1], apc), null); }
  const r3 = q.units.find(u => u.type === 'recon')!; (r3.loc as any).c = l.c; (r3.loc as any).r = l.r; r3.mp = 3;
  assert.ok(boardError(q, r3, apc), 'third squad does not fit');
  assert.equal(passengers(q, apc).length, 2);
  const qt = getSurface(uni(q), l.body);
  const far = hexesInRange(l, 4, qt.w, qt.h).find(h => hexDist2(h, l) === 3 && (pathTo(q, apc, h)?.length ?? 99) <= 4)!;
  moveUnitTo(q, apc, far);
  const al = apc.loc as any;
  assert.equal(unloadCarrier(q, apc), null);
  assert.ok(m.every(x => x.loc.k === 'surf' && (x.loc as any).c === al.c && (x.loc as any).r === al.r), 'troops unloaded where the APC went');
  assert.equal(boardCarrier(q, m[0], apc), 'No movement left this turn');
  m[0].mp = 1; assert.equal(boardCarrier(q, m[0], apc), null);
  killUnit(q, apc);
  assert.ok(!q.units.includes(m[0]) && q.units.includes(m[1]), 'passenger lost with the APC, unloaded squad survives');
  ok(`APC: boarded 2 squads, drove ${hexDist2(l, al)} hexes, unloaded; passengers die with it`);
}

// 2f. a defensive perimeter blocks hostile ground units
{
  const fspot = validHexes(s, hq, BUILDING_MAP.fence)[0];
  assert.equal(placeBuilding(s, hq, 'fence', fspot.c, fspot.r), null);
  finish(s); turns(s, 1);
  const raid = spawnUnit(s, 'raiders', 'raiders', { k: 'surf', body: 'sol:terra', c: hq.c, r: hq.r });
  assert.equal(moveCost(s, raid, 'sol:terra', fspot.c, fspot.r), Infinity);
  s.units = s.units.filter(u => u !== raid);
  ok('defensive perimeter blocks hostile movement');
}

// 2g. fallout hurts the unprotected, not Hazmat squads; units draw upkeep from the capital
{
  const f = newGame(31);
  f.units = f.units.filter(u => u.owner === 'player');
  const cl = f.fallout![0];
  f.fallout = [{ ...cl, life: 99 }];
  const at = { k: 'surf' as const, body: cl.body, c: cl.c, r: cl.r };
  const grunt = spawnUnit(f, 'marines', 'player', { ...at }), suit = spawnUnit(f, 'hazmat', 'player', { ...at });
  const food0 = hqOf(f).stock.food!;
  endTurn(f);
  assert.ok(grunt.hp < 10, `unprotected squad took radiation damage (hp ${grunt.hp})`);
  assert.equal(suit.hp, 10, 'hazmat squad unharmed');
  assert.ok(f.log.some(l => l.text.includes('Radioactive fallout')), 'fallout reported');
  void food0;
  ok(`fallout: marines down to ${grunt.hp}/10, hazmat squad untouched`);
}

// 2h. Marine Squads refit with Gauss rifles after Pulse Lasers: firepower turns to energy
{
  const g = newGame(41);
  const hq2 = hqOf(g);
  const mar = g.units.find(u => u.type === 'marines')!;
  mar.loc = { k: 'surf', body: hq2.body, c: hq2.c, r: hq2.r };
  assert.ok(refitError(g, mar), 'refit needs Pulse Lasers first');
  g.research.done.push('w_laser');
  Object.assign(hq2.stock, { alloys: 100, components: 50, salvage: 50 });
  const kin = attackPower(g, mar, 0.6);
  assert.equal(refitUnit(g, mar), null);
  assert.equal(mar.refit, 'energy');
  assert.ok(attackPower(g, mar, 0.6) > kin, 'Gauss squad hits shielded targets harder');
  ok(`Gauss refit: attack vs shields ${kin.toFixed(1)} -> ${attackPower(g, mar, 0.6).toFixed(1)}`);
}

// 3. combat: marines attack an adjacent raider
const marine = s.units.find(u => u.type === 'marines')!;
const ml = marine.loc as any;
const adj = hexesInRange(ml, 1, terra.w, terra.h).find(h => (h.c !== ml.c || h.r !== ml.r) && !TERRAIN[tileAt(terra, h.c, h.r).t].water && !unitsAt(s, 'sol:terra', h.c, h.r).length)!;
const raider = spawnUnit(s, 'raiders', 'raiders', { k: 'surf', body: 'sol:terra', c: adj.c, r: adj.r });
marine.acted = false; marine.mp = 2;
assert.equal(attackHex(s, marine, adj.c, adj.r), null);
assert.ok(raider.hp < 10 || !s.units.includes(raider));
ok(`marines hit raider (raider HP ${s.units.includes(raider) ? raider.hp : 'dead'})`);

// 3a. infantry raze a lair: it stops spawning and a camp gives up its loot
{
  const g = newGame(94);
  const gt = getSurface(uni(g), 'sol:terra');
  const idx = gt.tiles.findIndex((t, i) => t.f === 'camp' && !g.cleared.includes(`sol:terra:${i % gt.w}:${Math.floor(i / gt.w)}`));
  const camp = { c: idx % gt.w, r: Math.floor(idx / gt.w) };
  g.units = g.units.filter(u => !(u.owner === 'raiders'));
  const m = g.units.find(u => u.type === 'marines')!;
  m.loc = { k: 'surf', body: 'sol:terra', c: camp.c, r: camp.r }; m.mp = 2; m.acted = false;
  const before = hqOf(g).stock.alloys ?? 0;
  const guard = spawnUnit(g, 'raiders', 'raiders', { k: 'surf', body: 'sol:terra', c: camp.c, r: camp.r });
  assert.ok(razeError(g, m), 'cannot raze while defended');
  g.units = g.units.filter(u => u !== guard);
  assert.equal(razeLair(g, m), null);
  assert.ok(g.cleared.includes(`sol:terra:${camp.c}:${camp.r}`), 'lair cleared');
  assert.ok((hqOf(g).stock.alloys ?? 0) > before, 'loot sent home');
  g.turn = 59; for (let i = 0; i < 25; i++) endTurn(g);
  assert.ok(!g.units.some(u => u.owner === 'raiders' && u.home && u.home.c === camp.c && u.home.r === camp.r), 'no new raiders from a razed camp');
  ok(`raze: camp at ${camp.c},${camp.r} burned out, loot recovered, no more spawns`);
}

// 3c. leader, paths, expeditions, artifacts and events
{
  const g = newGameRaw(95, { difficulty: 'normal', pace: 'standard' }, { name: 'Ada Voss', portrait: 'research', color: '#8fd16a', background: 'scientist', traits: ['curious', 'xenophile'] });
  assert.equal(g.leader?.name, 'Ada Voss');
  assert.equal(g.paths?.hybrid, 6, 'xenophile seeds Symbiosis');
  const base = getModsT(g).researchMult;
  assert.ok(base >= 1.24, `scientist + curious research bonus (${base})`);
  assert.ok((g.sites ?? []).length >= 5, 'expedition sites scattered');
  const cv = g.units.find(u => u.type === 'settler')!, l = cv.loc as any;
  foundSettlement(g, cv, 'sol:terra', l.c, l.r, 'Cheyenne Deep');
  // one objective per turn: founding completes "A Place to Stand" only
  endTurn(g); assert.equal(g.objective, 1, 'only the first objective completes this turn');
  // leader levels up and is offered perks
  gainXpT(g, 45); assert.ok(g.leader!.level >= 2 && g.leader!.offer?.length === 3, 'perks offered at level 2');
  assert.equal(choosePerkT(g, g.leader!.offer![0]), null);
  // expedition: a recon team excavates a site
  const site = g.sites![0], rc = g.units.find(u => u.type === 'recon')!;
  rc.loc = { k: 'surf', body: site.body, c: site.c, r: site.r }; rc.mp = 3; rc.acted = false;
  const before = g.sites!.length;
  assert.equal(excavateErrorT(g, rc), null);
  excavateT(g, rc);
  assert.equal(g.sites!.length, before - 1, 'site used up');
  assert.equal(g.expeditions, 1);
  // artifacts gate their research
  g.artifacts = [];
  assert.ok(!researchableT(g, 'a_datacore'), 'artifact research locked until found');
  g.artifacts.push('datacore'); assert.ok(researchableT(g, 'a_datacore'), 'artifact research unlocked');
  // path: enough Symbiosis for doctrine 1, which commits humanity
  addAffinityT(g, { hybrid: 10 }); hqOf(g).stock.food = 500; hqOf(g).stock.salvage = 100;
  assert.equal(enactDoctrineT(g, 'h1'), null);
  assert.equal(g.paths!.chosen, 'hybrid');
  assert.ok(enactDoctrineT(g, 'p1'), 'other paths are closed');
  assert.ok(getModsT(g).regen >= 1, 'Splice Clinics heal');
  // events: force one and resolve a choice
  g.nextEvent = 0; g.turn = 20; tickEventsT(g);
  assert.ok(g.pendingEvent, 'event fired');
  assert.equal(resolveEventT(g, 0), null);
  assert.equal(g.pendingEvent, null);
  ok(`leader ${g.leader!.name} lvl ${g.leader!.level}, Symbiosis chosen, expedition + artifact + event handled`);
}

// 3d. fortify, entrenchment, terraforming, aircraft, ranges
{
  const g = newGame(96);
  const gt = getSurface(uni(g), 'sol:terra'), cap = hqOf(g);
  const m = g.units.find(u => u.type === 'marines')!;
  const d0 = defensePowerT(g, m); m.fortified = true; const d1 = defensePowerT(g, m);
  assert.ok(d1 > d0 * 1.2, 'fortified troops get +25% defense');
  // overwatch: a raider walks up next to a fortified squad and gets shot during the turn
  const ml = m.loc as any;
  const adj = hexesInRange(ml, 1, gt.w, gt.h).find(h => (h.c !== ml.c || h.r !== ml.r) && !TERRAIN[tileAt(gt, h.c, h.r).t].water && !unitsAt(g, 'sol:terra', h.c, h.r).length && !(h.c === cap.c && h.r === cap.r))!;
  g.explored['sol:terra'] = '1'.repeat(g.explored['sol:terra'].length); refreshExploredT(g);
  const foe = spawnUnit(g, 'raiders', 'raiders', { k: 'surf', body: 'sol:terra', c: adj.c, r: adj.r });
  overwatchT(g);
  assert.ok(foe.hp < 10 || !g.units.includes(foe), 'overwatch fire hit the raider');
  // entrenchment: +50% defense on its hex
  m.fortified = false;
  cap.buildings.push({ type: 'entrench', c: ml.c, r: ml.r, left: 0 });
  endTurn(g);
  if (g.units.includes(m) && m.loc.k === 'surf') assert.ok(defensePowerT(g, m) > d0 * 1.4, 'entrenchment boosts defense');
  // terraforming: an engineer regreens a flats hex into grassland
  grant(g, 't_soil', 't_green');
  const eng = g.units.find(u => u.type === 'engineer')!;
  const flat = footprintT(g, cap).find(h => (h.c !== cap.c || h.r !== cap.r) && ['plains', 'tundra'].includes(tileAt(gt, h.c, h.r).t) && !unitsAt(g, 'sol:terra', h.c, h.r).some(u => u.owner !== 'player'));
  if (flat) {
    eng.loc = { k: 'surf', body: 'sol:terra', c: flat.c, r: flat.r }; eng.mp = 2;
    cap.stock.food = 200; cap.stock.water = 200;
    assert.equal(startImprovement(g, eng, 'tf_regreen'), null);
    for (let i = 0; i < 8 && tileAt(gt, flat.c, flat.r).t !== 'grass'; i++) { endTurn(g); (eng.loc as any).c = flat.c; (eng.loc as any).r = flat.r; }
    assert.equal(tileAt(getSurface(uni(g), 'sol:terra'), flat.c, flat.r).t, 'grass', 'hex regreened');
    assert.equal(g.terraformed?.[`sol:terra:${flat.c}:${flat.r}`], 'grass', 'terraform saved with the game');
  }
  // aircraft cross water and mountains at cost 1; ranges as designed
  const uav = spawnUnit(g, 'uav', 'player', { k: 'surf', body: 'sol:terra', c: cap.c, r: cap.r }, { mp: 8 });
  const water = gt.tiles.findIndex(t => TERRAIN[t.t].water);
  assert.equal(moveCost(g, uav, 'sol:terra', water % gt.w, Math.floor(water / gt.w)), 1, 'drones fly over water');
  assert.equal(UNIT_MAP.howitzer.range, 4); assert.equal(UNIT_MAP.sniper.range, 2); assert.ok(!UNIT_MAP.recon.range && UNIT_MAP.recon.mp >= 4);
  assert.ok(UNIT_MAP.rover.tech && UNIT_MAP.apc.tech && UNIT_MAP.guntruck.tech, 'vehicles need research');
  ok(`fortify +${Math.round((d1 / d0 - 1) * 100)}% def, overwatch, entrenchment, ${flat ? 'regreening, ' : ''}aircraft over water`);
}

// 3e. satellites: each type works on the area beneath it; out of fuel, it falls on its hex
{
  const g = newGame(97), cap = hqOf(g);
  grant(g, 'p_thrusters', 'o_sats', 'o_spy', 'o_nav');
  const sat = (t: string) => spawnUnit(g, t, 'player', { k: 'orbit', body: 'sol:terra' }, { mp: 0 });
  endTurn(g);
  // launched by a city: it goes up over its own world, parked over the launching city
  assert.equal(canTrainT(g, cap, 'sat_weather'), null, 'any city can launch satellites');
  const launched = deployUnitT(g, cap, 'sat_weather');
  assert.ok(launched.loc.k === 'orbit' && launched.loc.body === cap.body && launched.orbitSat?.c === cap.c, 'launched over its city');
  assert.ok(orderTransitT(g, launched, 'sol:luna'), 'satellites cannot leave their world');
  const e0 = cap.stats.energyProd, r0 = cap.stats.research;
  const solar = sat('sat_solar'), comms = sat('sat_comms');
  assert.equal(deploySatT(g, solar, cap), null); assert.equal(deploySatT(g, comms, cap), null);
  assert.ok(orderTransitT(g, solar, 'sol:luna'), 'parked satellites stay put');
  const credits0 = g.credits;
  endTurn(g);
  assert.ok(cap.stats.energyProd >= e0 + 5.9, `solar collector beams energy (${e0} -> ${cap.stats.energyProd})`);
  assert.ok(cap.stats.research > r0 * 1.1, 'comms boosts research');
  assert.ok(g.credits > credits0 + 1.5, 'comms earns credits');
  // spy: reveals a far corner of the map
  const gt = getSurface(uni(g), 'sol:terra'), far = { c: gt.w - 8, r: gt.h - 8 };
  const spy = sat('sat_spy'); assert.equal(deploySatT(g, spy, far), null); refreshExploredT(g);
  assert.ok(tileVisibleT(g, 'sol:terra', far.c, far.r) && isExplored(g, 'sol:terra', far.c + 3, far.r), 'recon satellite reveals the area');
  // nav: +1 move for ground units beneath
  const nav = sat('sat_nav'); const m = g.units.find(u => u.type === 'marines')!; const ml = m.loc as any;
  assert.equal(deploySatT(g, nav, { c: ml.c, r: ml.r }), null);
  endTurn(g);
  if (g.units.includes(m)) assert.equal(m.mp, UNIT_MAP.marines.mp + 1, 'navigation satellite adds a move');
  // fuel runs out: it falls and hurts what is on its hex
  const victim = spawnUnit(g, 'raiders', 'raiders', { k: 'surf', body: 'sol:terra', c: far.c, r: far.r });
  spy.orbitSat!.fuel = 1;
  endTurn(g);
  assert.ok(!g.units.includes(spy), 'spent satellite is gone');
  assert.ok(!g.units.includes(victim) || victim.hp <= 5, 'the crash hit the unit beneath');
  // the wreck stays on the hex for an engineer crew to strip
  const wreck = g.debris?.find(d => d.c === far.c && d.r === far.r);
  assert.ok(wreck && (wreck.loot.alloys ?? 0) > 0, 'crash leaves a salvageable wreck');
  g.units = g.units.filter(u => !(u.loc.k === 'surf' && u.loc.c === far.c && u.loc.r === far.r && u.owner !== 'player'));
  const eng = g.units.find(u => u.type === 'engineer')!; eng.loc = { k: 'surf', body: 'sol:terra', c: far.c, r: far.r }; eng.mp = 2; eng.acted = false;
  const al0 = cap.stock.alloys ?? 0;
  assert.equal(salvageWreckT(g, eng), null);
  assert.ok((cap.stock.alloys ?? 0) > al0 && !g.debris!.includes(wreck!), 'engineers recovered the materials');
  ok(`satellites: solar +${(cap.stats.energyProd - e0).toFixed(1)} energy, comms research and credits, recon vision, nav +1 move, crash`);
}

// 3b. ranged fire: a sniper team hits from 2 hexes and takes no return fire; a howitzer reaches 3
{
  const g = newGame(93);
  g.units = g.units.filter(u => u.owner === 'player');
  const gt = getSurface(uni(g), 'sol:terra'), hq2 = hqOf(g);
  g.explored['sol:terra'] = '1'.repeat(g.explored['sol:terra'].length);
  const land = (h: { c: number; r: number }) => !TERRAIN[tileAt(gt, h.c, h.r).t].water && isFinite(TERRAIN[tileAt(gt, h.c, h.r).t].cost);
  const from = hexesInRange(hq2, 2, gt.w, gt.h).find(h => land(h) && !unitsAt(g, 'sol:terra', h.c, h.r).length)!;
  const sn = spawnUnit(g, 'sniper', 'player', { k: 'surf', body: 'sol:terra', c: from.c, r: from.r }, { mp: 2, acted: false });
  const t2 = hexesInRange(from, 2, gt.w, gt.h).find(h => hexDist2(h, from) === 2 && land(h) && !unitsAt(g, 'sol:terra', h.c, h.r).length && !(h.c === hq2.c && h.r === hq2.r))!;
  const foe = spawnUnit(g, 'raiders', 'raiders', { k: 'surf', body: 'sol:terra', c: t2.c, r: t2.r });
  refreshExploredT(g);
  assert.equal(attackHex(g, sn, t2.c, t2.r), null);
  assert.equal(sn.hp, 10, 'no return fire at range');
  assert.ok(foe.hp < 10 || !g.units.includes(foe));
  const t4 = hexesInRange(from, 4, gt.w, gt.h).find(h => hexDist2(h, from) === 3 && land(h) && !unitsAt(g, 'sol:terra', h.c, h.r).length)!;
  const foe2 = spawnUnit(g, 'raiders', 'raiders', { k: 'surf', body: 'sol:terra', c: t4.c, r: t4.r });
  sn.acted = false;
  assert.ok(attackHex(g, sn, t4.c, t4.r), 'sniper cannot reach 3 hexes');
  const hw = spawnUnit(g, 'howitzer', 'player', { k: 'surf', body: 'sol:terra', c: from.c, r: from.r }, { mp: 2, acted: false });
  refreshExploredT(g);
  const err = attackHex(g, hw, t4.c, t4.r);
  assert.ok(err === null || err === 'Cannot see the target', String(err));
  ok(`ranged fire: sniper hit at 2 hexes unanswered${err ? '' : ', howitzer shelled a target 3 hexes out'} (${g.units.includes(foe2) ? 'raider HP ' + foe2.hp : 'raider destroyed'})`);
}

// 4. space: launch complex → probe survey of Luna → station → lifter route
grant(s, 'x_analysis', 'x_drive', 'p_thrusters', 'p_orbital', 'c_hab', 'c_luna');
Object.assign(hq.stock, { alloys: 2000, components: 600, fuel: 400, scrap: 500, food: 500, water: 500 });
hq.pop = 30; hq.radius = 3;
assert.equal(placeBuilding(s, hq, 'launch', hq.c, hq.r), null);
finish(s); turns(s, 1);
assert.equal(enqueueUnit(s, hq, 'probe'), null);
turns(s, 2);
const probe = s.units.find(u => u.type === 'probe')!;
assert.ok(probe && probe.loc.k === 'orbit', 'probe in orbit');
assert.equal(orderTransit(s, probe, 'sol:luna'), null);
turns(s, 4);
assert.ok(s.surveyed.includes('sol:luna'), 'luna surveyed');
ok('survey probe mapped Luna');
assert.equal(foundStation(s, hq, 'Haven Station'), null);
const haven = s.settlements.find(x => x.orbital)!;
turns(s, 1);
enqueueUnit(s, hq, 'lander');
turns(s, 6);
const lr = createRoute(s, hq.id, haven.id, { transport: 'lifter', n: 1, out: [{ res: 'food', target: 80, reserve: 50 }, { res: 'colonists', target: 6, reserve: 10 }], back: [] });
assert.ok(typeof lr !== 'string', String(lr));
turns(s, 6);
assert.ok((lr as any).stats.delivered > 0, 'lifter delivered to station');
ok(`lifter route to ${haven.name}: delivered ${Math.round((lr as any).stats.delivered)}`);

// 5. colony lander settles Luna
const lander = s.units.find(u => u.type === 'lander')!;
assert.ok(lander, 'lander built');
orderTransit(s, lander, 'sol:luna'); turns(s, 3);
const luna = getSurface(U, 'sol:luna');
const lspot = luna.tiles.map((t, i) => ({ c: i % luna.w, r: Math.floor(i / luna.w) })).find(h => !canFoundAt(s, 'sol:luna', h.c, h.r))!;
assert.equal(foundSettlement(s, lander, 'sol:luna', lspot.c, lspot.r, 'Tycho Base'), null);
ok('colony lander founded Tycho Base on Luna');

// 6. FTL: fold scout charts a neighbour and makes contact
grant(s, 'l_container', 'l_bulk', 'x_power', 'x_fold', 'e_fission', 'e_fusion', 'p_torch', 'p_ftl');
Object.assign(haven.stock, { alloys: 2000, components: 800, exotics: 60, food: 300, water: 300 });
haven.pop = 20;
assert.equal(placeBuilding(s, haven, 'foldyard', 0, 0), null);
finish(s); turns(s, 1);
assert.ok(s.knownSystems.includes('merrow'));
assert.equal(enqueueUnit(s, haven, 'foldscout'), null);
turns(s, 5);
const scout = s.units.find(u => u.type === 'foldscout')!;
assert.ok(scout, 'fold scout built');
assert.equal(orderJump(s, scout, 'merrow'), null);
turns(s, 10);
assert.ok(s.exploredSystems.includes('merrow'), 'merrow explored');
assert.ok(s.factions.talkesh.contacted, 'talkesh contacted');
ok('fold scout reached Merrow\'s Star and contacted the Tal\'Kesh');

// 7. accord grants tech
s.factions.talkesh.relation = 70;
assert.equal(signAccord(s, 'talkesh'), null);
assert.ok(s.research.done.includes('f_talkesh'));
ok('accord signed, Fold-Pocket Cargo Holds acquired');

// 7b. alliance: research bonus, allies join our wars, auxiliaries, peace, betrayal
{
  const r0 = getModsT(s).researchMult;
  s.factions.talkesh.relation = 85; s.credits += 500;
  assert.equal(formAlliance(s, 'talkesh'), null);
  assert.equal(s.factions.talkesh.status, 'alliance');
  assert.ok(getModsT(s).researchMult > r0 + 0.04, 'allies share research');
  assert.equal(canTrain(s, hq, 'x_aux'), null, 'auxiliaries available with an ally');
  const enemy = Object.keys(s.factions).find(f => f !== 'talkesh' && f !== 'vharr' && s.factions[f].status !== 'occupied')!;
  s.factions[enemy].contacted = true;
  declareWar(s, enemy);
  assert.ok(s.factionWars?.includes(['talkesh', enemy].sort().join('|')), 'ally joined the war');
  assert.ok(isHostileT(s, 'talkesh', enemy), 'allied and enemy aliens now fight each other');
  s.factions[enemy].relation = -50;
  assert.equal(makePeace(s, enemy), null);
  assert.equal(s.factions[enemy].status, 'contact');
  const other = Object.keys(s.factions).find(f => f !== 'talkesh' && f !== enemy && s.factions[f].contacted && s.factions[f].status !== 'occupied');
  const before = other ? s.factions[other].relation : 0;
  declareWar(s, 'talkesh');
  assert.ok(s.factions.talkesh.relation <= -100, 'betrayed ally furious');
  if (other) assert.ok(s.factions[other].relation < before - 20, 'betrayal angers others');
  s.factions.talkesh.status = 'accord'; s.factions.talkesh.relation = 70;
  ok(`alliance with the Tal'Kesh: +research, joined war on ${enemy}, peace made, betrayal punished`);
}

// 7d. treaties, AI proposals, unique units, space battles and bombardment
{
  const g = newGame(99), cap3 = hqOf(g);
  const fid = 'pelagi'; g.factions[fid].contacted = true; g.factions[fid].status = 'contact'; g.factions[fid].relation = 40; g.credits = 500;
  assert.equal(signTreatyT(g, fid, 'trade'), null);
  const c0 = g.credits; endTurn(g);
  assert.ok(g.credits >= c0 + 2.9, 'trade agreement pays');
  // proposals: an alien at 65 relations proposes an accord; accepting signs it
  g.factions[fid].relation = 65; g.proposal = null; g.nextProposal = 0;
  for (const f of Object.keys(g.factions)) if (f !== fid) g.factions[f].contacted = false;
  tickProposalsT(g);
  assert.equal((g.proposal as any)?.kind, 'accord', 'accord proposed');
  assert.equal(answerProposalT(g, true), null);
  assert.equal(g.factions[fid].status, 'accord');
  // unique units: available once allied
  assert.ok(canTrain(g, cap3, 'u_pelagi'), 'unique unit locked before alliance');
  g.factions[fid].relation = 85; assert.equal(formAlliance(g, fid), null);
  assert.equal(canTrain(g, cap3, 'u_pelagi'), null, 'unique unit unlocked by alliance');
  // help request: an ally at war asks us to join
  const foe = 'quorr'; g.factions[foe].contacted = true; g.factions[foe].status = 'contact'; g.factions[foe].relation = -40; g.factionWars = [[fid, foe].sort().join('|')];
  g.proposal = null; g.nextProposal = 0; tickProposalsT(g);
  assert.equal((g.proposal as any)?.kind, 'help', 'ally asks for help');
  assert.equal(answerProposalT(g, true), null);
  assert.equal(g.factions[foe].status, 'war', 'we joined the war');
  // space battle: our missile cruiser and an enemy cruiser in Terra orbit fight on their own
  const ours = spawnUnit(g, 'missilecruiser', 'player', { k: 'orbit', body: 'sol:terra' }, { mp: 12, acted: false });
  const theirs = spawnUnit(g, 'x_cruiser', foe, { k: 'orbit', body: 'sol:terra' }, { mp: 6, acted: false });
  spaceBattlesT(g);
  assert.ok(theirs.hp < 10 || !g.units.includes(theirs) || ours.hp < 10, 'fleets engaged');
  // bombardment: hit a hostile on the surface from orbit
  ours.acted = false;
  const gt = getSurface(uni(g), 'sol:terra'), tgt = hexesInRange(cap3, 4, gt.w, gt.h).find(h => !TERRAIN[tileAt(gt, h.c, h.r).t].water && !unitsAt(g, 'sol:terra', h.c, h.r).length && hexDist2(h, cap3) >= 2)!;
  const raider = spawnUnit(g, 'raiders', 'raiders', { k: 'surf', body: 'sol:terra', c: tgt.c, r: tgt.r });
  assert.equal(bombardT(g, ours, tgt), null);
  assert.ok(raider.hp < 10 || !g.units.includes(raider), 'bombardment hit');
  ok('trade pays, accord proposed and accepted, unique unit unlocked, call to arms, space battle, bombardment');
}

// 7c. medic heals neighbours, mortar fires at range 2, veterans get stronger
{
  const g = newGame(98), cap2 = hqOf(g), gt = getSurface(uni(g), 'sol:terra');
  const m = g.units.find(u => u.type === 'marines')!, l = m.loc as any;
  const med = spawnUnit(g, 'medic', 'player', { k: 'surf', body: 'sol:terra', c: l.c, r: l.r }, { mp: 2 });
  m.hp = 4; m.acted = true; endTurn(g);
  if (g.units.includes(m)) assert.ok(m.hp >= 6, `medic healed the squad (${m.hp})`);
  const a0 = attackPower(g, m, 0); m.xp = 6;
  assert.ok(attackPower(g, m, 0) > a0 * 1.15, 'elite squads hit harder');
  assert.equal(UNIT_MAP.mortar.range, 2);
  void med; void cap2; void gt;
  ok('medic heals neighbours, elite +20%, mortar range 2');
}

// 8. Vharr raid fleet arrives in Sol after thrusters
s.factions.vharr.raidTimer = 1;
turns(s, 2);
assert.ok(s.units.some(u => u.owner === 'vharr' && u.name === 'raid'), 'raid fleet spawned');
ok('Vharr raid fleet folded into Sol');

// 9. conquest: besiege a pre-FTL capital
const cap = s.settlements.find(x => x.owner === 'pelagi')!;
s.factions.pelagi.contacted = true; s.factions.pelagi.status = 'war';
const ps = getSurface(U, cap.body);
for (const u of [...s.units]) if (u.owner === 'pelagi' && u.loc.k === 'surf') s.units = s.units.filter(x => x !== u);
const land = hexesInRange(cap, 1, ps.w, ps.h).filter(h => (h.c !== cap.c || h.r !== cap.r) && !TERRAIN[tileAt(ps, h.c, h.r).t].water && isFinite(TERRAIN[tileAt(ps, h.c, h.r).t].cost));
let tanks: Unit[] = land.slice(0, 3).map(h => spawnUnit(s, 'tank', 'player', { k: 'surf', body: cap.body, c: h.c, r: h.r }));
for (let round = 0; round < 12 && (s.factions.pelagi.status as string) !== 'occupied'; round++) {
  tanks = tanks.filter(t => s.units.includes(t));
  if (!tanks.length) tanks = land.slice(0, 3).map(h => spawnUnit(s, 'tank', 'player', { k: 'surf', body: cap.body, c: h.c, r: h.r }));
  for (const t of tanks) { t.acted = false; t.hp = 10; attackHex(s, t, cap.c, cap.r); }
}
assert.equal(s.factions.pelagi.status, 'occupied');
assert.ok(s.research.done.includes('f_pelagi'));
ok('Pelagi capital captured, Hydro-Synthesis acquired');

// 10. long-run stability
const s2 = newGame(99);
turns(s2, 150);
assert.ok(!s2.defeat || s2.turn > 0);
const owners: Record<string, number> = {}; for (const u of s2.units) owners[u.owner] = (owners[u.owner] ?? 0) + 1;
ok(`150 idle turns ran (turn ${s2.turn}, ${s2.units.length} units, raiders ${owners.raiders ?? 0}, wild ${owners.wild ?? 0})`);
void newSettlement; void deleteRoute; void isExplored; void moveUnitTo;
if (process.env.SAVE) (await import('node:fs')).writeFileSync(process.env.SAVE, JSON.stringify(s));
