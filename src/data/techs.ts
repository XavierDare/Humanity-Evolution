import type { Mods, Stock } from './types';

export type Branch = 'survival' | 'xenotech' | 'propulsion' | 'weapons' | 'energy' | 'logistics' | 'colonization' | 'xeno';

export const BRANCH_INFO: Record<Branch, { name: string; color: string }> = {
  survival:     { name: 'Survival & Industry', color: '#8fd16a' },
  xenotech:     { name: 'Alien Reverse-Engineering', color: '#3ef0c0' },
  propulsion:   { name: 'Propulsion', color: '#ff8a4c' },
  weapons:      { name: 'Weapons', color: '#ff5f5f' },
  energy:       { name: 'Power', color: '#ffd166' },
  logistics:    { name: 'Logistics', color: '#5fb8ff' },
  colonization: { name: 'Colonization', color: '#d58cff' },
  xeno:         { name: 'Xeno Technologies', color: '#ff5fd2' },
};

export interface TechDef {
  id: string;
  name: string;
  branch: Branch;
  cost: number;          // research points
  resCost?: Stock;       // materials paid from HQ stockpile when research starts
  prereqs: string[];
  desc: string;
  mods?: Partial<Mods>;  // additive deltas
  /** Faction-exclusive: cannot be researched, only acquired from the faction. */
  faction?: string;
}

