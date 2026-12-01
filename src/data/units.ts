import type { Stock } from './types';
import { BUILD_PACE } from './balance';

export type UnitCat = 'infantry' | 'land' | 'water' | 'space' | 'ftl';
export type UnitRole = 'combat' | 'scout' | 'transport' | 'colony' | 'probe' | 'worker' | 'satellite';
export type SatKind = 'solar' | 'comms' | 'spy' | 'weather' | 'nav';
export type Facility = 'barracks' | 'vehiclebay' | 'naval' | 'launch' | 'orbitalyard' | 'foldyard' | 'none';

export interface UnitDef {
  id: string;
  name: string;
  cat: UnitCat;
  role: UnitRole;
  desc: string;
  cost: Stock;
  turns: number;
  facility: Facility;
  tech?: string;
  /** Surface: movement points per turn. Space/FTL: distance per turn. */
  mp: number;
  sight: number;
  atk: number;      // kinetic (mass driver) attack
  nrg: number;      // energy weapon attack (needs Pulse Lasers for human units)
  def: number;      // defensive strength
  shield: number;   // 0-1: resistance to kinetic weapons
  cargo?: number;
  /** Space unit that can descend to a surface (at a Launch Complex, or anywhere for landers). */
  lands?: boolean;
  amphib?: boolean;
  survey?: boolean; // reveals a body's whole surface after a turn in orbit
  model: string;
  human?: boolean;  // buildable by the player
  /** supply vehicle: bought and run by a settlement's supply routes, never commanded directly */
  routeOnly?: boolean;
  /** per turn, paid from the capital's network: soldiers eat, vehicles need parts, aircraft and ships burn fuel */
  upkeep?: Stock;
  /** per turn, drawn from the capital's power grid (robots) */
  power?: number;
  robot?: boolean;
  /** immune to radioactive fallout */
  radProof?: boolean;
  /** attack reach in hexes (default 1). Targets further than 1 hex cannot shoot back unless they reach as far. */
  range?: number;
  /** field medic: heals our units on and next to its hex at the start of each turn */
  medic?: number;
  /** needs an alliance or vassal among the alien civilizations */
  needsAlly?: boolean;
  /** unique troops of one civilization: recruitable once it is our ally, vassal or conquered */
  faction?: string;
  /** warship that can bombard the surface of the world it orbits */
  bombard?: boolean;
  /** satellite: parked over a hex, it affects the area beneath it until its fuel runs out */
  sat?: SatKind;
  /** aircraft: flies over water, mountains and everything else at cost 1 */
  air?: boolean;
  /** path-exclusive unit: needs this doctrine enacted (data/progression DOCTRINES) */
  doctrine?: string;
  /** troop carrier: how many infantry squads ride inside */
  troops?: number;
}

