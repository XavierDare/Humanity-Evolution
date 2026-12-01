import type { Mods, Res } from './types';
import { TECHS, TECH_MAP } from './techs';
import type { BodyKind } from '../world/gen';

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

export interface SystemSeed { id: string; name: string; x: number; y: number; star: string; faction?: string }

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
    tech: { id: 'f_drenn', name: 'Bio-Adaptive Hulls', desc: '+50% hull, convoys take 30% less damage.', mods: { hullMult: 0.5, escortLossMult: -0.3 } } },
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

/** Homeworld planet type, unit tint and capital name for each faction. */
export const FACTION_HOME: Record<string, { kind: BodyKind; capital: string; world: string }> = {
  vharr: { kind: 'desert', capital: 'Vharr Throne', world: 'Kessar Prime' },
  ossuan: { kind: 'crystal', capital: 'The Great Choir', world: 'Lyrae Resonant' },
  talkesh: { kind: 'terran', capital: 'Merrow Exchange', world: 'Merrow III' },
  drenn: { kind: 'jungle', capital: 'Cinder Hive', world: 'Maw' },
  aelith: { kind: 'ice', capital: 'Halcyon Sanctum', world: 'Halcyon' },
  korrgan: { kind: 'barren', capital: 'Ironhold Bastion', world: 'Ironhold' },
  synthari: { kind: 'barren', capital: 'Meridian Core', world: 'Null Prime' },
  myrrhani: { kind: 'jungle', capital: 'The Heartgrove', world: 'Verdant Coil' },
  ghultar: { kind: 'desert', capital: 'Deepforge', world: 'Ashen Deep' },
  pelagi: { kind: 'ocean', capital: 'Coral Throne', world: 'Tidewell' },
  quorr: { kind: 'crystal', capital: 'Stormspire', world: 'Glasswind' },
  veyru: { kind: 'desert', capital: 'Railhome', world: 'Duskward' },
  lumen: { kind: 'jungle', capital: 'The Glow', world: 'Brightfall' },
  hruun: { kind: 'terran', capital: 'Stonehall', world: 'Gravemoor' },
  sere: { kind: 'tundra', capital: 'Echo Vault', world: 'Sere' },
};

for (const f of FACTIONS) {
  const t = { id: f.tech.id, name: f.tech.name, branch: 'xeno' as const, cost: 0, prereqs: [], desc: f.tech.desc, mods: f.tech.mods, faction: f.id };
  TECHS.push(t);
  TECH_MAP[t.id] = t;
}

export const SYSTEMS: SystemSeed[] = [
  { id: 'sol', name: 'Sol', x: 90, y: 300, star: '#ffe28a' },
  { id: 'verdant', name: 'Verdant Coil', x: 220, y: 140, star: '#c8ff9a', faction: 'myrrhani' },
  { id: 'tidewell', name: 'Tidewell', x: 230, y: 470, star: '#9ad0ff', faction: 'pelagi' },
  { id: 'merrow', name: "Merrow's Star", x: 340, y: 290, star: '#ffd27a', faction: 'talkesh' },
  { id: 'glasswind', name: 'Glasswind', x: 380, y: 90, star: '#e0e0ff', faction: 'quorr' },
  { id: 'brightfall', name: 'Brightfall', x: 400, y: 510, star: '#fff6a0', faction: 'lumen' },
  { id: 'ashen', name: 'Ashen Deep', x: 490, y: 200, star: '#ff9a6a', faction: 'ghultar' },
  { id: 'lyrae', name: 'Lyrae Veil', x: 500, y: 390, star: '#bfefff', faction: 'ossuan' },
  { id: 'duskward', name: 'Duskward', x: 610, y: 80, star: '#ff7a7a', faction: 'veyru' },
  { id: 'gravemoor', name: 'Gravemoor', x: 630, y: 520, star: '#d0c090', faction: 'hruun' },
  { id: 'ironhold', name: 'Ironhold', x: 660, y: 300, star: '#ffb070', faction: 'korrgan' },
  { id: 'echo', name: 'Echo Vault', x: 770, y: 170, star: '#a0ffff', faction: 'sere' },
  { id: 'cinder', name: 'Cinder Maw', x: 790, y: 420, star: '#ff6040', faction: 'drenn' },
  { id: 'halcyon', name: 'Halcyon Drift', x: 900, y: 80, star: '#f0c0ff', faction: 'aelith' },
  { id: 'null', name: 'Null Meridian', x: 910, y: 290, star: '#80ffc0', faction: 'synthari' },
  { id: 'kessar', name: "Kessar's Reach", x: 930, y: 520, star: '#ff3030', faction: 'vharr' },
];

export const LANES: [string, string][] = [
  ['sol', 'verdant'], ['sol', 'tidewell'], ['sol', 'merrow'],
  ['verdant', 'glasswind'], ['verdant', 'merrow'], ['tidewell', 'brightfall'], ['tidewell', 'merrow'],
  ['merrow', 'ashen'], ['merrow', 'lyrae'], ['glasswind', 'ashen'], ['glasswind', 'duskward'],
  ['brightfall', 'lyrae'], ['brightfall', 'gravemoor'], ['ashen', 'duskward'], ['ashen', 'ironhold'],
  ['lyrae', 'ironhold'], ['lyrae', 'gravemoor'], ['duskward', 'echo'], ['duskward', 'halcyon'],
  ['ironhold', 'echo'], ['ironhold', 'cinder'], ['gravemoor', 'cinder'], ['echo', 'halcyon'],
  ['echo', 'null'], ['null', 'halcyon'], ['null', 'cinder'], ['cinder', 'kessar'], ['null', 'kessar'],
];
export const laneId = (a: string, b: string) => [a, b].sort().join('~');
