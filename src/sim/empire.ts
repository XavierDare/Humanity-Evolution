// Empire-level AI for the alien civilizations: armies and fleets that grow over the game, colonies founded over
// time, war fleets sent against humanity, and fighting between civilizations at war with each other.
// Unit-level behaviour (moving, picking fights) stays in ai.ts.
import { UNIT_MAP } from '../data/units';
import { FACTIONS, FACTION_HOME, FACTION_MAP } from '../data/factions';
import { TERRAIN } from '../world/terrain';
import { getSurface, tileAt } from '../world/gen';
import { hexDist, hexesInRange } from '../world/hex';
import { diffOf, hasTech, log, rand, uni, type GameState, type Unit } from './state';
import { attackPower, killUnit, spawnUnit } from './units';
import { newSettlement } from './economy';
import { freeHexNear } from './ai';

const COLONY_NAMES = ['Reach', 'Hold', 'Spire', 'Deep', 'Crossing', 'Watch', 'Bloom', 'Gate'];
const idx = (fid: string) => FACTIONS.findIndex(f => f.id === fid);
const isWarship = (u: Unit) => UNIT_MAP[u.type].role === 'combat' && UNIT_MAP[u.type].mp > 0 && (UNIT_MAP[u.type].cat === 'space' || UNIT_MAP[u.type].cat === 'ftl');
const warships = (s: GameState, fid: string) => s.units.filter(u => u.owner === fid && isWarship(u));
const groundUnique = (fid: string) => { const d = UNIT_MAP['u_' + fid]; return d && d.cat !== 'space' && d.cat !== 'ftl' ? d.id : null; };
const spaceUnique = (fid: string) => { const d = UNIT_MAP['u_' + fid]; return d && (d.cat === 'space' || d.cat === 'ftl') ? d.id : null; };
/** Total fighting strength of a civilization (used to settle wars between civilizations). */
export const empirePower = (s: GameState, fid: string) => s.units.filter(u => u.owner === fid).reduce((t, u) => t + attackPower(s, u, 0) + UNIT_MAP[u.type].def * 0.5, 0);
const known = (s: GameState, fid: string) => !!s.factions[fid]?.contacted;

/** Called once per civilization per turn (from ai.ts spawns). */
export function empireTurn(s: GameState, fid: string) {
  const f = FACTION_MAP[fid], fs = s.factions[fid];
  if (!f || fs.status === 'occupied') return;
  const sp = diffOf(s).spawn;
  // spread the civilizations' bookkeeping over different turns
  const tick = (every: number) => (s.turn + idx(fid) * 3) % every === 0;
  if (tick(5)) growArmies(s, fid, sp);
  if (s.turn >= 40 && tick(40)) expand(s, fid);
  // war fleets only once humanity has a foothold in orbit (they have nothing to strike before), and the Vharr, whose
  // raids already harry Sol, only send invasion fleets once humanity can fold space
  const humanityInSpace = hasTech(s, 'p_orbital') && s.turn >= 80 && (fid !== 'vharr' || hasTech(s, 'p_ftl'));
  if (f.starfaring && fs.status === 'war' && humanityInSpace && tick(30)) launchStrike(s, fid);
}

