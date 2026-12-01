import { UNIT_MAP } from '../data/units';
import { FACTIONS, FACTION_HOME, FACTION_MAP } from '../data/factions';
import { TERRAIN } from '../world/terrain';
import { getSurface, tileAt } from '../world/gen';
import { hexDist, hexesInRange, neighbors, type Hex } from '../world/hex';
import {
  diffOf, hasTech, isHostile, log, rand, settlementAt, uni,
  type GameState, type Owner, type Unit,
} from './state';
import {
  assaultSettlement, attackHex, battle, moveCost, orderJump, orderTransit, pathTo, spawnUnit, walk, attackPower, defensePower,
  emit, killUnit, unitLabel,
} from './units';
import { BUILDING_MAP } from '../data/buildings';
import { aiBombard } from './spacewar';
import { empireTurn, strikeLanding, strikeWithdraw } from './empire';
import { unitVisible } from './fog';
import { cargoTotal } from './logistics';

interface Brain { range: number; leash: number; aggression: number; prefersCargo: boolean }
function brainFor(s: GameState, u: Unit): Brain {
  if (u.type === 'drone') return { range: 2, leash: 1, aggression: 1, prefersCargo: false };
  // raiders stay close to their camps early on and roam further as the years pass
  if (u.owner === 'raiders') return { range: 5, leash: Math.min(7, 3 + Math.floor(s.turn / 12)), aggression: s.turn < 30 ? 0.6 : 0.8, prefersCargo: true };
  if (u.owner === 'wild') return { range: 3, leash: 4, aggression: 0.7, prefersCargo: false };
  const war = s.factions[u.owner]?.status === 'war';
  return { range: war ? 6 : 0, leash: 5, aggression: war ? 0.9 : 0, prefersCargo: false };
}

const key = (h: Hex) => `${h.c},${h.r}`;

/** Run one AI owner's turn. */
export function aiTurn(s: GameState, owner: Owner) {
  const mine = s.units.filter(u => u.owner === owner);
  for (const u of mine) {
    if (!s.units.includes(u)) continue; // died during this turn
    u.mp = UNIT_MAP[u.type].mp; u.acted = false;
    if (u.loc.k === 'surf') surfaceAI(s, u);
    else if (u.loc.k === 'orbit') spaceAI(s, u);
  }
  spawns(s, owner);
}

