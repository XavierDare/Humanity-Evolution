// Scripted playthrough: verifies the full progression is reachable and reports milestone days.
import { newGame, unitsFree, type GameState } from '../src/sim/state';
import { tick, startResearch, claim, relocateHQ, researchable } from '../src/sim/sim';
import { canBuildHere, canBuildUnit, enqueue } from '../src/sim/economy';
import { createRoute, computeLegs } from '../src/sim/logistics';
import { survey, sendEnvoy, signAccord, canAccord } from '../src/sim/factions';
import { BUILDING_MAP } from '../src/data/buildings';
import { OBJECTIVES } from '../src/sim/objectives';
import { FACTIONS, SYSTEMS } from '../src/data/galaxy';
import type { Res } from '../src/data/types';

const s: GameState = newGame(7);
const ORDER = ['e_solar', 's_hydro', 'l_convoy', 'x_analysis', 's_mining', 's_salvage', 'w_md1', 's_fab', 'x_drive', 'e_fission', 'l_distcenter', 'p_thrusters',
  'x_alloys', 'x_power', 'p_orbital', 'l_container', 'c_hab', 'l_sensors', 'l_tether', 'e_fusion', 'l_bulk', 'w_laser', 'c_luna', 'x_fold', 'p_torch', 'p_ftl',
  'c_mars', 'c_belt', 'e_exotic', 'c_exo', 'w_md2', 'w_pd', 's_automation', 'e_grid', 'l_ai', 'p_ftl2', 'w_penetrator', 'w_plasma', 'c_outer', 'l_jump', 'w_md3'];
s.research.queue = [...ORDER];

const built = (site: string, b: string) => (s.sites[site].buildings[b] ?? 0) + s.sites[site].queue.filter(q => q.id === b).length;
function want(site: string, b: string, n: number) {
  if (!s.sites[site].owned) return;
  while (built(site, b) < n && !canBuildHere(s, site, BUILDING_MAP[b])) enqueue(s, site, 'building', b);
}
function wantUnit(site: string, u: string, n: number) {
  if (!s.sites[site]?.owned || canBuildUnit(s, site, u)) return;
  const queued = Object.values(s.sites).reduce((a, st) => a + st.queue.filter(q => q.id === u).length, 0);
  if ((s.units[u] ?? 0) + queued < n) enqueue(s, site, 'unit', u);
}
const routeKey = (a: string, b: string, t?: string) => s.routes.find(r => r.from === a && r.to === b && (!t || r.transport === t));
function route(a: string, b: string, transport: string, n: number, esc: Record<string, number>, out: [Res, number, number][], back: [Res, number, number][] = []) {
  const ex = routeKey(a, b, transport);
  if (ex) { // reinforce
    if (ex.transport === transport) while (ex.transports < n && unitsFree(s, transport) > 0) ex.transports++;
    for (const [u, k] of Object.entries(esc)) while ((ex.escorts[u] ?? 0) < k && unitsFree(s, u) > 0) ex.escorts[u] = (ex.escorts[u] ?? 0) + 1;
    if (ex.convoy.phase === 'idle' && ex.transports > 0) ex.convoy.dur = 0;
    return;
  }
  if (!s.sites[a].owned) return;
  if (typeof computeLegs(s, a, b) === 'string') return;
  if (unitsFree(s, transport) < n) return;
  for (const [u, k] of Object.entries(esc)) if (unitsFree(s, u) < k) esc[u] = unitsFree(s, u);
  const r = createRoute(s, a, b, transport, n, esc, out.map(([res, target, reserve]) => ({ res, target, reserve })), back.map(([res, target, reserve]) => ({ res, target, reserve })));
  if (typeof r === 'string' && s.day % 50 === 0) console.log('  route fail', a, b, r);
}
function patrol(region: string, unit: string, n: number) {
  const p = (s.patrols[region] ??= {});
  while ((p[unit] ?? 0) < n && unitsFree(s, unit) > 0) p[unit] = (p[unit] ?? 0) + 1;
}

