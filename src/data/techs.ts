import type { Mods, Stock } from './types';
import { RESEARCH_PACE } from './balance';
import { ARTIFACTS } from './progression';

export type Branch = 'survival' | 'military' | 'xenotech' | 'propulsion' | 'weapons' | 'energy' | 'logistics' | 'colonization' | 'xeno' | 'artifact' | 'terraform';

export const BRANCH_INFO: Record<Branch, { name: string; color: string }> = {
  survival:     { name: 'Survival & Industry', color: '#8fd16a' },
  military:     { name: 'Armor & Robotics', color: '#c9a46a' },
  xenotech:     { name: 'Alien Reverse-Engineering', color: '#3ef0c0' },
  propulsion:   { name: 'Propulsion', color: '#ff8a4c' },
  weapons:      { name: 'Weapons', color: '#ff5f5f' },
  energy:       { name: 'Power', color: '#ffd166' },
  logistics:    { name: 'Logistics', color: '#5fb8ff' },
  colonization: { name: 'Colonization', color: '#d58cff' },
  xeno:         { name: 'Xeno Technologies', color: '#ff5fd2' },
  artifact:     { name: 'Artifacts', color: '#f0c674' },
  terraform:    { name: 'Terraforming', color: '#7fd4a0' },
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
  /** Artifact technology: researchable only once an expedition has recovered this artifact. */
  artifact?: string;
}

