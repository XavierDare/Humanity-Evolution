import type { Stock } from '../data/types';
import { TECHS, TECH_MAP } from '../data/techs';
import { BUILDING_MAP } from '../data/buildings';
import { UNIT_MAP } from '../data/units';
import { FACTIONS, FACTION_MAP } from '../data/factions';
import {
  add, baseState, canAfford, getMods, hasTech, log, paceOf, pay, settlementById, uni,
  type GameOptions, type GameState, type Settlement,
} from './state';
import { getSurface } from '../world/gen';
import { autoImprove, tickSettlement, newSettlement, footprint, improvementSpots, poolNetworks, settlePools, unitUpkeep } from './economy';
import { aiTurn, overwatch, populateWorld, turretFire } from './ai';
import { tickRoutes, continueFtlConvoys } from './logistics';
import { advanceSpace, autoExplore, continueOrders, emit, moveCost, spawnUnit } from './units';
import { hexDist, hexesInRange } from '../world/hex';
import { refreshExplored } from './fog';
import { checkContacts, tickDiplomacy, tickProposals, tickTreaties, discoverSystem } from './diplomacy';
import { initFallout, tickFallout } from './fallout';
import { coverage, tickSatellites } from './satellites';
import { spaceBattles } from './spacewar';
import { factionWarsTick } from './empire';
import { tickSociety } from './society';
import { addSites, gainXp, initProgression, onTechDone, tickEvents, type LeaderSetup } from './progression';

// ------------------------------------------------------------ new game
export function newGame(seed = (Date.now() % 2147483647) || 7, options: GameOptions = { difficulty: 'normal', pace: 'standard' }, leader?: LeaderSetup): GameState {
  const s = baseState(seed);
  s.options = { ...options };
  const U = uni(s);
  // no city yet: the survivors' convoy picks where the capital goes (U.terraHQ is just a sheltered starting point)
  const hq = U.terraHQ;
  s.hq = -1;
  const tb = U.bodies['sol:terra'];
  const ring = hexesInRange(hq, 2, tb.w, tb.h).filter(h => (h.c !== hq.c || h.r !== hq.r));
  let k = 0;
  const sp = (type: string) => {
    const tmp = { id: -1, type, owner: 'player', loc: { k: 'surf', body: 'sol:terra', c: hq.c, r: hq.r } } as any;
    while (k < ring.length && !isFinite(moveCost(s, tmp, 'sol:terra', ring[k].c, ring[k].r))) k++;
    const h = ring[k++] ?? hq;
    return spawnUnit(s, type, 'player', { k: 'surf', body: 'sol:terra', c: h.c, r: h.r }, { mp: UNIT_MAP[type].mp, acted: false });
  };
  // the founding convoy starts on the sheltered site itself; troops and the engineer crew fan out around it
  spawnUnit(s, 'settler', 'player', { k: 'surf', body: 'sol:terra', c: hq.c, r: hq.r }, { mp: UNIT_MAP.settler.mp, acted: false });
  for (const t of ['recon', 'recon', 'marines', 'marines', 'engineer']) sp(t);
  populateWorld(s);
  initProgression(s, leader);
  initFallout(s);
  refreshExplored(s);
  for (const st of s.settlements) tickSettlement(s, st);
  log(s, 'Turn 1. The Vharr fleet is gone, but Terra is a graveyard. 12,000 survivors travel with the founding convoy. Scout the wasteland, pick a site for the capital (move the Settler Convoy there and press F), and keep them alive.', 'story');
  return s;
}

// ------------------------------------------------------------ research
export function researchable(s: GameState, id: string) {
  const t = TECH_MAP[id];
  return !!t && !t.faction && (!t.artifact || !!s.artifacts?.includes(t.artifact)) && !hasTech(s, id) && t.prereqs.every(p => hasTech(s, p));
}
/** The capital, or undefined before the founding convoy has settled. */
export function hqOf(s: GameState): Settlement | undefined { return settlementById(s, s.hq) ?? s.settlements.find(x => x.owner === 'player'); }

