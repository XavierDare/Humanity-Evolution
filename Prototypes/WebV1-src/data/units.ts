import type { Facility } from './buildings';
import type { LegType, Stock } from './types';

export interface UnitDef {
  id: string;
  name: string;
  role: 'transport' | 'escort' | 'scout';
  desc: string;
  cost: Stock;
  days: number;
  facility: Facility;
  tech?: string;
  legs: LegType[];
  /** transport: cargo capacity per trip */
  cargo?: number;
  /** ground speed in map-units/day for ground legs, space speed for space legs */
  speed: number;
  /** escort weapons */
  ballistic?: number;
  energy?: number;
  hull?: number;
}

// Mass drivers are humanity's signature: every human warship mounts kinetic weapons.
// Energy weapons only come online once reverse-engineered from alien tech.
export const UNITS: UnitDef[] = [
  { id: 'hauler', name: 'Armored Hauler', role: 'transport', desc: 'Up-armored cargo truck for wasteland runs. Also rides the tether.',
    cost: { scrap: 20, alloys: 10 }, days: 4, facility: 'vehiclebay', legs: ['ground', 'tether'], cargo: 30, speed: 45 },
  { id: 'guntruck', name: 'Gun-Truck', role: 'escort', desc: 'Technical with a salvaged autocannon. Mass-driver upgrades apply.',
    cost: { scrap: 15, alloys: 15 }, days: 4, facility: 'vehiclebay', legs: ['ground', 'tether'], speed: 45, ballistic: 4, energy: 0, hull: 4 },
  { id: 'lifter', name: 'Orbital Lifter', role: 'transport', desc: 'Reusable heavy-lift shuttle. Terra surface to orbit and around Sol.',
    cost: { alloys: 40, components: 10, fuel: 15 }, days: 8, facility: 'launch', tech: 'p_thrusters', legs: ['lift', 'space'], cargo: 25, speed: 25 },
  { id: 'corvette', name: 'Mass-Driver Corvette', role: 'escort', desc: 'Light escort with a spinal coilgun and point defense.',
    cost: { alloys: 50, components: 15, fuel: 10 }, days: 10, facility: 'launch', tech: 'p_thrusters', legs: ['lift', 'space'], speed: 25,
    ballistic: 8, energy: 3, hull: 8 },
  { id: 'freighter', name: 'Bulk Freighter', role: 'transport', desc: 'Interplanetary cargo hauler. Cannot land on Terra.',
    cost: { alloys: 80, components: 20, fuel: 20 }, days: 14, facility: 'shipyard', tech: 'l_bulk', legs: ['space'], cargo: 120, speed: 30 },
  { id: 'jumpfreighter', name: 'Fold Freighter', role: 'transport', desc: 'FTL-capable cargo ship for interstellar trade lanes.',
    cost: { alloys: 120, components: 40, exotics: 4 }, days: 18, facility: 'shipyard', tech: 'p_ftl', legs: ['space', 'ftl'], cargo: 150, speed: 35 },
  { id: 'frigate', name: 'Fold Frigate', role: 'escort', desc: 'FTL warship. Twin railguns, energy hardpoints.',
    cost: { alloys: 140, components: 50, exotics: 4 }, days: 20, facility: 'shipyard', tech: 'p_ftl', legs: ['space', 'ftl'], speed: 35,
    ballistic: 18, energy: 14, hull: 24 },
  { id: 'dreadnought', name: 'Dreadnought', role: 'escort', desc: 'Spinal-mount mass driver capital ship. Ends arguments.',
    cost: { alloys: 500, components: 200, exotics: 20, rare: 50 }, days: 45, facility: 'shipyard', tech: 'w_md3', legs: ['space', 'ftl'], speed: 30,
    ballistic: 80, energy: 50, hull: 120 },
  { id: 'scout', name: 'Fold Scout', role: 'scout', desc: 'Survey craft. Reveals star systems and makes first contact.',
    cost: { alloys: 40, components: 15, exotics: 1 }, days: 8, facility: 'shipyard', tech: 'p_ftl', legs: ['space', 'ftl'], speed: 50 },
];

export const UNIT_MAP: Record<string, UnitDef> = Object.fromEntries(UNITS.map(u => [u.id, u]));