export const UNITS: UnitDef[] = [
  // ---------------- Infantry
  { id: 'marines', name: 'Marine Squad', cat: 'infantry', role: 'combat', desc: 'Survivor militia with salvaged coilguns. Holds ground, clears nests and camps.',
    cost: { alloys: 15, food: 10 }, turns: 2, facility: 'barracks', mp: 2, sight: 2, atk: 4, nrg: 1, def: 4, shield: 0, model: 'infantry', human: true, upkeep: { food: 0.4, water: 0.3 } },
  { id: 'recon', name: 'Recon Team', cat: 'infantry', role: 'scout', desc: 'Light scouts with long-range optics. Fast, hard to pin down, poor in a fight.',
    cost: { alloys: 8, food: 6 }, turns: 1, facility: 'barracks', mp: 4, sight: 3, atk: 1, nrg: 0, def: 2, shield: 0, model: 'recon', human: true, upkeep: { food: 0.2, water: 0.2 } },
  { id: 'exo', name: 'Exo-Trooper Squad', cat: 'infantry', role: 'combat', desc: 'Powered armor built from Vharr alloys. Heavy infantry.',
    cost: { alloys: 40, components: 10 }, turns: 3, facility: 'barracks', tech: 'x_alloys', mp: 2, sight: 2, atk: 9, nrg: 4, def: 9, shield: 0.2, model: 'exo', human: true, upkeep: { food: 0.4, water: 0.3 }, power: 1 },

  { id: 'engineer', name: 'Engineer Crew', cat: 'infantry', role: 'worker', desc: 'Builds tile improvements (mines, wells, derricks, roads...) inside a settlement\'s footprint. Any settlement can train them.',
    cost: { scrap: 20, food: 10 }, turns: 2, facility: 'none', mp: 2, sight: 2, atk: 0, nrg: 0, def: 2, shield: 0, model: 'engineer', human: true, upkeep: { food: 0.3, water: 0.2 } },

  { id: 'sniper', name: 'Sniper Team', cat: 'infantry', role: 'combat', desc: 'Two marksmen with long rifles. Shoot from 2 hexes away without return fire; hit hard and see far, but cannot take a beating.',
    cost: { alloys: 12, food: 8 }, turns: 1, facility: 'barracks', tech: 'm_marksman', mp: 2, sight: 4, atk: 6, nrg: 0, def: 2, shield: 0, range: 2, model: 'sniper', human: true, upkeep: { food: 0.2, water: 0.2 } },
  { id: 'heavy', name: 'Heavy Weapons Team', cat: 'infantry', role: 'combat', desc: 'Machine gun and anti-armor launcher crew. Slow, but holds a line against anything on wheels.',
    cost: { alloys: 25, food: 10 }, turns: 2, facility: 'barracks', tech: 'm_crew', mp: 1, sight: 2, atk: 7, nrg: 0, def: 5, shield: 0, model: 'heavyteam', human: true, upkeep: { food: 0.3, water: 0.2, scrap: 0.1 } },
  { id: 'hazmat', name: 'Hazmat Squad', cat: 'infantry', role: 'combat', desc: 'CBRN troops in sealed suits with their own air supply. Immune to fallout: the only soldiers who can hold a hot zone early on.',
    cost: { alloys: 20, scrap: 10, food: 10 }, turns: 2, facility: 'barracks', mp: 2, sight: 2, atk: 3, nrg: 0, def: 4, shield: 0, model: 'hazmat', human: true, radProof: true, upkeep: { food: 0.3, water: 0.3 } },
  { id: 'robots', name: 'Robot Infantry', cat: 'infantry', role: 'combat', desc: 'Bipedal combat robots. Tough, radiation-proof, need no food: they draw power from the grid.',
    cost: { alloys: 40, components: 15 }, turns: 3, facility: 'barracks', tech: 'r_robots', mp: 2, sight: 2, atk: 8, nrg: 0, def: 7, shield: 0, model: 'robots', human: true, robot: true, radProof: true, power: 2 },

  // ---------------- Land vehicles
  { id: 'rover', name: 'Scout Rover', cat: 'land', role: 'scout', desc: 'Fast six-wheeled scout. The best way to explore a planet.',
    cost: { scrap: 15, alloys: 10 }, turns: 1, facility: 'vehiclebay', tech: 'm_motor', mp: 6, sight: 3, atk: 1, nrg: 0, def: 2, shield: 0, model: 'rover', human: true, upkeep: { scrap: 0.2 } },
  { id: 'hauler', name: 'Armored Hauler', cat: 'land', role: 'transport', desc: 'Cargo truck for supply routes. Also rides the orbital tether.',
    cost: { scrap: 20, alloys: 10 }, turns: 1, facility: 'vehiclebay', mp: 4, sight: 1, atk: 0, nrg: 0, def: 2, shield: 0, cargo: 30, model: 'hauler', human: true, routeOnly: true },
  { id: 'settler', name: 'Settler Convoy', cat: 'land', role: 'colony', desc: 'Carries 2k colonists and a prefab hub. Founds a new outpost.',
    cost: { alloys: 30, scrap: 20, food: 20 }, turns: 2, facility: 'vehiclebay', mp: 3, sight: 2, atk: 0, nrg: 0, def: 2, shield: 0, model: 'settler', human: true },
  { id: 'guntruck', name: 'Gun-Truck', cat: 'land', role: 'combat', desc: 'Technical with a mass-driver autocannon. Convoy escort.',
    cost: { scrap: 15, alloys: 15 }, turns: 1, facility: 'vehiclebay', tech: 'm_motor', mp: 4, sight: 2, atk: 5, nrg: 1, def: 3, shield: 0, model: 'guntruck', human: true, upkeep: { scrap: 0.3 } },
  { id: 'tank', name: 'Railgun Tank', cat: 'land', role: 'combat', desc: 'Main battle tank with a railgun. Slow and devastating.',
    cost: { alloys: 60, components: 15 }, turns: 3, facility: 'vehiclebay', tech: 'w_md2', mp: 3, sight: 2, atk: 12, nrg: 3, def: 10, shield: 0.1, model: 'tank', human: true, upkeep: { scrap: 0.4, fuel: 0.3 }, radProof: true },

  { id: 'apc', name: 'Armored Personnel Carrier', cat: 'land', role: 'combat', desc: 'Eight-wheeled, NBC-sealed troop carrier with an autocannon. Carries two infantry squads, safe from fallout and fire until it is knocked out.',
    cost: { scrap: 30, alloys: 25 }, turns: 2, facility: 'vehiclebay', tech: 'm_apc', mp: 4, sight: 2, atk: 4, nrg: 0, def: 8, shield: 0, model: 'apc', human: true, radProof: true, troops: 2, upkeep: { scrap: 0.3 } },
  { id: 'howitzer', name: 'Self-Propelled Howitzer', cat: 'land', role: 'combat', desc: 'Tracked 155 mm gun. Shells targets up to 4 hexes away (no return fire): devastating, but thin armor, so keep it behind the line.',
    cost: { alloys: 40, scrap: 20 }, turns: 3, facility: 'vehiclebay', tech: 'm_artillery', mp: 2, sight: 2, atk: 11, nrg: 0, def: 3, shield: 0, range: 4, model: 'howitzer', human: true, upkeep: { scrap: 0.4 } },
  { id: 'heli', name: 'Attack Helicopter', cat: 'land', role: 'combat', desc: 'Rebuilt gunship rotorcraft. Very fast, flies over water and mountains, stays above the fallout. Burns fuel.',
    cost: { alloys: 40, components: 5, fuel: 10 }, turns: 3, facility: 'vehiclebay', tech: 'm_aviation', mp: 6, sight: 3, atk: 8, nrg: 0, def: 4, shield: 0, amphib: true, air: true, model: 'heli', human: true, radProof: true, upkeep: { fuel: 0.5 } },
  { id: 'drones', name: 'Combat Drone Swarm', cat: 'land', role: 'combat', desc: 'A pack of armed quadruped drones. Cheap, quick, radiation-proof; runs on power.',
    cost: { alloys: 25, components: 8 }, turns: 2, facility: 'vehiclebay', tech: 'r_drones', mp: 5, sight: 3, atk: 5, nrg: 0, def: 3, shield: 0, model: 'quadbots', human: true, robot: true, radProof: true, power: 1 },
  // ---- support and allied troops
  { id: 'medic', name: 'Field Medic Team', cat: 'infantry', role: 'combat', desc: 'Corpsmen with trauma kits: at the start of each turn they heal 2 points on every friendly unit on or next to their hex. Lightly armed.',
    cost: { alloys: 10, food: 10 }, turns: 1, facility: 'barracks', tech: 's_medical', mp: 2, sight: 2, atk: 1, nrg: 0, def: 3, shield: 0, medic: 2, model: 'medic', human: true, upkeep: { food: 0.2, water: 0.2 } },
  { id: 'mortar', name: 'Mortar Team', cat: 'infantry', role: 'combat', desc: 'A light mortar crew: lobs shells 2 hexes (no return fire from beyond its reach). Cheap indirect fire long before the howitzer.',
    cost: { alloys: 18, food: 8 }, turns: 2, facility: 'barracks', tech: 'm_crew', mp: 1, sight: 2, atk: 5, nrg: 0, def: 2, shield: 0, range: 2, model: 'mortar', human: true, upkeep: { food: 0.2, water: 0.2, scrap: 0.1 } },
  { id: 'x_aux', name: 'Xeno Auxiliaries', cat: 'infantry', role: 'combat', desc: 'Warriors lent by an allied or vassal civilization: tough, fallout-proof, and they eat their own rations.',
    cost: { alloys: 25, food: 20 }, turns: 2, facility: 'barracks', needsAlly: true, mp: 2, sight: 2, atk: 8, nrg: 2, def: 8, shield: 0.1, model: 'xinfantry', human: true, radProof: true },
  // ---- aircraft
  { id: 'uav', name: 'Recon Drone', cat: 'land', role: 'scout', desc: 'A long-endurance surveillance drone: very fast, sees far, flies over anything. Barely armed.',
    cost: { alloys: 20, components: 6 }, turns: 2, facility: 'vehiclebay', tech: 'm_uav', mp: 8, sight: 5, atk: 1, nrg: 0, def: 1, shield: 0, amphib: true, air: true, model: 'uav', human: true, robot: true, radProof: true, power: 1 },
  { id: 'tiltrotor', name: 'Tiltrotor Transport', cat: 'land', role: 'combat', desc: 'Carries two infantry squads over water, mountains and fallout. Unarmed apart from door guns.',
    cost: { alloys: 50, components: 12, fuel: 10 }, turns: 3, facility: 'vehiclebay', tech: 'm_tiltrotor', mp: 6, sight: 3, atk: 2, nrg: 0, def: 5, shield: 0, amphib: true, air: true, troops: 2, model: 'tiltrotor', human: true, radProof: true, upkeep: { fuel: 0.4 } },
  // ---- path-exclusive units (unlocked by a tier-2 doctrine)
  { id: 'sentinel', name: 'Ascendancy Sentinel', cat: 'land', role: 'combat', desc: 'Terran Ascendancy war walker: steel, discipline and a rotary cannon. Human-crewed, rad-sealed.',
    cost: { alloys: 90, components: 30 }, turns: 3, facility: 'vehiclebay', doctrine: 'p2', mp: 2, sight: 3, atk: 14, nrg: 0, def: 15, shield: 0.1, model: 'mech', human: true, radProof: true, upkeep: { scrap: 0.4 } },
  { id: 'symbiont', name: 'Symbiont Rangers', cat: 'infantry', role: 'combat', desc: 'Spliced hybrid rangers: fast, fallout-proof, and their wounds close on their own.',
    cost: { food: 30, salvage: 12, alloys: 15 }, turns: 2, facility: 'barracks', doctrine: 'h2', mp: 3, sight: 3, atk: 7, nrg: 1, def: 6, shield: 0, model: 'infantry', human: true, radProof: true, upkeep: { food: 0.4 } },
  { id: 'ravager', name: 'Xeno Ravager', cat: 'infantry', role: 'combat', desc: 'What a converted soldier becomes: a scaled, clawed hunter that tears through lines.',
    cost: { salvage: 30, rare: 10, food: 20 }, turns: 2, facility: 'barracks', doctrine: 'x2', mp: 3, sight: 2, atk: 12, nrg: 0, def: 8, shield: 0, model: 'beast', human: true, radProof: true, upkeep: { food: 0.3 } },
  { id: 'mech', name: 'Battle Mech', cat: 'land', role: 'combat', desc: 'A two-legged armored walker with a rotary cannon and missile pods. The strongest ground unit humanity can field.',
    cost: { alloys: 120, components: 40, rare: 10 }, turns: 4, facility: 'vehiclebay', tech: 'r_mech', mp: 2, sight: 3, atk: 16, nrg: 2, def: 14, shield: 0.1, model: 'mech', human: true, robot: true, radProof: true, power: 4 },

  // ---------------- Water
  { id: 'patrolboat', name: 'Patrol Boat', cat: 'water', role: 'combat', desc: 'Coastal gunboat. Hunts sea creatures and escorts barges.',
    cost: { alloys: 25, scrap: 15 }, turns: 2, facility: 'naval', tech: 's_naval', mp: 5, sight: 3, atk: 5, nrg: 1, def: 4, shield: 0, model: 'boat', human: true, upkeep: { scrap: 0.3 } },
  { id: 'barge', name: 'Cargo Barge', cat: 'water', role: 'transport', desc: 'Slow, huge cargo hold. Links coastal settlements.',
    cost: { alloys: 30, scrap: 20 }, turns: 2, facility: 'naval', tech: 's_naval', mp: 4, sight: 1, atk: 0, nrg: 0, def: 3, shield: 0, cargo: 80, model: 'barge', human: true, routeOnly: true },
  { id: 'hovercraft', name: 'Hover APC', cat: 'land', role: 'combat', desc: 'Amphibious armored hovercraft: crosses land and water.',
    cost: { alloys: 45, components: 10 }, turns: 2, facility: 'naval', tech: 's_hover', mp: 4, sight: 2, atk: 6, nrg: 2, def: 6, shield: 0, amphib: true, model: 'hover', human: true, upkeep: { scrap: 0.3, fuel: 0.2 } },

  // ---------------- Sub-light spacecraft (in-system only)
  // ---- satellites: launched to orbit, parked over a hex, they work on the area beneath until their fuel runs out and they fall
  { id: 'sat_solar', name: 'Solar Collector Satellite', cat: 'space', role: 'satellite', sat: 'solar', desc: 'Huge mirrored arrays beam power down: every one of our settlements beneath it gets +6 energy.',
    cost: { alloys: 30, components: 10, fuel: 5 }, turns: 2, facility: 'none', tech: 'o_sats', mp: 0, sight: 0, atk: 0, nrg: 0, def: 1, shield: 0, model: 'sat_solar', human: true },
  { id: 'sat_comms', name: 'Communications Satellite', cat: 'space', role: 'satellite', sat: 'comms', desc: 'Relays data and traffic: settlements beneath it get +15% research and +2 credits a turn; supply routes from or to them carry 30% more.',
    cost: { alloys: 25, components: 12, fuel: 5 }, turns: 2, facility: 'none', tech: 'o_sats', mp: 0, sight: 0, atk: 0, nrg: 0, def: 1, shield: 0, model: 'sat_comms', human: true },
  { id: 'sat_weather', name: 'Weather Satellite', cat: 'space', role: 'satellite', sat: 'weather', desc: 'Tracks storms and fallout: fallout beneath it does no harm (early warning), and settlements there get +15% food and water.',
    cost: { alloys: 20, components: 8, fuel: 5 }, turns: 2, facility: 'none', tech: 'o_sats', mp: 0, sight: 0, atk: 0, nrg: 0, def: 1, shield: 0, model: 'sat_weather', human: true },
  { id: 'sat_spy', name: 'Reconnaissance Satellite', cat: 'space', role: 'satellite', sat: 'spy', desc: 'High-resolution optics: we see everything beneath it, every hex and every hostile, as long as it stays up.',
    cost: { alloys: 25, components: 15, fuel: 5 }, turns: 2, facility: 'none', tech: 'o_spy', mp: 0, sight: 0, atk: 0, nrg: 0, def: 1, shield: 0, model: 'sat_spy', human: true },
  { id: 'sat_nav', name: 'Navigation Satellite', cat: 'space', role: 'satellite', sat: 'nav', desc: 'Precision positioning: our ground units that start their turn beneath it get +1 movement.',
    cost: { alloys: 25, components: 12, fuel: 5 }, turns: 2, facility: 'none', tech: 'o_nav', mp: 0, sight: 0, atk: 0, nrg: 0, def: 1, shield: 0, model: 'sat_nav', human: true },
  { id: 'probe', name: 'Survey Probe', cat: 'space', role: 'probe', desc: 'Uncrewed probe. Orbit a world for a turn to map its whole surface.',
    cost: { alloys: 20, components: 5, fuel: 5 }, turns: 1, facility: 'launch', tech: 'p_thrusters', mp: 18, sight: 1, atk: 0, nrg: 0, def: 1, shield: 0, survey: true, model: 'probe', human: true },
  { id: 'lifter', name: 'Orbital Lifter', cat: 'space', role: 'transport', desc: 'Heavy-lift shuttle: surface ↔ orbit and between worlds in a system.',
    cost: { alloys: 40, components: 10, fuel: 15 }, turns: 2, facility: 'launch', tech: 'p_thrusters', mp: 10, sight: 1, atk: 0, nrg: 0, def: 3, shield: 0, cargo: 25, lands: true, model: 'lifter', human: true, routeOnly: true },
  { id: 'lander', name: 'Colony Lander', cat: 'space', role: 'colony', desc: 'Lands 2k colonists anywhere on a mapped world in this system.',
    cost: { alloys: 60, components: 20, fuel: 20, food: 20 }, turns: 3, facility: 'launch', tech: 'c_hab', mp: 10, sight: 1, atk: 0, nrg: 0, def: 2, shield: 0, lands: true, model: 'lander', human: true },
  { id: 'corvette', name: 'Mass-Driver Corvette', cat: 'space', role: 'combat', desc: 'Sub-light escort with a spinal coilgun.',
    cost: { alloys: 50, components: 15, fuel: 10 }, turns: 2, facility: 'launch', tech: 'p_thrusters', mp: 12, sight: 2, atk: 8, nrg: 3, def: 8, shield: 0.1, model: 'corvette', human: true, upkeep: { fuel: 0.4 } },
  { id: 'freighter', name: 'Bulk Freighter', cat: 'space', role: 'transport', desc: 'In-system bulk hauler. Docks at stations only.',
    cost: { alloys: 80, components: 20, fuel: 20 }, turns: 3, facility: 'orbitalyard', tech: 'l_bulk', mp: 12, sight: 1, atk: 0, nrg: 0, def: 4, shield: 0.1, cargo: 120, model: 'freighter', human: true, routeOnly: true },
  { id: 'gunship', name: 'Torch Gunship', cat: 'space', role: 'combat', desc: 'Heavily armed in-system warship.',
    cost: { alloys: 90, components: 30, fuel: 20 }, turns: 3, facility: 'orbitalyard', tech: 'p_torch', mp: 16, sight: 2, atk: 16, nrg: 8, def: 16, shield: 0.2, bombard: true, model: 'gunship', human: true, upkeep: { fuel: 0.6 } },

  // ---------------- FTL spacecraft
  { id: 'foldscout', name: 'Fold Scout', cat: 'ftl', role: 'probe', desc: 'FTL survey craft. Discovers star systems and makes first contact.',
    cost: { alloys: 40, components: 15, exotics: 1 }, turns: 2, facility: 'foldyard', tech: 'p_ftl', mp: 7, sight: 2, atk: 0, nrg: 0, def: 2, shield: 0.1, survey: true, model: 'foldscout', human: true },
  { id: 'foldfreighter', name: 'Fold Freighter', cat: 'ftl', role: 'transport', desc: 'Interstellar cargo ship for trade lanes.',
    cost: { alloys: 120, components: 40, exotics: 4 }, turns: 3, facility: 'foldyard', tech: 'p_ftl', mp: 6, sight: 1, atk: 0, nrg: 0, def: 5, shield: 0.1, cargo: 150, model: 'foldfreighter', human: true, routeOnly: true },
  { id: 'colonyship', name: 'Fold Colony Ship', cat: 'ftl', role: 'colony', desc: 'Carries settlers to another star and lands them.',
    cost: { alloys: 150, components: 60, exotics: 5, food: 50 }, turns: 4, facility: 'foldyard', tech: 'c_exo', mp: 6, sight: 1, atk: 0, nrg: 0, def: 4, shield: 0.1, lands: true, model: 'colonyship', human: true },
  { id: 'frigate', name: 'Fold Frigate', cat: 'ftl', role: 'combat', desc: 'FTL warship: twin railguns, energy hardpoints.',
    cost: { alloys: 140, components: 50, exotics: 4 }, turns: 4, facility: 'foldyard', tech: 'p_ftl', mp: 6, sight: 2, atk: 18, nrg: 14, def: 24, shield: 0.2, bombard: true, model: 'frigate', human: true, upkeep: { fuel: 0.6, components: 0.1 } },
  { id: 'dreadnought', name: 'Dreadnought', cat: 'ftl', role: 'combat', desc: 'Spinal-mount mass driver capital ship.',
    cost: { alloys: 500, components: 200, exotics: 20, rare: 50 }, turns: 8, facility: 'foldyard', tech: 'w_md3', mp: 5, sight: 3, atk: 80, nrg: 50, def: 120, shield: 0.3, bombard: true, model: 'dreadnought', human: true, upkeep: { fuel: 1.5, components: 0.4 } },

  // ---------------- Hostiles: raiders, wildlife, xeno forces (not buildable)
  { id: 'raiders', name: 'Scavenger Band', cat: 'land', role: 'combat', desc: 'Wasteland raiders. They hunt convoys and steal cargo.',
    cost: {}, turns: 0, facility: 'none', mp: 4, sight: 3, atk: 4, nrg: 0, def: 3, shield: 0, model: 'technical', radProof: true },
  { id: 'stalker', name: 'Ash Stalker', cat: 'land', role: 'combat', desc: 'Mutated pack predator of the fallout zones.',
    cost: {}, turns: 0, facility: 'none', mp: 3, sight: 2, atk: 4, nrg: 0, def: 3, shield: 0, model: 'stalker', radProof: true },
  { id: 'drone', name: 'Vharr Sentinel Drone', cat: 'land', role: 'combat', desc: 'Derelict alien guardian, still defending its wreck.',
    cost: {}, turns: 0, facility: 'none', mp: 2, sight: 2, atk: 6, nrg: 4, def: 6, shield: 0.5, model: 'drone', robot: true, radProof: true },
  { id: 'xenobeast', name: 'Xeno Beast', cat: 'land', role: 'combat', desc: 'Territorial alien megafauna.',
    cost: {}, turns: 0, facility: 'none', mp: 3, sight: 2, atk: 6, nrg: 0, def: 6, shield: 0, model: 'beast', radProof: true },
  { id: 'leviathan', name: 'Leviathan', cat: 'water', role: 'combat', desc: 'An enormous sea predator.',
    cost: {}, turns: 0, facility: 'none', mp: 4, sight: 2, atk: 8, nrg: 0, def: 8, shield: 0, model: 'leviathan' },
  { id: 'reaver', name: 'Void Reaver', cat: 'ftl', role: 'combat', desc: 'Pirate raider ship preying on shipping lanes.',
    cost: {}, turns: 0, facility: 'none', mp: 6, sight: 2, atk: 16, nrg: 8, def: 16, shield: 0.4, model: 'reaver' },
  { id: 'vraider', name: 'Vharr Raider', cat: 'ftl', role: 'combat', desc: 'Fast Vharr strike ship sent to harass human orbital assets.',
    cost: {}, turns: 0, facility: 'none', mp: 6, sight: 2, atk: 7, nrg: 7, def: 10, shield: 0.4, model: 'xcruiser' },
  { id: 'x_infantry', name: 'Xeno Warriors', cat: 'infantry', role: 'combat', desc: 'Native soldiers.',
    cost: {}, turns: 0, facility: 'none', mp: 2, sight: 2, atk: 5, nrg: 0, def: 6, shield: 0, model: 'xinfantry' },
  { id: 'x_walker', name: 'Xeno Walker', cat: 'land', role: 'combat', desc: 'Alien war machine.',
    cost: {}, turns: 0, facility: 'none', mp: 3, sight: 2, atk: 10, nrg: 6, def: 10, shield: 0.3, model: 'walker' },
  { id: 'x_boat', name: 'Xeno Vessel', cat: 'water', role: 'combat', desc: 'Native watercraft.',
    cost: {}, turns: 0, facility: 'none', mp: 4, sight: 2, atk: 5, nrg: 0, def: 5, shield: 0, model: 'xboat' },
  { id: 'x_cruiser', name: 'Xeno Cruiser', cat: 'ftl', role: 'combat', desc: 'Alien starship.',
    cost: {}, turns: 0, facility: 'none', mp: 6, sight: 3, atk: 20, nrg: 24, def: 30, shield: 0.6, model: 'xcruiser' },
  { id: 'x_trader', name: 'Xeno Trader', cat: 'ftl', role: 'transport', desc: 'Alien merchant ship.',
    cost: {}, turns: 0, facility: 'none', mp: 6, sight: 1, atk: 0, nrg: 0, def: 8, shield: 0.4, cargo: 100, model: 'xtrader' },
];