export function startResearch(s: GameState, id: string): string | null {
  const t = TECH_MAP[id];
  if (!researchable(s, id)) return 'Prerequisites not met';
  if (s.research.current === id) return null;
  const hq = hqOf(s);
  if (!hq) return 'Found the capital first';
  if (t.resCost && !canAfford(hq.stock, t.resCost)) return `${hq.name} (HQ) lacks the materials this research consumes`;
  if (s.research.current) { const c = TECH_MAP[s.research.current]; if (c.resCost) for (const [r, v] of Object.entries(c.resCost)) add(hq.stock, r as any, v as number); }
  if (t.resCost) pay(hq.stock, t.resCost);
  s.research.current = id; s.research.progress = (s.research as any).bank ?? 0; (s.research as any).bank = 0;   // banked points from expeditions and events
  s.research.queue = s.research.queue.filter(q => q !== id);
  return null;
}
export const researchRate = (s: GameState) => s.settlements.filter(x => x.owner === 'player').reduce((a, x) => a + x.stats.research, 0);

function tickResearch(s: GameState) {
  if (!s.research.current) for (const q of s.research.queue) if (researchable(s, q) && !startResearch(s, q)) break;
  const cur = s.research.current; if (!cur) return;
  s.research.progress += researchRate(s) / paceOf(s);
  const t = TECH_MAP[cur];
  if (s.research.progress >= t.cost) {
    s.research.done.push(cur); s.research.current = null; s.research.progress = 0;
    log(s, `🔬 Research complete: ${t.name}. ${t.desc}`, 'good');
    onTechDone(s, cur);
    if (cur === 'p_ftl') { discoverSystem(s, 'sol'); for (const n of uni(s).systems.sol.lanes) if (!s.knownSystems.includes(n)) s.knownSystems.push(n);
      log(s, 'The Fold Drive works. Sensors detect neighbouring stars. Build a Fold Drive Yard on a station and send Fold Scouts.', 'story'); }
    if (cur === 'p_thrusters') log(s, 'For the first time since the Fall, a human ship can reach orbit. Build a Launch Complex.', 'story');
  }
}