const milestones: Record<string, number> = {};
let lastObj = 0;
const DBG = process.env.DBG ? Number(process.env.DBG) : 0;
for (let day = 0; day < Number(process.env.DAYS ?? 4000) && !s.victory && !s.defeat; day++) {
  tick(s, 1);
  if (!s.research.current) for (const t of s.research.queue) if (researchable(s, t) && !startResearch(s, t)) break;
  if (s.objective !== lastObj) { milestones[OBJECTIVES[lastObj].title] = s.day; lastObj = s.objective; }
  if (DBG && day % 200 === 0 && day <= DBG) {
    console.log('haven', JSON.stringify(s.projects.map(p => [p.stage, p.delivered])), 'rare/comp by site', Object.values(s.sites).filter(x=>x.owned||x.id==='haven').map(x=>`${x.id}:${Math.round(x.stock.rare??0)}/${Math.round(x.stock.components??0)}/${Math.round(x.stock.fuel??0)}`).join(' '));
    const r2 = (o: any) => JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v as number)])));
    console.log(`--- day ${day} research=${s.research.current} done=${s.research.done.length} units=${JSON.stringify(s.units)}`);
    for (const st of Object.values(s.sites).filter(x => x.owned)) if (process.env.SITES) console.log(`  ${st.id} pop=${st.pop.toFixed(1)}/${st.stats.housing} work=${st.stats.workRatio.toFixed(2)} e=${st.stats.energyRatio.toFixed(2)} q=${st.queue.map(q=>q.id+(q.paid?'*':'')).join(',')} stock=${r2(st.stock)}`);
    for (const r of s.routes) if (process.env.ROUTES) console.log(`  route ${r.name} ${r.convoy.phase} trips=${r.stats.trips} deliv=${Math.round(r.stats.delivered)} stolen=${r.stats.stolen} T=${r.transports}`);
  }
  if (process.env.PROBE && day % 50 === 0 && day > Number(process.env.P0 ?? 0) && day < Number(process.env.P1 ?? 9999)) { const h = s.sites[process.env.PROBE]; console.log(day, 'pop', h.pop.toFixed(1), 'house', h.stats.housing, 'stock', JSON.stringify(h.stock), 'hq', s.hq, s.routes.filter(r=>r.to===process.env.PROBE).map(r=>r.transport+':'+r.convoy.phase+':'+r.stats.delivered.toFixed(0)).join(',')); }
  if (day % 5) continue;
  const C = 'cheyenne';
  // --- Terra economy
  want(C, 'solar', 3); want(C, 'recycler', 1); want(C, 'vehiclebay', 1); want(C, 'depot', 1);
  want(C, 'housing', 2); want(C, 'lab', 2); want(C, 'xenolab', 1); want(C, 'fabricator', 1); want(C, 'depot', 3);
  if (s.day > 300) { want(C, 'solar', 6); want(C, 'hydro', 4); want(C, 'housing', 4); want(C, 'reclaimer', 3); want(C, 'fission', 2); want(C, 'lab', 4); want(C, 'xenolab', 2); want(C, 'fabricator', 3); want(C, 'warehouse', 2); }
  if (s.day > 900) { want(C, 'distcenter', 1); want(C, 'fabricator', 5); want(C, 'xenolab', 3); want(C, 'fission', 3); want(C, 'lab', 6); }
  wantUnit(C, 'hauler', s.day > 1200 ? 26 : s.day > 600 ? 16 : s.day > 200 ? 10 : 5); wantUnit(C, 'guntruck', s.day > 500 ? 18 : s.day > 200 ? 10 : 4);
  for (const site of ['denver', 'kappa', 'iron', 'saltflats', 'glacier', 'mothership', 'gulf']) {
    if (!s.sites[site].owned && s.day > ({ denver: 30, kappa: 60, iron: 120, saltflats: 200, glacier: 250, mothership: 500, gulf: 400 } as any)[site]) claim(s, site);
  }
  want('denver', 'scavenger', 3); want('denver', 'solar', 2); want('denver', 'recycler', 2); want('denver', 'hydro', 1); want('denver', 'reclaimer', 1);
  want('denver', 'rare_ext', s.day > 500 ? 3 : 1); want('saltflats', 'rare_ext', 1);
  route('glacier', 'saltflats', 'hauler', 2, {}, [['water', 400, 40]]);
  want('kappa', 'salvage_yard', 2); want('kappa', 'solar', 2); want('kappa', 'hydro', 1); want('kappa', 'reclaimer', 1); want('kappa', 'core_extract', 1);
  want('iron', 'mine', 3); want('iron', 'solar', 4); want('iron', 'smelter', 2); want('iron', 'hydro', 1); want('iron', 'reclaimer', 1);
  want('saltflats', 'solar', 4); want('saltflats', 'depot', 3); want('saltflats', 'launch', 1); want('saltflats', 'fuel_cracker', 1); want('saltflats', 'hydro', 1); want('saltflats', 'reclaimer', 1); want('saltflats', 'housing', 1);
  if (s.day > 600) { want('saltflats', 'refinery', 2); want('saltflats', 'solar', 8); want('saltflats', 'distcenter', 1); want('saltflats', 'warehouse', 2); }
  want('glacier', 'reclaimer', 3); want('glacier', 'solar', 2);
  want('mothership', 'salvage_yard', 2); want('mothership', 'core_extract', 2); want('mothership', 'exotic_tap', 1); want('mothership', 'solar', 3); want('mothership', 'hydro', 1); want('mothership', 'reclaimer', 1);
  want('gulf', 'fuel_cracker', 2); want('gulf', 'solar', 3); want('gulf', 'hydro', 1); want('gulf', 'reclaimer', 1);
  wantUnit('saltflats', 'lifter', s.day > 900 ? 14 : 8); wantUnit('saltflats', 'corvette', 6);
  for (const o of ['denver', 'kappa', 'iron', 'saltflats', 'mothership', 'gulf']) want(o, 'housing', s.day > 500 ? 3 : 1);
  // Terra routes: Cheyenne hub
  const sup: [Res, number, number][] = [['colonists', 12, 14], ['alloys', 80, 60], ['scrap', 80, 60], ['food', 60, 80], ['water', 60, 60]];
  route(C, 'denver', 'hauler', 2, { guntruck: 1 }, sup, [['rare', 200, 0], ['scrap', 300, 20], ['alloys', 300, 20]]);
  route(C, 'kappa', 'hauler', 1, { guntruck: 3 }, [...sup, ['components', 30, 20]], [['salvage', 400, 0], ['exotics', 100, 0]]);
  route(C, 'iron', 'hauler', 2, { guntruck: 1 }, sup, [['alloys', 400, 30]]);
  route(C, 'saltflats', 'hauler', 3, { guntruck: 1 }, [['scrap', 150, 100], ['alloys', 500, 80], ['components', 300, 10], ['food', 300, 80], ['salvage', 400, 60], ['exotics', 100, 30], ['water', 100, 60]]);
  route(C, 'glacier', 'hauler', 1, {}, sup, [['water', 400, 40]]);
  route(C, 'mothership', 'hauler', 2, { guntruck: 3 }, [...sup, ['components', 40, 20]], [['salvage', 400, 0], ['exotics', 200, 0]]);
  route(C, 'gulf', 'hauler', 1, { guntruck: 1 }, sup, [['fuel', 300, 0]]);
  patrol('exclusion', 'guntruck', s.day > 300 ? 3 : 1); patrol('wastes', 'guntruck', s.day > 300 ? 2 : 0); patrol('ruins', 'guntruck', s.day > 500 ? 2 : 0);
  // Orbit
  route('saltflats', 'haven', 'lifter', 4, { corvette: 2 }, [['food', 150, 60], ['alloys', 400, 50], ['components', 200, 0], ['fuel', 100, 10], ['water', 100, 50], ['rare', 100, 0]]);
  if (s.sites.haven.buildings.station_tether) {
    route('saltflats', 'haven', 'hauler', 4, {}, [['alloys', 800, 50], ['components', 400, 0], ['fuel', 200, 10], ['water', 200, 50], ['rare', 200, 0], ['food', 200, 50], ['exotics', 100, 0], ['salvage', 300, 0], ['colonists', 30, 6]]);
    if (s.hq !== 'haven') relocateHQ(s, 'haven');
  }
  if (s.sites.haven.owned) {
    want('haven', 'solar', 6); want('haven', 'hydro', 3); want('haven', 'reclaimer', 2); want('haven', 'lab', 3); want('haven', 'fabricator', 2); want('haven', 'xenolab', 2);
  }
  patrol('terra_orbit', 'corvette', 2);
  for (const sol of ['luna', 'mars', 'ceres']) if (s.day > 1200 && !s.sites[sol].owned) claim(s, sol);
  want('luna', 'mine', 2); want('luna', 'solar', 4); want('luna', 'smelter', 1); want('luna', 'shipyard', 1); want('luna', 'hydro', 1); want('luna', 'reclaimer', 1);
  route('haven', 'luna', 'lifter', 2, { corvette: 1 }, [['components', 200, 50], ['alloys', 200, 100], ['food', 80, 60], ['water', 80, 60], ['exotics', 60, 0]], [['alloys', 400, 50]]);
  wantUnit('luna', 'freighter', 4); wantUnit('haven', 'scout', 2); wantUnit('luna', 'scout', 2); wantUnit('haven', 'frigate', 6); wantUnit('haven', 'jumpfreighter', 3);
  // FTL
  for (const sys of SYSTEMS) survey(s, sys.id);
  for (const f of FACTIONS) {
    if (!s.factions[f.id].contacted) continue;
    if (!f.starfaring || f.temperament !== 'aggressive') sendEnvoy(s, f.id);
    if (canAccord(s, f.id)) signAccord(s, f.id);
  }
  route('haven', 'hw_myrrhani', 'jumpfreighter', 1, { frigate: 1 }, [['water', 100, 100]]);
  route('haven', 'hw_talkesh', 'jumpfreighter', 1, { frigate: 2 }, [['alloys', 100, 200]], [['exotics', 20, 0]]);
}
console.log('Result:', s.victory ?? (s.defeat ? 'DEFEAT' : 'none'), 'day', s.day);
console.log('Milestones:', milestones);
const pop = Object.values(s.sites).filter(x => x.owned).map(x => `${x.id}:${x.pop.toFixed(1)}`).join(' ');
console.log('Pop:', pop);
console.log('Techs:', s.research.done.length, 'xeno:', s.research.done.filter(t => t.startsWith('f_')));
console.log('Credits', Math.round(s.credits), 'units', JSON.stringify(s.units));
console.log('Stats', JSON.stringify(s.stats), 'routes', s.routes.length);
console.log('HQ stock', JSON.stringify(Object.fromEntries(Object.entries(s.sites[s.hq].stock).map(([k, v]) => [k, Math.round(v!)]))));
console.log(s.log.filter(l => l.kind === 'story' || l.kind === 'bad').slice(-25).map(l => `${Math.floor(l.day)}: ${l.text}`).join('\n'));
console.log('research', s.research.current, 'next researchable:', s.research.queue.filter(t => researchable(s, t)).slice(0, 5));
console.log('exotics by site', Object.values(s.sites).filter(x => x.owned).map(x => `${x.id}:${Math.round(x.stock.exotics ?? 0)}`).join(' '));
console.log('buildings mothership', JSON.stringify(s.sites.mothership.buildings), 'kappa', JSON.stringify(s.sites.kappa.buildings));
if (process.env.SAVE) { (await import('node:fs')).writeFileSync(process.env.SAVE, JSON.stringify(s)); }