export const TECHS: TechDef[] = [
  // ---- Survival & industry ----
  { id: 's_hydro', name: 'Sealed Hydroponics', branch: 'survival', cost: 15, prereqs: [], desc: '+30% food. Engineers can plant Xeno-Orchards on wild flora.', mods: { foodMult: 0.3 } },
  { id: 's_purify', name: 'Rad-Scrub Purification', branch: 'survival', cost: 15, prereqs: [], desc: '+30% water. Engineers can drill Deep Wells on aquifers.', mods: { waterMult: 0.3 } },
  { id: 's_salvage', name: 'Systematic Salvage', branch: 'survival', cost: 20, prereqs: [], desc: '+40% scrap, +20% alien salvage.', mods: { scrapMult: 0.4, salvageMult: 0.2 } },
  { id: 's_mining', name: 'Deep Core Sampling', branch: 'survival', cost: 25, prereqs: [], desc: '+20% ore, +20% rare earths.', mods: { oreMult: 0.2, rareMult: 0.2 } },
  { id: 's_fab', name: 'Micro-Fabrication', branch: 'survival', cost: 30, prereqs: ['s_mining'], desc: 'Unlocks the Micro-Fabricator (components).' },
  { id: 's_naval', name: 'Naval Engineering', branch: 'survival', cost: 20, prereqs: [], desc: 'Unlocks the Naval Dock, Patrol Boats and Cargo Barges.' },
  { id: 's_hover', name: 'Hover Drives', branch: 'survival', cost: 150, resCost: { components: 20 }, prereqs: ['s_naval', 's_fab'], desc: 'Unlocks the amphibious Hover APC.' },
  { id: 's_medical', name: 'Field Medicine', branch: 'survival', cost: 25, prereqs: ['s_hydro'], desc: '+50% population growth. Unlocks the Memorial of the Fallen wonder.', mods: { growthMult: 0.5 } },
  { id: 's_automation', name: 'Industrial Automation', branch: 'survival', cost: 100, resCost: { components: 40 }, prereqs: ['s_fab'], desc: 'Buildings need 25% fewer workers.', mods: { workerMult: -0.25 } },
  { id: 's_arcology', name: 'Arcology Design', branch: 'survival', cost: 165, prereqs: ['s_automation', 'c_hab'], desc: '+40% housing everywhere.', mods: { housingMult: 0.4 } },
  { id: 's_restore', name: 'Terra Restoration Theory', branch: 'survival', cost: 1335, resCost: { exotics: 50, components: 200 }, prereqs: ['e_fusion', 'f_myrrhani'],
    desc: 'Unlocks Atmospheric Terraformers. Five on Terra restore the planet (victory).' },

  // ---- Alien reverse-engineering ----
  { id: 'x_analysis', name: 'Xeno-Material Analysis', branch: 'xenotech', cost: 20, resCost: { salvage: 20 }, prereqs: [],
    desc: 'Unlocks the Xeno-Analysis Lab. The first step to understanding what destroyed us. Unlocks the Deep Archive wonder.' },
  { id: 'x_alloys', name: 'Alien Alloy Replication', branch: 'xenotech', cost: 55, resCost: { salvage: 40 }, prereqs: ['x_analysis'],
    desc: '+30% alloys, +15% hull strength.', mods: { alloyMult: 0.3, hullMult: 0.15 } },
  { id: 'x_drive', name: 'Drive Core Reverse-Engineering', branch: 'xenotech', cost: 75, resCost: { salvage: 60 }, prereqs: ['x_analysis'],
    desc: 'We finally understand how their landers flew. Prerequisite to sub-light thrusters.' },
  { id: 'x_power', name: 'Captured Power Cell Study', branch: 'xenotech', cost: 75, resCost: { salvage: 60 }, prereqs: ['x_analysis'],
    desc: '+15% energy. Prerequisite to fusion and energy weapons.', mods: { energyMult: 0.15 } },
  { id: 'x_shields', name: 'Deflector Theory', branch: 'xenotech', cost: 165, resCost: { salvage: 100 }, prereqs: ['x_power'],
    desc: 'Crude deflectors for our ships: +30% hull.', mods: { hullMult: 0.3 } },
  { id: 'x_fold', name: 'Fold-Space Theory', branch: 'xenotech', cost: 400, resCost: { salvage: 200, exotics: 10 }, prereqs: ['x_drive', 'x_power'],
    desc: 'The physics behind their jump drives. Requires salvage from the Mothership debris and exotic matter.' },

  // ---- Propulsion ----
  { id: 'p_thrusters', name: 'Sub-Light Thrusters', branch: 'propulsion', cost: 100, resCost: { salvage: 40, components: 20 }, prereqs: ['x_drive'],
    desc: 'Unlocks the Launch Complex, Survey Probes, Orbital Lifters, Corvettes and the Electrolysis Refinery.' },
  { id: 'o_sats', name: 'Orbital Satellites', branch: 'propulsion', cost: 90, resCost: { components: 15 }, prereqs: ['p_thrusters'], desc: 'Unlocks Solar Collector, Communications and Weather satellites, launched by any city into orbit of its own world and parked over any hex there.' },
  { id: 'o_spy', name: 'Orbital Reconnaissance', branch: 'propulsion', cost: 110, prereqs: ['o_sats'], desc: 'Unlocks the Reconnaissance Satellite: full vision of the area beneath it.' },
  { id: 'o_nav', name: 'Satellite Navigation', branch: 'propulsion', cost: 110, prereqs: ['o_sats'], desc: 'Unlocks the Navigation Satellite: +1 movement for ground units beneath it.' },
  { id: 'o_station', name: 'Station-Keeping Thrusters', branch: 'propulsion', cost: 140, prereqs: ['o_sats'], desc: 'Satellites carry 50% more fuel and stay up longer.' },
  { id: 'p_orbital', name: 'Orbital Construction', branch: 'propulsion', cost: 115, resCost: { components: 30 }, prereqs: ['p_thrusters'],
    desc: 'Found orbital stations above any world where you have a Launch Complex.' },
  { id: 'p_torch', name: 'Fusion Torch Drives', branch: 'propulsion', cost: 235, resCost: { components: 60, fuel: 40 }, prereqs: ['p_thrusters', 'e_fusion'],
    desc: '+60% space travel speed.', mods: { spaceSpeedMult: 0.6 } },
  { id: 'p_ftl', name: 'Fold Drive', branch: 'propulsion', cost: 665, resCost: { exotics: 30, components: 120 }, prereqs: ['x_fold', 'l_bulk'],
    desc: 'Faster-than-light travel: Fold Drive Yards, Fold Scouts, Freighters and Frigates, Observation Posts.' },
  { id: 'p_ftl2', name: 'Stable Fold Corridors', branch: 'propulsion', cost: 835, resCost: { exotics: 40 }, prereqs: ['p_ftl'],
    desc: '+60% FTL speed.', mods: { ftlSpeedMult: 0.6 } },

  // ---- Weapons (human kinetic tradition + reverse-engineered energy) ----
  { id: 'w_md1', name: 'Mass Driver I: Coilguns', branch: 'weapons', cost: 25, prereqs: [], desc: '+40% ballistic damage.', mods: { ballisticMult: 0.4 } },
  { id: 'w_md2', name: 'Mass Driver II: Railguns', branch: 'weapons', cost: 135, resCost: { components: 30 }, prereqs: ['w_md1', 's_fab'],
    desc: '+50% ballistic damage. Unlocks Missile Batteries.', mods: { ballisticMult: 0.5 } },
  { id: 'w_penetrator', name: 'Tungsten Penetrators', branch: 'weapons', cost: 200, resCost: { rare: 40 }, prereqs: ['w_md2'],
    desc: 'Kinetic rounds punch through shields: ballistic shield penalty halved.', mods: { shieldPierce: 0.5 } },
  { id: 'w_md3', name: 'Mass Driver III: Spinal Mounts', branch: 'weapons', cost: 600, resCost: { components: 120 }, prereqs: ['w_penetrator', 'p_ftl'],
    desc: '+80% ballistic damage. Unlocks the Dreadnought.', mods: { ballisticMult: 0.8 } },
  { id: 'w_laser', name: 'Pulse Lasers', branch: 'weapons', cost: 150, resCost: { salvage: 60 }, prereqs: ['x_power'],
    desc: 'Energy weapons come online for all combat units.', mods: { energyWeapons: 1 } },
  { id: 'w_plasma', name: 'Plasma Lances', branch: 'weapons', cost: 465, resCost: { salvage: 120, exotics: 10 }, prereqs: ['w_laser', 'e_fusion'],
    desc: '+70% energy weapon damage.', mods: { energyWeaponMult: 0.7 } },
  { id: 'w_pd', name: 'Point Defense Grid', branch: 'weapons', cost: 165, prereqs: ['w_md1', 's_fab'],
    desc: 'Convoy vehicles take 40% less damage.', mods: { escortLossMult: -0.4 } },

  // ---- Armor & Robotics (modern-era start: the army that survived still has its doctrine) ----
  { id: 'm_armor1', name: 'Ceramic Body Armor', branch: 'military', cost: 30, prereqs: [], desc: 'Trauma plates for every soldier: +25% infantry defense.', mods: { infantryArmor: 0.25 } },
  { id: 'm_veh1', name: 'Composite Vehicle Armor', branch: 'military', cost: 40, prereqs: [], desc: 'Bolt-on composite panels: +25% vehicle defense.', mods: { vehicleArmor: 0.25 } },
  { id: 'm_marksman', name: 'Designated Marksmen', branch: 'military', cost: 30, prereqs: [], desc: 'Long-range optics and match-grade rifles. Unlocks the Sniper Team (reaches 2 hexes).' },
  { id: 'm_crew', name: 'Crew-Served Weapons', branch: 'military', cost: 40, prereqs: [], desc: 'Tripod machine guns and anti-armor launchers. Unlocks the Heavy Weapons Team.' },
  { id: 'm_nbc', name: 'NBC Protective Suits', branch: 'military', cost: 35, prereqs: [], desc: 'Sealed suits and filters: infantry take 70% less fallout damage.', mods: { radProtectInf: 0.7 } },
  { id: 'm_sealed', name: 'Sealed Crew Cabins', branch: 'military', cost: 50, prereqs: ['m_veh1'], desc: 'Overpressure cabins and scrubbers: vehicles are immune to fallout.', mods: { radProtectVeh: 1 } },
  { id: 'm_motor', name: 'Motor Pool', branch: 'military', cost: 20, prereqs: [], desc: 'Get the old trucks running again. Unlocks the Scout Rover and the Gun Truck.' },
  { id: 'm_apc', name: 'Armored Transports', branch: 'military', cost: 50, prereqs: ['m_motor'], desc: 'Unlocks the Armored Personnel Carrier (carries two squads).' },
  { id: 'm_uav', name: 'Recon Drones', branch: 'military', cost: 60, prereqs: ['m_motor'], desc: 'Unlocks the Recon Drone: a fast, far-seeing flying scout.' },
  { id: 'm_tiltrotor', name: 'Tiltrotor Airlift', branch: 'military', cost: 110, prereqs: ['m_aviation'], desc: 'Unlocks the Tiltrotor Transport: flies two infantry squads over any terrain.' },
  { id: 'm_artillery', name: 'Field Artillery', branch: 'military', cost: 35, prereqs: ['m_motor'], desc: 'Unlocks the Self-Propelled Howitzer.' },
  { id: 'm_aviation', name: 'Rotorcraft Restoration', branch: 'military', cost: 45, prereqs: ['m_veh1'], desc: 'Unlocks the Attack Helicopter: fast, crosses water, above the fallout.' },
  { id: 'm_armor2', name: 'Liquid Armor Weave', branch: 'military', cost: 110, resCost: { components: 15 }, prereqs: ['m_armor1', 's_fab'], desc: '+30% infantry defense.', mods: { infantryArmor: 0.3 } },
  { id: 'm_veh2', name: 'Reactive Armor', branch: 'military', cost: 120, resCost: { components: 20 }, prereqs: ['m_veh1', 's_fab'], desc: 'Explosive reactive tiles: +30% vehicle defense.', mods: { vehicleArmor: 0.3 } },
  { id: 'm_nbc2', name: 'Rad-Purge Medicine', branch: 'military', cost: 90, prereqs: ['m_nbc', 's_medical'], desc: 'Field chelation and stem-cell kits: infantry are fully protected from fallout.', mods: { radProtectInf: 0.3 } },
  { id: 'm_armor3', name: 'Alien-Alloy Plating', branch: 'military', cost: 220, resCost: { salvage: 40 }, prereqs: ['m_armor2', 'm_veh2', 'x_alloys'], desc: 'Vharr alloys in every plate: +30% infantry and vehicle defense.', mods: { infantryArmor: 0.3, vehicleArmor: 0.3 } },
  { id: 'r_drones', name: 'Combat Drones', branch: 'military', cost: 70, resCost: { components: 10 }, prereqs: ['s_fab'], desc: 'Unlocks Combat Drone Swarms: cheap, fast, powered robots.' },
  { id: 'r_robots', name: 'Robotic Infantry', branch: 'military', cost: 180, resCost: { components: 30 }, prereqs: ['r_drones', 's_automation'], desc: 'Unlocks Robot Infantry: tough, radiation-proof, run on power instead of food.' },
  { id: 'r_ai', name: 'Autonomous Combat AI', branch: 'military', cost: 260, resCost: { components: 40 }, prereqs: ['r_robots'], desc: '+40% attack for all robotic units.', mods: { robotMult: 0.4 } },
  { id: 'r_mech', name: 'Battle Mechs', branch: 'military', cost: 400, resCost: { components: 80, rare: 30 }, prereqs: ['r_ai', 'x_alloys'], desc: 'Unlocks the Battle Mech: a walking fortress.' },

  // ---- Power ----
  { id: 'e_solar', name: 'Photovoltaic Restoration', branch: 'energy', cost: 15, prereqs: [], desc: '+50% solar output. Engineers can lay Solar Fields on open ground.', mods: { solarMult: 0.5 } },
  { id: 'e_fission', name: 'Fission Recommissioning', branch: 'energy', cost: 45, prereqs: ['e_solar'], desc: 'Unlocks Fission Plants.' },
  { id: 'e_fusion', name: 'Fusion Ignition', branch: 'energy', cost: 265, resCost: { salvage: 80, components: 40 }, prereqs: ['e_fission', 'x_power'],
    desc: 'Unlocks Fusion Reactors.' },
  { id: 'e_grid', name: 'Superconducting Grid', branch: 'energy', cost: 200, resCost: { rare: 30 }, prereqs: ['e_fission', 's_fab'], desc: '+25% energy.', mods: { energyMult: 0.25 } },
  { id: 'e_exotic', name: 'Exotic Matter Containment', branch: 'energy', cost: 300, resCost: { salvage: 120 }, prereqs: ['e_fusion'],
    desc: 'Unlocks Exotic Matter Taps on anomalies.' },

  // ---- Logistics ----
  { id: 'l_convoy', name: 'Convoy Doctrine', branch: 'logistics', cost: 20, prereqs: [], desc: '+30% convoy armor. Unlocks Roads for Engineers.', mods: { escortMult: 0.3 } },
  { id: 'l_tracking', name: 'Black-Box Cargo Tracking', branch: 'logistics', cost: 40, prereqs: ['l_convoy'], desc: 'Recover 30% of stolen cargo.', mods: { stolenRecovery: 0.3 } },
  { id: 'l_distcenter', name: 'Distribution Centers', branch: 'logistics', cost: 55, prereqs: ['l_convoy'], desc: 'Unlocks Distribution Centers: many docks and storage.' },
  { id: 'l_container', name: 'Containerization', branch: 'logistics', cost: 65, prereqs: ['l_distcenter'], desc: '+30% cargo capacity.', mods: { cargoMult: 0.3 } },
  { id: 'l_sensors', name: 'Convoy Sensor Nets', branch: 'logistics', cost: 100, resCost: { components: 20 }, prereqs: ['l_convoy', 's_fab'],
    desc: '+2 sight for all units and settlements.', mods: { sightBonus: 2 } },
  { id: 'l_tether', name: 'Orbital Tether Engineering', branch: 'logistics', cost: 200, resCost: { rare: 40, components: 40 }, prereqs: ['p_orbital', 'x_alloys'],
    desc: 'Unlocks the Orbital Tether station module: free, unraidable surface-to-orbit cargo.' },
  { id: 'l_bulk', name: 'Bulk Freight Logistics', branch: 'logistics', cost: 165, resCost: { components: 40 }, prereqs: ['p_thrusters', 'l_container'],
    desc: 'Unlocks Orbital Shipyards and Bulk Freighters.' },
  { id: 'l_ai', name: 'Logistics Coordination AI', branch: 'logistics', cost: 300, resCost: { components: 80 }, prereqs: ['l_sensors', 's_automation'],
    desc: '+1 convoy speed, +20% convoy armor.', mods: { loadMult: 1, escortMult: 0.2 } },
  { id: 'l_jump', name: 'Fold Freight Networks', branch: 'logistics', cost: 600, resCost: { exotics: 20 }, prereqs: ['p_ftl', 'l_ai'],
    desc: '+40% cargo capacity, +30% trade income.', mods: { cargoMult: 0.4, tradeMult: 0.3 } },
  { id: 'l_qwarehouse', name: 'Compressed Storage', branch: 'logistics', cost: 400, resCost: { exotics: 10 }, prereqs: ['l_ai', 'e_exotic'],
    desc: '+100% storage everywhere.', mods: { storageMult: 1 } },

  // ---- Colonization ----
  { id: 'c_hab', name: 'Pressurized Habitats', branch: 'colonization', cost: 115, resCost: { components: 20 }, prereqs: ['p_thrusters'], desc: 'Unlocks Habitat Rings and Colony Landers.' },
  { id: 'c_luna', name: 'Lunar Settlement', branch: 'colonization', cost: 135, prereqs: ['c_hab'], desc: 'Colony Landers can settle moons.' },
  { id: 'c_mars', name: 'Martian Settlement', branch: 'colonization', cost: 200, prereqs: ['c_hab', 'p_orbital'], desc: 'Colony Landers can settle other planets.' },
  { id: 'c_belt', name: 'Asteroid Mining', branch: 'colonization', cost: 200, resCost: { components: 30 }, prereqs: ['c_luna'], desc: 'Colony Landers can settle asteroid belts. +30% ore.', mods: { oreMult: 0.3 } },
  { id: 'c_outer', name: 'Outer System Habitats', branch: 'colonization', cost: 300, resCost: { fuel: 60 }, prereqs: ['c_belt', 'p_torch'], desc: 'Settle icy outer worlds. +40% fuel.', mods: { fuelMult: 0.4 } },
  { id: 'c_exo', name: 'Exo-Colony Protocols', branch: 'colonization', cost: 500, prereqs: ['p_ftl'], desc: 'Unlocks Fold Colony Ships to settle other star systems.' },
];