/** Garrisons and fleets grow with the years (and with difficulty); civilizations field their own unique units. */
function growArmies(s: GameState, fid: string, sp: number) {
  const f = FACTION_MAP[fid];
  const grow = Math.min(2, Math.floor((s.turn * sp) / 90));
  for (const st of s.settlements.filter(x => x.owner === fid && !x.orbital)) {
    const capital = st.buildings[0]?.type === 'xeno_capital' && st.name === FACTION_HOME[fid].capital;
    const cap = capital ? (f.starfaring ? 4 : 3) + grow : 1 + Math.ceil(grow / 2);
    const garrison = s.units.filter(u => u.owner === fid && u.loc.k === 'surf' && u.loc.body === st.body && hexDist(u.loc, st) <= 6).length;
    if (garrison >= cap) continue;
    const uq = groundUnique(fid);
    const type = uq && rand(s) < 0.25 ? uq : f.starfaring && rand(s) < 0.5 || rand(s) < 0.25 ? 'x_walker' : 'x_infantry';
    const at = freeHexNear(s, type, fid, st.body, st);
    if (at) spawnUnit(s, type, fid, { k: 'surf', body: st.body, c: at.c, r: at.r }, { home: { c: st.c, r: st.r } });
  }
  if (!f.starfaring) return;
  const home = s.settlements.find(x => x.owner === fid && !x.orbital);
  if (!home) return;
  const ships = warships(s, fid).length, traders = s.units.filter(u => u.owner === fid && u.type === 'x_trader').length;
  if (ships < Math.min(5, 2 + Math.floor((s.turn * sp) / 80))) {
    const uq = spaceUnique(fid);
    spawnUnit(s, uq && rand(s) < 0.35 ? uq : 'x_cruiser', fid, { k: 'orbit', body: home.body });
  } else if (traders < 1) spawnUnit(s, 'x_trader', fid, { k: 'orbit', body: home.body });
}

/** Found a colony now and then: on the homeworld away from existing cities, or (star-faring) another world at home. */
function expand(s: GameState, fid: string) {
  const f = FACTION_MAP[fid], U = uni(s);
  const theirs = s.settlements.filter(x => x.owner === fid);
  if (!theirs.length || theirs.length >= Math.min(3, 1 + Math.floor(s.turn / 90))) return;
  const homeBody = theirs[0].body;
  const bodies = [homeBody, ...(f.starfaring ? U.systems[f.system].bodies.filter(b => b !== homeBody && U.bodies[b].w && !U.bodies[b].homeworldOf) : [])];
  for (let attempt = 0; attempt < 60; attempt++) {
    const body = bodies[Math.floor(rand(s) * bodies.length)], b = U.bodies[body];
    if (!b.w) continue;
    const surf = getSurface(U, body);
    const h = { c: Math.floor(rand(s) * b.w), r: Math.floor(rand(s) * b.h) };
    const T = TERRAIN[tileAt(surf, h.c, h.r).t];
    if (T.water || !isFinite(T.cost) || T.cost > 1) continue;
    if (s.settlements.some(x => x.body === body && !x.orbital && hexDist(x, h) < 7)) continue;
    if (body === homeBody && hexDist(theirs[0], h) > 14) continue;
    const name = `${FACTION_HOME[fid].capital} ${COLONY_NAMES[(theirs.length + idx(fid)) % COLONY_NAMES.length]}`;
    const st = newSettlement(s, fid, body, h.c, h.r, name, false);
    st.pop = 12; st.stock = { food: 200, water: 200, alloys: 150 };
    st.buildings.push({ type: 'hab', c: h.c, r: h.r, left: 0 }, { type: 'hydro', c: h.c, r: h.r, left: 0 });
    const at = freeHexNear(s, 'x_infantry', fid, body, h);
    if (at) spawnUnit(s, 'x_infantry', fid, { k: 'surf', body, c: at.c, r: at.r }, { home: h });
    if (known(s, fid)) log(s, `The ${f.name} have founded a new colony: ${name} on ${b.name}.`, 'info', { body, c: h.c, r: h.r });
    return;
  }
}

/** Send a war fleet to humanity's nearest world: it fights in orbit, bombards, lands troops and later withdraws. */
function launchStrike(s: GameState, fid: string) {
  const U = uni(s), f = FACTION_MAP[fid];
  const home = s.settlements.find(x => x.owner === fid && !x.orbital); if (!home) return;
  const homeSys = U.bodies[home.body].system;
  const fleet = warships(s, fid).filter(u => !u.name && u.loc.k === 'orbit' && U.bodies[u.loc.body].system === homeSys);
  if (fleet.length < 3) return;   // keep the home fleet until there are enough ships to spare
  const targets = s.settlements.filter(x => x.owner === 'player');
  if (!targets.length) return;
  const target = targets.find(x => !x.orbital && U.bodies[x.body].system !== 'sol') ?? targets.find(x => !x.orbital) ?? targets[0];
  const sys = U.bodies[target.body].system;
  const go = fleet.slice(0, Math.min(4, fleet.length - 1));
  for (const u of go) { u.loc = { k: 'orbit', body: `${sys}:jump` }; u.name = 'strike'; u.home = { c: s.turn + 12, r: 0 }; u.dest = { c: target.c, r: target.r }; }
  log(s, `⚠ A ${f.name} war fleet (${go.length} ships) has folded into ${U.systems[sys].name}, heading for ${target.name}!`, 'bad', target.orbital ? undefined : { body: target.body, c: target.c, r: target.r });
}

