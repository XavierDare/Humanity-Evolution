// Civics: humanity's policies. One per category (plus a free slot once humanity can fold space). Each one helps
// and hurts, pleases some of humanity's internal factions and angers others.
import type { Mods } from './types';
import type { PathId } from './progression';

export type CivicCat = 'government' | 'labour' | 'society';
export type InnerFaction = 'purists' | 'hybridists' | 'transcendents';
export interface Civic {
  id: string; cat: CivicCat; name: string; desc: string;
  mods?: Partial<Mods>;
  /** unlocked by this technology (none: available from the start) */
  tech?: string;
  /** only for this humanity path, or never for this path */
  path?: PathId; notPath?: PathId;
  /** approval change for each internal faction while enacted */
  approval?: Partial<Record<InnerFaction, number>>;
}
export const CIVIC_CATS: Record<CivicCat, string> = { government: 'Government', labour: 'Labour', society: 'Society' };
export const CIVICS: Civic[] = [
  // ---- government
  { id: 'council', cat: 'government', name: 'Survivor Council', desc: 'Elders of the bunker decide together. +5 stability.', mods: { stability: 5 } },
  { id: 'military', cat: 'government', name: 'Military Council', desc: 'The officers rule. +20% defense, +10% attack, -5 stability.', tech: 'w_md1', mods: { defenseMult: 0.2, attackMult: 0.1, stability: -5 }, approval: { purists: 10, hybridists: -5 } },
  { id: 'technocracy', cat: 'government', name: 'Technocracy', desc: 'Scientists and engineers run the colonies. +15% research, -10% food.', tech: 'x_analysis', mods: { researchMult: 0.15, foodMult: -0.1 }, approval: { hybridists: 8, transcendents: 5, purists: -5 } },
  { id: 'assembly', cat: 'government', name: 'Colonial Assembly', desc: 'Every settlement sends delegates. +10 stability, -10% construction speed.', tech: 'c_hab', mods: { stability: 10, constructionMult: -0.1 }, approval: { purists: 3, hybridists: 3, transcendents: 3 } },
  { id: 'directorate', cat: 'government', name: 'Terran Directorate', desc: 'One will, one humanity. -15% upkeep, +10% alloys, -5 stability.', tech: 'p_orbital', path: 'purity', mods: { upkeepMult: -0.15, alloyMult: 0.1, stability: -5 }, approval: { purists: 15, transcendents: -15 } },
  { id: 'synod', cat: 'government', name: 'Synod of Change', desc: 'The changed lead the unchanged. +30% path gains, +5 stability.', tech: 'p_orbital', path: 'xeno', mods: { affinityMult: 0.3, stability: 5 }, approval: { transcendents: 15, purists: -20 } },
  // ---- labour
  { id: 'scavenge', cat: 'labour', name: 'Scavenger Economy', desc: 'Everyone strips the ruins. +15% scrap and salvage.', mods: { scrapMult: 0.15, salvageMult: 0.15 } },
  { id: 'conscription', cat: 'labour', name: 'Conscription', desc: 'Every adult serves. -20% upkeep, -15% growth.', tech: 'w_md1', mods: { upkeepMult: -0.2, growthMult: -0.15 }, approval: { purists: 5, hybridists: -5 } },
  { id: 'rationing', cat: 'labour', name: 'Rationing', desc: 'Strict shares for all: people need 20% less food and water. -8 stability.', tech: 's_hydro', mods: { stability: -8 } },
  { id: 'markets', cat: 'labour', name: 'Free Markets', desc: 'Let traders trade. +40% trade income, +10% alloys; shortages hurt stability twice as much.', tech: 'l_convoy', mods: { tradeMult: 0.4, alloyMult: 0.1 }, approval: { hybridists: 5 } },
  { id: 'automation', cat: 'labour', name: 'Automation Guilds', desc: 'Machines do the work. -15% workers needed, -4 stability.', tech: 's_automation', mods: { workerMult: -0.15, stability: -4 }, approval: { transcendents: 5, purists: -3 } },
  { id: 'charters', cat: 'labour', name: 'Corporate Charters', desc: 'Companies run the colonies for profit. +15% alloys and components, -5 stability.', tech: 'p_orbital', mods: { alloyMult: 0.15, componentMult: 0.15, stability: -5 }, approval: { hybridists: 5, purists: -5 } },
  // ---- society
  { id: 'faith', cat: 'society', name: 'Faith in Terra', desc: 'The old world will rise again. +8 stability, -15% path gains toward Transcendence.', mods: { stability: 8 }, notPath: 'xeno', approval: { purists: 10, transcendents: -10 } },
  { id: 'martial', cat: 'society', name: 'Martial Law', desc: 'Soldiers on every corner: no riots or uprisings, -15% research, -10% growth.', tech: 'w_md1', mods: { researchMult: -0.15, growthMult: -0.1 }, approval: { purists: 5, hybridists: -10, transcendents: -10 } },
  { id: 'xenostudies', cat: 'society', name: 'Xeno Studies', desc: 'Alien life is taught in every school. +10% research, +10% path gains.', tech: 'x_analysis', mods: { researchMult: 0.1, affinityMult: 0.1 }, approval: { hybridists: 10, transcendents: 5, purists: -10 } },
  { id: 'frontier', cat: 'society', name: 'Frontier Spirit', desc: 'Go further, build again. +20% growth, half the distance-from-capital penalty.', tech: 'c_hab', mods: { growthMult: 0.2 }, approval: { purists: 3, hybridists: 3 } },
  { id: 'circuses', cat: 'society', name: 'Bread and Circuses', desc: 'Free shows and rations: +12 stability, -2 credits a turn per settlement.', tech: 'c_luna', mods: { stability: 12 } },
  { id: 'openborders', cat: 'society', name: 'Open Borders', desc: 'Aliens may come and go. +30% diplomacy, +20% trade, -3 stability.', tech: 'p_ftl', mods: { diplomacyMult: 0.3, tradeMult: 0.2, stability: -3 }, approval: { transcendents: 10, hybridists: 5, purists: -15 } },
];
export const CIVIC_MAP: Record<string, Civic> = Object.fromEntries(CIVICS.map(c => [c.id, c]));
export const DEFAULT_CIVICS: Record<CivicCat, string> = { government: 'council', labour: 'scavenge', society: 'faith' };
/** the free slot (any category) opens with the Fold Drive */
export const FREE_SLOT_TECH = 'p_ftl';

export const INNER: Record<InnerFaction, { name: string; path: PathId; color: string; desc: string; bonus: string; bonusMods: Partial<Mods> }> = {
  purists: { name: 'Purists', path: 'purity', color: '#6fb2ff', desc: 'Humanity must stay human: steel, discipline, the old world.', bonus: '+10% defense', bonusMods: { defenseMult: 0.1 } },
  hybridists: { name: 'Hybridists', path: 'hybrid', color: '#4fe3b0', desc: 'Live with the new world: splice, adapt, trade.', bonus: '+10% food and +5% research', bonusMods: { foodMult: 0.1, researchMult: 0.05 } },
  transcendents: { name: 'Transcendents', path: 'xeno', color: '#c46bff', desc: 'Shed the old flesh. The aliens are what we will become.', bonus: '+10% research', bonusMods: { researchMult: 0.1 } },
};
