import type { Mods, Res, SiteTag, Stock } from './types';
import { TECHS, TECH_MAP } from './techs';

export interface SiteDef {
  id: string;
  name: string;
  view: string;          // 'terra' | 'sol' | system id
  x: number; y: number;
  region: string;
  tags: SiteTag[];
  deposits: Partial<Record<Res, number>>;
  solar: number;         // solar multiplier
  claimTech?: string;    // tech needed to found an outpost here
  claimCost?: Stock;     // paid from HQ stockpile
  faction?: string;      // homeworld of a faction
  desc: string;
}

export interface RegionDef {
  id: string;
  name: string;
  baseThreat: number;    // 0-100
  shield: number;        // 0-1: fraction of raider defense that is shielding (energy weapons are better vs shields)
  scale: number;         // raider strength multiplier
  raiders: string;       // flavour
}

export interface SystemDef {
  id: string;
  name: string;
  x: number; y: number;
  star: string;          // star color
  faction?: string;
  jump: { x: number; y: number };
}

export interface FactionDef {
  id: string;
  name: string;
  species: string;
  system: string;
  starfaring: boolean;
  temperament: 'peaceful' | 'neutral' | 'aggressive';
  defense: number;
  baseRelation: number;
  wants: Res[];
  offers: Res[];
  color: string;
  desc: string;
  tech: { id: string; name: string; desc: string; mods?: Partial<Mods> };
}

// ------------------------------------------------------------------ Regions
export const REGIONS: RegionDef[] = [
  { id: 'wastes', name: 'Ash Wastes', baseThreat: 12, shield: 0, scale: 0.6, raiders: 'scavenger clans' },
  { id: 'ruins', name: 'Ruined Corridor', baseThreat: 22, shield: 0, scale: 0.7, raiders: 'warlord gangs' },
  { id: 'exclusion', name: 'Xeno Exclusion Zone', baseThreat: 32, shield: 0.5, scale: 0.9, raiders: 'derelict alien drones' },
  { id: 'terra_orbit', name: 'Terra Orbit', baseThreat: 20, shield: 0.6, scale: 1.5, raiders: 'orbital kill-sats and drone swarms' },
  { id: 'sol_inner', name: 'Inner Sol', baseThreat: 12, shield: 0.3, scale: 2, raiders: 'Vharr remnant pickets' },
  { id: 'sol_outer', name: 'Outer Sol', baseThreat: 25, shield: 0.6, scale: 3, raiders: 'Vharr scout wings' },
];

