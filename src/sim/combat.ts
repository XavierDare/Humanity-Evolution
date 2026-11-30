import { UNIT_MAP } from '../data/units';
import { getMods, type GameState } from './state';

/**
 * Combat value of one unit against raiders with the given shield fraction.
 * Kinetic (mass driver) weapons lose effectiveness against shields unless pierced;
 * energy weapons excel against shields but require reverse-engineered tech.
 */
export function unitPower(s: GameState, unitId: string, shield: number): number {
  const u = UNIT_MAP[unitId];
  if (!u || u.role !== 'escort') return 0;
  const m = getMods(s);
  const pierce = Math.min(0.9, m.shieldPierce);
  const kinetic = (u.ballistic ?? 0) * m.ballisticMult * (1 - shield * 0.6 * (1 - pierce));
  const energy = m.energyWeapons > 0 ? (u.energy ?? 0) * m.energyWeaponMult * (0.6 + 0.6 * shield) : 0;
  const hull = (u.hull ?? 0) * m.hullMult * 0.5;
  return kinetic + energy + hull;
}

export function groupPower(s: GameState, units: Record<string, number>, shield: number, escort = true): number {
  const m = getMods(s);
  let p = 0;
  for (const [id, n] of Object.entries(units)) p += unitPower(s, id, shield) * n;
  return p * (escort ? m.escortMult : m.patrolMult);
}

export function weaponBreakdown(s: GameState, unitId: string, shield: number) {
  const u = UNIT_MAP[unitId];
  const m = getMods(s);
  const pierce = Math.min(0.9, m.shieldPierce);
  return {
    kinetic: (u.ballistic ?? 0) * m.ballisticMult * (1 - shield * 0.6 * (1 - pierce)),
    energy: m.energyWeapons > 0 ? (u.energy ?? 0) * m.energyWeaponMult * (0.6 + 0.6 * shield) : 0,
    hull: (u.hull ?? 0) * m.hullMult * 0.5,
  };
}
