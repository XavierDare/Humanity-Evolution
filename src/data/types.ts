// Core type definitions shared by data tables and the simulation.

export const RESOURCES = [
  'food', 'water', 'scrap', 'ore', 'alloys', 'rare', 'components',
  'salvage', 'fuel', 'exotics', 'colonists',
] as const;
export type Res = typeof RESOURCES[number];
export type Stock = Partial<Record<Res, number>>;

export const RES_INFO: Record<Res, { name: string; color: string; icon: string }> = {
  food:       { name: 'Food',          color: '#8fd16a', icon: '🌾' },
  water:      { name: 'Water',         color: '#5fb8ff', icon: '💧' },
  scrap:      { name: 'Scrap',         color: '#a8957a', icon: '⚙' },
  ore:        { name: 'Ore',           color: '#c27c4e', icon: '⛏' },
  alloys:     { name: 'Alloys',        color: '#c9d1d9', icon: '▣' },
  rare:       { name: 'Rare Earths',   color: '#d58cff', icon: '◆' },
  components: { name: 'Components',    color: '#ffd166', icon: '⌬' },
  salvage:    { name: 'Alien Salvage', color: '#3ef0c0', icon: '☄' },
  fuel:       { name: 'Fuel',          color: '#ff8a4c', icon: '⛽' },
  exotics:    { name: 'Exotic Matter', color: '#ff5fd2', icon: '✷' },
  colonists:  { name: 'Colonists',     color: '#ffffff', icon: '👥' },
};

/** Kinds of travel a leg of a route can involve. */
export type LegType = 'ground' | 'tether' | 'lift' | 'space' | 'ftl';

/** Site environment tags, used for building placement and claim rules. */
export type SiteTag =
  | 'terra' | 'orbit' | 'moon' | 'planet' | 'asteroid' | 'gasgiant' | 'icy'
  | 'launchsite' | 'wreck' | 'homeworld' | 'space';

export interface Mods {
  foodMult: number; waterMult: number; oreMult: number; alloyMult: number;
  rareMult: number; salvageMult: number; fuelMult: number; scrapMult: number;
  energyMult: number; solarMult: number; researchMult: number; housingMult: number;
  componentMult: number; exoticMult: number;
  ballisticMult: number; energyWeaponMult: number; energyWeapons: number;
  shieldPierce: number; escortMult: number; escortLossMult: number; hullMult: number;
  cargoMult: number; raidChanceMult: number; loadMult: number;
  groundSpeedMult: number; spaceSpeedMult: number; ftlSpeedMult: number;
  constructionMult: number; stolenRecovery: number; workerMult: number;
  growthMult: number; patrolMult: number; tradeMult: number; diplomacyMult: number;
  studyMult: number; storageMult: number; upkeepMult: number; sightBonus: number;
  /** Armor & robotics */
  infantryArmor: number; vehicleArmor: number; radProtectInf: number; radProtectVeh: number; robotMult: number;
  /** Leader, paths and artifacts */
  attackMult: number; defenseMult: number; regen: number; expeditionMult: number; affinityMult: number;
  /** Society: added to every settlement's stability */
  stability: number;
}

export const BASE_MODS: Mods = {
  stability: 0,
  foodMult: 1, waterMult: 1, oreMult: 1, alloyMult: 1, rareMult: 1, salvageMult: 1,
  fuelMult: 1, scrapMult: 1, energyMult: 1, solarMult: 1, researchMult: 1, housingMult: 1,
  componentMult: 1, exoticMult: 1,
  ballisticMult: 1, energyWeaponMult: 1, energyWeapons: 0, shieldPierce: 0,
  escortMult: 1, escortLossMult: 1, hullMult: 1,
  cargoMult: 1, raidChanceMult: 1, loadMult: 1,
  groundSpeedMult: 1, spaceSpeedMult: 1, ftlSpeedMult: 1,
  constructionMult: 1, stolenRecovery: 0, workerMult: 1,
  growthMult: 1, patrolMult: 1, tradeMult: 1, diplomacyMult: 1, studyMult: 1,
  storageMult: 1, upkeepMult: 1, sightBonus: 0,
  infantryArmor: 0, vehicleArmor: 0, radProtectInf: 0, radProtectVeh: 0, robotMult: 1,
  attackMult: 1, defenseMult: 1, regen: 0, expeditionMult: 1, affinityMult: 1,
};