// ------------------------------------------------------------ objectives
export interface Objective { title: string; text: string; hint: string; story: string; done: (s: GameState) => boolean; reward?: Stock }
const playerSettlements = (s: GameState) => s.settlements.filter(x => x.owner === 'player');
const exploredCount = (s: GameState, body: string) => (s.explored[body] ?? '').split('').filter(x => x === '1').length;
export const OBJECTIVES: Objective[] = [
  { title: 'A Place to Stand', text: 'Found the capital.', hint: 'Move the Settler Convoy to a good site (water, ruins to scavenge, defensible ground) and press F.',
    story: 'The convoy halts. Engineers crack the seals of an old bunker complex and twelve thousand people walk underground for the first time in weeks. Whatever comes next, it starts here.',
    done: s => playerSettlements(s).length >= 1, reward: { scrap: 40 } },
  { title: 'First Light', text: 'Complete a research project.', hint: 'Open the Technology screen (T) and pick something cheap in Survival & Industry.',
    story: 'The lab\'s first breakthrough is small, but it is ours. For the first time since the Fall, humanity is learning again instead of only forgetting.',
    done: s => s.research.done.some(t => !t.startsWith('f_')), reward: { alloys: 25 } },
  { title: 'Into the Ash', text: 'Excavate an expedition site with a scout.', hint: 'Expedition sites are the glowing beacons on the map. Move a Recon Team onto one and choose Excavate.',
    story: 'The scouts come back dusty and grinning, packs full of what the old world left behind. Out there in the ash are answers, and more beacons are blinking on the map.',
    done: s => (s.expeditions ?? 0) > 0, reward: { food: 30, water: 30 } },
  { title: 'Hold the Line', text: 'Grow to 15k survivors.', hint: 'Housing (Hab Blocks), food (Hydroponics) and water (Reclaimers) let the population grow.',
    story: 'Children are being born in the bunker again. The census passes fifteen thousand, and the old songs are sung in the mess hall that night.',
    done: s => playerSettlements(s).reduce((a, x) => a + x.pop, 0) >= 15, reward: { alloys: 40 } },
  { title: 'Eyes on the Wasteland', text: 'Explore 150 hexes of Terra.', hint: 'Recon Teams and Scout Rovers see far, and can auto-explore (E). Hills and mountains extend sight.',
    story: 'The map room wall fills with charts: dead cities, glassed craters, rivers running again. Terra is wounded, not dead.',
    done: s => exploredCount(s, 'sol:terra') >= 150, reward: { scrap: 60 } },
  { title: 'Beyond the Blast Doors', text: 'Found a second settlement and complete a supply run to it.', hint: 'Train a Settler Convoy, found an outpost, then Logistics → New Route.',
    story: 'A truck rolls through the outpost gate loaded with food from the capital. Two settlements, one people: humanity is spreading again.',
    done: s => playerSettlements(s).length >= 2 && s.routes.some(r => r.stats.trips > 0), reward: { alloys: 50 } },
  { title: 'A Path Forward', text: 'Commit humanity to a path: enact your first doctrine.', hint: 'Path points come from research, events and expeditions. Open the Leader screen and enact a doctrine.',
    story: 'The council has decided what humanity will become. Not everyone agrees, but everyone will live with the choice.',
    done: s => !!s.paths?.chosen, reward: { components: 10 } },
  { title: 'Graveyard of Gods', text: 'Collect 30 Alien Salvage at your HQ.', hint: 'Clear the drones at a crash site, have an Engineer build a Salvage Yard on the wreck and route the salvage home.',
    story: 'The salvage bay is full of alien hull plates and coils of unknown metal. The engineers can barely sleep.',
    done: s => (hqOf(s)?.stock.salvage ?? 0) >= 30 || hasTech(s, 'x_analysis') },
  { title: 'Know Your Enemy', text: 'Research Xeno-Material Analysis.', hint: 'Technology → Alien Reverse-Engineering.',
    story: 'We understand how their alloys are made. The Vharr are not gods after all, just better engineers. For now.',
    done: s => hasTech(s, 'x_analysis'), reward: { components: 10 } },
  { title: 'Touch the Sky', text: 'Research Sub-Light Thrusters.', hint: 'Xeno-Analysis Labs speed this up enormously.',
    story: 'The test rig lifts off the pad on a column of blue fire and keeps climbing. The sky is ours to take back.',
    done: s => hasTech(s, 'p_thrusters') },
  { title: 'Eyes Above', text: 'Map another world from orbit with a Survey Probe.', hint: 'Build a Launch Complex, then a Survey Probe. Fly it to a world and leave it in orbit for a turn.',
    story: 'The probe beams back a whole world, mapped pole to pole, with ruins and resources no human has ever seen.',
    done: s => s.surveyed.some(b => b !== 'sol:terra') },
  { title: 'Haven', text: 'Found an orbital station.', hint: 'Research Orbital Construction; stock the Launch Complex settlement with materials, then "Found Station".',
    story: 'Haven Station turns slowly above the clouds. From its windows, the scars on Terra look almost healed.',
    done: s => playerSettlements(s).some(x => x.orbital) },
  { title: 'Children of Sol', text: 'Found a settlement on another world.', hint: 'Colony Landers settle mapped worlds. Luna and Mars are close.',
    story: 'Bootprints on new dust. Humanity is no longer a single-planet species, and no single bombardment can end us.',
    done: s => playerSettlements(s).some(x => !x.orbital && x.body !== 'sol:terra') },
  { title: 'Fold Space', text: 'Research the Fold Drive.', hint: 'Exotic matter comes from the Mothership anomaly on Terra and from anomalies elsewhere.',
    story: 'Space bends around the test sphere, then lets it go a light-year away. The stars are suddenly very close.',
    done: s => hasTech(s, 'p_ftl') },
  { title: 'We Are Not Alone', text: 'Make contact with 3 xeno factions.', hint: 'Fold Scouts chart systems and contact their inhabitants.',
    story: 'Three alien voices on the comms, three different futures. Some will be friends. Some will not.',
    done: s => Object.values(s.factions).filter(f => f.contacted).length >= 3 },
  { title: 'Borrowed Fire', text: 'Acquire 3 xeno technologies.', hint: 'Trade for them with an Accord, take them by conquest, or make a beaten enemy your vassal.',
    story: 'Alien science runs through our factories now. Whatever humanity becomes, it will not be what it was.',
    done: s => s.research.done.filter(t => t.startsWith('f_')).length >= 3 },
  { title: 'Destiny', text: 'Win: conquer the Vharr Throne, sign 5 star-faring Accords, or restore Terra.', hint: 'Three paths to victory.',
    story: 'It is done.', done: s => !!s.victory },
];

