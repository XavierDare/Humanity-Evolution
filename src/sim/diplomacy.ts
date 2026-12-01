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
  // ships passing overhead are only met by our own craft or stations up there: no contact from the ground of Terra
  const inOrbit = (body: string) => s.units.some(p => p.owner === 'player' && p.loc.k === 'orbit' && p.loc.body === body) || s.settlements.some(x => x.owner === 'player' && x.orbital && x.body === body);
  for (const u of s.units) {
    if (!s.factions[u.owner] || s.factions[u.owner].contacted || !unitVisible(s, u)) continue;
    if (u.loc.k !== 'surf' && !(u.loc.k === 'orbit' && inOrbit(u.loc.body))) continue;
    makeContact(s, u.owner, u.loc.k === 'surf' ? 'our scouts' : 'our spacecraft');
  }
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
  if (f.status === 'accord' || f.status === 'alliance' || f.status === 'occupied' || f.status === 'vassal') return 'Not possible now';
  f.status = 'accord'; f.knowledge = 100;
  acquireTech(s, d.tech.id, d.starfaring ? `the ${d.name} Accord` : `an Uplift Pact with the ${d.name}`);
  return null;
}

/** Why a civilization at war will not yet submit, or null if it would. */
export function submissionError(s: GameState, fid: string): string | null {
  const f = s.factions[fid];
  if (f.status !== 'war') return 'Only an enemy at war can be made to submit';
  const cap = s.settlements.find(x => x.owner === fid && !x.orbital);
  if (!cap) return 'They have no capital to threaten';
  const ours = s.units.filter(u => u.owner === 'player' && u.loc.k === 'surf' && u.loc.body === cap.body && hexDist(u.loc, cap) <= 3 && u.route == null);
  const theirs = s.units.filter(u => u.owner === fid && u.loc.k === 'surf' && u.loc.body === cap.body && hexDist(u.loc, cap) <= 4);
  if (!ours.length) return 'Our army must stand within 3 hexes of their capital';
  if (cap.integrity > 50 && theirs.length >= ours.length) return `Break their defenses first (capital ${Math.round(cap.integrity)}%, ${theirs.length} defenders vs our ${ours.length})`;
  return null;
}
/** A beaten civilization becomes our vassal: it keeps its capital, stops fighting and hands over its technology. */
export function demandSubmission(s: GameState, fid: string): string | null {
  const err = submissionError(s, fid); if (err) return err;
  const f = s.factions[fid], d = FACTION_MAP[fid];
  f.status = 'vassal'; f.relation = Math.max(f.relation, 0); f.knowledge = 100;
  acquireTech(s, d.tech.id, `the surrender of the ${d.name}`);
  log(s, `⚑ The ${d.name} submit to humanity and become our vassal state.`, 'story');
  return null;
}

