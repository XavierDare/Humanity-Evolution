import { FACTIONS, FACTION_MAP, LANES, SYSTEM_MAP, laneId } from '../data/galaxy';
import { UNIT_MAP } from '../data/units';
import { TECH_MAP } from '../data/techs';
import {
  REGION_MAP, SITE_MAP, getMods, hasTech, log, rand, unitsFree, type GameState,
} from './state';
import { groupPower } from './combat';
import { siteHasFacility } from './economy';

export const neighbors = (sys: string) => LANES.filter(l => l.includes(sys)).map(l => (l[0] === sys ? l[1] : l[0]));

export function acquireTech(s: GameState, techId: string, how: string) {
  if (hasTech(s, techId)) return;
  s.research.done.push(techId);
  log(s, `✦ Xeno technology acquired through ${how}: ${TECH_MAP[techId].name}! ${TECH_MAP[techId].desc}`, 'story');
}

export function envoyCost(s: GameState, fid: string) {
  return FACTION_MAP[fid].starfaring ? 150 : 80;
}

export function sendEnvoy(s: GameState, fid: string): string | null {
  const f = s.factions[fid], d = FACTION_MAP[fid];
  if (!f.contacted) return 'No contact';
  if (f.status === 'occupied') return 'They are under our occupation';
  if (f.envoyCooldown > 0) return `Envoy returns in ${Math.ceil(f.envoyCooldown)} days`;
  const cost = envoyCost(s, fid);
  if (s.credits < cost) return `Need ${cost} credits`;
  s.credits -= cost;
  const m = getMods(s);
  const gain = (d.temperament === 'aggressive' ? 6 : d.temperament === 'peaceful' ? 14 : 10) * m.diplomacyMult;
  f.relation = Math.min(100, f.relation + gain);
  f.envoyCooldown = 30;
  log(s, `Envoy received by the ${d.name}. Relations +${gain.toFixed(0)}.`, 'info');
  return null;
}

export function canAccord(s: GameState, fid: string) {
  const f = s.factions[fid];
  return f.contacted && f.status !== 'occupied' && f.status !== 'accord' && f.relation >= 60;
}

export function signAccord(s: GameState, fid: string): string | null {
  if (!canAccord(s, fid)) return 'Relations must be at least 60';
  const f = s.factions[fid], d = FACTION_MAP[fid];
  f.status = 'accord';
  f.knowledge = 100;
  acquireTech(s, d.tech.id, d.starfaring ? `the ${d.name} Accord` : `the ${d.name} Uplift Pact`);
  log(s, `🤝 ${d.starfaring ? 'Accord' : 'Uplift Pact'} signed with the ${d.name}.`, 'good');
  return null;
}

export function fleetPowerIn(s: GameState, regionId: string) {
  const reg = REGION_MAP[regionId];
  return groupPower(s, s.patrols[regionId] ?? {}, reg.shield, false);
}

export function invasionStrength(s: GameState, fid: string) {
  const d = FACTION_MAP[fid];
  const f = s.factions[fid];
  // Defenses scale up if they are on alert (at war) and down if heavily studied
  return d.defense * (f.status === 'war' ? 1.2 : 1) * (1 - f.knowledge / 400);
}