/** Strike fleets drop troops once they hold orbit over a world with one of our settlements. */
export function strikeLanding(s: GameState, u: Unit) {
  const l = u.loc; if (l.k !== 'orbit' || (u as any).landed) return false;
  const st = s.settlements.find(x => x.owner === 'player' && !x.orbital && x.body === l.body);
  if (!st) return false;
  const defenders = s.units.filter(o => o.owner === 'player' && o.loc.k === 'orbit' && o.loc.body === l.body && UNIT_MAP[o.type].role === 'combat');
  if (defenders.length) return false;   // our ships still contest the orbit
  const b = uni(s).bodies[l.body], surf = getSurface(uni(s), l.body);
  const spots = hexesInRange(st, 3, b.w, b.h).filter(h => hexDist(h, st) >= 2 && !TERRAIN[tileAt(surf, h.c, h.r).t].water);
  let n = 0;
  for (const h of spots.slice(0, 6)) {
    if (n >= 2) break;
    const at = freeHexNear(s, 'x_infantry', u.owner, l.body, h);
    if (at) { spawnUnit(s, 'x_infantry', u.owner, { k: 'surf', body: l.body, c: at.c, r: at.r }, { home: { c: st.c, r: st.r } }); n++; }
  }
  (u as any).landed = true;
  if (n) log(s, `⚠ ${FACTION_MAP[u.owner as string]?.name ?? 'Alien'} troops have landed near ${st.name}!`, 'bad', { body: st.body, c: st.c, r: st.r });
  return n > 0;
}

/** A strike fleet's time is up: it returns to its home orbit. */
export function strikeWithdraw(s: GameState, u: Unit) {
  const home = s.settlements.find(x => x.owner === u.owner && !x.orbital);
  if (!home) { killUnit(s, u); return; }
  u.loc = { k: 'orbit', body: home.body }; u.name = undefined; u.home = undefined; u.dest = undefined; (u as any).landed = undefined;
}

/** Wars between civilizations: every few turns each war costs the weaker side ships or troops; some end in peace. */
export function factionWarsTick(s: GameState) {
  if (!s.factionWars?.length || s.turn % 8) return;
  for (const pair of [...s.factionWars]) {
    const [a, b] = pair.split('|');
    if (s.factions[a]?.status === 'occupied' || s.factions[b]?.status === 'occupied') continue;
    const pa = empirePower(s, a), pb = empirePower(s, b);
    const loser = rand(s) < pa / Math.max(1, pa + pb) ? b : a, winner = loser === a ? b : a;
    const theirs = s.units.filter(u => u.owner === loser);
    if (theirs.length > 3) {
      const ships = theirs.filter(u => u.loc.k === 'orbit' && UNIT_MAP[u.type].role === 'combat');
      const pool = (ships.length && rand(s) < 0.6 ? ships : theirs).filter(u => !u.name);
      const victim = pool[Math.floor(rand(s) * pool.length)];
      if (victim) {
        killUnit(s, victim);
        if ((known(s, a) || known(s, b)) && rand(s) < 0.35) log(s, `The ${FACTION_MAP[winner].name} won a clash with the ${FACTION_MAP[loser].name} (${UNIT_MAP[victim.type].name} lost).`, 'info');
      }
    }
    if (rand(s) < 0.04) {
      s.factionWars = s.factionWars.filter(x => x !== pair);
      if (known(s, a) || known(s, b)) log(s, `The ${FACTION_MAP[a].name} and the ${FACTION_MAP[b].name} have made peace.`, 'info');
    }
  }
}
