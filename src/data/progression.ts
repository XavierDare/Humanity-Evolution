// Leaders, humanity's three paths, artifacts and random events: data only (rules in sim/progression.ts).
import type { Mods, Stock } from './types';

// ------------------------------------------------------------ leader
export interface Bonus { id: string; name: string; desc: string; mods?: Partial<Mods>; /** starting affinity points */ aff?: Partial<Record<PathId, number>>; credits?: number }

/** The leader's background, like a Civ: Beyond Earth sponsor: one strong, defining bonus. */
export const BACKGROUNDS: Bonus[] = [
  { id: 'marshal', name: 'Field Marshal', desc: 'Led the last army of Earth. +15% attack for all our units.', mods: { attackMult: 0.15 } },
  { id: 'engineer', name: 'Chief Engineer', desc: 'Kept the bunker running through the long night. +20% construction speed, +10% alloys.', mods: { constructionMult: 0.2, alloyMult: 0.1 } },
  { id: 'scientist', name: 'Lead Scientist', desc: 'Studied the Vharr wrecks before anyone else. +15% research.', mods: { researchMult: 0.15 } },
  { id: 'envoy', name: 'Envoy', desc: 'A voice the aliens listen to. +50% diplomacy, +25% trade income, 60 credits to start.', mods: { diplomacyMult: 0.5, tradeMult: 0.25 }, credits: 60 },
  { id: 'ranger', name: 'Wasteland Ranger', desc: 'Knows the ash like home. +1 sight, infantry take half fallout damage, expeditions yield 50% more.', mods: { sightBonus: 1, radProtectInf: 0.5, expeditionMult: 0.5 } },
];

/** Personality traits: pick two. Most cut both ways. */
export const TRAITS: Bonus[] = [
  { id: 'ruthless', name: 'Ruthless', desc: '+10% attack, but -20% diplomacy.', mods: { attackMult: 0.1, diplomacyMult: -0.2 } },
  { id: 'charismatic', name: 'Charismatic', desc: '+30% diplomacy and +10% population growth.', mods: { diplomacyMult: 0.3, growthMult: 0.1 } },
  { id: 'frugal', name: 'Frugal', desc: '-15% unit and building upkeep, +20% storage.', mods: { upkeepMult: -0.15, storageMult: 0.2 } },
  { id: 'curious', name: 'Curious', desc: '+10% research and +50% expedition rewards.', mods: { researchMult: 0.1, expeditionMult: 0.5 } },
  { id: 'paranoid', name: 'Paranoid', desc: '+20% defense, but -10% population growth.', mods: { defenseMult: 0.2, growthMult: -0.1 } },
  { id: 'industrious', name: 'Industrious', desc: '+15% alloys and spare parts, but -10% food.', mods: { alloyMult: 0.15, scrapMult: 0.15, foodMult: -0.1 } },
  { id: 'hardy', name: 'Hardy', desc: 'Infantry shrug off 30% of fallout and heal 1 extra point a turn.', mods: { radProtectInf: 0.3, regen: 1 } },
  { id: 'visionary', name: 'Visionary', desc: '+25% path (affinity) gains from every source.', mods: { affinityMult: 0.25 } },
  { id: 'xenophile', name: 'Xenophile', desc: '+30% study and trade with aliens; starts with 6 Symbiosis points.', mods: { studyMult: 0.3, tradeMult: 0.3 }, aff: { hybrid: 6 } },
  { id: 'xenophobe', name: 'Xenophobe', desc: '+10% attack and 6 Ascendancy points, but -30% diplomacy.', mods: { attackMult: 0.1, diplomacyMult: -0.3 }, aff: { purity: 6 } },
];

