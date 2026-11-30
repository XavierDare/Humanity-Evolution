import type { Res, Stock } from '../data/types';
import { TECHS, TECH_MAP } from '../data/techs';
import {
  SITE_MAP, add, canAfford, getMods, hasTech, log, pay, rand, type GameState,
} from './state';
import { tickSite } from './economy';
import { tickRoute } from './logistics';
import { tickFactions, tickRegions } from './factions';
import { checkObjectives } from './objectives';
import { FACTION_MAP } from '../data/galaxy';

// ------------------------------------------------------------ megaprojects
export interface StageDef { name: string; desc: string; cost: Stock; tech: string; grants: string }
export const HAVEN_STAGES: StageDef[] = [
  { name: 'Core Module', desc: 'Pressurized core, reactor and command deck. Haven becomes a habitable base (and can become HQ).',
    cost: { alloys: 400, components: 100, fuel: 60 }, tech: 'p_orbital', grants: 'station_core' },
  { name: 'Habitat Ring', desc: 'Rotating ring: +60 housing.', cost: { alloys: 600, components: 150, water: 200 }, tech: 'c_hab', grants: 'station_ring' },
  { name: 'Orbital Tether', desc: 'Space elevator to the Great Salt Flats: haulers ride it to orbit in a day with zero risk.',
    cost: { alloys: 500, rare: 150, components: 200 }, tech: 'l_tether', grants: 'station_tether' },
  { name: 'Orbital Drydock', desc: 'A full shipyard on the station.', cost: { alloys: 800, components: 300, fuel: 100 }, tech: 'l_bulk', grants: 'station_drydock' },
];
export const RESTORE_STAGES: StageDef[] = [
  { name: 'Atmospheric Scrubbers', desc: 'Planet-scale scrubber towers.', cost: { alloys: 1500, components: 600, exotics: 60 }, tech: 's_restore', grants: '' },
  { name: 'Seeded Biomes', desc: 'Xeno-botanical seed banks spread across the wastes.', cost: { food: 2000, water: 2000, exotics: 90 }, tech: 's_restore', grants: '' },
];
export const projectStages = (id: string) => (id === 'haven' ? HAVEN_STAGES : RESTORE_STAGES);

function tickProjects(s: GameState, dt: number) {
  const m = getMods(s);
  if (hasTech(s, 'p_orbital') && !s.projects.some(p => p.id === 'haven')) {
    s.projects.push({ id: 'haven', site: 'haven', stage: 0, delivered: {} });
    log(s, 'Haven Station construction site established in Terra orbit. Ship materials there with Orbital Lifters.', 'story');
  }
  if (hasTech(s, 's_restore') && !s.projects.some(p => p.id === 'restore')) {
    s.projects.push({ id: 'restore', site: 'cheyenne', stage: 0, delivered: {} });
    log(s, 'Terra Restoration can begin. Deliver materials to Cheyenne Deep.', 'story');
  }
  for (const p of s.projects) {
    const stages = projectStages(p.id);
    const st = stages[p.stage];
    if (!st || !hasTech(s, st.tech)) continue;
    const site = s.sites[p.site];
    let done = true;
    for (const [r, need] of Object.entries(st.cost) as [Res, number][]) {
      const have = p.delivered[r] ?? 0;
      if (have >= need) continue;
      done = false;
      const take = Math.min(need - have, site.stock[r] ?? 0, 25 * m.constructionMult * dt);
      if (take > 0) { site.stock[r]! -= take; add(p.delivered, r, take); }
    }
    if (done) {
      log(s, `★ ${p.id === 'haven' ? 'Haven Station' : 'Terra Restoration'}: ${st.name} complete!`, 'story');
      if (st.grants) site.buildings[st.grants] = 1;
      if (p.id === 'haven' && p.stage === 0) {
        site.owned = true;
        site.pop = Math.max(site.pop, 2);
        add(site.stock, 'food', 60); add(site.stock, 'water', 60);
        log(s, 'Haven Station is habitable. Ship colonists up, or relocate your HQ there from its site panel.', 'story');
      }
      if (p.id === 'haven' && p.stage === 2) log(s, 'The Tether is live. Routes between the Great Salt Flats and Haven now use haulers, take one day and cannot be raided.', 'story');
      p.stage++;
      p.delivered = {};
      if (p.id === 'restore' && p.stage >= RESTORE_STAGES.length) s.victory = 'restoration';
    }
  }
}