export function invade(s: GameState, fid: string): string | null {
  const f = s.factions[fid], d = FACTION_MAP[fid];
  if (!f.contacted) return 'No contact';
  if (f.status === 'occupied') return 'Already occupied';
  const region = 'sys:' + d.system;
  const power = fleetPowerIn(s, region);
  const def = invasionStrength(s, fid);
  if (power <= 0) return `Station warships in ${SYSTEM_MAP[d.system].name} first (Patrols)`;
  const fleet = s.patrols[region] ?? {};
  const ratio = def / power;
  // Losses proportional to resistance
  for (const [u, n] of Object.entries(fleet)) {
    const lost = Math.min(n, Math.round(n * Math.min(1, ratio) * 0.35 * (0.6 + rand(s) * 0.8)));
    fleet[u] -= lost; s.units[u] -= lost; s.stats.shipsLost += lost;
  }
  if (power < def) {
    f.relation = Math.max(-100, f.relation - 40);
    f.status = 'war';
    log(s, `☠ Invasion of ${d.name} space repulsed! Our fleet withdraws with heavy losses (${Math.round(power)} vs ${Math.round(def)}).`, 'bad');
    return null;
  }
  f.status = 'occupied';
  f.knowledge = 100;
  const hw = s.sites['hw_' + fid];
  hw.owned = true;
  hw.occupiedFaction = fid;
  hw.pop = 6;
  hw.buildings = { outpost: 1, housing: 0 };
  hw.stock = { food: 100, water: 100, alloys: 100 };
  s.regions[region].notoriety += 25; // insurgency
  acquireTech(s, d.tech.id, `the occupation of ${SITE_MAP['hw_' + fid].name}`);
  log(s, `⚔ ${SITE_MAP['hw_' + fid].name} has fallen. The ${d.name} are under human occupation. Insurgents will raid local shipping.`, 'story');
  for (const o of FACTIONS) {
    if (o.id === fid || !s.factions[o.id].contacted) continue;
    const hit = o.temperament === 'aggressive' ? 5 : o.temperament === 'peaceful' ? 30 : 18;
    s.factions[o.id].relation = Math.max(-100, s.factions[o.id].relation - hit);
  }
  if (fid === 'vharr') s.victory = 'liberation';
  return null;
}

export function canSurvey(s: GameState, sysId: string): string | null {
  if (!hasTech(s, 'p_ftl')) return 'Requires Fold Drive';
  if (s.surveyed.includes(sysId)) return 'Already surveyed';
  if (s.missions.some(m => m.target === sysId)) return 'Survey under way';
  if (!neighbors(sysId).some(n => s.surveyed.includes(n))) return 'Must border a surveyed system';
  if (unitsFree(s, 'scout') < 1) return 'Build a Fold Scout at a Shipyard';
  return null;
}

export function survey(s: GameState, sysId: string): string | null {
  const err = canSurvey(s, sysId); if (err) return err;
  const from = neighbors(sysId).find(n => s.surveyed.includes(n))!;
  const a = SYSTEM_MAP[from], b = SYSTEM_MAP[sysId];
  const days = Math.ceil(10 + Math.hypot(a.x - b.x, a.y - b.y) / (UNIT_MAP.scout.speed * 0.4 * getMods(s).ftlSpeedMult));
  s.missions.push({ id: s.nextId++, type: 'scout', unit: 'scout', target: sysId, daysLeft: days, total: days });
  log(s, `Fold Scout dispatched to ${b.name}. ETA ${days} days.`, 'info');
  return null;
}

function completeSurvey(s: GameState, sysId: string) {
  s.surveyed.push(sysId);
  for (const n of neighbors(sysId)) if (!s.knownSystems.includes(n)) s.knownSystems.push(n);
  const fd = FACTIONS.find(f => f.system === sysId);
  if (fd) {
    const f = s.factions[fd.id];
    f.contacted = true;
    if (f.status === 'unknown') f.status = fd.temperament === 'aggressive' && f.relation <= -50 ? 'war' : 'contact';
    log(s, `👁 First contact: the ${fd.name} (${fd.species}) of ${SYSTEM_MAP[sysId].name}. ${fd.desc}`, 'story');
    if (fd.id === 'vharr') log(s, 'We have found the Vharr homeworld. They have found us too.', 'story');
  } else log(s, `Survey complete: ${SYSTEM_MAP[sysId].name}.`, 'info');
}