/** Perks earned as the leader gains experience: three are offered at each new level, pick one. */
export const PERKS: Bonus[] = [
  { id: 'quartermaster', name: 'Quartermaster', desc: '-10% upkeep.', mods: { upkeepMult: -0.1 } },
  { id: 'drill', name: 'Drill Sergeant', desc: '+10% attack.', mods: { attackMult: 0.1 } },
  { id: 'architect', name: 'Architect', desc: '+15% construction speed.', mods: { constructionMult: 0.15 } },
  { id: 'scholar', name: 'Scholar', desc: '+10% research.', mods: { researchMult: 0.1 } },
  { id: 'pathfinder', name: 'Pathfinder', desc: '+1 sight and +25% expedition rewards.', mods: { sightBonus: 1, expeditionMult: 0.25 } },
  { id: 'logistician', name: 'Logistician', desc: '+20% convoy cargo, +10% ground speed.', mods: { cargoMult: 0.2, groundSpeedMult: 0.1 } },
  { id: 'medic', name: 'Field Medic', desc: 'Units heal 1 extra point a turn.', mods: { regen: 1 } },
  { id: 'diplomat', name: 'Silver Tongue', desc: '+25% diplomacy.', mods: { diplomacyMult: 0.25 } },
  { id: 'agronomist', name: 'Agronomist', desc: '+15% food and water.', mods: { foodMult: 0.15, waterMult: 0.15 } },
  { id: 'prospector', name: 'Prospector', desc: '+20% ore and rare earths.', mods: { oreMult: 0.2, rareMult: 0.2 } },
  { id: 'fortifier', name: 'Fortifier', desc: '+15% defense.', mods: { defenseMult: 0.15 } },
  { id: 'zealot', name: 'Zealot', desc: '+25% path (affinity) gains.', mods: { affinityMult: 0.25 } },
  { id: 'salvager', name: 'Salvager', desc: '+25% alien salvage and spare parts.', mods: { salvageMult: 0.25, scrapMult: 0.1 } },
  { id: 'grower', name: 'Population Planner', desc: '+15% growth, +10% housing.', mods: { growthMult: 0.15, housingMult: 0.1 } },
];
/** Leader experience needed for each level (level 1 at the start). */
export const LEADER_XP = [0, 40, 100, 180, 280, 400, 550, 730];
export const PORTRAITS = ['star', 'infantry', 'research', 'diplomacy', 'engineer', 'scout'];
export const LEADER_COLORS = ['#5fd3e6', '#f4d995', '#8fd16a', '#ff8a5e', '#c48bff', '#e8e8e8'];

