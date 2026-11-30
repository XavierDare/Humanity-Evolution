import { SITE_MAP, add, hasTech, log, type GameState } from './state';
import type { Stock } from '../data/types';

export interface Objective {
  title: string;
  text: string;
  hint: string;
  done: (s: GameState) => boolean;
  reward?: Stock;
}

const owned = (s: GameState) => Object.values(s.sites).filter(x => x.owned);
const totalPop = (s: GameState) => owned(s).reduce((a, b) => a + b.pop, 0);

export const OBJECTIVES: Objective[] = [
  { title: 'Hold the Line', text: 'Keep Cheyenne Deep fed and watered and grow to 15k survivors.',
    hint: 'Build Solar Arrays for power, and a Scrap Recycler so the Scavenger Camp feeds alloy production.',
    done: s => totalPop(s) >= 15 && !s.sites.cheyenne.stats.starving, reward: { alloys: 40 } },
  { title: 'Beyond the Blast Doors', text: 'Found an outpost on Terra and supply it with a hauler route.',
    hint: 'Select a site on the Terra map and click "Found Outpost". Then open Logistics → New Route.',
    done: s => owned(s).some(x => SITE_MAP[x.id].view === 'terra' && x.id !== 'cheyenne') && s.routes.some(r => r.stats.trips > 0),
    reward: { scrap: 50 } },
  { title: 'Graveyard of Gods', text: 'Claim Crash Site Kappa and bring 30 Alien Salvage home to your HQ.',
    hint: 'Kappa is in the Exclusion Zone: escort your haulers with Gun-Trucks or station a patrol there.',
    done: s => (s.sites[s.hq].stock.salvage ?? 0) >= 30 || hasTech(s, 'x_analysis') },
  { title: 'Know Your Enemy', text: 'Research Xeno-Material Analysis.', hint: 'Research panel → Alien Reverse-Engineering.',
    done: s => hasTech(s, 'x_analysis'), reward: { components: 10 } },
  { title: 'Touch the Sky', text: 'Research Sub-Light Thrusters.', hint: 'Requires Drive Core Reverse-Engineering. Build Xeno-Analysis Labs to speed this up.',
    done: s => hasTech(s, 'p_thrusters') },
  { title: 'Haven', text: 'Complete the Core Module of Haven Station.',
    hint: 'Build a Launch Complex (Salt Flats is ideal), build Orbital Lifters, and route alloys, components and fuel to Haven.',
    done: s => s.sites.haven.owned },
  { title: 'The Tether', text: 'Complete the Orbital Tether.', hint: 'Requires Orbital Tether Engineering and owning the Great Salt Flats.',
    done: s => !!s.sites.haven.buildings.station_tether },
  { title: 'Children of Sol', text: 'Found a colony elsewhere in the Sol system.', hint: 'Luna is the easiest: research Lunar Settlement.',
    done: s => owned(s).some(x => SITE_MAP[x.id].view === 'sol' && x.id !== 'haven') },
  { title: 'Fold Space', text: 'Research the Fold Drive.', hint: 'You will need Fold-Space Theory, exotic matter (Mothership debris, Jupiter) and Bulk Freight Logistics.',
    done: s => hasTech(s, 'p_ftl') },
  { title: 'We Are Not Alone', text: 'Make contact with 3 xeno factions.', hint: 'Build Fold Scouts and survey systems from the Galaxy map.',
    done: s => Object.values(s.factions).filter(f => f.contacted).length >= 3 },
  { title: 'Borrowed Fire', text: 'Acquire 3 xeno technologies.',
    hint: 'Study (Observation Posts on colonies in their system), Trade (routes to their homeworld), Diplomacy (envoys → accord), or Occupation.',
    done: s => s.research.done.filter(t => t.startsWith('f_')).length >= 3 },
  { title: 'Destiny', text: 'Win: occupy the Vharr Throne, sign Accords with 5 star-faring powers, or restore Terra.',
    hint: 'Three paths to victory. Choose yours.', done: s => !!s.victory },
];

export function checkObjectives(s: GameState) {
  while (s.objective < OBJECTIVES.length && OBJECTIVES[s.objective].done(s)) {
    const o = OBJECTIVES[s.objective];
    log(s, `✔ Objective complete: ${o.title}.`, 'good');
    if (o.reward) {
      for (const [r, v] of Object.entries(o.reward)) add(s.sites[s.hq].stock, r as any, v as number);
      log(s, `Reward delivered to HQ: ${Object.entries(o.reward).map(([r, v]) => `${v} ${r}`).join(', ')}.`, 'good');
    }
    s.objective++;
  }
}