// ------------------------------------------------------------------ Terra
export const TERRA_SITES: SiteDef[] = [
  { id: 'cheyenne', name: 'Cheyenne Deep', view: 'terra', x: 330, y: 270, region: 'wastes', tags: ['terra'],
    deposits: { scrap: 0.8, water: 0.8, ore: 0.3 }, solar: 0.6, desc: 'The mountain bunker where the last government survived. Home.' },
  { id: 'denver', name: 'Ruins of Denver', view: 'terra', x: 420, y: 330, region: 'ruins', tags: ['terra'],
    deposits: { scrap: 2.5, rare: 0.6, water: 0.4 }, solar: 0.6, claimCost: { alloys: 25, scrap: 20 }, desc: 'Glass craters and skeleton towers, full of salvageable metal.' },
  { id: 'iron', name: 'Mesabi Iron Range', view: 'terra', x: 560, y: 150, region: 'wastes', tags: ['terra'],
    deposits: { ore: 3, scrap: 0.4, water: 0.6 }, solar: 0.5, claimCost: { alloys: 30, scrap: 20 }, desc: 'Open-pit mines, largely untouched by the bombardment.' },
  { id: 'glacier', name: 'Glacier Station', view: 'terra', x: 230, y: 120, region: 'wastes', tags: ['terra'],
    deposits: { water: 3, ore: 0.5 }, solar: 0.4, claimCost: { alloys: 25, scrap: 15 }, desc: 'Melting ice sheets: the cleanest water left on the continent.' },
  { id: 'saltflats', name: 'Great Salt Flats', view: 'terra', x: 200, y: 360, region: 'wastes', tags: ['terra', 'launchsite'],
    deposits: { water: 0.6, fuel: 0.8, rare: 0.3 }, solar: 1.4, claimCost: { alloys: 30, scrap: 20 }, desc: 'Flat, high-altitude and sunny. The ideal launch site and tether anchor.' },
  { id: 'kappa', name: 'Crash Site Kappa', view: 'terra', x: 480, y: 430, region: 'exclusion', tags: ['terra', 'wreck'],
    deposits: { salvage: 1.5, scrap: 1, exotics: 0.3 }, solar: 0.7, claimCost: { alloys: 30, scrap: 25 }, desc: 'A downed Vharr lander. Its drones still patrol the crater.' },
  { id: 'gulf', name: 'Gulf Refinery Ruins', view: 'terra', x: 640, y: 470, region: 'ruins', tags: ['terra'],
    deposits: { fuel: 2, scrap: 1.5, water: 0.5 }, solar: 1, claimCost: { alloys: 35, scrap: 25 }, desc: 'Burnt-out refineries with tanks of recoverable petrochemicals.' },
  { id: 'mothership', name: 'Mothership Debris Field', view: 'terra', x: 760, y: 260, region: 'exclusion', tags: ['terra', 'wreck'],
    deposits: { salvage: 3.5, exotics: 1, scrap: 2 }, solar: 0.8, claimCost: { alloys: 60, components: 10 }, desc: 'Where the Vharr command ship fell. Priceless technology, lethal defenses.' },
  { id: 'appalachia', name: 'Appalachian Holdout', view: 'terra', x: 720, y: 130, region: 'ruins', tags: ['terra'],
    deposits: { ore: 1.2, water: 1.5, scrap: 0.8 }, solar: 0.7, claimCost: { alloys: 30, scrap: 20 }, desc: 'Forested valleys sheltered from the worst fallout. Survivors may still live here.' },
];

// ------------------------------------------------------------------ Sol
export const SOL_JUMP = { x: 940, y: 60 };
export const SOL_SITES: SiteDef[] = [
  { id: 'haven', name: 'Haven Station', view: 'sol', x: 360, y: 300, region: 'terra_orbit', tags: ['orbit', 'space'],
    deposits: {}, solar: 1.2, desc: 'Terra orbit. Humanity\'s future home base, once built.' },
  { id: 'luna', name: 'Luna', view: 'sol', x: 395, y: 250, region: 'terra_orbit', tags: ['moon', 'space'],
    deposits: { ore: 1.5, rare: 1.2, water: 0.4 }, solar: 1.3, claimTech: 'c_luna', claimCost: { alloys: 80, components: 20 },
    desc: 'Regolith rich in metals and helium. Low gravity makes it a perfect shipyard.' },
  { id: 'mercury', name: 'Mercury', view: 'sol', x: 180, y: 250, region: 'sol_inner', tags: ['planet', 'space'],
    deposits: { ore: 3, rare: 1 }, solar: 3, claimTech: 'c_mars', claimCost: { alloys: 120, components: 30 }, desc: 'Scorched and metal-dense. Unbeatable solar power.' },
  { id: 'mars', name: 'Mars', view: 'sol', x: 470, y: 380, region: 'sol_inner', tags: ['planet', 'space'],
    deposits: { ore: 2, water: 1, rare: 0.6 }, solar: 0.8, claimTech: 'c_mars', claimCost: { alloys: 120, components: 30 },
    desc: 'Dusty, cold, survivable. The obvious first colony world.' },
  { id: 'ceres', name: 'Ceres & the Belt', view: 'sol', x: 590, y: 220, region: 'sol_inner', tags: ['asteroid', 'space'],
    deposits: { ore: 4, rare: 2, water: 1 }, solar: 0.5, claimTech: 'c_belt', claimCost: { alloys: 150, components: 40 },
    desc: 'Millions of metal-rich rocks. The industrial heart of any space economy.' },
  { id: 'europa', name: 'Europa', view: 'sol', x: 730, y: 380, region: 'sol_outer', tags: ['moon', 'icy', 'space'],
    deposits: { water: 4, ore: 0.5 }, solar: 0.2, claimTech: 'c_luna', claimCost: { alloys: 150, components: 40, fuel: 30 },
    desc: 'An ice shell over a dark ocean. Endless water.' },
  { id: 'jupiter', name: 'Jupiter', view: 'sol', x: 760, y: 330, region: 'sol_outer', tags: ['gasgiant', 'space'],
    deposits: { fuel: 3, exotics: 0.6 }, solar: 0.15, claimTech: 'c_outer', claimCost: { alloys: 200, components: 60, fuel: 40 },
    desc: 'Atmospheric harvesting of fusion fuel; strange particles in the deep storms.' },
  { id: 'titan', name: 'Titan', view: 'sol', x: 860, y: 450, region: 'sol_outer', tags: ['moon', 'icy', 'space'],
    deposits: { fuel: 2.5, water: 1.5, ore: 0.5 }, solar: 0.1, claimTech: 'c_outer', claimCost: { alloys: 200, components: 60, fuel: 40 },
    desc: 'Lakes of hydrocarbons under an orange sky.' },
];
export const SOL_TERRA = { x: 340, y: 320 }; // where Terra is drawn in the Sol view