// ------------------------------------------------------------ humanity's paths (affinities)
export type PathId = 'purity' | 'hybrid' | 'xeno';
export interface Doctrine { id: string; path: PathId; tier: number; name: string; desc: string; look: string; cost: Stock; mods: Partial<Mods> }
export const PATHS: Record<PathId, { name: string; short: string; color: string; desc: string; perLevel: Partial<Mods>; levelDesc: string }> = {
  purity: { name: 'Terran Ascendancy', short: 'Ascendancy', color: '#6fb2ff', desc: 'Pure human domination: steel, discipline and machines. Humanity stays human and takes the stars by force.',
    perLevel: { defenseMult: 0.05, alloyMult: 0.05, housingMult: 0.05, diplomacyMult: -0.05 }, levelDesc: 'Each level: +5% defense, alloys and housing, -5% diplomacy' },
  hybrid: { name: 'Symbiosis', short: 'Symbiosis', color: '#4fe3b0', desc: 'Human-xeno hybridization: splice alien biology into our own, live with the new world rather than against it.',
    perLevel: { foodMult: 0.05, researchMult: 0.04, radProtectInf: 0.15, diplomacyMult: 0.1 }, levelDesc: 'Each level: +5% food, +4% research, +15% infantry fallout protection, +10% diplomacy' },
  xeno: { name: 'Transcendence', short: 'Transcendence', color: '#c46bff', desc: 'Full xeno conversion: shed the human form. Stronger, stranger, and less and less like the people we were.',
    perLevel: { regen: 0.5, upkeepMult: -0.05, energyWeaponMult: 0.05, growthMult: -0.05 }, levelDesc: 'Each level: units heal +0.5, -5% upkeep, +5% energy weapons, -5% growth' },
};
/** Points needed for path levels 1-5. */
export const PATH_LEVELS = [8, 20, 36, 56, 80];
/** Doctrines are enacted, not researched: the first one commits humanity to that path. */
export const DOCTRINES: Doctrine[] = [
  { id: 'p1', path: 'purity', tier: 1, name: 'Terran Exosuits', desc: '+25% infantry armor.', look: 'Our soldiers wear blued-steel exosuit plating.', cost: { alloys: 40, components: 10 }, mods: { infantryArmor: 0.25 } },
  { id: 'p2', path: 'purity', tier: 2, name: 'Fortress Doctrine', desc: '+15% defense for every unit, +10% vehicle armor.', look: 'Settlements bristle with steel plating and floodlights.', cost: { alloys: 80, components: 25 }, mods: { defenseMult: 0.15, vehicleArmor: 0.1 } },
  { id: 'p3', path: 'purity', tier: 3, name: 'Pure Strain Act', desc: '+15% attack, +10% growth, -20% diplomacy.', look: 'Human-only armies in polished war colours.', cost: { alloys: 140, components: 50 }, mods: { attackMult: 0.15, growthMult: 0.1, diplomacyMult: -0.2 } },
  { id: 'h1', path: 'hybrid', tier: 1, name: 'Splice Clinics', desc: 'Infantry +50% fallout protection and heal 1 extra point a turn.', look: 'Spliced soldiers: faint teal veins under the skin.', cost: { food: 60, salvage: 15 }, mods: { radProtectInf: 0.5, regen: 1 } },
  { id: 'h2', path: 'hybrid', tier: 2, name: 'Living Architecture', desc: '+20% food, +15% housing.', look: 'Buildings grown with luminous xeno tissue.', cost: { food: 120, salvage: 30 }, mods: { foodMult: 0.2, housingMult: 0.15 } },
  { id: 'h3', path: 'hybrid', tier: 3, name: 'Symbiont Bond', desc: '+15% research, +30% diplomacy.', look: 'Hybrid troops glow with symbiont light.', cost: { food: 200, salvage: 60, exotics: 2 }, mods: { researchMult: 0.15, diplomacyMult: 0.3 } },
  { id: 'x1', path: 'xeno', tier: 1, name: 'Xeno Grafts', desc: '+10% attack, infantry immune to fallout.', look: 'Grafted chitin darkens our soldiers violet.', cost: { salvage: 30, rare: 10 }, mods: { attackMult: 0.1, radProtectInf: 1 } },
  { id: 'x2', path: 'xeno', tier: 2, name: 'Hive Structures', desc: '-20% upkeep.', look: 'Crystal growths and egg clusters sprout through our settlements.', cost: { salvage: 60, rare: 25 }, mods: { upkeepMult: -0.2 } },
  { id: 'x3', path: 'xeno', tier: 3, name: 'The Conversion', desc: 'Units heal 2 extra a turn, +25% energy weapons, -20% growth.', look: 'Our infantry are no longer human: tall, scaled xeno warriors.', cost: { salvage: 100, rare: 40, exotics: 3 }, mods: { regen: 2, energyWeaponMult: 0.25, growthMult: -0.2 } },
];
export const DOCTRINE_MAP = Object.fromEntries(DOCTRINES.map(d => [d.id, d]));
/** Path points granted by researching a technology, by id prefix or exact id. */
export function techAffinity(id: string): Partial<Record<PathId, number>> {
  if (id.startsWith('f_')) return { xeno: 5, hybrid: 2 };
  if (id === 'r_robots' || id === 'r_mech' || id === 'r_ai') return { purity: 4 };
  if (id.startsWith('r_') || id.startsWith('m_')) return { purity: 2 };
  if (id === 'x_bio' || id === 'c_exo' || id === 's_xenobotany') return { hybrid: 4 };
  if (id.startsWith('x_')) return { hybrid: 2, xeno: 1 };
  if (id.startsWith('a_')) return {};
  if (id.startsWith('w_')) return { purity: 1, xeno: 1 };
  return {};
}