function surfaceAI(s: GameState, u: Unit) {
  const l = u.loc as Extract<Unit['loc'], { k: 'surf' }>;
  const b = uni(s).bodies[l.body];
  const brain = brainFor(s, u);
  const d = UNIT_MAP[u.type];
  // Raiders with loot head home
  if (u.owner === 'raiders' && cargoTotal(u.cargo) > 25 && u.home) {
    if (hexDist(l, u.home) <= 1) { u.cargo = {}; }
    else { const p = pathTo(s, u, u.home); if (p) walk(s, u, p); return; }
  }
  // Find targets
  if (brain.range > 0) {
    const targets: { u?: Unit; st?: ReturnType<typeof settlementAt>; h: Hex; score: number }[] = [];
    for (const o of s.units) {
      if (o.loc.k !== 'surf' || o.loc.body !== l.body || !isHostile(s, u.owner, o.owner)) continue;
      const dist = hexDist(l, o.loc);
      if (dist > brain.range) continue;
      if (u.home && hexDist(u.home, o.loc) > brain.leash + brain.range) continue;
      const od = UNIT_MAP[o.type];
      if (TERRAIN[tileAt(getSurface(uni(s), l.body), o.loc.c, o.loc.r).t].water !== (d.cat === 'water') && !d.amphib) continue;
      const myP = attackPower(s, u, od.shield), theirP = defensePower(s, o) * 0.7 + attackPower(s, o, d.shield) * 0.5;
      const odds = myP / Math.max(0.1, theirP);
      // only hopeless fights are refused; humans are the main quarry, other monsters and bands are second choice
      const human = o.owner === 'player';
      if (odds < (human ? 0.3 : 0.55) / brain.aggression && od.role !== 'transport') continue;
      let score = 10 - dist + Math.min(odds, 2) * 2 + (human ? 5 : -2);
      if (brain.prefersCargo && od.role === 'transport') score += 6 + cargoTotal(o.cargo) / 20;
      targets.push({ u: o, h: { c: o.loc.c, r: o.loc.r }, score });
    }
    if (u.owner === 'raiders' || (s.factions[u.owner]?.status === 'war')) {
      for (const st of s.settlements) {
        if (st.orbital || st.body !== l.body || !isHostile(s, u.owner, st.owner)) continue;
        const dist = hexDist(l, st);
        if (dist > brain.range) continue;
        if (st.stats.defense > attackPower(s, u, 0) * 1.5) continue;
        targets.push({ st, h: { c: st.c, r: st.r }, score: 4 - dist });
      }
    }
    targets.sort((a, z) => z.score - a.score);
    const t = targets[0];
    if (t) {
      if (hexDist(l, t.h) > 1) {
        const near = neighbors(t.h.c, t.h.r, b.w, b.h).filter(n => isFinite(moveCost(s, u, l.body, n.c, n.r)))
          .sort((a, z) => hexDist(a, l) - hexDist(z, l))[0];
        if (near) { const p = pathTo(s, u, near); if (p) walk(s, u, p.slice(0, 12)); }
      }
      if (hexDist(l, t.h) === 1 && !u.acted) {
        if (t.u && s.units.includes(t.u)) battle(s, u, s.units.filter(o => o.loc.k === 'surf' && o.loc.body === l.body && o.loc.c === t.h.c && o.loc.r === t.h.r && isHostile(s, u.owner, o.owner)));
        else if (t.st) assaultSettlement(s, u, t.st);
      }
      return;
    }
  }
  // Wander near home
  if (u.home && rand(s) < 0.6) {
    const opts = hexesInRange(u.home, brain.leash, b.w, b.h).filter(h => isFinite(moveCost(s, u, l.body, h.c, h.r)) && hexDist(h, l) <= u.mp + 1);
    if (opts.length) { const g = opts[Math.floor(rand(s) * opts.length)]; const p = pathTo(s, u, g); if (p) walk(s, u, p); }
  }
}

function spaceAI(s: GameState, u: Unit) {
  const l = u.loc as Extract<Unit['loc'], { k: 'orbit' }>;
  const d = UNIT_MAP[u.type];
  // attack hostile ships in the same orbit
  if (d.atk + d.nrg > 0) {
    const foes = s.units.filter(o => o.loc.k === 'orbit' && o.loc.body === l.body && isHostile(s, u.owner, o.owner));
    if (foes.length) { battle(s, u, foes.filter(f => f.owner === foes[0].owner)); return; }
    const st = s.settlements.find(x => x.orbital && x.body === l.body && isHostile(s, u.owner, x.owner));
    if (st) { assaultSettlement(s, u, st); return; }
    if (u.name === 'strike' && strikeLanding(s, u)) return;
    if (aiBombard(s, u)) return;
  }
  const U = uni(s);
  const sys = U.bodies[l.body].system;
  // War fleets sent by a civilization: make for our settlements in this system, then go home when their time is up
  if (u.name === 'strike') {
    if (u.home && s.turn >= u.home.c) { strikeWithdraw(s, u); return; }
    const ours = s.settlements.filter(x => x.owner === 'player' && U.bodies[x.body].system === sys);
    const goal = (ours.find(x => !x.orbital) ?? ours[0])?.body;
    if (goal && goal !== l.body) orderTransit(s, u, goal);
    return;
  }
  // Raid fleets home in on the player's orbital assets in Sol
  if (u.name === 'raid' && u.home && s.turn >= u.home.c) {
    s.units = s.units.filter(x => x !== u);
    if (sys === 'sol') log(s, 'A Vharr raider folds out of Sol.', 'info');
    return;
  }
  if (u.name === 'raid') {
    const targets = s.units.filter(o => o.owner === 'player' && o.loc.k === 'orbit' && U.bodies[o.loc.body].system === sys).map(o => (o.loc as any).body as string);
    const stations = s.settlements.filter(x => x.owner === 'player' && x.orbital && U.bodies[x.body].system === sys).map(x => x.body);
    const goal = [...stations, ...targets, 'sol:terra'].find(Boolean)!;
    if (goal !== l.body) orderTransit(s, u, goal);
    return;
  }
  if (u.name === 'visit') {   // the survey ship that brings first contact: it stays a while, then folds home
    if (u.home && s.turn >= u.home.c) { s.units = s.units.filter(x => x !== u); log(s, 'The alien survey ship folds out of Sol.', 'info'); }
    return;
  }
  if (d.role === 'transport' && FACTION_MAP[u.owner]?.starfaring && rand(s) < 0.08) {
    const n = U.systems[sys].lanes; const to = n[Math.floor(rand(s) * n.length)];
    if (sys === FACTION_MAP[u.owner].system) orderJump(s, u, to); else orderJump(s, u, FACTION_MAP[u.owner].system);
    return;
  }
  if (rand(s) < 0.12) {
    const bodies = U.systems[sys].bodies.filter(x => x !== l.body);
    orderTransit(s, u, bodies[Math.floor(rand(s) * bodies.length)]);
  }
}