// ------------------------------------------------------------------ Factions
export const FACTIONS: FactionDef[] = [
  { id: 'vharr', name: 'Vharr Ascendancy', species: 'Armored theropod militarists', system: 'kessar', starfaring: true, temperament: 'aggressive',
    defense: 3000, baseRelation: -80, wants: ['salvage', 'exotics'], offers: ['components'], color: '#ff4040',
    desc: 'The empire that burned Terra. Their scout fleet was only the vanguard of a "cleansing" expedition.',
    tech: { id: 'f_vharr', name: 'Graviton Lances', desc: '+100% energy weapon damage, +30% hull.', mods: { energyWeaponMult: 1, hullMult: 0.3 } } },
  { id: 'ossuan', name: 'Ossuan Choir', species: 'Crystalline hive-singers', system: 'lyrae', starfaring: true, temperament: 'peaceful',
    defense: 700, baseRelation: 10, wants: ['food', 'water'], offers: ['exotics', 'components'], color: '#9fe8ff',
    desc: 'A chorus-mind of living crystal that communicates in harmonics across light-years.',
    tech: { id: 'f_ossuan', name: 'Harmonic Subspace Relays', desc: '-30% raid chance, +30% patrol effect.', mods: { raidChanceMult: -0.3, patrolMult: 0.3 } } },
  { id: 'talkesh', name: "Tal'Kesh Combine", species: 'Six-limbed merchant guilds', system: 'merrow', starfaring: true, temperament: 'neutral',
    defense: 900, baseRelation: 0, wants: ['alloys', 'rare', 'salvage'], offers: ['exotics', 'components', 'fuel'], color: '#ffc04d',
    desc: 'Everything has a price. Everything. They are delighted to meet a new market.',
    tech: { id: 'f_talkesh', name: 'Fold-Pocket Cargo Holds', desc: '+50% cargo capacity, +50% trade income.', mods: { cargoMult: 0.5, tradeMult: 0.5 } } },
  { id: 'drenn', name: 'Drenn Brood', species: 'Insectoid swarm', system: 'cinder', starfaring: true, temperament: 'aggressive',
    defense: 1600, baseRelation: -40, wants: ['food'], offers: ['ore', 'rare'], color: '#c0ff40',
    desc: 'An expanding brood that sees other life as biomass. Can be bargained with, if you feed it.',
    tech: { id: 'f_drenn', name: 'Bio-Adaptive Hulls', desc: '+50% hull, -30% escort losses.', mods: { hullMult: 0.5, escortLossMult: -0.3 } } },
  { id: 'aelith', name: 'Aelith Remnant', species: 'Fading energy-beings', system: 'halcyon', starfaring: true, temperament: 'neutral',
    defense: 2000, baseRelation: 0, wants: ['rare', 'components'], offers: ['exotics'], color: '#e0b0ff',
    desc: 'The last of a precursor-era civilization, slowly dissipating. They mourn more than they act.',
    tech: { id: 'f_aelith', name: 'Zero-Point Taps', desc: 'Unlocks Zero-Point Tap reactors. +20% energy.', mods: { energyMult: 0.2 } } },
  { id: 'korrgan', name: 'Korrgan Clans', species: 'Hulking void-reavers', system: 'ironhold', starfaring: true, temperament: 'aggressive',
    defense: 1100, baseRelation: -20, wants: ['alloys', 'fuel'], offers: ['salvage', 'ore'], color: '#ff8040',
    desc: 'Pirate clans who raid every lane they can reach. Respect strength above all.',
    tech: { id: 'f_korrgan', name: 'Grav-Hook Interdiction', desc: 'Recover 40% more stolen cargo, +30% escort effectiveness.', mods: { stolenRecovery: 0.4, escortMult: 0.3 } } },
  { id: 'synthari', name: 'Synthari Collective', species: 'Post-biological machine minds', system: 'null', starfaring: true, temperament: 'neutral',
    defense: 2200, baseRelation: 0, wants: ['rare', 'exotics'], offers: ['components'], color: '#40ffb0',
    desc: 'They optimize. They have found humanity "statistically interesting".',
    tech: { id: 'f_synthari', name: 'Autonomous Logistics Cores', desc: '-30% workers needed, +100% loading speed.', mods: { workerMult: -0.3, loadMult: 1 } } },
  { id: 'myrrhani', name: "Myrrh'ani Gardeners", species: 'Sapient symbiotic flora', system: 'verdant', starfaring: false, temperament: 'peaceful',
    defense: 80, baseRelation: 20, wants: ['water'], offers: ['food'], color: '#60e060',
    desc: 'A world-spanning garden that thinks slowly and sings to its pollinators. Masters of biology.',
    tech: { id: 'f_myrrhani', name: 'Xeno-Botany', desc: '+60% food, +50% growth. Key to restoring Terra.', mods: { foodMult: 0.6, growthMult: 0.5 } } },
  { id: 'ghultar', name: "Ghul'tar", species: 'Subterranean lithovores', system: 'ashen', starfaring: false, temperament: 'neutral',
    defense: 300, baseRelation: 0, wants: ['alloys'], offers: ['ore', 'rare'], color: '#b08060',
    desc: 'Industrial-age burrowers who have never seen their own sky.',
    tech: { id: 'f_ghultar', name: 'Deep Crust Excavation', desc: '+60% ore, +40% rare earths.', mods: { oreMult: 0.6, rareMult: 0.4 } } },
  { id: 'pelagi', name: 'Pelagi', species: 'Bronze-age cephalopods', system: 'tidewell', starfaring: false, temperament: 'peaceful',
    defense: 60, baseRelation: 10, wants: ['alloys'], offers: ['water', 'food'], color: '#4080ff',
    desc: 'Ocean-dwellers who build cities of grown coral and worship the tides.',
    tech: { id: 'f_pelagi', name: 'Hydro-Synthesis Membranes', desc: '+60% water, +40% fuel.', mods: { waterMult: 0.6, fuelMult: 0.4 } } },
  { id: 'quorr', name: 'Quorr', species: 'Silicon storm-dwellers', system: 'glasswind', starfaring: false, temperament: 'neutral',
    defense: 140, baseRelation: 0, wants: ['scrap'], offers: ['rare'], color: '#c0c0ff',
    desc: 'Glass-bodied tribes that harvest lightning from endless storms.',
    tech: { id: 'f_quorr', name: 'Storm-Lattice Capacitors', desc: '+30% energy, +30% energy weapon damage.', mods: { energyMult: 0.3, energyWeaponMult: 0.3 } } },
  { id: 'veyru', name: "Vey'ru Nomads", species: 'Atomic-age twilight nomads', system: 'duskward', starfaring: false, temperament: 'neutral',
    defense: 450, baseRelation: -5, wants: ['fuel', 'components'], offers: ['alloys'], color: '#ffa0a0',
    desc: 'Rail-city nomads on a tidally locked world. Their railgun tradition rivals our own.',
    tech: { id: 'f_veyru', name: 'Hypervelocity Slug Casting', desc: '+60% ballistic damage, +25% shield pierce.', mods: { ballisticMult: 0.6, shieldPierce: 0.25 } } },
  { id: 'lumen', name: 'Lumen Motes', species: 'Microscopic bioluminescent collective', system: 'brightfall', starfaring: false, temperament: 'peaceful',
    defense: 40, baseRelation: 15, wants: ['water'], offers: ['exotics'], color: '#fff080',
    desc: 'Trillions of glowing motes forming a planet-sized neural network.',
    tech: { id: 'f_lumen', name: 'Biolume Neural Lattices', desc: '+50% research.', mods: { researchMult: 0.5 } } },
  { id: 'hruun', name: 'Hruun Titans', species: 'Massive high-gravity giants', system: 'gravemoor', starfaring: false, temperament: 'neutral',
    defense: 350, baseRelation: 0, wants: ['food'], offers: ['ore', 'alloys'], color: '#a0a070',
    desc: 'Slow, ancient, enormous. A single Hruun conversation can take a week.',
    tech: { id: 'f_hruun', name: 'Gravitic Bone-Weave', desc: '+50% construction speed, +20% hull.', mods: { constructionMult: 0.5, hullMult: 0.2 } } },
  { id: 'sere', name: 'Sere Archivists', species: 'Caretakers of a precursor archive', system: 'echo', starfaring: false, temperament: 'peaceful',
    defense: 160, baseRelation: 10, wants: ['components'], offers: ['salvage'], color: '#80d0d0',
    desc: 'A small monastic species tending a sleeping precursor archive they do not understand.',
    tech: { id: 'f_sere', name: 'Precursor Star Charts', desc: '+50% FTL speed, +50% study speed.', mods: { ftlSpeedMult: 0.5, studyMult: 0.5 } } },
];
export const FACTION_MAP: Record<string, FactionDef> = Object.fromEntries(FACTIONS.map(f => [f.id, f]));