// ------------------------------------------------------------ artifacts (found by expeditions, then researched)
export interface Artifact { id: string; name: string; desc: string; tech: { name: string; desc: string; cost: number; mods?: Partial<Mods>; aff?: Partial<Record<PathId, number>> } }
export const ARTIFACTS: Artifact[] = [
  { id: 'datacore', name: 'Vharr Data Core', desc: 'A crystalline memory lattice still humming with alien code.', tech: { name: 'Decrypted Data Core', desc: '+20% research.', cost: 60, mods: { researchMult: 0.2 }, aff: { hybrid: 2 } } },
  { id: 'seedvault', name: 'Sealed Seed Vault', desc: 'Pre-war seeds in a nitrogen vault, untouched by fallout.', tech: { name: 'Seed Vault Revival', desc: '+25% food, +10% growth.', cost: 45, mods: { foodMult: 0.25, growthMult: 0.1 }, aff: { purity: 2 } } },
  { id: 'armory', name: 'Pre-War Armory Schematics', desc: 'Military blueprints for weapons Earth never got to build.', tech: { name: 'Lost Armory', desc: '+15% attack.', cost: 70, mods: { attackMult: 0.15 }, aff: { purity: 4 } } },
  { id: 'spores', name: 'Dormant Xeno Spores', desc: 'Alien spores that bond with any living tissue they touch.', tech: { name: 'Spore Symbiosis', desc: '+40% infantry fallout protection, +8 Symbiosis.', cost: 55, mods: { radProtectInf: 0.4 }, aff: { hybrid: 8 } } },
  { id: 'livingcrystal', name: 'Living Crystal', desc: 'A crystal that grows, pulses, and seems to think.', tech: { name: 'Crystal Resonance', desc: '+15% energy weapons, +8 Transcendence.', cost: 65, mods: { energyWeaponMult: 0.15 }, aff: { xeno: 8 } } },
  { id: 'orbitalmap', name: 'Orbital Survey Archive', desc: 'Satellite maps of the old world and its orbit.', tech: { name: 'Old World Charts', desc: '+1 sight, +10% ground speed.', cost: 40, mods: { sightBonus: 1, groundSpeedMult: 0.1 } } },
  { id: 'genearchive', name: 'Human Gene Archive', desc: 'The genome of ten thousand pre-war humans, preserved.', tech: { name: 'Gene Archive', desc: '+15% growth, +8 Ascendancy.', cost: 50, mods: { growthMult: 0.15 }, aff: { purity: 8 } } },
  { id: 'foldshard', name: 'Fold Shard', desc: 'A splinter of folded space from a Vharr drive.', tech: { name: 'Shard Harmonics', desc: '+50% exotic matter, +20% FTL speed.', cost: 80, mods: { exoticMult: 0.5, ftlSpeedMult: 0.2 }, aff: { xeno: 3 } } },
  { id: 'reactorcore', name: 'Intact Fusion Cell', desc: 'A military fusion cell that survived the bombardment.', tech: { name: 'Salvaged Fusion', desc: '+20% energy, +10% construction.', cost: 55, mods: { energyMult: 0.2, constructionMult: 0.1 } } },
];
export const ARTIFACT_MAP = Object.fromEntries(ARTIFACTS.map(a => [a.id, a]));