// ------------------------------------------------------------ spawning
function countNear(s: GameState, owner: Owner, body: string, h: Hex, rad: number) {
  return s.units.filter(u => u.owner === owner && u.loc.k === 'surf' && u.loc.body === body && hexDist(u.loc, h) <= rad).length;
}
export function freeHexNear(s: GameState, type: string, owner: Owner, body: string, h: Hex): Hex | null {
  const b = uni(s).bodies[body];
  const tmp = { id: -1, type, owner, loc: { k: 'surf', body, c: h.c, r: h.r } } as any;
  for (const x of [h, ...hexesInRange(h, 2, b.w, b.h)]) if (isFinite(moveCost(s, tmp, body, x.c, x.r)) && !s.units.some(o => o.loc.k === 'surf' && o.loc.body === body && o.loc.c === x.c && o.loc.r === x.r && o.owner !== owner)) return x;
  return null;
}

function spawns(s: GameState, owner: Owner) {
  const U = uni(s);
  if (owner === 'raiders' || owner === 'wild') {
    // lairs refill slowly; raider bands grow a little as the years pass
    const sp = diffOf(s).spawn;
    const every = Math.max(3, Math.round((owner === 'raiders' ? 10 : 14) / sp));
    if (s.turn % every) return;
    const cap = Math.max(1, Math.round((owner === 'raiders' ? 1 + Math.floor(s.turn / 60) : 1) * (sp > 1.2 ? 2 : 1)));
    for (const bodyId of lairBodies(s)) {
      const surf = getSurface(U, bodyId);
      surf.tiles.forEach((t, i) => {
        const h = { c: i % surf.w, r: Math.floor(i / surf.w) };
        if (s.cleared.includes(`${bodyId}:${h.c}:${h.r}`)) return;
        if ((owner === 'raiders' && t.f === 'camp') || (owner === 'wild' && t.f === 'nest')) {
          if (countNear(s, owner, bodyId, h, 4) >= cap) return;
          const type = owner === 'raiders' ? 'raiders' : bodyId === 'sol:terra' ? 'stalker' : 'xenobeast';
          const at = freeHexNear(s, type, owner, bodyId, h);
          if (at) spawnUnit(s, type, owner, { k: 'surf', body: bodyId, c: at.c, r: at.r }, { home: h });
        }
      });
    }
    return;
  }
  const f = FACTION_MAP[owner];
  if (!f || s.factions[owner].status === 'occupied') return;
  empireTurn(s, owner);   // armies, fleets, colonies and war fleets (empire.ts)
  // The Vharr send raid fleets once humanity reaches for orbit
  if (owner === 'vharr' && hasTech(s, 'p_thrusters') && s.factions.vharr.status === 'war') {
    const fs = s.factions.vharr;
    fs.raidTimer--;
    if (fs.raidTimer <= 0) {
      fs.raidTimer = 28 + Math.floor(rand(s) * 16);
      const n = 1 + Math.floor(s.turn / 120);
      for (let i = 0; i < n; i++) {
        const u = spawnUnit(s, s.turn > 300 ? 'x_cruiser' : 'vraider', 'vharr', { k: 'orbit', body: 'sol:jump' }, { name: 'raid' });
        u.home = { c: s.turn + 8, r: 0 }; // withdraw turn
      }
      log(s, `⚠ Vharr warships have folded into Sol (${n} raider${n > 1 ? 's' : ''})! They will strike our orbital assets.`, 'bad');
    }
  }
}

