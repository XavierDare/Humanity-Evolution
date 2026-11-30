import type { Res, SiteTag, Stock } from './types';

export type Facility = 'vehiclebay' | 'launch' | 'shipyard' | 'observatory' | 'tether' | 'hq';

export interface BuildingDef {
  id: string;
  name: string;
  desc: string;
  cost: Stock;
  days: number;
  /** Site must have at least one of these tags. Empty = anywhere. */
  tags: SiteTag[];
  /** Site must not have any of these tags. */
  notTags?: SiteTag[];
  tech?: string;
  workers: number;
  /** Positive = generates energy, negative = consumes. */
  energy: number;
  inputs?: Stock;
  outputs?: Stock;
  /** Output of this resource scales with the site's deposit richness. */
  deposit?: Res;
  /** Solar output scales with site.solar. */
  solar?: boolean;
  housing?: number;
  storage?: number;
  docks?: number;
  loadRate?: number;
  research?: number;
  facility?: Facility;
  max?: number;
  buildable?: boolean; // false = only granted (e.g. starting bunker)
}

export const BUILDINGS: BuildingDef[] = [
  // ---------- Core / granted ----------
  { id: 'bunker', name: 'Command Bunker', desc: 'Hardened pre-war command complex. Geothermal taps keep the lights on.',
    cost: {}, days: 0, tags: [], workers: 0, energy: 8, housing: 16, storage: 400, docks: 2, loadRate: 40,
    research: 1, facility: 'hq', buildable: false, max: 1 },
  { id: 'outpost', name: 'Outpost Hub', desc: 'Prefab shelter, solar field, survival greenhouse, water still, landing pad and depot. Keeps a small crew alive on its own.',
    cost: {}, days: 0, tags: [], workers: 0, energy: 4, housing: 6, storage: 250, docks: 2, loadRate: 30, outputs: { food: 0.5, water: 0.5 },
    buildable: false, max: 1 },
  { id: 'station_core', name: 'Haven Station Core', desc: 'The core module of humanity\'s orbital refuge.',
    cost: {}, days: 0, tags: ['orbit'], workers: 0, energy: 10, housing: 20, storage: 800, docks: 4, loadRate: 80,
    research: 3, facility: 'hq', buildable: false, max: 1 },
  { id: 'station_ring', name: 'Habitat Ring', desc: 'Spinning ring with gravity and room for tens of thousands.',
    cost: {}, days: 0, tags: ['orbit'], workers: 0, energy: 0, housing: 60, storage: 400, buildable: false, max: 1 },
  { id: 'station_tether', name: 'Orbital Tether', desc: 'Carbon-lattice elevator anchored to the Salt Flats. Climber cars move cargo in a day with no risk.',
    cost: {}, days: 0, tags: ['orbit'], workers: 0, energy: 0, docks: 4, facility: 'tether', buildable: false, max: 1 },
  { id: 'station_drydock', name: 'Orbital Drydock', desc: 'A full orbital shipyard built into the station spine.',
    cost: {}, days: 0, tags: ['orbit'], workers: 0, energy: 0, facility: 'shipyard', buildable: false, max: 1 },

  // ---------- Survival ----------
  { id: 'hydro', name: 'Hydroponics Bay', desc: 'Sealed, rad-shielded grow racks.',
    cost: { scrap: 25, alloys: 5 }, days: 6, tags: [], workers: 1, energy: -2, inputs: { water: 0.5 }, outputs: { food: 3 } },
  { id: 'reclaimer', name: 'Water Reclaimer', desc: 'Purifies irradiated groundwater, ice or brine. Scales with local water.',
    cost: { scrap: 20 }, days: 5, tags: [], workers: 1, energy: -1, outputs: { water: 3 }, deposit: 'water' },
  { id: 'housing', name: 'Shelter Block', desc: 'Shielded housing for 8k survivors.',
    cost: { scrap: 35, alloys: 5 }, days: 8, tags: ['terra'], workers: 0, energy: -1, housing: 8 },
  { id: 'hab', name: 'Pressurized Hab Module', desc: 'Sealed habitat for hostile environments.',
    cost: { alloys: 40, components: 10 }, days: 12, tags: ['moon', 'planet', 'asteroid', 'icy', 'orbit'], tech: 'c_hab',
    workers: 0, energy: -2, housing: 8 },

  // ---------- Extraction ----------
  { id: 'scavenger', name: 'Scavenger Camp', desc: 'Crews strip the ruins for usable material.',
    cost: { scrap: 10 }, days: 3, tags: ['terra'], workers: 2, energy: 0, outputs: { scrap: 2.5 }, deposit: 'scrap' },
  { id: 'mine', name: 'Strip Mine', desc: 'Salvaged excavators chew through ore seams.',
    cost: { scrap: 30, alloys: 10 }, days: 8, tags: [], notTags: ['orbit', 'gasgiant'], workers: 2, energy: -2, outputs: { ore: 3 }, deposit: 'ore' },
  { id: 'rare_ext', name: 'Rare Earth Extractor', desc: 'Leaches lanthanides from local deposits.',
    cost: { scrap: 30, alloys: 20 }, days: 10, tags: [], notTags: ['orbit', 'gasgiant'], tech: 's_mining', workers: 2, energy: -3,
    outputs: { rare: 1.2 }, deposit: 'rare' },
  { id: 'salvage_yard', name: 'Salvage Yard', desc: 'Cuts apart alien wreckage. Dangerous, essential work.',
    cost: { scrap: 25, alloys: 5 }, days: 6, tags: ['wreck'], workers: 2, energy: -1, outputs: { salvage: 1.5 }, deposit: 'salvage' },
  { id: 'fuel_cracker', name: 'Fuel Cracker', desc: 'Cracks petrochem residue or brine into propellant.',
    cost: { scrap: 30, alloys: 10 }, days: 8, tags: [], notTags: ['gasgiant'], workers: 2, energy: -3, outputs: { fuel: 1.5 }, deposit: 'fuel' },
  { id: 'asteroid_mine', name: 'Asteroid Mining Rig', desc: 'Grapple-and-crush rig for metal-rich rocks.',
    cost: { alloys: 50, components: 15 }, days: 12, tags: ['asteroid'], tech: 'c_belt', workers: 2, energy: -3,
    outputs: { ore: 6, rare: 1 }, deposit: 'ore' },
  { id: 'gas_harvester', name: 'Gas Giant Harvester', desc: 'Atmospheric scoops skim helium-3 and deuterium.',
    cost: { alloys: 60, components: 25 }, days: 15, tags: ['gasgiant'], tech: 'c_outer', workers: 1, energy: -4,
    outputs: { fuel: 5 }, deposit: 'fuel' },
  { id: 'core_extract', name: 'Drive Core Extraction', desc: 'Carefully cracks intact alien drive cores for trace exotic matter.',
    cost: { alloys: 40, components: 10 }, days: 12, tags: ['wreck'], tech: 'x_drive', workers: 3, energy: -4,
    outputs: { exotics: 0.2 }, deposit: 'exotics' },
  { id: 'exotic_tap', name: 'Exotic Matter Tap', desc: 'Siphons exotic particles from natural anomalies.',
    cost: { alloys: 80, components: 40, rare: 20 }, days: 20, tags: [], tech: 'e_exotic', workers: 2, energy: -10,
    outputs: { exotics: 0.6 }, deposit: 'exotics' },

  // ---------- Refining ----------
  { id: 'recycler', name: 'Scrap Recycler', desc: 'Melts scrap into usable alloy, recovering trace rare earths.',
    cost: { scrap: 30 }, days: 6, tags: [], workers: 1, energy: -2, inputs: { scrap: 2 }, outputs: { alloys: 1.2, rare: 0.08 } },
  { id: 'smelter', name: 'Arc Smelter', desc: 'Refines raw ore into structural alloys.',
    cost: { scrap: 40, alloys: 15 }, days: 10, tags: [], workers: 2, energy: -4, inputs: { ore: 2 }, outputs: { alloys: 1.6 } },
  { id: 'fabricator', name: 'Micro-Fabricator', desc: 'Prints electronics and precision components.',
    cost: { alloys: 30, rare: 5 }, days: 10, tags: [], tech: 's_fab', workers: 2, energy: -4, inputs: { alloys: 1, rare: 0.4 }, outputs: { components: 0.8 } },
  { id: 'refinery', name: 'Electrolysis Refinery', desc: 'Splits water into hydrogen fuel.',
    cost: { alloys: 30, components: 5 }, days: 10, tags: [], tech: 'p_thrusters', workers: 1, energy: -6, inputs: { water: 2 }, outputs: { fuel: 1.2 } },

  // ---------- Energy ----------
  { id: 'solar', name: 'Solar Array', desc: 'Salvaged photovoltaic field. Output depends on local sunlight.',
    cost: { scrap: 15, alloys: 5 }, days: 4, tags: [], workers: 0, energy: 4, solar: true },
  { id: 'fission', name: 'Fission Plant', desc: 'Restored pre-war reactor design.',
    cost: { scrap: 30, alloys: 50 }, days: 12, tags: [], tech: 'e_fission', workers: 1, energy: 14 },
  { id: 'fusion', name: 'Fusion Reactor', desc: 'Tokamak burning fuel isotopes. Huge output.',
    cost: { alloys: 80, components: 30, rare: 10 }, days: 18, tags: [], tech: 'e_fusion', workers: 2, energy: 40, inputs: { fuel: 0.3 } },
  { id: 'zpt', name: 'Zero-Point Tap', desc: 'Aelith vacuum-energy extraction. Practically limitless.',
    cost: { alloys: 120, components: 60, exotics: 10 }, days: 24, tags: [], tech: 'f_aelith', workers: 1, energy: 120 },

  // ---------- Research ----------
  { id: 'lab', name: 'Research Lab', desc: 'Scientists working with what survived.',
    cost: { scrap: 30, alloys: 10 }, days: 8, tags: [], workers: 2, energy: -2, research: 2 },
  { id: 'xenolab', name: 'Xeno-Analysis Lab', desc: 'Dissects alien salvage. Consumes salvage, produces lots of research.',
    cost: { alloys: 40, components: 5 }, days: 12, tags: [], tech: 'x_analysis', workers: 2, energy: -4, inputs: { salvage: 0.5 }, research: 7 },
  { id: 'observatory', name: 'Xeno-Observation Post', desc: 'Studies the local xeno species. Required to Study a faction.',
    cost: { alloys: 60, components: 20 }, days: 14, tags: [], tech: 'p_ftl', workers: 2, energy: -3, research: 2, facility: 'observatory', max: 1 },

  // ---------- Logistics ----------
  { id: 'warehouse', name: 'Warehouse', desc: '+400 storage per resource.',
    cost: { scrap: 30 }, days: 5, tags: [], workers: 0, energy: 0, storage: 400 },
  { id: 'depot', name: 'Supply Depot', desc: '+2 route docks, +150 storage, faster loading.',
    cost: { scrap: 30, alloys: 10 }, days: 6, tags: [], workers: 1, energy: -1, docks: 2, storage: 150, loadRate: 30 },
  { id: 'distcenter', name: 'Distribution Center', desc: 'Automated hub: +6 docks, +600 storage, very fast loading.',
    cost: { alloys: 80, components: 20 }, days: 14, tags: [], tech: 'l_distcenter', workers: 3, energy: -4, docks: 6, storage: 600, loadRate: 150 },
  { id: 'vehiclebay', name: 'Vehicle Bay', desc: 'Builds ground haulers and gun-trucks.',
    cost: { scrap: 40, alloys: 15 }, days: 8, tags: ['terra'], workers: 2, energy: -2, facility: 'vehiclebay', max: 1 },
  { id: 'launch', name: 'Launch Complex', desc: 'Pads and gantries for orbital lifters. Enables surface-to-orbit routes.',
    cost: { alloys: 120, components: 25, fuel: 20 }, days: 20, tags: ['terra'], tech: 'p_thrusters', workers: 3, energy: -5,
    docks: 2, loadRate: 40, facility: 'launch', max: 1 },
  { id: 'shipyard', name: 'Shipyard', desc: 'Low-gravity yard for building freighters and warships.',
    cost: { alloys: 150, components: 50 }, days: 25, tags: ['moon', 'asteroid', 'orbit', 'planet'], tech: 'l_bulk', workers: 4, energy: -6,
    facility: 'shipyard', max: 1 },
];

export const BUILDING_MAP: Record<string, BuildingDef> = Object.fromEntries(BUILDINGS.map(b => [b.id, b]));