// Register faction techs into the tech table (acquired only via study/diplomacy/trade/occupation).
for (const f of FACTIONS) {
  const t = { id: f.tech.id, name: f.tech.name, branch: 'xeno' as const, cost: 0, prereqs: [], desc: f.tech.desc, mods: f.tech.mods, faction: f.id };
  TECHS.push(t);
  TECH_MAP[t.id] = t;
}

// ------------------------------------------------------------------ Galaxy
export const SYSTEMS: SystemDef[] = [
  { id: 'sol', name: 'Sol', x: 90, y: 300, star: '#ffe28a', jump: SOL_JUMP },
  { id: 'verdant', name: 'Verdant Coil', x: 220, y: 140, star: '#c8ff9a', faction: 'myrrhani', jump: { x: 930, y: 300 } },
  { id: 'tidewell', name: 'Tidewell', x: 230, y: 470, star: '#9ad0ff', faction: 'pelagi', jump: { x: 930, y: 300 } },
  { id: 'merrow', name: "Merrow's Star", x: 340, y: 290, star: '#ffd27a', faction: 'talkesh', jump: { x: 930, y: 300 } },
  { id: 'glasswind', name: 'Glasswind', x: 380, y: 90, star: '#e0e0ff', faction: 'quorr', jump: { x: 930, y: 300 } },
  { id: 'brightfall', name: 'Brightfall', x: 400, y: 510, star: '#fff6a0', faction: 'lumen', jump: { x: 930, y: 300 } },
  { id: 'ashen', name: 'Ashen Deep', x: 490, y: 200, star: '#ff9a6a', faction: 'ghultar', jump: { x: 930, y: 300 } },
  { id: 'lyrae', name: 'Lyrae Veil', x: 500, y: 390, star: '#bfefff', faction: 'ossuan', jump: { x: 930, y: 300 } },
  { id: 'duskward', name: 'Duskward', x: 610, y: 80, star: '#ff7a7a', faction: 'veyru', jump: { x: 930, y: 300 } },
  { id: 'gravemoor', name: 'Gravemoor', x: 630, y: 520, star: '#d0c090', faction: 'hruun', jump: { x: 930, y: 300 } },
  { id: 'ironhold', name: 'Ironhold', x: 660, y: 300, star: '#ffb070', faction: 'korrgan', jump: { x: 930, y: 300 } },
  { id: 'echo', name: 'Echo Vault', x: 770, y: 170, star: '#a0ffff', faction: 'sere', jump: { x: 930, y: 300 } },
  { id: 'cinder', name: 'Cinder Maw', x: 790, y: 420, star: '#ff6040', faction: 'drenn', jump: { x: 930, y: 300 } },
  { id: 'halcyon', name: 'Halcyon Drift', x: 900, y: 80, star: '#f0c0ff', faction: 'aelith', jump: { x: 930, y: 300 } },
  { id: 'null', name: 'Null Meridian', x: 910, y: 290, star: '#80ffc0', faction: 'synthari', jump: { x: 930, y: 300 } },
  { id: 'kessar', name: "Kessar's Reach", x: 930, y: 520, star: '#ff3030', faction: 'vharr', jump: { x: 930, y: 300 } },
];
export const SYSTEM_MAP: Record<string, SystemDef> = Object.fromEntries(SYSTEMS.map(s => [s.id, s]));