function lairBodies(s: GameState) {
  const U = uni(s);
  return Object.values(U.bodies).filter(b => b.w && (b.id === 'sol:terra' || b.life)).map(b => b.id)
    .filter(id => id === 'sol:terra' || s.exploredSystems.includes(U.bodies[id].system));
}

// ------------------------------------------------------------ defensive turrets (player and xeno cities)
export function turretFire(s: GameState) {
  for (const st of s.settlements) {
    if (st.orbital) {
      const guns = st.buildings.filter(b => !b.left && b.type === 'turret').length;
      for (let g = 0; g < guns; g++) {
        const target = s.units.find(u => u.loc.k === 'orbit' && u.loc.body === st.body && isHostile(s, st.owner, u.owner));
        if (!target) break;
        target.hp -= 3;
        if (target.hp <= 0) { s.units = s.units.filter(x => x !== target); log(s, `${st.name}'s batteries destroyed a hostile ship.`, 'good'); }
      }
      continue;
    }
    const def = st.buildings.filter(b => !b.left && (BUILDING_MAP[b.type].dmg || b.type === 'xeno_capital'));
    for (const t of def) {
      const bd = BUILDING_MAP[t.type];
      const range = bd.range ?? 2;
      const target = s.units.find(u => u.loc.k === 'surf' && u.loc.body === st.body && hexDist(u.loc, t) <= range && isHostile(s, st.owner, u.owner));
      if (!target || target.loc.k !== 'surf') continue;
      const dmg = bd.dmg ?? 4;
      target.hp -= dmg;
      const killed = target.hp <= 0;
      emit({ k: 'shot', body: st.body, from: { c: t.c, r: t.r }, to: { c: target.loc.c, r: target.loc.r }, target: target.id, dmg, killed, heavy: t.type === 'missile' });
      if (killed) {
        killUnit(s, target);
        if (st.owner === 'player') log(s, `${st.name}'s ${bd.name} destroyed ${unitLabel(s, target)}.`, 'good', { body: st.body, c: t.c, r: t.r });
      }
    }
  }
}

/** Fortified troops keep watch: each fires once at a hostile that has come within its reach this turn. */
export function overwatch(s: GameState) {
  for (const u of [...s.units]) {
    if (u.owner !== 'player' || !u.fortified || u.acted || u.loc.k !== 'surf' || !s.units.includes(u)) continue;
    const d = UNIT_MAP[u.type]; if (d.atk + d.nrg <= 0) continue;
    const l = u.loc, reach = d.range ?? 1;
    const target = s.units.find(o => o.loc.k === 'surf' && o.loc.body === l.body && isHostile(s, 'player', o.owner) && hexDist(o.loc, l) <= reach && unitVisible(s, o));
    if (!target || target.loc.k !== 'surf') continue;
    const dist = hexDist(target.loc, l);
    battle(s, u, s.units.filter(o => o.loc.k === 'surf' && o.loc.body === l.body && o.loc.c === (target.loc as any).c && o.loc.r === (target.loc as any).r && isHostile(s, 'player', o.owner)), dist);
    if (s.units.includes(u)) { u.acted = false; u.mp = 0; }   // still on watch next turn
  }
}

