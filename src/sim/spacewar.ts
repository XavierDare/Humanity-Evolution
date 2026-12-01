// The space war: fleets in the same orbit fight it out every turn, and warships can bombard the world below.
import { UNIT_MAP } from '../data/units';
import { hexesInRange, type Hex } from '../world/hex';
import { isHostile, log, rand, settlementAt, uni, unitsAt, type GameState, type Unit } from './state';
import { battle, emit, killUnit, unitLabel } from './units';

const armed = (u: Unit) => UNIT_MAP[u.type].atk + UNIT_MAP[u.type].nrg > 0;

/**
 * Orbital battles: wherever hostile fleets share an orbit, every armed ship that has not fired this turn engages
 * (up to three volleys per orbit), our ships included. Runs after everyone has moved.
 */
export function spaceBattles(s: GameState) {
  const orbits = new Set(s.units.filter(u => u.loc.k === 'orbit').map(u => (u.loc as { body: string }).body));
  for (const body of orbits) {
    const here = () => s.units.filter(u => u.loc.k === 'orbit' && u.loc.body === body && armed(u) && !UNIT_MAP[u.type].sat);
    const sides = new Set(here().map(u => u.owner));
    if ([...sides].every(a => [...sides].every(b => !isHostile(s, a, b)))) continue;
    let volleys = 0, ourLosses = 0, theirLosses = 0;
    const before = s.units.length;
    for (const u of here().sort(() => Math.random() - 0.5)) {
      if (volleys >= 6 || !s.units.includes(u) || u.acted) continue;
      const foes = here().filter(o => isHostile(s, u.owner, o.owner));
      if (!foes.length) continue;
      const tgtOwner = foes[Math.floor(Math.random() * foes.length)].owner;
      const pOurs = s.units.filter(x => x.owner === 'player').length, pTheirs = s.units.length - pOurs;
      battle(s, u, s.units.filter(o => o.loc.k === 'orbit' && o.loc.body === body && o.owner === tgtOwner));
      ourLosses += pOurs - s.units.filter(x => x.owner === 'player').length;
      theirLosses += pTheirs - (s.units.length - s.units.filter(x => x.owner === 'player').length);
      volleys++;
    }
    if (volleys && [...sides].includes('player')) log(s, `🚀 Space battle over ${uni(s).bodies[body].name}: ${volleys} volleys exchanged, we lost ${Math.max(0, ourLosses)} ship${ourLosses === 1 ? '' : 's'}, they lost ${Math.max(0, theirLosses)}.`, ourLosses > theirLosses ? 'bad' : 'combat');
    void before;
  }
}

// ------------------------------------------------------------ orbital bombardment
export function bombardError(s: GameState, u: Unit, h?: Hex): string | null {
  const d = UNIT_MAP[u.type];
  if (!d.bombard) return 'This ship cannot bombard';
  if (u.loc.k !== 'orbit') return 'Must be in orbit of the world';
  if (!uni(s).bodies[u.loc.body].w) return 'Nothing to bombard here';
  if (u.acted) return 'Already fired this turn';
  if (h) {
    const body = u.loc.body, st = settlementAt(s, body, h.c, h.r);
    const targets = unitsAt(s, body, h.c, h.r).some(o => isHostile(s, u.owner, o.owner)) || (st && isHostile(s, u.owner, st.owner));
    if (!targets) return 'No hostile target on that hex';
  }
  return null;
}
/** Shell a hex from orbit: heavy damage to the units there and their neighbours' hex shakes; settlements lose integrity. */
export function bombard(s: GameState, u: Unit, h: Hex): string | null {
  const err = bombardError(s, u, h); if (err) return err;
  const body = (u.loc as { body: string }).body, d = UNIT_MAP[u.type];
  const power = d.atk + d.nrg;
  u.acted = true;
  let hits = 0, kills = 0;
  for (const o of [...unitsAt(s, body, h.c, h.r)]) {
    if (!isHostile(s, u.owner, o.owner)) continue;
    o.hp -= Math.min(7, Math.round(power * 0.35)); hits++;
    if (o.hp <= 0) { kills++; killUnit(s, o); }
  }
  const st = settlementAt(s, body, h.c, h.r);
  if (st && isHostile(s, u.owner, st.owner)) st.integrity = Math.max(1, st.integrity - Math.round(power * 0.6));
  emit({ k: 'crash', body, c: h.c, r: h.r, bombard: true });
  const b = uni(s).bodies[body];
  void hexesInRange;
  if (u.owner === 'player') log(s, `☄ ${unitLabel(s, u)} bombarded ${st && isHostile(s, u.owner, st.owner) ? st.name : `a target on ${b.name}`}: ${hits} unit${hits === 1 ? '' : 's'} hit${kills ? `, ${kills} destroyed` : ''}${st && isHostile(s, u.owner, st.owner) ? `, integrity ${Math.round(st.integrity)}%` : ''}.`, 'combat', { body, c: h.c, r: h.r });
  else if (st?.owner === 'player') log(s, `⚠ ${unitLabel(s, u)} bombarded ${st.name} from orbit! Integrity ${Math.round(st.integrity)}%.`, 'bad', { body, c: h.c, r: h.r });
  return null;
}
/** Alien warships at war with us shell our settlements on the world they orbit (when nothing in orbit fights them). */
export function aiBombard(s: GameState, u: Unit) {
  if (u.loc.k !== 'orbit' || u.acted || u.owner === 'player') return false;
  const d = UNIT_MAP[u.type]; if (d.atk + d.nrg < 10) return false;
  const body = u.loc.body;
  const st = s.settlements.find(x => !x.orbital && x.body === body && isHostile(s, u.owner, x.owner));
  if (!st) return false;
  if (rand(s) < 0.6) return false;   // alien fleets shell a world now and then, not every ship every turn
  if (!d.bombard) (UNIT_MAP[u.type] as any).bombard = true;   // alien warships all carry bombardment munitions
  return !bombard(s, u, st);
}