// ------------------------------------------------------------ research
export function researchable(s: GameState, id: string): boolean {
  const t = TECH_MAP[id];
  return !!t && !t.faction && !hasTech(s, id) && t.prereqs.every(p => hasTech(s, p));
}

export function startResearch(s: GameState, id: string): string | null {
  const t = TECH_MAP[id];
  if (!researchable(s, id)) return 'Prerequisites not met';
  if (s.research.current === id) return null;
  const hq = s.sites[s.hq];
  if (t.resCost && !canAfford(hq.stock, t.resCost)) return `HQ (${SITE_MAP[s.hq].name}) lacks the required materials`;
  if (s.research.current) refundResearch(s);
  if (t.resCost) pay(hq.stock, t.resCost);
  s.research.current = id;
  s.research.progress = 0;
  s.research.queue = s.research.queue.filter(q => q !== id);
  return null;
}

function refundResearch(s: GameState) {
  const t = TECH_MAP[s.research.current!];
  if (t?.resCost) for (const [r, v] of Object.entries(t.resCost) as [Res, number][]) add(s.sites[s.hq].stock, r, v);
}

export function totalResearch(s: GameState) {
  let n = 0;
  for (const st of Object.values(s.sites)) if (st.owned) n += st.stats.research;
  return n;
}

function tickResearch(s: GameState, dt: number) {
  if (!s.research.current) {
    for (const q of s.research.queue) if (researchable(s, q) && !startResearch(s, q)) break;
  }
  const cur = s.research.current;
  if (!cur) return;
  s.research.progress += totalResearch(s) * dt;
  const t = TECH_MAP[cur];
  if (s.research.progress >= t.cost) {
    s.research.done.push(cur);
    s.research.current = null;
    s.research.progress = 0;
    log(s, `🔬 Research complete: ${t.name}. ${t.desc}`, 'good');
    onTech(s, cur);
  }
}

function onTech(s: GameState, id: string) {
  if (id === 'p_ftl') {
    for (const n of ['verdant', 'tidewell', 'merrow']) if (!s.knownSystems.includes(n)) s.knownSystems.push(n);
    log(s, 'The Fold Drive works. Long-range sensors detect three nearby star systems. Build a Fold Scout to survey them.', 'story');
  }
  if (id === 'x_analysis') log(s, 'Our scientists can finally read the alien alloys. Every wreck on Terra is now a library.', 'story');
  if (id === 'p_thrusters') log(s, 'For the first time since the Fall, a human ship can reach orbit. Build a Launch Complex.', 'story');
}

// ------------------------------------------------------------ claims
export function claimCheck(s: GameState, siteId: string): string | null {
  const d = SITE_MAP[siteId], st = s.sites[siteId];
  if (st.owned) return 'Already ours';
  if (d.faction) return 'Faction homeworld';
  if (siteId === 'haven') return 'Build via the Haven Station project';
  if (d.view !== 'terra' && d.view !== 'sol' && !s.surveyed.includes(d.view)) return 'System not surveyed';
  if (d.claimTech && !hasTech(s, d.claimTech)) return `Requires ${TECH_MAP[d.claimTech].name}`;
  if (d.claimCost && !canAfford(s.sites[s.hq].stock, d.claimCost)) return 'HQ lacks materials';
  if (s.sites[s.hq].pop < 5) return 'HQ needs at least 5 population to send settlers';
  return null;
}