// ------------------------------------------------------------ world population at game start
export function populateWorld(s: GameState) {
  const U = uni(s);
  const terra = getSurface(U, 'sol:terra');
  // a sparse start: one raider per camp, a beast at some nests, drones only at the richest wreck sites,
  // and nothing hostile right on the survivors' doorstep
  const hq = U.terraHQ;
  terra.tiles.forEach((t, i) => {
    const h = { c: i % terra.w, r: Math.floor(i / terra.w) };
    const far = hexDist(h, hq);
    const put = (type: string, owner: Owner) => { const at = freeHexNear(s, type, owner, 'sol:terra', h); if (at) spawnUnit(s, type, owner, { k: 'surf', body: 'sol:terra', ...at }, { home: h }); };
    const sp = diffOf(s).spawn;
    if (t.f === 'camp' && far > 6) { put('raiders', 'raiders'); if (rand(s) < sp - 1) put('raiders', 'raiders'); }
    if (t.f === 'nest' && far > 6 && rand(s) < 0.6 * sp) put('stalker', 'wild');
    if (t.f === 'salvage' && far > 8 && rand(s) < 0.3 * sp) put('drone', 'wild');
    if (t.f === 'exotic') put('drone', 'wild');
  });
  // a sea monster in the deep
  const deep = terra.tiles.map((t, i) => ({ t, i })).filter(x => x.t.t === 'deep');
  for (let k = 0; k < 1 && deep.length; k++) {
    const x = deep[Math.floor(rand(s) * deep.length)];
    const h = { c: x.i % terra.w, r: Math.floor(x.i / terra.w) };
    spawnUnit(s, 'leviathan', 'wild', { k: 'surf', body: 'sol:terra', ...h }, { home: h });
  }
  // xeno civilizations
  for (const f of FACTIONS) {
    const body = Object.values(U.bodies).find(b => b.homeworldOf === f.id)!;
    const h = U.homeHex[f.id];
    const st = newSettlement(s, f.id, body.id, h.c, h.r, FACTION_HOME[f.id].capital, false);
    st.pop = 40; st.radius = 2; st.stock = { food: 500, water: 500, alloys: 500 };
    const surf = getSurface(U, body.id);
    const ring = hexesInRange(h, 2, surf.w, surf.h).filter(x => (x.c !== h.c || x.r !== h.r) && !TERRAIN[tileAt(surf, x.c, x.r).t].water && tileAt(surf, x.c, x.r).t !== 'mountains');
    const kinds = ['hab', 'hydro', 'lab', 'hab', 'warehouse', 'solar', 'hab', 'smelter'];
    ring.slice(0, f.starfaring ? 8 : 5).forEach((_x, i) => st.buildings.push({ type: kinds[i % kinds.length], c: h.c, r: h.r, left: 0 }));
    for (let k = 0; k < (f.starfaring ? 3 : 2); k++) {
      const type = k === 0 && f.starfaring ? 'x_walker' : 'x_infantry';
      const at = freeHexNear(s, type, f.id, body.id, h);
      if (at) spawnUnit(s, type, f.id, { k: 'surf', body: body.id, ...at }, { home: h });
    }
    if (body.kind === 'ocean') {
      const w = hexesInRange(h, 4, surf.w, surf.h).find(x => TERRAIN[tileAt(surf, x.c, x.r).t].water);
      if (w) spawnUnit(s, 'x_boat', f.id, { k: 'surf', body: body.id, ...w }, { home: w });
    }
    if (f.starfaring) { spawnUnit(s, 'x_cruiser', f.id, { k: 'orbit', body: body.id }); spawnUnit(s, 'x_trader', f.id, { k: 'orbit', body: body.id }); }
  }
  // wildlife on living worlds
  for (const b of Object.values(U.bodies)) {
    if (!b.w || !b.life || b.id === 'sol:terra') continue;
    const surf = getSurface(U, b.id);
    surf.tiles.forEach((t, i) => {
      if (t.f !== 'nest') return;
      const h = { c: i % surf.w, r: Math.floor(i / surf.w) };
      const at = freeHexNear(s, 'xenobeast', 'wild', b.id, h);
      if (at) spawnUnit(s, 'xenobeast', 'wild', { k: 'surf', body: b.id, ...at }, { home: h });
    });
  }
  void attackHex;
}

import { newSettlement } from './economy';
