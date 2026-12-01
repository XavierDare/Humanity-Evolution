export type Terrain =
  | 'deep' | 'shallow' | 'plains' | 'grass' | 'forest' | 'jungle' | 'desert' | 'ash' | 'glass' | 'ruins'
  | 'hills' | 'mountains' | 'ice' | 'tundra' | 'lava' | 'rock' | 'crater' | 'toxic' | 'crystal';

export interface TerrainInfo { name: string; color: string; h: number; water: boolean; cost: number; desc: string }

// cost = land movement points to enter (water units use 1 on water)
export const TERRAIN: Record<Terrain, TerrainInfo> = {
  deep:      { name: 'Deep Ocean', color: '#123a5c', h: 0.0, water: true, cost: Infinity, desc: 'Open ocean.' },
  shallow:   { name: 'Shallows', color: '#2a6f8f', h: 0.05, water: true, cost: Infinity, desc: 'Coastal waters.' },
  plains:    { name: 'Cracked Flats', color: '#9a8662', h: 0.3, water: false, cost: 1, desc: 'Sun-baked, cracked open ground.' },
  grass:     { name: 'Grassland', color: '#5f9a48', h: 0.3, water: false, cost: 1, desc: 'Fertile land.' },
  forest:    { name: 'Forest', color: '#2f6b35', h: 0.38, water: false, cost: 2, desc: 'Dense woods.' },
  jungle:    { name: 'Xeno Jungle', color: '#2f8a6a', h: 0.4, water: false, cost: 2, desc: 'Alien growth, teeming with life.' },
  desert:    { name: 'Scorched Desert', color: '#c29a62', h: 0.3, water: false, cost: 1, desc: 'Wind-blown sand over dead ground.' },
  ash:       { name: 'Ash Waste', color: '#6e5d52', h: 0.3, water: false, cost: 1, desc: 'Fallout-choked wasteland.' },
  glass:     { name: 'Glassed Crater', color: '#4d6b66', h: 0.22, water: false, cost: 1, desc: 'Ground fused to glass by orbital fire.' },
  ruins:     { name: 'City Ruins', color: '#7a7470', h: 0.34, water: false, cost: 2, desc: 'Remains of a pre-war city. Full of scrap.' },
  hills:     { name: 'Hills', color: '#857055', h: 0.55, water: false, cost: 2, desc: 'Rough, defensible terrain.' },
  mountains: { name: 'Mountains', color: '#8c8a88', h: 0.95, water: false, cost: 3, desc: 'Peaks. Slow going, great sight lines.' },
  ice:       { name: 'Ice Sheet', color: '#dfeef5', h: 0.4, water: false, cost: 2, desc: 'Frozen water: a reliable supply.' },
  tundra:    { name: 'Tundra', color: '#9fb0a8', h: 0.32, water: false, cost: 1, desc: 'Cold, thin soil.' },
  lava:      { name: 'Lava Field', color: '#a33a1a', h: 0.25, water: false, cost: Infinity, desc: 'Molten rock.' },
  rock:      { name: 'Bare Rock', color: '#6b6560', h: 0.35, water: false, cost: 1, desc: 'Airless regolith.' },
  crater:    { name: 'Crater', color: '#4f4a46', h: 0.2, water: false, cost: 2, desc: 'Impact basin.' },
  toxic:     { name: 'Toxic Flats', color: '#8a8f3a', h: 0.28, water: false, cost: 2, desc: 'Corrosive atmosphere pools here.' },
  crystal:   { name: 'Crystal Spires', color: '#8fd8e8', h: 0.7, water: false, cost: 2, desc: 'Silicon growths that sing in the wind.' },
};

export type Feature = 'ore' | 'rare' | 'fuel' | 'salvage' | 'exotic' | 'scrap' | 'nest' | 'camp' | 'geo' | 'flora' | 'aquifer';

export const FEATURE_INFO: Record<Feature, { name: string; color: string; desc: string }> = {
  ore:     { name: 'Ore Seam', color: '#c27c4e', desc: 'Mine for ore.' },
  rare:    { name: 'Rare Earths', color: '#d58cff', desc: 'Extract rare earths.' },
  fuel:    { name: 'Fuel Deposit', color: '#ff8a4c', desc: 'Petrochemicals, ice or gas for fuel.' },
  salvage: { name: 'Alien Wreck', color: '#3ef0c0', desc: 'Vharr wreckage. Salvage for alien technology. Often guarded.' },
  exotic:  { name: 'Exotic Anomaly', color: '#ff5fd2', desc: 'Strange particles. Source of exotic matter.' },
  scrap:   { name: 'Scrap Field', color: '#a8957a', desc: 'Salvageable metal.' },
  nest:    { name: 'Creature Nest', color: '#c0392b', desc: 'Hostile wildlife breeds here. Clear it out.' },
  camp:    { name: 'Raider Camp', color: '#e67e22', desc: 'Scavenger raiders operate from here. They hunt convoys.' },
  geo:     { name: 'Geothermal Vent', color: '#ffb347', desc: 'Free power for a generator built here.' },
  flora:   { name: 'Fertile Soil', color: '#8fd16a', desc: 'Farms here produce more.' },
  aquifer: { name: 'Aquifer', color: '#5fb8ff', desc: 'Clean water for reclaimers.' },
};

// ------------------------------------------------------------ what each kind of ground gives a settlement
export type YieldKey = 'food' | 'water' | 'scrap' | 'ore' | 'rare' | 'fuel' | 'salvage' | 'energy';
/** Per-turn yield of a hex: the city tile gives double, an improved hex gives it in full (and boosts a matching
 * improvement), and every other hex in the footprint a quarter. Terraforming changes it. */
export const TILE_YIELD: Partial<Record<Terrain, Partial<Record<YieldKey, number>>>> = {
  deep: { food: 0.5, water: 1 }, shallow: { food: 1, water: 1 },
  plains: { food: 0.5 }, grass: { food: 1.5 }, forest: { food: 0.5, scrap: 0.5 }, jungle: { food: 1 },
  desert: { energy: 1 }, ash: { scrap: 0.3 }, glass: { salvage: 0.1, energy: 0.5 }, ruins: { scrap: 1 },
  hills: { ore: 0.8 }, mountains: { ore: 1 }, ice: { water: 1.5 }, tundra: { water: 0.5, food: 0.3 },
  lava: { energy: 2 }, rock: { ore: 0.5 }, crater: { ore: 0.5, rare: 0.1 }, toxic: { fuel: 0.5 }, crystal: { rare: 0.3, energy: 1 },
};
export const yieldText = (t: Terrain) => Object.entries(TILE_YIELD[t] ?? {}).map(([k, v]) => `+${v} ${k}`).join(', ');