export function declareWar(s: GameState, fid: string) {
  const f = s.factions[fid];
  const betrayal = f.status === 'alliance' || f.status === 'accord' || hasTreaty(s, fid, 'nap');
  if (f.treaties) f.treaties = {};   // war tears up every treaty
  f.status = 'war'; f.relation = Math.min(f.relation, betrayal ? -100 : -60);
  log(s, `⚔ We are at war with the ${FACTION_MAP[fid].name}.`, 'bad');
  if (betrayal) {
    // breaking a treaty: everyone who knows us trusts us less
    for (const o of FACTIONS) if (o.id !== fid && s.factions[o.id].contacted) s.factions[o.id].relation -= 25;
    log(s, `Word of our betrayal of the ${FACTION_MAP[fid].name} spreads. Every civilization trusts us less.`, 'bad');
  }
  alliesJoin(s, fid);
}
/** Our allies declare war on whoever we are fighting. */
function alliesJoin(s: GameState, enemy: string) {
  for (const o of FACTIONS) {
    if (o.id === enemy || s.factions[o.id].status !== 'alliance') continue;
    const pair = [o.id, enemy].sort().join('|');
    if ((s.factionWars ??= []).includes(pair)) continue;
    s.factionWars.push(pair);
    log(s, `⚔ Our allies the ${o.name} declare war on the ${FACTION_MAP[enemy].name}.`, 'story');
  }
}
/** Cost in credits of making peace with an enemy. */
export const peaceCost = (s: GameState, fid: string) => Math.round((FACTION_MAP[fid].starfaring ? 120 : 60) + Math.max(0, -s.factions[fid].relation - 60) * 2);
export function peaceError(s: GameState, fid: string): string | null {
  const f = s.factions[fid];
  if (f.status !== 'war') return 'We are not at war';
  if (fid === 'vharr') return 'The Vharr do not make peace with prey';
  if (f.relation < -90) return 'They are too angry to talk (send envoys, win battles)';
  if (s.credits < peaceCost(s, fid)) return `Need ${peaceCost(s, fid)} credits in reparations`;
  return null;
}
export function makePeace(s: GameState, fid: string): string | null {
  const err = peaceError(s, fid); if (err) return err;
  const f = s.factions[fid];
  s.credits -= peaceCost(s, fid);
  f.status = 'contact'; f.relation = Math.max(f.relation, -30) + 10;
  for (const o of FACTIONS) if (s.factions[o.id].status === 'alliance') s.factionWars = (s.factionWars ?? []).filter(p => p !== [o.id, fid].sort().join('|'));
  log(s, `☮ Peace signed with the ${FACTION_MAP[fid].name}.`, 'good');
  return null;
}
export function allianceError(s: GameState, fid: string): string | null {
  const f = s.factions[fid];
  if (f.status !== 'accord') return 'Sign an accord first';
  if (f.relation < 80) return 'Relations must reach 80';
  if (s.credits < 100) return 'Need 100 credits for the treaty summit';
  return null;
}
/** A full military alliance: they join our wars, share scouting and science, and send aid. */
export function formAlliance(s: GameState, fid: string): string | null {
  const err = allianceError(s, fid); if (err) return err;
  const f = s.factions[fid];
  s.credits -= 100; f.status = 'alliance';
  log(s, `🤝 Alliance formed with the ${FACTION_MAP[fid].name}! They will fight our enemies, share their research and send aid.`, 'story');
  for (const o of FACTIONS) if (s.factions[o.id].status === 'war') alliesJoin(s, o.id);
  return null;
}
export function leaveAlliance(s: GameState, fid: string): string | null {
  const f = s.factions[fid]; if (f.status !== 'alliance') return 'Not allied';
  f.status = 'accord'; f.relation -= 20;
  log(s, `The alliance with the ${FACTION_MAP[fid].name} is dissolved. The accord remains.`, 'bad');
  return null;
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
    if (!f.contacted || f.status === 'occupied' || f.status === 'vassal') continue;
    if (f.status !== 'accord' && f.status !== 'alliance') f.relation += (d.baseRelation - f.relation) * 0.01;
    // allies send aid every 12 turns: some of what they trade in, delivered to our capital
    if (f.status === 'alliance' && s.turn % 12 === 0) {
      const hq = s.settlements.find(x => x.id === s.hq);
      if (hq) { for (const r of d.offers) hq.stock[r] = (hq.stock[r] ?? 0) + 20; log(s, `The ${d.name} send aid: ${d.offers.map(r => `20 ${r}`).join(', ')}.`, 'good'); }
    }
    // study: observation posts in player settlements near their capital
    const cap = s.settlements.find(x => x.owner === d.id && !x.orbital);
    if (cap) {
      const posts = s.settlements.filter(x => x.owner === 'player' && x.body === cap.body && hasFacility(x, 'observatory') && hexDist(x, cap) <= 12).length;
      if (posts && f.knowledge < 100) f.knowledge = Math.min(100, f.knowledge + posts * 2.5 * m.studyMult * (d.starfaring ? 0.6 : 1));
    }
    // studying them only prepares the ground: their technology must be traded for (accord), taken by
    // conquest, or surrendered by a vassal
    if (d.temperament === 'aggressive') {
      if (f.status === 'contact' && f.relation <= -50 && !hasTreaty(s, d.id, 'nap')) { declareWar(s, d.id); log(s, `The ${d.name} have declared war on us!`, 'bad'); }
      else if (f.status === 'war' && f.relation > -30) { f.status = 'contact'; log(s, `The ${d.name} agree to a ceasefire.`, 'good'); }
    }
  }
}