export function claim(s: GameState, siteId: string): string | null {
  const err = claimCheck(s, siteId); if (err) return err;
  const d = SITE_MAP[siteId], st = s.sites[siteId];
  if (d.claimCost) pay(s.sites[s.hq].stock, d.claimCost);
  st.owned = true;
  st.buildings = { outpost: 1 };
  st.pop = 2;
  s.sites[s.hq].pop -= 2;
  st.stock = { food: 40, water: 40, scrap: 40, alloys: 20 };
  log(s, `New outpost founded at ${d.name}. It needs supplies — set up a route!`, 'good');
  return null;
}

export function relocateHQ(s: GameState, siteId: string): string | null {
  const st = s.sites[siteId];
  if (!st.owned) return 'Not ours';
  if (!Object.keys(st.buildings).some(b => b === 'bunker' || b === 'station_core')) return 'Needs a command facility';
  s.hq = siteId;
  log(s, `Headquarters relocated to ${SITE_MAP[siteId].name}.`, 'story');
  return null;
}

// ------------------------------------------------------------ events
function tickEvents(s: GameState) {
  if (s.day < s.nextEventDay) return;
  s.nextEventDay = s.day + 50 + Math.floor(rand(s) * 60);
  const terra = Object.values(s.sites).filter(x => x.owned && SITE_MAP[x.id].view === 'terra');
  const pick = <T,>(a: T[]) => a[Math.floor(rand(s) * a.length)];
  const roll = rand(s);
  if (roll < 0.25 && terra.length) {
    const t = pick(terra);
    const n = 2 + Math.floor(rand(s) * 4);
    t.pop += n;
    log(s, `👥 A band of ${n}k survivors staggers out of the wastes and reaches ${SITE_MAP[t.id].name}.`, 'good');
  } else if (roll < 0.45 && terra.length) {
    const t = pick(terra);
    add(t.stock, 'alloys', 40); add(t.stock, 'scrap', 40);
    log(s, `Scavengers near ${SITE_MAP[t.id].name} uncover a sealed pre-war depot (+40 alloys, +40 scrap).`, 'good');
  } else if (roll < 0.62) {
    s.regions.exclusion.notoriety += 15;
    log(s, '⚠ Dormant Vharr drones reactivate across the Exclusion Zone. Convoys there are in danger.', 'bad');
  } else if (roll < 0.78) {
    s.regions.ruins.notoriety += 15;
    log(s, '⚠ A warlord coalition rises in the ruined corridor, preying on caravans.', 'bad');
  } else if (roll < 0.9 && hasTech(s, 'p_thrusters')) {
    s.regions.terra_orbit.notoriety += 15;
    log(s, '⚠ Vharr kill-satellites wake up and begin hunting in Terra orbit.', 'bad');
  } else {
    add(s.sites[s.hq].stock, 'salvage', 15);
    log(s, 'A fragment of the alien fleet burns up in the atmosphere; recovery teams bring back 15 salvage.', 'good');
  }
}

// ------------------------------------------------------------ main tick
export function tick(s: GameState, dt = 1) {
  if (s.victory || s.defeat) return;
  s.day += dt;
  for (const st of Object.values(s.sites)) {
    if (st.owned || (st.id === 'haven' && hasTech(s, 'p_orbital'))) tickSite(s, st.id, dt);
  }
  for (const r of [...s.routes]) tickRoute(s, r, dt);
  tickProjects(s, dt);
  tickResearch(s, dt);
  tickFactions(s, dt);
  tickRegions(s, dt);
  let pop = 0;
  for (const st of Object.values(s.sites)) if (st.owned) pop += st.pop;
  s.credits += pop * 0.01 * dt;
  tickEvents(s);
  checkObjectives(s);
  if (pop < 0.5) { s.defeat = true; log(s, 'The last human settlement has gone silent. Humanity is extinct.', 'bad'); }
  // Concord victory: accords with five star-faring civilizations
  const starAccords = Object.entries(s.factions).filter(([id, f]) => f.status === 'accord' && FACTION_MAP[id].starfaring).length;
  if (starAccords >= 5 && !s.victory) s.victory = 'concord';
}