// ---- each alien civilization's own troops, lent to us as an ally, vassal or conquered people
const UNIQUE: [string, string, string, UnitCat, Facility, Partial<UnitDef>][] = [
  ['vharr', 'Vharr Lancer Pack', 'Armored theropod shock troops with graviton lances. Devastating, and they know it.', 'infantry', 'barracks', { mp: 3, atk: 14, nrg: 6, def: 11, shield: 0.2, model: 'beast' }],
  ['ossuan', 'Choir Resonators', 'Crystal singers whose harmonics shatter armor and calm wounds (heal 1 nearby).', 'infantry', 'barracks', { mp: 2, atk: 3, nrg: 9, def: 8, shield: 0.4, medic: 1, model: 'walker' }],
  ['talkesh', "Guild Blockade Runner", 'A fast armed merchantman: in-system warship with a deep cargo hold.', 'space', 'launch', { mp: 14, atk: 9, nrg: 3, def: 10, shield: 0.15, cargo: 60, model: 'xcruiser' }],
  ['drenn', 'Drenn Swarm', 'A chittering tide of brood warriors: very fast, very many.', 'infantry', 'barracks', { mp: 4, atk: 10, nrg: 0, def: 6, model: 'beast' }],
  ['aelith', 'Aelith Wraiths', 'Energy-beings in borrowed shells: nearly immune to kinetic fire.', 'infantry', 'barracks', { mp: 3, atk: 0, nrg: 10, def: 7, shield: 0.6, model: 'xinfantry' }],
  ['korrgan', 'Korrgan Grav-Hook Raider', 'A void-reaver warship that drags its prey close. Can bombard worlds.', 'space', 'launch', { mp: 12, atk: 15, nrg: 2, def: 14, shield: 0.1, bombard: true, model: 'xcruiser' }],
  ['synthari', 'Synthari Drone Host', 'A machine-mind swarm of combat drones: tireless and fallout-proof.', 'land', 'vehiclebay', { mp: 5, atk: 9, nrg: 4, def: 8, robot: true, model: 'quadbots' }],
  ['myrrhani', "Myrrh'ani Thornwalkers", 'Walking groves that heal everything around them (heal 2) and hold ground.', 'infantry', 'barracks', { mp: 1, atk: 5, nrg: 0, def: 12, medic: 2, model: 'walker' }],
  ['ghultar', "Ghul'tar Tunnelers", 'Lithovores that burrow under any terrain at full speed.', 'infantry', 'barracks', { mp: 2, atk: 9, nrg: 0, def: 13, model: 'beast' }],
  ['pelagi', 'Pelagi Tide Riders', 'Cephalopod raiders equally at home in the sea and on the shore.', 'infantry', 'barracks', { mp: 3, atk: 8, nrg: 0, def: 7, amphib: true, model: 'xboat' }],
  ['quorr', 'Quorr Storm Callers', 'Silicon storm-dwellers who throw lightning 2 hexes.', 'infantry', 'barracks', { mp: 2, atk: 0, nrg: 9, def: 5, range: 2, model: 'xinfantry' }],
  ['veyru', "Vey'ru Slug Throwers", 'Nomad hypervelocity guns: shell targets 3 hexes away.', 'land', 'vehiclebay', { mp: 2, atk: 12, nrg: 0, def: 5, range: 3, model: 'howitzer' }],
  ['lumen', 'Lumen Mote Cloud', 'A drifting cloud of thinking light: flies, sees very far, barely fights.', 'land', 'vehiclebay', { mp: 7, atk: 1, nrg: 2, def: 4, sight: 6, air: true, amphib: true, model: 'quadbots' }],
  ['hruun', 'Hruun Titan', 'A high-gravity giant: slow, and almost impossible to stop.', 'infantry', 'barracks', { mp: 1, atk: 15, nrg: 0, def: 22, model: 'mech' }],
  ['sere', 'Sere Archive Sentinel', 'Precursor guardian constructs that see far and never tire.', 'land', 'vehiclebay', { mp: 2, atk: 8, nrg: 6, def: 14, shield: 0.3, sight: 4, robot: true, model: 'walker' }],
];
for (const [fid, name, desc, cat, facility, st] of UNIQUE) UNITS.push({
  id: 'u_' + fid, name, cat, role: 'combat', desc: desc + ' Unique: recruitable while this civilization is our ally, vassal or conquered.', cost: cat === 'space' ? { alloys: 70, components: 20, fuel: 10 } : { alloys: 35, food: 20, salvage: 5 },
  turns: cat === 'space' ? 3 : 2, facility, faction: fid, mp: 2, sight: 2, atk: 6, nrg: 0, def: 6, shield: 0, human: true, radProof: true, ...st,
  model: `alien:${fid}:u`,   // each civilization's own model (render/models.ts alienModel)
});
// ---- late-game warships
UNITS.push(
  { id: 'defplatform', name: 'Orbital Defense Platform', cat: 'space', role: 'combat', desc: 'A heavily armored gun platform parked in orbit: it cannot move, but it guards the orbit and shells hostile landings.',
    cost: { alloys: 80, components: 25 }, turns: 3, facility: 'launch', tech: 'p_orbital', mp: 0, sight: 2, atk: 12, nrg: 2, def: 22, shield: 0.2, model: 'defplatform', human: true, bombard: true, upkeep: { components: 0.1 } },
  { id: 'missilecruiser', name: 'Missile Cruiser', cat: 'space', role: 'combat', desc: 'Launches salvos of torpedoes: the strongest in-system warship, and it can bombard the surface below.',
    cost: { alloys: 110, components: 35, fuel: 20 }, turns: 4, facility: 'orbitalyard', tech: 'p_torch', mp: 12, sight: 3, atk: 20, nrg: 4, def: 16, shield: 0.15, model: 'missilecruiser', human: true, bombard: true, upkeep: { fuel: 0.5 } },
  { id: 'carrier', name: 'Fold Carrier', cat: 'ftl', role: 'combat', desc: 'A fold-capable carrier whose fighter wings strike first (+30% attack in space battles). Can bombard worlds.',
    cost: { alloys: 200, components: 70, exotics: 4 }, turns: 5, facility: 'foldyard', tech: 'w_md2', mp: 6, sight: 3, atk: 24, nrg: 10, def: 26, shield: 0.25, model: 'carrier', human: true, bombard: true, upkeep: { fuel: 0.8, components: 0.2 } },
);
for (const u of UNITS) if (u.human) u.turns *= BUILD_PACE;   // slower production (data/balance.ts)
export const UNIT_MAP: Record<string, UnitDef> = Object.fromEntries(UNITS.map(u => [u.id, u]));
export const isSurfaceCat = (c: UnitCat) => c === 'infantry' || c === 'land' || c === 'water';
export const isSpaceCat = (c: UnitCat) => c === 'space' || c === 'ftl';