// ------------------------------------------------------------ treaties
export const TREATY_INFO = {
  research: { name: 'Research Agreement', turns: 20, cost: 80, minRel: 20, desc: '+8% research for 20 turns' },
  trade: { name: 'Trade Agreement', turns: 30, cost: 0, minRel: 30, desc: '+3 credits a turn and warming relations for 30 turns' },
  nap: { name: 'Non-Aggression Pact', turns: 30, cost: 0, minRel: -10, desc: 'neither side may declare war for 30 turns' },
} as const;
export type TreatyKind = keyof typeof TREATY_INFO;
export const hasTreaty = (s: GameState, fid: string, k: TreatyKind) => (s.factions[fid].treaties?.[k] ?? 0) > s.turn;
export function treatyError(s: GameState, fid: string, k: TreatyKind): string | null {
  const f = s.factions[fid], t = TREATY_INFO[k];
  if (!f.contacted || f.status === 'war' || f.status === 'occupied') return 'Not possible now';
  if (hasTreaty(s, fid, k)) return `Active for ${(f.treaties![k] ?? 0) - s.turn} more turns`;
  if (f.relation < t.minRel) return `Relations must reach ${t.minRel}`;
  if (s.credits < t.cost) return `Need ${t.cost} credits`;
  return null;
}
export function signTreaty(s: GameState, fid: string, k: TreatyKind, free = false): string | null {
  const err = free ? null : treatyError(s, fid, k); if (err) return err;
  const f = s.factions[fid], t = TREATY_INFO[k];
  if (!free) s.credits -= t.cost;
  (f.treaties ??= {})[k] = s.turn + t.turns; f.relation += 5;
  log(s, `📜 ${t.name} signed with the ${FACTION_MAP[fid].name}: ${t.desc}.`, 'good');
  return null;
}
/** Per turn: trade agreements pay and warm relations. */
export function tickTreaties(s: GameState) {
  for (const d of FACTIONS) {
    const f = s.factions[d.id];
    if (hasTreaty(s, d.id, 'trade')) { s.credits += 3; f.relation = Math.min(100, f.relation + 0.5); }
    for (const k of Object.keys(f.treaties ?? {}) as TreatyKind[]) if (f.treaties![k] === s.turn) log(s, `The ${TREATY_INFO[k].name} with the ${d.name} has expired.`, 'info');
  }
}

// ------------------------------------------------------------ proposals from the aliens
const PROPOSAL_TEXT = (s: GameState, p: NonNullable<GameState['proposal']>) => {
  const d = FACTION_MAP[p.fid], t = p.target ? FACTION_MAP[p.target].name : '';
  return {
    accord: `The ${d.name} propose a formal Accord. They will share their technology, ${d.tech.name}, as a token of trust.`,
    alliance: `The ${d.name} propose a full military alliance: shared wars, shared science, mutual aid.`,
    peace: `The ${d.name} are tired of this war and offer peace, with no reparations asked.`,
    help: `Our allies the ${d.name} are at war with the ${t} and ask us to join the fight. Refusing will strain the alliance.`,
    research: `The ${d.name} offer a Research Agreement: both sides fund joint projects (${TREATY_INFO.research.cost} credits) for +8% research over 20 turns.`,
    trade: `The ${d.name} propose a Trade Agreement: +3 credits a turn and warmer relations for 30 turns.`,
    nap: `The ${d.name} propose a Non-Aggression Pact for 30 turns.`,
    tribute: `The ${d.name} demand tribute: 60 credits, or they will remember the insult.`,
  }[p.kind];
};
export function proposalText(s: GameState) { return s.proposal ? PROPOSAL_TEXT(s, s.proposal) : ''; }
export const proposalTitle = (k: string) => ({ accord: 'Accord Proposed', alliance: 'Alliance Proposed', peace: 'Peace Offer', help: 'Call to Arms', research: 'Research Agreement', trade: 'Trade Agreement', nap: 'Non-Aggression Pact', tribute: 'Tribute Demanded' } as Record<string, string>)[k];

