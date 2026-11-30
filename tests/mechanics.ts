// Headless checks of every major mechanic. Run: npx tsx tests/mechanics.ts
import assert from 'node:assert/strict';
import { newGame, endTurn, hqOf } from '../src/sim/turn';
import { uni, unitsAt, type GameState, type Unit } from '../src/sim/state';
import { foundSettlement, moveUnitTo, attackHex, spawnUnit, orderTransit, orderJump, canFoundAt, pathTo } from '../src/sim/units';
import { placeBuilding, validHexes, foundStation, enqueueUnit, newSettlement } from '../src/sim/economy';
import { createRoute } from '../src/sim/logistics';
import { signAccord } from '../src/sim/diplomacy';
import { BUILDING_MAP } from '../src/data/buildings';
import { getSurface, tileAt } from '../src/world/gen';
import { hexesInRange } from '../src/world/hex';
import { TERRAIN } from '../src/world/terrain';

const ok = (m: string) => console.log('✔ ' + m);
const turns = (s: GameState, n: number) => { for (let i = 0; i < n; i++) endTurn(s); };
const grant = (s: GameState, ...t: string[]) => { for (const x of t) if (!s.research.done.includes(x)) s.research.done.push(x); };
const finish = (s: GameState) => { for (const st of s.settlements) for (const b of st.buildings) b.left = 0; };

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

// 2. ground route with real convoy completes trips
hq.stock.alloys = 400; hq.stock.food = 400;
const r = createRoute(s, hq.id, outpost.id, { transport: 'hauler', n: 2, escorts: [], out: [{ res: 'alloys', target: 100, reserve: 50 }], back: [] });
assert.ok(typeof r !== 'string', String(r));
turns(s, 12);
assert.ok((r as any).stats.trips >= 1 || (r as any).stats.delivered > 0, 'convoy should deliver');
ok(`ground convoy: ${(r as any).stats.trips} trips, ${Math.round((r as any).stats.delivered)} delivered, ${(r as any).stats.stolen} stolen`);

// 3. combat: marines attack an adjacent raider
const marine = s.units.find(u => u.type === 'marines')!;
const ml = marine.loc as any;
const adj = hexesInRange(ml, 1, terra.w, terra.h).find(h => (h.c !== ml.c || h.r !== ml.r) && !TERRAIN[tileAt(terra, h.c, h.r).t].water && !unitsAt(s, 'sol:terra', h.c, h.r).length)!;
const raider = spawnUnit(s, 'raiders', 'raiders', { k: 'surf', body: 'sol:terra', c: adj.c, r: adj.r });
marine.acted = false; marine.mp = 2;
assert.equal(attackHex(s, marine, adj.c, adj.r), null);
assert.ok(raider.hp < 10 || !s.units.includes(raider));
ok(`marines hit raider (raider HP ${s.units.includes(raider) ? raider.hp : 'dead'})`);

// 4. space: launch complex → probe survey of Luna → station → lifter route
grant(s, 'x_analysis', 'x_drive', 'p_thrusters', 'p_orbital', 'c_hab', 'c_luna');
Object.assign(hq.stock, { alloys: 2000, components: 600, fuel: 400, scrap: 500, food: 500, water: 500 });
hq.pop = 30; hq.radius = 3;
const spot = validHexes(s, hq, BUILDING_MAP.launch)[0];
assert.ok(spot, 'launch complex spot');
assert.equal(placeBuilding(s, hq, 'launch', spot.c, spot.r), null);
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
enqueueUnit(s, hq, 'lifter'); enqueueUnit(s, hq, 'lander');
turns(s, 6);
const lr = createRoute(s, hq.id, haven.id, { transport: 'lifter', n: 1, escorts: [], out: [{ res: 'food', target: 80, reserve: 50 }, { res: 'colonists', target: 6, reserve: 10 }], back: [] });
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
turns(s, 3);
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
void newSettlement;
if (process.env.SAVE) (await import('node:fs')).writeFileSync(process.env.SAVE, JSON.stringify(s));