/** One objective per turn at most, so each gets its own moment. */
function checkObjectives(s: GameState) {
  if (s.objective < OBJECTIVES.length && OBJECTIVES[s.objective].done(s)) {
    const o = OBJECTIVES[s.objective];
    log(s, `✔ Objective complete: ${o.title}.`, 'good');
    if (o.reward) { const hq = hqOf(s); if (hq) for (const [r, v] of Object.entries(o.reward)) add(hq.stock, r as any, v as number); }
    s.objective++;
    gainXp(s, 25);
  }
}

// ------------------------------------------------------------ end of turn
/** Owners that act after the player, in order. */
export function aiOwners(s: GameState): string[] {
  const out: string[] = [];
  for (const f of FACTIONS) if (s.units.some(u => u.owner === f.id)) out.push(f.id);
  out.push('raiders', 'wild');
  return out;
}

export const OWNER_NAME = (s: GameState, o: string) =>
  o === 'player' ? 'Humanity' : o === 'raiders' ? 'Scavenger Raiders' : o === 'wild' ? 'Wildlife & Derelicts' : s.factions[o]?.contacted ? FACTION_MAP[o].name : 'Unknown Aliens';

export function endTurn(s: GameState) {
  if (s.victory || s.defeat) return;
  for (const o of aiOwners(s)) { emit({ k: 'phase', owner: o }); aiTurn(s, o); }
  spaceBattles(s);
  factionWarsTick(s);
  emit({ k: 'phase', owner: 'upkeep' });
  upkeep(s);
}