// ------------------------------------------------------------ random events
export type EventEffect = { res?: Stock; aff?: Partial<Record<PathId, number>>; xp?: number; research?: number; pop?: number; hostile?: string; unit?: string; relation?: number; credits?: number };
export interface EventChoice { label: string; result: string; effect: EventEffect; /** cost that must be affordable from the capital */ cost?: Stock }
export interface GameEvent { id: string; title: string; text: string; art: 'raid' | 'contact' | 'tech' | 'intro' | 'objective'; minTurn: number; choices: EventChoice[] }
export const EVENTS_DATA: GameEvent[] = [
  { id: 'refugees', title: 'Refugees at the Gate', minTurn: 4, art: 'intro', text: 'A ragged column of survivors walks out of the ash, asking for shelter.',
    choices: [{ label: 'Take them in', result: 'The settlement grows, and so do the bread lines.', effect: { pop: 1.5, res: { food: -25 }, aff: { purity: 1 } } },
      { label: 'Give supplies and send them on', result: 'They leave grateful, spreading word of us.', effect: { res: { food: -10, water: -10 }, xp: 8 } },
      { label: 'Turn them away', result: 'The gates stay shut.', effect: {} }] },
  { id: 'spore_bloom', title: 'Spore Bloom', minTurn: 8, art: 'tech', text: 'Violet spores have bloomed across the hydroponics bay overnight. The crops beneath them are thriving.',
    choices: [{ label: 'Study them', result: 'Our scientists cultivate the strain. Some volunteer as test subjects.', effect: { research: 30, aff: { hybrid: 4 } } },
      { label: 'Burn it all', result: 'Scorched and sterilised. Nothing alien grows in our halls.', effect: { res: { food: -15 }, aff: { purity: 4 } } },
      { label: 'Let it spread', result: 'The spores seep into the water. People start to dream strange dreams.', effect: { res: { food: 40 }, aff: { xeno: 4 } } }] },
  { id: 'raider_envoy', title: 'A Raider Warlord Offers Terms', minTurn: 10, art: 'raid', text: 'A scavenger warlord sends a messenger: pay tribute, and the raids will stop. For a while.',
    choices: [{ label: 'Pay 40 alloys', result: 'The warlord takes the metal. The roads go quiet.', cost: { alloys: 40 }, effect: { res: { alloys: -40 }, xp: 5 } },
      { label: 'Send the messenger back in pieces', result: 'A raiding party is already on its way.', effect: { hostile: 'raiders', aff: { purity: 2 } } }] },
  { id: 'old_bunker', title: 'Sealed Bunker Found', minTurn: 6, art: 'objective', text: 'Engineers break into a sealed pre-war bunker beneath the capital. The air inside is fifty years old.',
    choices: [{ label: 'Strip it for parts', result: 'Crates of spare parts and alloy stock.', effect: { res: { scrap: 50, alloys: 25 } } },
      { label: 'Recover the archives', result: 'Terabytes of pre-war research.', effect: { research: 45 } }] },
  { id: 'mutant_child', title: 'The Changed Child', minTurn: 14, art: 'contact', text: 'A child is born with luminous eyes and skin that heals overnight. The settlement is divided.',
    choices: [{ label: 'Celebrate the change', result: 'Some call it evolution. Hybrid births follow.', effect: { aff: { hybrid: 5 }, pop: 0.5 } },
      { label: 'Study the child in isolation', result: 'The lab learns much, and keeps it quiet.', effect: { research: 25, aff: { xeno: 3 } } },
      { label: 'Enforce the purity screening', result: 'Order is kept. Fear lingers.', effect: { aff: { purity: 5 }, pop: -0.3 } }] },
  { id: 'fallout_storm', title: 'Radiation Storm', minTurn: 5, art: 'raid', text: 'A black storm front rolls in from the craters, glowing at its heart.',
    choices: [{ label: 'Seal the blast doors', result: 'Work stops for the duration, but everyone lives.', effect: { res: { food: -15, water: -15 } } },
      { label: 'Keep the shifts running', result: 'Production holds. The infirmary fills.', effect: { pop: -0.5, res: { scrap: 25 } } }] },
  { id: 'trader', title: 'Wandering Trader', minTurn: 7, art: 'intro', text: 'A trader\'s crawler rumbles up, loaded with goods from settlements we have never heard of.',
    choices: [{ label: 'Buy components (30 scrap)', result: 'Fair trade.', cost: { scrap: 30 }, effect: { res: { scrap: -30, components: 12 } } },
      { label: 'Buy salvage maps (20 food)', result: 'The maps point to promising ruins.', cost: { food: 20 }, effect: { res: { food: -20 }, xp: 6, research: 15 } },
      { label: 'Wave them on', result: 'The crawler fades into the haze.', effect: {} }] },
  { id: 'drone_swarm', title: 'Drone Swarm Spotted', minTurn: 12, art: 'raid', text: 'A swarm of Vharr maintenance drones has woken up and is heading for our territory.',
    choices: [{ label: 'Prepare defenses', result: 'They will meet our guns.', effect: { hostile: 'drone', xp: 4 } },
      { label: 'Try to hack them', result: 'Our techs scramble their signal: they drop out of the sky. We salvage the wrecks.', effect: { res: { salvage: 12 }, research: 10, aff: { xeno: 2 } } }] },
  { id: 'veterans', title: 'Veterans Return', minTurn: 9, art: 'objective', text: 'A squad of pre-war soldiers, long thought dead, marches out of the wasteland.',
    choices: [{ label: 'Enlist them', result: 'A seasoned Marine Squad joins our ranks.', effect: { unit: 'marines', aff: { purity: 1 } } },
      { label: 'Make them instructors', result: 'Their drills sharpen everyone.', effect: { xp: 15 } }] },
  { id: 'xeno_signal', title: 'A Voice in the Static', minTurn: 16, art: 'contact', text: 'Our radio picks up a signal: a melody, repeating, from somewhere under the ice.',
    choices: [{ label: 'Answer it', result: 'The melody changes in reply. Our linguists are obsessed.', effect: { research: 30, aff: { hybrid: 2, xeno: 2 } } },
      { label: 'Jam it', result: 'Silence. Whatever it was, it is not listening any more.', effect: { aff: { purity: 3 } } }] },
  { id: 'cache', title: 'Supply Cache', minTurn: 3, art: 'objective', text: 'Scouts report a pre-war supply cache in a collapsed overpass near the capital.',
    choices: [{ label: 'Haul it home', result: 'Food, water and fuel, still sealed.', effect: { res: { food: 30, water: 30, fuel: 10 } } }] },
  { id: 'plague', title: 'Fever in the Lower Levels', minTurn: 18, art: 'raid', text: 'A fever is spreading through the crowded lower levels of the capital.',
    choices: [{ label: 'Quarantine (lose output)', result: 'Contained, at a price.', effect: { res: { food: -20, alloys: -15 } } },
      { label: 'Use the xeno serum', result: 'It works. The patients are changed, though.', effect: { aff: { hybrid: 3, xeno: 2 } } },
      { label: 'Let it burn out', result: 'The fever passes. Not everyone does.', effect: { pop: -1 } }] },
];
export const EVENT_MAP = Object.fromEntries(EVENTS_DATA.map(e => [e.id, e]));
