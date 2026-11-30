import type { Res, Stock } from './types';
import type { Feature, Terrain } from '../world/terrain';
import type { Facility } from './units';

export interface BuildingDef {
  id: string;
  name: string;
  desc: string;
  cost: Stock;
  turns: number;
  /** surface = placed on a hex in a settlement's footprint; orbital = a station module */
  where: 'surface' | 'orbital' | 'both';
  needFeature?: Feature[];
  needTerrain?: Terrain[];
  coastal?: boolean;
  tech?: string;
  workers: number;
  energy: number;          // + produces, - consumes (per turn)
  inputs?: Stock;          // per turn
  outputs?: Stock;         // per turn
  /** Output multipliers when built on these features */
  featureBonus?: Partial<Record<Feature, number>>;
  solar?: boolean;
  housing?: number;
  storage?: number;
  docks?: number;
  research?: number;
  facility?: Facility | 'hq' | 'observatory' | 'tether';
  defense?: number;        // turret strength, fires at hostiles within 2 hexes
  sight?: number;
  max?: number;
  buildable?: boolean;
  model: string;
}

export const BUILDINGS: BuildingDef[] = [
  // --------------- centers
  { id: 'bunker', name: 'Command Bunker', desc: 'Hardened mountain command complex. Geothermal power, deep storage.',
    cost: {}, turns: 0, where: 'surface', workers: 0, energy: 10, housing: 16, storage: 500, docks: 2, research: 3, facility: 'hq', sight: 3, buildable: false, model: 'bunker' },
  { id: 'hub', name: 'Outpost Hub', desc: 'Prefab shelter, survival greenhouse, water still, landing pad.',
    cost: {}, turns: 0, where: 'surface', workers: 0, energy: 4, housing: 6, storage: 250, docks: 2, outputs: { food: 5, water: 5 }, sight: 2, buildable: false, model: 'hub' },
  { id: 'station_core', name: 'Station Core', desc: 'Pressurized core module, reactor and command deck.',
    cost: {}, turns: 0, where: 'orbital', workers: 0, energy: 12, housing: 12, storage: 800, docks: 4, research: 4, facility: 'hq', buildable: false, model: 'stationcore' },
  { id: 'xeno_capital', name: 'Xeno Capital', desc: 'An alien capital city.',
    cost: {}, turns: 0, where: 'surface', workers: 0, energy: 50, housing: 60, storage: 2000, docks: 8, sight: 3, defense: 20, buildable: false, model: 'xcapital' },

  // --------------- survival
  { id: 'hab', name: 'Hab Block', desc: 'Shielded housing for 8k people.', cost: { scrap: 35, alloys: 10 }, turns: 2, where: 'both',
    workers: 0, energy: -1, housing: 8, model: 'hab' },
  { id: 'hydro', name: 'Hydroponics Farm', desc: 'Sealed grow-domes. Doubled on fertile soil.', cost: { scrap: 25, alloys: 5 }, turns: 2, where: 'both',
    workers: 1, energy: -2, inputs: { water: 2 }, outputs: { food: 12 }, featureBonus: { flora: 2 }, model: 'farm' },
  { id: 'reclaimer', name: 'Water Reclaimer', desc: 'Purifies water. Much better on an aquifer or ice.', cost: { scrap: 20 }, turns: 1, where: 'both',
    workers: 1, energy: -1, outputs: { water: 10 }, featureBonus: { aquifer: 2.5 }, model: 'reclaimer' },

  // --------------- extraction (feature-bound)
  { id: 'scavyard', name: 'Scavenger Yard', desc: 'Strips ruins and scrap fields. In city ruins it also turns up fragments of alien debris (salvage).', cost: { scrap: 10 }, turns: 1, where: 'surface',
    needFeature: ['scrap'], needTerrain: ['ruins'], workers: 2, energy: 0, outputs: { scrap: 12 }, featureBonus: { scrap: 1.5 }, model: 'scavyard' },
  { id: 'mine', name: 'Strip Mine', desc: 'Excavates an ore seam.', cost: { scrap: 30, alloys: 10 }, turns: 2, where: 'surface',
    needFeature: ['ore'], workers: 2, energy: -2, outputs: { ore: 12 }, model: 'mine' },
  { id: 'rare_ext', name: 'Rare Earth Extractor', desc: 'Leaches lanthanides.', cost: { scrap: 30, alloys: 20 }, turns: 2, where: 'surface',
    needFeature: ['rare'], workers: 2, energy: -3, outputs: { rare: 5 }, model: 'extractor' },
  { id: 'salvageyard', name: 'Salvage Yard', desc: 'Cuts apart alien wreckage. Once drive cores are understood it also recovers traces of exotic matter (much more on the Mothership anomaly).', cost: { scrap: 25, alloys: 5 }, turns: 2, where: 'surface',
    needFeature: ['salvage', 'exotic'], workers: 2, energy: -1, outputs: { salvage: 5 }, model: 'salvageyard' },
  { id: 'derrick', name: 'Fuel Derrick', desc: 'Pumps fuel from a deposit.', cost: { scrap: 30, alloys: 10 }, turns: 2, where: 'surface',
    needFeature: ['fuel'], workers: 2, energy: -2, outputs: { fuel: 6 }, model: 'derrick' },
  { id: 'exotictap', name: 'Exotic Matter Tap', desc: 'Siphons exotic particles from an anomaly.', cost: { alloys: 80, components: 40, rare: 20 }, turns: 4, where: 'surface',
    needFeature: ['exotic'], tech: 'e_exotic', workers: 2, energy: -10, outputs: { exotics: 3 }, model: 'exotictap' },

  // --------------- refining
  { id: 'recycler', name: 'Scrap Recycler', desc: 'Scrap → alloys, with trace rare earths.', cost: { scrap: 30 }, turns: 2, where: 'both',
    workers: 1, energy: -2, inputs: { scrap: 8 }, outputs: { alloys: 5, rare: 0.4 }, model: 'recycler' },
  { id: 'smelter', name: 'Arc Smelter', desc: 'Ore → alloys.', cost: { scrap: 40, alloys: 15 }, turns: 3, where: 'both',
    workers: 2, energy: -4, inputs: { ore: 8 }, outputs: { alloys: 7 }, model: 'smelter' },
  { id: 'fabricator', name: 'Micro-Fabricator', desc: 'Alloys + rare earths → components.', cost: { alloys: 30, scrap: 20 }, turns: 3, where: 'both',
    tech: 's_fab', workers: 2, energy: -4, inputs: { alloys: 4, rare: 2 }, outputs: { components: 3 }, model: 'fabricator' },
  { id: 'refinery', name: 'Electrolysis Refinery', desc: 'Water → fuel.', cost: { alloys: 30, components: 5 }, turns: 3, where: 'both',
    tech: 'p_thrusters', workers: 1, energy: -6, inputs: { water: 8 }, outputs: { fuel: 4 }, model: 'refinery' },

  // --------------- power
  { id: 'solar', name: 'Solar Array', desc: 'Output depends on distance from the star.', cost: { scrap: 15, alloys: 5 }, turns: 1, where: 'both',
    workers: 0, energy: 5, solar: true, model: 'solar' },
  { id: 'geothermal', name: 'Geothermal Plant', desc: 'Taps a vent for steady power.', cost: { scrap: 30, alloys: 10 }, turns: 2, where: 'surface',
    needFeature: ['geo'], workers: 1, energy: 14, model: 'geothermal' },
  { id: 'fission', name: 'Fission Plant', desc: 'Restored pre-war reactor.', cost: { scrap: 30, alloys: 50 }, turns: 3, where: 'both',
    tech: 'e_fission', workers: 1, energy: 18, model: 'reactor' },
  { id: 'fusion', name: 'Fusion Reactor', desc: 'Burns fuel. Huge output.', cost: { alloys: 80, components: 30, rare: 10 }, turns: 4, where: 'both',
    tech: 'e_fusion', workers: 2, energy: 50, inputs: { fuel: 1.5 }, model: 'fusion' },
  { id: 'zpt', name: 'Zero-Point Tap', desc: 'Aelith vacuum-energy extraction.', cost: { alloys: 120, components: 60, exotics: 10 }, turns: 5, where: 'both',
    tech: 'f_aelith', workers: 1, energy: 150, model: 'zpt' },

  // --------------- research
  { id: 'lab', name: 'Research Lab', desc: 'Scientists working with what survived.', cost: { scrap: 30, alloys: 10 }, turns: 2, where: 'both',
    workers: 2, energy: -2, research: 6, model: 'lab' },
  { id: 'xenolab', name: 'Xeno-Analysis Lab', desc: 'Dissects alien salvage for big research gains.', cost: { alloys: 40, components: 5 }, turns: 3, where: 'both',
    tech: 'x_analysis', workers: 2, energy: -4, inputs: { salvage: 1.5 }, research: 18, model: 'xenolab' },
  { id: 'observatory', name: 'Xeno-Observation Post', desc: 'Studies the native species of this world.', cost: { alloys: 60, components: 20 }, turns: 3, where: 'surface',
    tech: 'p_ftl', workers: 2, energy: -3, research: 4, facility: 'observatory', max: 1, model: 'observatory' },

  // --------------- logistics
  { id: 'warehouse', name: 'Warehouse', desc: '+400 storage per resource.', cost: { scrap: 30 }, turns: 1, where: 'both', workers: 0, energy: 0, storage: 400, model: 'warehouse' },
  { id: 'depot', name: 'Supply Depot', desc: '+2 route docks, +150 storage.', cost: { scrap: 30, alloys: 10 }, turns: 2, where: 'both', workers: 1, energy: -1, docks: 2, storage: 150, model: 'depot' },
  { id: 'distcenter', name: 'Distribution Center', desc: 'Automated hub: +6 docks, +600 storage.', cost: { alloys: 80, components: 20 }, turns: 3, where: 'both',
    tech: 'l_distcenter', workers: 3, energy: -4, docks: 6, storage: 600, model: 'distcenter' },

  // --------------- military & production
  { id: 'barracks', name: 'Barracks', desc: 'Trains infantry.', cost: { scrap: 30, alloys: 10 }, turns: 2, where: 'surface', workers: 1, energy: -1, facility: 'barracks', max: 1, model: 'barracks' },
  { id: 'vehiclebay', name: 'Vehicle Bay', desc: 'Builds rovers, haulers, settlers and armor.', cost: { scrap: 40, alloys: 15 }, turns: 2, where: 'surface',
    workers: 2, energy: -2, facility: 'vehiclebay', max: 1, model: 'vehiclebay' },
  { id: 'navaldock', name: 'Naval Dock', desc: 'Builds boats and barges. Must be on the coast.', cost: { scrap: 40, alloys: 25 }, turns: 3, where: 'surface',
    coastal: true, tech: 's_naval', workers: 2, energy: -2, facility: 'naval', max: 1, model: 'navaldock' },
  { id: 'launch', name: 'Launch Complex', desc: 'Pads and gantries: builds probes, lifters, landers and corvettes; lifters land here.', cost: { alloys: 120, components: 25, fuel: 20 }, turns: 5, where: 'surface',
    needTerrain: ['plains', 'ash', 'desert', 'glass', 'rock', 'tundra', 'grass', 'crater'], tech: 'p_thrusters', workers: 3, energy: -5, docks: 2, facility: 'launch', max: 1, model: 'launch' },
  { id: 'turret', name: 'Mass-Driver Battery', desc: 'Automated coilgun emplacement. Shoots hostiles within 2 hexes every turn.', cost: { scrap: 25, alloys: 20 }, turns: 2, where: 'both',
    workers: 0, energy: -1, defense: 8, model: 'turret' },
  { id: 'sensor', name: 'Sensor Tower', desc: 'Extends vision 5 hexes.', cost: { scrap: 20, alloys: 15 }, turns: 1, where: 'surface', workers: 0, energy: -1, sight: 5, max: 1, model: 'sensor' },

  { id: 'terraformer', name: 'Atmospheric Terraformer', desc: 'Scrubber tower and seed bank. Five of them on Terra restore the planet (victory).',
    cost: { alloys: 400, components: 200, exotics: 20, food: 200 }, turns: 10, where: 'surface', tech: 's_restore', workers: 4, energy: -20, model: 'terraformer' },

  // --------------- orbital modules
  { id: 'ring', name: 'Habitat Ring', desc: 'Rotating ring for 40k people.', cost: { alloys: 300, components: 80, water: 100 }, turns: 6, where: 'orbital',
    tech: 'c_hab', workers: 0, energy: -4, housing: 40, max: 1, model: 'ring' },
  { id: 'orbitalyard', name: 'Orbital Shipyard', desc: 'Builds freighters and gunships.', cost: { alloys: 150, components: 50 }, turns: 5, where: 'orbital',
    tech: 'l_bulk', workers: 4, energy: -6, facility: 'orbitalyard', max: 1, model: 'shipyard' },
  { id: 'foldyard', name: 'Fold Drive Yard', desc: 'Builds FTL ships.', cost: { alloys: 300, components: 120, exotics: 10 }, turns: 8, where: 'orbital',
    tech: 'p_ftl', workers: 6, energy: -10, facility: 'foldyard', max: 1, model: 'foldyard' },
  { id: 'tether', name: 'Orbital Tether', desc: 'Space elevator to the settlement below with a Launch Complex: surface↔orbit routes use haulers, take no time and cannot be raided.',
    cost: { alloys: 500, rare: 150, components: 200 }, turns: 10, where: 'orbital', tech: 'l_tether', workers: 2, energy: -4, facility: 'tether', max: 1, docks: 4, model: 'tether' },
];

export const BUILDING_MAP: Record<string, BuildingDef> = Object.fromEntries(BUILDINGS.map(b => [b.id, b]));
export const resList = (s: Stock) => Object.entries(s) as [Res, number][];
