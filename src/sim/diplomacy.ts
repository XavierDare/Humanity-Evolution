import { FACTIONS, FACTION_MAP } from '../data/factions';
import { TECH_MAP } from '../data/techs';
import { hexDist } from '../world/hex';
import {
  getMods, hasTech, log, uni, type GameState, type Settlement,
} from './state';
import { hasFacility } from './economy';
import { refreshExplored, unitVisible } from './fog';

export function acquireTech(s: GameState, techId: string, how: string) {
  if (hasTech(s, techId)) return;
  s.research.done.push(techId);
  log(s, `✦ Xeno technology acquired through ${how}: ${TECH_MAP[techId].name}! ${TECH_MAP[techId].desc}`, 'story');
}

export function discoverSystem(s: GameState, sys: string) {
  if (!s.knownSystems.includes(sys)) s.knownSystems.push(sys);
  if (s.exploredSystems.includes(sys)) return;
  s.exploredSystems.push(sys);
  const U = uni(s);
  for (const n of U.systems[sys].lanes) if (!s.knownSystems.includes(n)) s.knownSystems.push(n);
  log(s, `🔭 ${U.systems[sys].name} charted: ${U.systems[sys].bodies.length - 1} worlds detected.`, 'story');
  const f = FACTIONS.find(x => x.system === sys);
  if (f) makeContact(s, f.id, 'a fold scout');
}

export function makeContact(s: GameState, fid: string, via: string) {
  const f = s.factions[fid];
  if (f.contacted) return;
  f.contacted = true;
  if (f.status === 'unknown') f.status = 'contact';
  const d = FACTION_MAP[fid];
  log(s, `👁 First contact with the ${d.name} (${d.species}) via ${via}. ${d.desc}`, 'story');
}

/** Contact factions whose units or cities the player can currently see. */
export function checkContacts(s: GameState) {
  for (const u of s.units) if (s.factions[u.owner] && !s.factions[u.owner].contacted && unitVisible(s, u)) makeContact(s, u.owner, 'our scouts');
  for (const st of s.settlements) {
    if (!s.factions[st.owner] || s.factions[st.owner].contacted || st.orbital) continue;
    if (unitVisible(s, { owner: st.owner, loc: { k: 'surf', body: st.body, c: st.c, r: st.r } })) makeContact(s, st.owner, 'our scouts');
  }
}

export const envoyCost = (fid: string) => (FACTION_MAP[fid].starfaring ? 150 : 80);

export function sendEnvoy(s: GameState, fid: string): string | null {
  const f = s.factions[fid], d = FACTION_MAP[fid];
  if (!f.contacted) return 'No contact';
  if (f.status === 'occupied') return 'Under our occupation';
  if (f.envoyCooldown > 0) return `Envoy returns in ${f.envoyCooldown} turns`;
  if (s.credits < envoyCost(fid)) return `Need ${envoyCost(fid)} credits`;
  s.credits -= envoyCost(fid);
  const gain = (d.temperament === 'aggressive' ? 6 : d.temperament === 'peaceful' ? 14 : 10) * getMods(s).diplomacyMult;
  f.relation = Math.min(100, f.relation + gain);
  f.envoyCooldown = 3;
  log(s, `Envoy received by the ${d.name}. Relations +${Math.round(gain)}.`);
  return null;
}

export function signAccord(s: GameState, fid: string): string | null {
  const f = s.factions[fid], d = FACTION_MAP[fid];
  if (!f.contacted || f.relation < 60) return 'Relations must reach 60';
  if (f.status === 'accord' || f.status === 'occupied') return 'Not possible now';
  f.status = 'accord'; f.knowledge = 100;
  acquireTech(s, d.tech.id, d.starfaring ? `the ${d.name} Accord` : `an Uplift Pact with the ${d.name}`);
  return null;
}

export function declareWar(s: GameState, fid: string) {
  const f = s.factions[fid];
  f.status = 'war'; f.relation = Math.min(f.relation, -60);
  log(s, `⚔ We are at war with the ${FACTION_MAP[fid].name}.`, 'bad');
}

export function captureCapital(s: GameState, st: Settlement) {
  const fid = st.owner;
  const d = FACTION_MAP[fid];
  const f = s.factions[fid];
  if (!d) return;
  st.owner = 'player'; st.integrity = 30; st.pop = Math.max(4, st.pop * 0.5);
  st.name = `${st.name} (Occupied)`;
  f.status = 'occupied'; f.knowledge = 100;
  for (const u of [...s.units]) if (u.owner === fid && u.loc.k === 'surf' && u.loc.body === st.body) u.owner = 'wild'; // insurgents
  acquireTech(s, d.tech.id, `the occupation of ${st.name}`);
  log(s, `⚑ The ${d.name} capital has fallen to human forces. Remaining warriors fight on as insurgents.`, 'story');
  for (const o of FACTIONS) {
    if (o.id === fid || !s.factions[o.id].contacted) continue;
    s.factions[o.id].relation -= o.temperament === 'aggressive' ? 5 : o.temperament === 'peaceful' ? 30 : 18;
  }
  if (fid === 'vharr') s.victory = 'liberation';
  refreshExplored(s);
}

export function tickDiplomacy(s: GameState) {
  const m = getMods(s);
  for (const d of FACTIONS) {
    const f = s.factions[d.id];
    if (f.envoyCooldown > 0) f.envoyCooldown--;
    if (!f.contacted || f.status === 'occupied') continue;
    if (f.status !== 'accord') f.relation += (d.baseRelation - f.relation) * 0.01;
    // study: observation posts in player settlements near their capital
    const cap = s.settlements.find(x => x.owner === d.id && !x.orbital);
    if (cap) {
      const posts = s.settlements.filter(x => x.owner === 'player' && x.body === cap.body && hasFacility(x, 'observatory') && hexDist(x, cap) <= 12).length;
      if (posts && f.knowledge < 100) f.knowledge = Math.min(100, f.knowledge + posts * 2.5 * m.studyMult * (d.starfaring ? 0.6 : 1));
    }
    if (f.knowledge >= 100 && !hasTech(s, d.tech.id)) acquireTech(s, d.tech.id, `study of the ${d.name}`);
    if (d.temperament === 'aggressive') {
      if (f.status === 'contact' && f.relation <= -50) declareWar(s, d.id);
      else if (f.status === 'war' && f.relation > -30) { f.status = 'contact'; log(s, `The ${d.name} agree to a ceasefire.`, 'good'); }
    }
  }
}