// ---- Terraforming: engineers remake the land
TECHS.push(
  { id: 't_soil', name: 'Soil Reclamation', branch: 'terraform', cost: 30, prereqs: [], desc: 'Engineers can reclaim ash, sand and glass into flats, and clear ruins and craters.' },
  { id: 't_green', name: 'Regreening', branch: 'terraform', cost: 60, prereqs: ['t_soil'], desc: 'Engineers can turn flats and tundra into grassland (+1.5 food per hex).' },
  { id: 't_earth', name: 'Earthworks', branch: 'terraform', cost: 55, prereqs: ['t_soil'], desc: 'Engineers can level hills into flats.' },
  { id: 't_forest', name: 'Reforestation', branch: 'terraform', cost: 100, prereqs: ['t_green'], desc: 'Engineers can plant forests on grassland.' },
  { id: 't_climate', name: 'Climate Stabilisation', branch: 'terraform', cost: 180, prereqs: ['t_forest'], desc: 'The weather settles: +15% food and water everywhere.', mods: { foodMult: 0.15, waterMult: 0.15 } },
);
// artifacts recovered on expeditions become research projects of their own
for (const a of ARTIFACTS) TECHS.push({ id: 'a_' + a.id, name: a.tech.name, branch: 'artifact', cost: a.tech.cost, prereqs: [], desc: `${a.tech.desc} (from the ${a.name})`, mods: a.tech.mods, artifact: a.id });
for (const t of TECHS) t.cost = Math.round(t.cost * RESEARCH_PACE);   // slower research (data/balance.ts)
export const TECH_MAP: Record<string, TechDef> = Object.fromEntries(TECHS.map(t => [t.id, t]));