/** Every few turns one civilization may approach us with a proposal (answered on a decision card). */
export function tickProposals(s: GameState) {
  if (s.proposal || s.turn < (s.nextProposal ?? 8)) return;
  const known = FACTIONS.filter(d => s.factions[d.id].contacted && !['occupied', 'vassal'].includes(s.factions[d.id].status));
  for (let i = known.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [known[i], known[j]] = [known[j], known[i]]; }
  for (const d of known) {
    const f = s.factions[d.id];
    let p: GameState['proposal'] = null;
    const allyWar = f.status === 'alliance' ? (s.factionWars ?? []).map(w => w.split('|')).find(w => w.includes(d.id) && s.factions[w.find(x => x !== d.id)!].status !== 'war' && s.factions[w.find(x => x !== d.id)!].contacted) : undefined;
    if (f.status === 'war' && d.id !== 'vharr' && f.relation > -75 && (d.temperament !== 'aggressive' || f.relation > -55)) p = { fid: d.id, kind: 'peace' };
    else if (allyWar) p = { fid: d.id, kind: 'help', target: allyWar.find(x => x !== d.id) };
    else if (f.status === 'accord' && f.relation >= 80) p = { fid: d.id, kind: 'alliance' };
    else if (f.status === 'contact' && f.relation >= 60) p = { fid: d.id, kind: 'accord' };
    else if (f.status !== 'war' && f.relation >= 30 && !hasTreaty(s, d.id, 'trade')) p = { fid: d.id, kind: 'trade' };
    else if (['accord', 'alliance'].includes(f.status) && !hasTreaty(s, d.id, 'research') && s.credits >= TREATY_INFO.research.cost) p = { fid: d.id, kind: 'research' };
    else if (d.temperament === 'aggressive' && f.status === 'contact' && f.relation < -15 && f.relation > -50) p = { fid: d.id, kind: Math.random() < 0.5 ? 'tribute' : 'nap' };
    else if (f.status === 'contact' && f.relation >= -10 && f.relation < 30 && !hasTreaty(s, d.id, 'nap') && d.temperament !== 'peaceful') p = { fid: d.id, kind: 'nap' };
    if (p) { s.proposal = p; break; }
  }
  s.nextProposal = s.turn + 5 + Math.floor(Math.random() * 5);
}
export function proposalAcceptError(s: GameState): string | null {
  const p = s.proposal; if (!p) return 'Nothing to answer';
  if (p.kind === 'research' && s.credits < TREATY_INFO.research.cost) return `Need ${TREATY_INFO.research.cost} credits`;
  if (p.kind === 'tribute' && s.credits < 60) return 'Need 60 credits';
  return null;
}
export function answerProposal(s: GameState, accept: boolean): string | null {
  const p = s.proposal; if (!p) return 'Nothing to answer';
  if (accept) { const err = proposalAcceptError(s); if (err) return err; }
  const f = s.factions[p.fid], d = FACTION_MAP[p.fid];
  s.proposal = null;
  if (!accept) {
    f.relation -= p.kind === 'help' ? 15 : p.kind === 'tribute' ? 20 : 4;
    log(s, `We declined the ${d.name}'s proposal.`, p.kind === 'help' || p.kind === 'tribute' ? 'bad' : 'info');
    if (p.kind === 'tribute' && d.temperament === 'aggressive' && f.relation <= -50) declareWar(s, p.fid);
    return null;
  }
  switch (p.kind) {
    case 'accord': f.relation = Math.max(f.relation, 60); return signAccord(s, p.fid);
    case 'alliance': f.relation = Math.max(f.relation, 80); s.credits += 100; return formAlliance(s, p.fid);
    case 'peace': f.status = 'contact'; f.relation = Math.max(f.relation, -30) + 10; log(s, `☮ Peace with the ${d.name}.`, 'good'); return null;
    case 'help': f.relation = Math.min(100, f.relation + 15); declareWar(s, p.target!); return null;
    case 'tribute': s.credits -= 60; f.relation += 10; log(s, `We paid the ${d.name} their tribute.`, 'info'); return null;
    default: return signTreaty(s, p.fid, p.kind, p.kind !== 'research') ?? (p.kind === 'research' ? null : null);
  }
}