export function tickFactions(s: GameState, dt: number) {
  const m = getMods(s);
  // missions
  for (const mi of [...s.missions]) {
    mi.daysLeft -= dt;
    if (mi.daysLeft <= 0) {
      s.missions = s.missions.filter(x => x !== mi);
      completeSurvey(s, mi.target);
    }
  }
  for (const fd of FACTIONS) {
    const f = s.factions[fd.id];
    if (f.envoyCooldown > 0) f.envoyCooldown -= dt;
    if (!f.contacted || f.status === 'occupied') continue;
    if (f.status !== 'accord') f.relation += (fd.baseRelation - f.relation) * 0.002 * dt;
    // Study via observation posts
    let posts = 0;
    for (const site of Object.values(s.sites)) {
      if (site.owned && SITE_MAP[site.id].view === fd.system && siteHasFacility(site, 'observatory')) posts++;
    }
    if (posts > 0 && f.knowledge < 100) {
      const rate = 0.5 * posts * m.studyMult * (fd.starfaring ? 0.6 : 1);
      f.knowledge = Math.min(100, f.knowledge + rate * dt);
      if (fd.starfaring && rand(s) < 0.01 * dt) f.relation -= 1; // they notice being watched
    }
    if (f.knowledge >= 100 && !hasTech(s, fd.tech.id)) acquireTech(s, fd.tech.id, `study of the ${fd.name}`);
    // War / peace transitions
    if (fd.temperament === 'aggressive') {
      if (f.status !== 'war' && f.status !== 'accord' && f.relation <= -50) { f.status = 'war'; log(s, `⚠ The ${fd.name} have declared war!`, 'bad'); }
      else if (f.status === 'war' && f.relation > -30) { f.status = 'contact'; log(s, `The ${fd.name} agree to a ceasefire.`, 'good'); }
    }
  }
  // War pressure on regions
  for (const r of Object.values(s.regions)) r.pressure = 0;
  for (const fd of FACTIONS) {
    const f = s.factions[fd.id];
    if (f.status !== 'war' || !f.contacted) continue;
    s.regions['sys:' + fd.system].pressure += 25;
    for (const n of neighbors(fd.system)) s.regions[laneId(fd.system, n)].pressure += 20;
  }
  // The Vharr remember Terra: once we reach for the stars, they probe Sol
  if (hasTech(s, 'p_thrusters')) s.regions['terra_orbit'].pressure += 5;
  if (hasTech(s, 'p_ftl')) s.regions['sol_outer'].pressure += 10;
  if (s.factions.vharr.contacted && s.factions.vharr.status === 'war') {
    s.regions['sol_outer'].pressure += 15; s.regions['sol_inner'].pressure += 8;
  }
}

export function tickRegions(s: GameState, dt: number) {
  for (const rs of Object.values(s.regions)) {
    const def = REGION_MAP[rs.id];
    const base = def.baseThreat + rs.notoriety + rs.pressure;
    const patrol = fleetPowerIn(s, rs.id);
    const target = base / (1 + patrol / Math.max(1, base * def.scale));
    rs.threat += (target - rs.threat) * 0.05 * dt;
    rs.notoriety *= Math.pow(0.99, dt);
  }
}

export function canPatrol(regionId: string, unitId: string) {
  const u = UNIT_MAP[unitId];
  if (u.role !== 'escort') return false;
  const kind = regionId === 'wastes' || regionId === 'ruins' || regionId === 'exclusion' ? 'ground'
    : regionId.startsWith('sys:') || regionId.startsWith('lane:') ? 'deep' : 'space';
  return kind === 'ground' ? u.legs.includes('ground') : kind === 'space' ? u.legs.includes('space') : u.legs.includes('ftl');
}

export function regionVisible(s: GameState, regionId: string) {
  if (regionId.startsWith('sys:')) return s.surveyed.includes(regionId.slice(4));
  if (regionId.startsWith('lane:')) return regionId.slice(5).split('-').every(x => s.knownSystems.includes(x)) &&
    regionId.slice(5).split('-').some(x => s.surveyed.includes(x));
  if (regionId === 'terra_orbit' || regionId.startsWith('sol')) return hasTech(s, 'p_thrusters') || regionId === 'terra_orbit';
  return true;
}