export const TECHS: TechDef[] = [
  // ---- Survival & industry ----
  { id: 's_hydro', name: 'Sealed Hydroponics', branch: 'survival', cost: 40, prereqs: [], desc: '+30% food.', mods: { foodMult: 0.3 } },
  { id: 's_purify', name: 'Rad-Scrub Purification', branch: 'survival', cost: 40, prereqs: [], desc: '+30% water.', mods: { waterMult: 0.3 } },
  { id: 's_salvage', name: 'Systematic Salvage', branch: 'survival', cost: 60, prereqs: [], desc: '+40% scrap, +20% alien salvage.', mods: { scrapMult: 0.4, salvageMult: 0.2 } },
  { id: 's_mining', name: 'Deep Core Sampling', branch: 'survival', cost: 70, prereqs: [], desc: 'Unlocks Rare Earth Extractor. +20% ore.', mods: { oreMult: 0.2 } },
  { id: 's_fab', name: 'Micro-Fabrication', branch: 'survival', cost: 90, prereqs: ['s_mining'], desc: 'Unlocks the Micro-Fabricator (components).' },
  { id: 's_medical', name: 'Field Medicine', branch: 'survival', cost: 80, prereqs: ['s_hydro'], desc: '+50% population growth.', mods: { growthMult: 0.5 } },
  { id: 's_automation', name: 'Industrial Automation', branch: 'survival', cost: 300, resCost: { components: 40 }, prereqs: ['s_fab'], desc: 'Buildings need 25% fewer workers.', mods: { workerMult: -0.25 } },
  { id: 's_arcology', name: 'Arcology Design', branch: 'survival', cost: 500, prereqs: ['s_automation', 'c_hab'], desc: '+40% housing everywhere.', mods: { housingMult: 0.4 } },
  { id: 's_restore', name: 'Terra Restoration Theory', branch: 'survival', cost: 4000, resCost: { exotics: 50, components: 200 }, prereqs: ['e_fusion', 'f_myrrhani'],
    desc: 'Atmospheric scrubbers and seeded biomes. Unlocks the Terra Restoration megaproject (victory).' },

  // ---- Alien reverse-engineering ----
  { id: 'x_analysis', name: 'Xeno-Material Analysis', branch: 'xenotech', cost: 60, resCost: { salvage: 20 }, prereqs: [],
    desc: 'Unlocks the Xeno-Analysis Lab. The first step to understanding what destroyed us.' },
  { id: 'x_alloys', name: 'Alien Alloy Replication', branch: 'xenotech', cost: 160, resCost: { salvage: 40 }, prereqs: ['x_analysis'],
    desc: '+30% alloys, +15% hull strength.', mods: { alloyMult: 0.3, hullMult: 0.15 } },
  { id: 'x_drive', name: 'Drive Core Reverse-Engineering', branch: 'xenotech', cost: 220, resCost: { salvage: 60 }, prereqs: ['x_analysis'],
    desc: 'We finally understand how their landers flew. Prerequisite to sub-light thrusters.' },
  { id: 'x_power', name: 'Captured Power Cell Study', branch: 'xenotech', cost: 220, resCost: { salvage: 60 }, prereqs: ['x_analysis'],
    desc: '+15% energy. Prerequisite to fusion and energy weapons.', mods: { energyMult: 0.15 } },
  { id: 'x_shields', name: 'Deflector Theory', branch: 'xenotech', cost: 500, resCost: { salvage: 100 }, prereqs: ['x_power'],
    desc: 'Crude deflectors for our ships: +30% hull.', mods: { hullMult: 0.3 } },
  { id: 'x_fold', name: 'Fold-Space Theory', branch: 'xenotech', cost: 1200, resCost: { salvage: 200, exotics: 10 }, prereqs: ['x_drive', 'x_power'],
    desc: 'The physics behind their jump drives. Requires salvage from the Mothership debris and exotic matter.' },

  // ---- Propulsion ----
  { id: 'p_thrusters', name: 'Sub-Light Thrusters', branch: 'propulsion', cost: 300, resCost: { salvage: 40, components: 20 }, prereqs: ['x_drive'],
    desc: 'Unlocks Launch Complex, Orbital Lifters, Corvettes and the Electrolysis Refinery.' },
  { id: 'p_orbital', name: 'Orbital Construction', branch: 'propulsion', cost: 350, resCost: { components: 30 }, prereqs: ['p_thrusters'],
    desc: 'Begin construction of Haven Station in Terra orbit.' },
  { id: 'p_torch', name: 'Fusion Torch Drives', branch: 'propulsion', cost: 700, resCost: { components: 60, fuel: 40 }, prereqs: ['p_thrusters', 'e_fusion'],
    desc: '+60% space travel speed.', mods: { spaceSpeedMult: 0.6 } },
  { id: 'p_ftl', name: 'Fold Drive', branch: 'propulsion', cost: 2000, resCost: { exotics: 30, components: 120 }, prereqs: ['x_fold', 'l_bulk'],
    desc: 'Faster-than-light travel. Opens the galaxy: Fold Freighters, Frigates, Scouts, Observation Posts.' },
  { id: 'p_ftl2', name: 'Stable Fold Corridors', branch: 'propulsion', cost: 2500, resCost: { exotics: 40 }, prereqs: ['p_ftl'],
    desc: '+60% FTL speed.', mods: { ftlSpeedMult: 0.6 } },

  // ---- Weapons (human kinetic tradition + reverse-engineered energy) ----
  { id: 'w_md1', name: 'Mass Driver I: Coilguns', branch: 'weapons', cost: 80, prereqs: [], desc: '+40% ballistic damage.', mods: { ballisticMult: 0.4 } },
  { id: 'w_md2', name: 'Mass Driver II: Railguns', branch: 'weapons', cost: 400, resCost: { components: 30 }, prereqs: ['w_md1', 's_fab'],
    desc: '+50% ballistic damage.', mods: { ballisticMult: 0.5 } },
  { id: 'w_penetrator', name: 'Tungsten Penetrators', branch: 'weapons', cost: 600, resCost: { rare: 40 }, prereqs: ['w_md2'],
    desc: 'Kinetic rounds punch through shields: ballistic shield penalty halved.', mods: { shieldPierce: 0.5 } },
  { id: 'w_md3', name: 'Mass Driver III: Spinal Mounts', branch: 'weapons', cost: 1800, resCost: { components: 120 }, prereqs: ['w_penetrator', 'p_ftl'],
    desc: '+80% ballistic damage. Unlocks the Dreadnought.', mods: { ballisticMult: 0.8 } },
  { id: 'w_laser', name: 'Pulse Lasers', branch: 'weapons', cost: 450, resCost: { salvage: 60 }, prereqs: ['x_power'],
    desc: 'Energy weapons come online for all escorts.', mods: { energyWeapons: 1 } },
  { id: 'w_plasma', name: 'Plasma Lances', branch: 'weapons', cost: 1400, resCost: { salvage: 120, exotics: 10 }, prereqs: ['w_laser', 'e_fusion'],
    desc: '+70% energy weapon damage.', mods: { energyWeaponMult: 0.7 } },
  { id: 'w_pd', name: 'Point Defense Grid', branch: 'weapons', cost: 500, prereqs: ['w_md1', 's_fab'],
    desc: 'Escorts take 40% fewer losses.', mods: { escortLossMult: -0.4 } },

  // ---- Power ----
  { id: 'e_solar', name: 'Photovoltaic Restoration', branch: 'energy', cost: 50, prereqs: [], desc: '+50% solar output.', mods: { solarMult: 0.5 } },
  { id: 'e_fission', name: 'Fission Recommissioning', branch: 'energy', cost: 140, prereqs: ['e_solar'], desc: 'Unlocks Fission Plants.' },
  { id: 'e_fusion', name: 'Fusion Ignition', branch: 'energy', cost: 800, resCost: { salvage: 80, components: 40 }, prereqs: ['e_fission', 'x_power'],
    desc: 'Unlocks Fusion Reactors.' },
  { id: 'e_grid', name: 'Superconducting Grid', branch: 'energy', cost: 600, resCost: { rare: 30 }, prereqs: ['e_fission', 's_fab'], desc: '+25% energy.', mods: { energyMult: 0.25 } },
  { id: 'e_exotic', name: 'Exotic Matter Containment', branch: 'energy', cost: 900, resCost: { salvage: 120 }, prereqs: ['e_fusion'],
    desc: 'Unlocks Exotic Matter Taps at anomaly sites.' },

  // ---- Logistics ----
  { id: 'l_convoy', name: 'Convoy Doctrine', branch: 'logistics', cost: 60, prereqs: [], desc: '+30% escort effectiveness.', mods: { escortMult: 0.3 } },
  { id: 'l_tracking', name: 'Black-Box Cargo Tracking', branch: 'logistics', cost: 120, prereqs: ['l_convoy'], desc: 'Recover 30% of stolen cargo.', mods: { stolenRecovery: 0.3 } },
  { id: 'l_distcenter', name: 'Distribution Centers', branch: 'logistics', cost: 160, prereqs: ['l_convoy'], desc: 'Unlocks Distribution Centers: many docks, fast loading.' },
  { id: 'l_container', name: 'Containerization', branch: 'logistics', cost: 200, prereqs: ['l_distcenter'], desc: '+30% cargo capacity.', mods: { cargoMult: 0.3 } },
  { id: 'l_sensors', name: 'Convoy Sensor Nets', branch: 'logistics', cost: 300, resCost: { components: 20 }, prereqs: ['l_convoy', 's_fab'],
    desc: 'Spot ambushes early: -25% raid chance.', mods: { raidChanceMult: -0.25 } },
  { id: 'l_tether', name: 'Orbital Tether Engineering', branch: 'logistics', cost: 600, resCost: { rare: 40, components: 40 }, prereqs: ['p_orbital', 'x_alloys'],
    desc: 'Unlocks the Tether stage of Haven Station: cheap, safe Terra-to-orbit cargo.' },
  { id: 'l_bulk', name: 'Bulk Freight Logistics', branch: 'logistics', cost: 500, resCost: { components: 40 }, prereqs: ['p_thrusters', 'l_container'],
    desc: 'Unlocks Shipyards and Bulk Freighters.' },
  { id: 'l_ai', name: 'Logistics Coordination AI', branch: 'logistics', cost: 900, resCost: { components: 80 }, prereqs: ['l_sensors', 's_automation'],
    desc: '+100% loading speed, -15% raid chance, +20% patrol effect.', mods: { loadMult: 1, raidChanceMult: -0.15, patrolMult: 0.2 } },
  { id: 'l_jump', name: 'Fold Freight Networks', branch: 'logistics', cost: 1800, resCost: { exotics: 20 }, prereqs: ['p_ftl', 'l_ai'],
    desc: '+40% cargo capacity, +30% trade income.', mods: { cargoMult: 0.4, tradeMult: 0.3 } },
  { id: 'l_qwarehouse', name: 'Compressed Storage', branch: 'logistics', cost: 1200, resCost: { exotics: 10 }, prereqs: ['l_ai', 'e_exotic'],
    desc: '+100% storage everywhere.', mods: { storageMult: 1 } },

  // ---- Colonization ----
  { id: 'c_hab', name: 'Pressurized Habitats', branch: 'colonization', cost: 350, resCost: { components: 20 }, prereqs: ['p_thrusters'], desc: 'Unlocks Hab Modules.' },
  { id: 'c_luna', name: 'Lunar Settlement', branch: 'colonization', cost: 400, prereqs: ['c_hab'], desc: 'Claim moons of Sol (Luna, Europa, Titan).' },
  { id: 'c_mars', name: 'Martian Settlement', branch: 'colonization', cost: 600, prereqs: ['c_hab', 'p_orbital'], desc: 'Claim rocky planets in Sol (Mars, Mercury).' },
  { id: 'c_belt', name: 'Asteroid Mining', branch: 'colonization', cost: 600, resCost: { components: 30 }, prereqs: ['c_luna'], desc: 'Claim asteroids; unlocks Asteroid Mining Rigs.' },
  { id: 'c_outer', name: 'Outer System Habitats', branch: 'colonization', cost: 900, resCost: { fuel: 60 }, prereqs: ['c_belt', 'p_torch'], desc: 'Claim gas giants; unlocks Gas Giant Harvesters.' },
  { id: 'c_exo', name: 'Exo-Colony Protocols', branch: 'colonization', cost: 1500, prereqs: ['p_ftl'], desc: 'Claim worlds in other star systems.' },
];

export const TECH_MAP: Record<string, TechDef> = Object.fromEntries(TECHS.map(t => [t.id, t]));