function upkeep(s: GameState) {
  for (const u of [...s.units]) if (u.loc.k === 'transit' || u.loc.k === 'ftl') advanceSpace(s, u);
  continueFtlConvoys(s);
  tickRoutes(s);
  poolNetworks(s);
  unitUpkeep(s);
  for (const st of [...s.settlements]) tickSettlement(s, st);
  settlePools(s);
  tickSociety(s);
  turretFire(s);
  overwatch(s);
  tickSatellites(s);
  tickFallout(s);
  tickResearch(s);
  // orbital surveys
  for (const u of s.units) {
    if (u.owner !== 'player' || u.loc.k !== 'orbit' || !UNIT_MAP[u.type].survey) continue;
    const b = uni(s).bodies[u.loc.body];
    if (!b.w || s.surveyed.includes(b.id)) continue;
    if (u.surveyed === b.id) { s.surveyed.push(b.id); addSites(s, b.id, 6); log(s, `🛰 ${b.name} mapped from orbit. Its whole surface is now charted, with 6 expedition sites for scouts to excavate.`, 'good'); }
    else u.surveyed = b.id;
  }
  for (const u of s.units) if (u.owner === 'player' && (u.loc.k === 'orbit' || u.loc.k === 'transit')) { const sys = uni(s).bodies[u.loc.k === 'orbit' ? u.loc.body : u.loc.to].system; if (!s.exploredSystems.includes(sys)) discoverSystem(s, sys); }
  if (hasTech(s, 'p_ftl')) for (const sys of s.exploredSystems) for (const n of uni(s).systems[sys].lanes) if (!s.knownSystems.includes(n)) s.knownSystems.push(n);
  tickDiplomacy(s);
  tickTreaties(s);
  tickProposals(s);
  checkContacts(s);
  const pop = s.settlements.filter(x => x.owner === 'player').reduce((a, x) => a + x.pop, 0);
  s.credits += pop * 0.2;
  s.turn++;
  // new player turn: restore movement, heal
  emit({ k: 'phase', owner: 'player' });
  for (const u of s.units) {
    if (u.owner !== 'player') continue;
    const inCity = u.loc.k === 'surf' && s.settlements.some(x => x.owner === 'player' && !x.orbital && x.body === (u.loc as any).body && x.c === (u.loc as any).c && x.r === (u.loc as any).r);
    if (!u.acted || inCity) {
      const before = u.hp;
      u.hp = Math.min(10, u.hp + (inCity ? 3 : 1) + getMods(s).regen + (u.fortified ? 1 : 0));   // fortified troops patch up faster
      if (u.hp > before && u.loc.k === 'surf') emit({ k: 'heal', unit: u.id, amount: Math.round((u.hp - before) * 10) / 10 });
    }
    u.mp = UNIT_MAP[u.type].mp; u.acted = false;
    if (u.orbitSat) u.mp = 0;   // parked satellites stay put
    if (u.loc.k === 'surf' && UNIT_MAP[u.type].cat !== 'space' && coverage(s, 'nav', u.loc.body, u.loc.c, u.loc.r)) u.mp += 1;   // satellite navigation
    if (u.route != null) { u.mp = 0; continue; }
    if (u.loc.k !== 'surf') continue;
    if (u.auto === 'explore') autoExplore(s, u);
    else if (u.auto === 'improve') autoImprove(s, u);
    else if (u.dest || u.waypoints?.length) continueOrders(s, u);
  }
  // field medics patch up everyone around them
  for (const m of s.units) {
    const heal = UNIT_MAP[m.type].medic; if (!heal || m.owner !== 'player' || m.loc.k !== 'surf') continue;
    const l = m.loc;
    for (const u of s.units) if (u.owner === 'player' && u.loc.k === 'surf' && u.loc.body === l.body && hexDist(u.loc, l) <= 1 && u.hp < 10 && !UNIT_MAP[u.type].robot) {
      const before = u.hp; u.hp = Math.min(10, u.hp + heal); emit({ k: 'heal', unit: u.id, amount: u.hp - before });
    }
  }
  refreshExplored(s);
  checkObjectives(s);
  tickEvents(s);
  if (pop < 0.5 && !s.settlements.some(x => x.owner === 'player' && x.pop > 0) && !s.units.some(u => u.owner === 'player' && UNIT_MAP[u.type].role === 'colony')) { s.defeat = true; log(s, 'The last human settlement has gone silent.', 'bad'); }
  const starAccords = FACTIONS.filter(f => f.starfaring && ['accord', 'alliance'].includes(s.factions[f.id].status)).length;
  if (starAccords >= 5 && !s.victory) s.victory = 'concord';
  const terraformers = s.settlements.filter(x => x.owner === 'player' && x.body === 'sol:terra').reduce((a, x) => a + x.buildings.filter(b => b.type === 'terraformer' && !b.left).length, 0);
  if (terraformers >= 5 && !s.victory) s.victory = 'restoration';
}

export function totalPop(s: GameState) { return s.settlements.filter(x => x.owner === 'player').reduce((a, x) => a + x.pop, 0); }
export { footprint, getSurface, TECHS };