export const LANES: [string, string][] = [
  ['sol', 'verdant'], ['sol', 'tidewell'], ['sol', 'merrow'],
  ['verdant', 'glasswind'], ['verdant', 'merrow'], ['tidewell', 'brightfall'], ['tidewell', 'merrow'],
  ['merrow', 'ashen'], ['merrow', 'lyrae'], ['glasswind', 'ashen'], ['glasswind', 'duskward'],
  ['brightfall', 'lyrae'], ['brightfall', 'gravemoor'], ['ashen', 'duskward'], ['ashen', 'ironhold'],
  ['lyrae', 'ironhold'], ['lyrae', 'gravemoor'], ['duskward', 'echo'], ['duskward', 'halcyon'],
  ['ironhold', 'echo'], ['ironhold', 'cinder'], ['gravemoor', 'cinder'], ['echo', 'halcyon'],
  ['echo', 'null'], ['null', 'halcyon'], ['null', 'cinder'], ['cinder', 'kessar'], ['null', 'kessar'],
];
export const laneId = (a: string, b: string) => 'lane:' + [a, b].sort().join('-');

// Each system: homeworld + colonizable worlds. [name, tags, deposits, solar, x, y]
type WorldSpec = [string, SiteTag[], Partial<Record<Res, number>>, number, number, number];
const SYSTEM_WORLDS: Record<string, WorldSpec[]> = {
  verdant:    [['Coil Minor', ['moon'], { ore: 1.5, water: 1 }, 1, 620, 200]],
  tidewell:   [['Reefstone', ['asteroid'], { ore: 3, rare: 1 }, 0.8, 650, 420]],
  merrow:     [['Bazaar Ring', ['asteroid'], { ore: 2, rare: 2 }, 1, 640, 180], ['Merrow IV', ['planet'], { ore: 1, water: 1, fuel: 1 }, 0.9, 300, 450]],
  glasswind:  [['Shard Belt', ['asteroid'], { rare: 3, ore: 1 }, 1, 300, 160]],
  brightfall: [['Glowmoon', ['moon'], { exotics: 1.5, water: 0.5 }, 1.2, 640, 400]],
  ashen:      [['Cinderfall', ['planet'], { ore: 4, rare: 1.5 }, 0.8, 640, 180]],
  lyrae:      [['Veil Nebula Pocket', ['gasgiant'], { exotics: 2, fuel: 2 }, 0.4, 300, 170]],
  duskward:   [['Dawnside Moon', ['moon'], { ore: 2, fuel: 1 }, 1.5, 650, 420]],
  gravemoor:  [['Leaden Ring', ['asteroid'], { ore: 5, rare: 1 }, 0.7, 640, 200]],
  ironhold:   [['Wreckers\' Belt', ['asteroid', 'wreck'], { salvage: 3, ore: 2 }, 0.8, 300, 180]],
  echo:       [['Archive Moon', ['moon', 'wreck'], { salvage: 2, exotics: 1 }, 0.9, 640, 180]],
  cinder:     [['Hive Crust', ['planet'], { rare: 3, ore: 2 }, 1.1, 300, 430]],
  halcyon:    [['Lantern Giant', ['gasgiant'], { exotics: 3, fuel: 3 }, 0.6, 640, 420]],
  null:       [['Calculus', ['planet'], { rare: 2, ore: 2, exotics: 1 }, 1, 300, 170]],
  kessar:     [['Kessar Prime Moon', ['moon'], { exotics: 2, rare: 2 }, 1, 640, 200]],
};
const HOMEWORLD_NAMES: Record<string, string> = {
  myrrhani: 'Verdant Coil Prime', pelagi: 'Tidewell', talkesh: 'Merrow Exchange', quorr: 'Glasswind', lumen: 'Brightfall',
  ghultar: 'Ashen Deep', ossuan: 'Lyrae Choirworld', veyru: 'Duskward', hruun: 'Gravemoor', korrgan: 'Ironhold Bastion',
  sere: 'Echo Vault', drenn: 'Cinder Maw Hive', aelith: 'Halcyon Sanctum', synthari: 'Null Meridian Core', vharr: 'Vharr Throne',
};

export function systemSites(): SiteDef[] {
  const out: SiteDef[] = [];
  for (const sys of SYSTEMS) {
    if (sys.id === 'sol') continue;
    const f = FACTION_MAP[sys.faction!];
    out.push({ id: 'hw_' + f.id, name: HOMEWORLD_NAMES[f.id], view: sys.id, x: 470, y: 300, region: 'sys:' + sys.id,
      tags: ['planet', 'homeworld', 'space'], deposits: {}, solar: 1, faction: f.id,
      desc: `Homeworld of the ${f.name}. ${f.desc}` });
    SYSTEM_WORLDS[sys.id].forEach((w, i) => {
      out.push({ id: `${sys.id}_${i}`, name: w[0], view: sys.id, x: w[4], y: w[5], region: 'sys:' + sys.id,
        tags: [...w[1], 'space'], deposits: w[2], solar: w[3], claimTech: 'c_exo', claimCost: { alloys: 200, components: 80, exotics: 5 },
        desc: `A world in the ${sys.name} system.` });
    });
  }
  return out;
}

export function systemRegions(): RegionDef[] {
  const out: RegionDef[] = [];
  const threatFor = (f?: FactionDef) => !f ? 15 : f.temperament === 'aggressive' ? 55 : f.starfaring ? 22 : 10;
  for (const sys of SYSTEMS) {
    if (sys.id === 'sol') continue;
    const f = FACTION_MAP[sys.faction!];
    out.push({ id: 'sys:' + sys.id, name: sys.name, baseThreat: threatFor(f), shield: f.starfaring ? 0.7 : 0.3, scale: 5,
      raiders: f.temperament === 'aggressive' ? `${f.name} warbands` : 'void pirates' });
  }
  for (const [a, b] of LANES) {
    const fa = FACTION_MAP[SYSTEM_MAP[a].faction ?? ''], fb = FACTION_MAP[SYSTEM_MAP[b].faction ?? ''];
    const t = Math.max(threatFor(fa), threatFor(fb)) * 0.8 + 8;
    out.push({ id: laneId(a, b), name: `${SYSTEM_MAP[a].name} – ${SYSTEM_MAP[b].name} Lane`, baseThreat: t, shield: 0.6, scale: 6,
      raiders: 'fold-space pirates' });
  }
  return out;
}
