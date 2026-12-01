// Strategy-game HUD rendering (Stellaris top bar/outliner/screens + Civ unit panel/end turn/city view).
import { RES_INFO, RESOURCES, type Res, type Stock } from '../data/types';
import { BUILDINGS, BUILDING_MAP, type BuildingDef } from '../data/buildings';
import { UNITS, UNIT_MAP } from '../data/units';
import { BRANCH_INFO, TECHS, TECH_MAP, type TechDef } from '../data/techs';
import { FACTIONS, FACTION_MAP } from '../data/factions';
import { BODY_KIND_INFO, bodyDistance, getSurface, lanePath, tileAt } from '../world/gen';
import { TERRAIN, FEATURE_INFO } from '../world/terrain';
import { canAfford, getMods, hasTech, paceOf, paceTurns, pathLevel, rankOf, RANK_NAME, settlementById, turnDate, uni, unitById, type GameState, type Settlement, type Unit } from '../sim/state';
import { buildingUpkeep, canFoundStation, canImprove, canPlace, canTrain, cityCap, cityUsed, engineerBusy, footprint, improvementOwner, improvementSpots, maxModules, STATION_COST } from '../sim/economy';
import { canFoundAt, colonyTechFor, ftlLegTurns, unitLabel } from '../sim/units';
import { isExplored, tileVisible, unitVisible } from '../sim/fog';
import { TREATY_INFO, allianceError, envoyCost, hasTreaty, peaceCost, peaceError, submissionError, treatyError } from '../sim/diplomacy';
import { OBJECTIVES, OWNER_NAME, hqOf, researchRate, researchable, totalPop } from '../sim/turn';
import { docksUsed } from '../sim/logistics';
import { OWNER_COLOR } from '../render/engine';
import { emblem, icon, RES_ICON } from './icons';
import { audio } from '../audio/audio';
import { falloutAt, radProtection } from '../sim/fallout';
import { REFIT_COST, refitError, lairFor, razeError, boardError, carriersFor, passengers, unloadError } from '../sim/units';
import { buildingPortrait, unitPortrait } from './portraits';
import { unitModelKey } from '../render/models';
import { BACKGROUNDS, DOCTRINES, LEADER_XP, PATHS, PATH_LEVELS, PERKS, TRAITS } from '../data/progression';
import { doctrineError, excavateError, siteAt } from '../sim/progression';
import { bombardError } from '../sim/spacewar';
import { REPOSITION_FUEL, SAT_INFO, debrisAt, deployError, maxFuel, salvageError } from '../sim/satellites';

export const esc = (t: unknown) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const fmt = (n: number | null | undefined, d = 0) => {
  if (n === null || n === undefined || !isFinite(n)) return '—';
  if (Math.abs(n) >= 10000) return (n / 1000).toFixed(1) + 'k';
  return n.toFixed(Math.abs(n) < 10 && n % 1 !== 0 ? 1 : d);
};
const sgn = (n: number) => (n > 0.05 ? '+' : n < -0.05 ? '' : '±') + fmt(Math.abs(n) < 0.05 ? 0 : n);
const dcls = (n: number) => (n > 0.05 ? 'good' : n < -0.05 ? 'bad' : 'dim');
const tip = (html: string) => ` data-tip="${esc(html)}"`;
export const cleanMsg = (t: string) => t.replace(/^[^\p{L}\p{N}]+/u, '');
const resIco = (r: Res, size = 16) => `<span style="color:${RES_INFO[r].color}">${icon(RES_ICON[r], '', size)}</span>`;
export const costHtml = (c: Stock, have?: Stock) => Object.entries(c).map(([r, v]) =>
  `<span class="cost${have && (have[r as Res] ?? 0) + 1e-9 < (v as number) ? ' short' : ''}"${tip(RES_INFO[r as Res].name)}>${resIco(r as Res, 13)}${fmt(v as number)}</span>`).join('');
const btn = (act: string, label: string, o: { id?: string | number; arg?: string; dis?: string | null; cls?: string; tip?: string } = {}) =>
  `<button class="btn ${o.cls ?? ''}" data-act="${act}"${o.id !== undefined ? ` data-id="${esc(o.id)}"` : ''}${o.arg !== undefined ? ` data-arg="${esc(o.arg)}"` : ''}${o.dis ? ` disabled${tip(o.dis)}` : o.tip ? tip(o.tip) : ''}>${label}</button>`;
const hpColor = (hp: number) => (hp > 6 ? '#8fd16a' : hp > 3 ? '#ffc04d' : '#ff6b5e');
const mine = (s: GameState) => s.settlements.filter(x => x.owner === 'player');

// ------------------------------------------------------------ supply networks
/** Each distinct stockpile (a pooled network, or a lone settlement) once, with a readable label. */
export function networks(s: GameState) {
  const out: { stock: Stock; members: Settlement[]; label: string; net: (r: Res) => number }[] = [];
  for (const st of mine(s)) {
    const n = out.find(x => x.stock === st.stock);
    if (n) n.members.push(st); else out.push({ stock: st.stock, members: [st], label: '', net: () => 0 });
  }
  for (const n of out) {
    const hq = n.members.find(x => x.id === s.hq) ?? n.members[0];
    n.label = n.members.length > 1 ? `${hq.name} network (${n.members.length})` : hq.name;
    n.net = (r: Res) => n.members.reduce((a, x) => a + (x.stats.net[r] ?? 0), 0);
  }
  return out;
}

// ------------------------------------------------------------ top bar
export function topBar(s: GameState) {
  const sts = mine(s);
  const nets = networks(s);
  const show: Res[] = ['food', 'water', 'scrap', 'alloys', 'rare', 'components', 'salvage', 'fuel', 'exotics'];
  const items = show.map(r => {
    const total = nets.reduce((a, n) => a + (n.stock[r] ?? 0), 0);
    const net = sts.reduce((a, x) => a + (x.stats.net[r] ?? 0), 0);
    const rows = nets.filter(n => (n.stock[r] ?? 0) > 0.5 || Math.abs(n.net(r)) > 0.05)
      .map(n => `<div class="kv"><span>${esc(n.label)}</span><span>${fmt(n.stock[r] ?? 0)} <span class="${dcls(n.net(r))}">${sgn(n.net(r))}</span></span></div>`).join('');
    return `<div class="rv"${tip(`<h4>${RES_INFO[r].name}</h4><div class="dim small">Settlements linked by supply routes share one stockpile. Unlinked settlements keep their own.</div>${rows || '<div class="dim">None stored</div>'}`)}>${resIco(r)}<b>${fmt(total)}</b><i class="${dcls(net)}">${sgn(net)}</i></div>`;
  });
  const eNet = sts.reduce((a, x) => a + x.stats.energyProd - x.stats.energyCons, 0);
  const pop = totalPop(s), housing = sts.reduce((a, x) => a + x.stats.housing, 0);
  const rr = researchRate(s) / paceOf(s);
  const credit = pop * 0.2;
  items.push(`<div class="rv"${tip('<h4>Energy surplus</h4>Power is shared across each supply network. A shortage slows every building on it.' + sts.map(x => `<div class="kv"><span>${esc(x.name)}</span><span class="${x.stats.energyRatio < 1 ? 'bad' : ''}">${fmt(x.stats.energyProd, 1)} / ${fmt(x.stats.energyCons, 1)}</span></div>`).join(''))}><span style="color:#ffd166">${icon('energy', '', 16)}</span><b class="${eNet < 0 ? 'bad' : ''}">${sgn(eNet)}</b></div>`);
  items.push(`<div class="rv"${tip(`<h4>Research</h4>${fmt(rr, 1)} points per turn from labs and command centres.`)}><span style="color:#7fc8ff">${icon('research', '', 16)}</span><b>${fmt(rr, 1)}</b></div>`);
  items.push(`<div class="rv"${tip('<h4>Credits</h4>Used for envoys and buying from xeno traders. Earned from population and trade.')}><span style="color:#f4d995">${icon('credits', '', 16)}</span><b>${fmt(s.credits)}</b><i class="good">+${fmt(credit, 1)}</i></div>`);
  items.push(`<div class="rv"${tip(`<h4>Population</h4>${fmt(pop, 1)}k people in ${sts.length} settlements, housing for ${fmt(housing)}k.`)}><span style="color:#e6edf3">${icon('pop', '', 16)}</span><b>${fmt(pop, 1)}k</b><i class="dim">/${fmt(housing)}</i></div>`);
  return `<div class="empire">${emblem('humanity', '#5fd3e6', 28)} <span class="ename">UNITED EARTH REMNANT</span></div><div class="res">${items.join('')}</div>
    <div class="turn"><span class="dim">${turnDate(s.turn)}</span><b>TURN ${s.turn}</b></div>`;
}

// ------------------------------------------------------------ left strip
export function strip(s: GameState, screen: string | null) {
  const contacts = Object.values(s.factions).filter(f => f.contacted).length;
  const b = (id: string, ic: string, name: string, badge = '') => `<button class="btn${screen === id ? ' on' : ''}" data-act="screen" data-id="${id}"${tip(`<h4>${name}</h4>`)}>${icon(ic, '', 22)}${badge ? `<span class="badge">${badge}</span>` : ''}</button>`;
  return b('tech', 'tech', 'Technology (T)', !s.research.current && TECHS.some(t => researchable(s, t.id)) ? '!' : '') + b('logistics', 'logistics', 'Logistics (L)', s.routes.some(r => r.convoy == null) ? '!' : '')
    + b('diplomacy', 'diplomacy', 'Diplomacy (P)', contacts ? String(contacts) : '') + b('leader', 'star', 'Leader &amp; path (J)', s.leader?.offer?.length ? '!' : '') + b('objectives', 'objective', 'Objectives (O)') + b('log', 'log', 'Event Log')
    + '<div style="height:10px"></div>' + b('help', 'help', 'How to play') + b('audio', audio.settings.muted ? 'mute' : 'sound', 'Sound (M mutes)') + `<button class="btn" data-act="save"${tip('<h4>Save game</h4>')}>${icon('save', '', 20)}</button><button class="btn" data-act="load"${tip('<h4>Load last save</h4>')}>${icon('load', '', 20)}</button><button class="btn" data-act="menu-open"${tip('<h4>Main menu</h4>New game, load, settings')}>${icon('menu', '', 20)}</button><button class="btn gold endbtn" data-act="prompt">${icon('next', '', 18)}<span>End</span></button>`;
}

function ring(frac: number, label: string, color = '#d9b46a') {
  const r = 20, c = 2 * Math.PI * r;
  return `<div class="ring"><svg width="46" height="46"><circle cx="23" cy="23" r="${r}" stroke="#0a1015" stroke-width="5" fill="none"/><circle cx="23" cy="23" r="${r}" stroke="${color}" stroke-width="5" fill="none" stroke-dasharray="${c * Math.max(0, Math.min(1, frac))} ${c}"/></svg><span>${label}</span></div>`;
}

export function tracker(s: GameState) {
  const cur = s.research.current ? TECH_MAP[s.research.current] : null;
  const rate = researchRate(s) / paceOf(s);   // effective points per turn at this game's pace
  if (!cur) return `<div class="head">${icon('research', '', 14)} Research</div><div class="row">${ring(0, '!', '#ff6b5e')}<div><b class="warn">Choose a research project</b><div class="small dim">Open the technology tree (T)</div></div></div>`;
  const turns = rate > 0 ? Math.ceil((cur.cost - s.research.progress) / rate) : '∞';
  return `<div class="head">${icon('research', '', 14)} Research</div><div class="row">${ring(s.research.progress / cur.cost, String(turns))}<div style="min-width:0"><b style="color:${BRANCH_INFO[cur.branch].color}">${esc(cur.name)}</b><div class="small dim" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(cur.desc)}</div>${s.research.queue.length ? `<div class="tiny dim">Next: ${esc(TECH_MAP[s.research.queue[0]].name)}</div>` : ''}</div></div>`;
}

export function objectiveCard(s: GameState) {
  const o = OBJECTIVES[s.objective];
  if (!o) return `<div class="head">${icon('objective', '', 14)} Objective</div><div class="body">All objectives complete.</div>`;
  return `<div class="head">${icon('objective', '', 14)} Objective ${s.objective + 1}/${OBJECTIVES.length}</div><div class="body"><b class="gold">${esc(o.title)}</b><div>${esc(o.text)}</div><div class="small dim" style="margin-top:3px">${esc(o.hint)}</div></div>`;
}

// ------------------------------------------------------------ outliner
export function outliner(s: GameState, sel: Sel, collapsed: Set<string>) {
  const U = uni(s);
  const group = (id: string, ic: string, title: string, rows: string[]) => `<div class="og"><div class="og-h" data-act="og" data-id="${id}">${icon(collapsed.has(id) ? 'next' : 'move', '', 12)}${icon(ic, '', 14)} ${title}<span class="n">${rows.length}</span></div>${collapsed.has(id) ? '' : rows.join('')}</div>`;
  const where = (u: Unit) => {
    const l = u.loc;
    if (l.k === 'surf' || l.k === 'orbit') return U.bodies[l.body].name + (l.k === 'orbit' ? ' orbit' : '');
    if (l.k === 'transit') return `→ ${U.bodies[l.to].name}`;
    if (l.k === 'aboard') { const c = unitById(s, l.carrier); return c && c.loc.k === 'surf' ? `in APC, ${U.bodies[c.loc.body].name}` : 'in APC'; }
    return `→ ${U.systems[l.dest].name}`;
  };
  const unitRow = (u: Unit) => `<div class="oi${sel?.kind === 'unit' && sel.id === u.id ? ' sel' : ''}" data-act="selunit" data-id="${u.id}">${icon(catIcon(u), '', 14)}${esc(unitLabel(s, u))}<span class="r">${esc(where(u))}</span><span class="hpb"><div style="width:${u.hp * 10}%;background:${hpColor(u.hp)}"></div></span></div>`;
  const sts = mine(s).map(st => `<div class="oi${sel?.kind === 'settlement' && sel.id === st.id ? ' sel' : ''}" data-act="selst" data-id="${st.id}">${icon(st.orbital ? 'station' : st.id === s.hq ? 'star' : 'city', '', 14)}${esc(st.name)}<span class="r">${fmt(st.pop, 1)}k${st.stats.starving ? ' ⚠' : ''}${st.queue.length ? ' ' + icon('build', '', 11) : ''}</span></div>`);
  const mil = s.units.filter(u => u.owner === 'player' && UNIT_MAP[u.type].role === 'combat');
  const armies = mil.filter(u => u.loc.k === 'surf' || u.loc.k === 'aboard').map(unitRow);
  const fleets = mil.filter(u => u.loc.k !== 'surf' && u.loc.k !== 'aboard').map(unitRow);
  const civ = s.units.filter(u => u.owner === 'player' && UNIT_MAP[u.type].role !== 'combat' && UNIT_MAP[u.type].role !== 'satellite' && u.route == null).map(unitRow);
  const sats = s.units.filter(u => u.owner === 'player' && UNIT_MAP[u.type].role === 'satellite').map(u => unitRow(u).replace('<span class="hpb">', u.orbitSat ? `<span class="r ${u.orbitSat.fuel <= 3 ? 'bad' : ''}" style="margin-left:4px">${u.orbitSat.fuel}t</span><span class="hpb">` : '<span class="r warn" style="margin-left:4px">idle</span><span class="hpb">'));
  const convoys = s.routes.map(r => { const c = unitById(s, r.convoy); return `<div class="oi" data-act="${c ? 'findconvoy' : 'screen'}" data-id="${c ? r.id : 'logistics'}">${icon('route', '', 14)}${esc(r.name)}<span class="r ${c ? '' : 'bad'}">${c ? (r.phase === 'out' ? 'outbound' : 'returning') : 'no convoy'}</span></div>`; });
  return `<div class="head">${icon('menu', '', 14)} Outliner</div><div class="scroll">${group('st', 'city', 'Settlements', sts)}${group('ar', 'infantry', 'Armies', armies)}${group('fl', 'ftl', 'Fleets', fleets)}${sats.length ? group('sat', 'space', 'Satellites', sats) : ''}${group('cv', 'transport', 'Civilian units', civ)}${group('rt', 'route', 'Supply routes', convoys)}</div>`;
}

export function catIcon(u: Unit) {
  const d = UNIT_MAP[u.type];
  if (d.role === 'transport') return 'transport';
  if (d.role === 'colony') return 'colony';
  if (d.role === 'probe') return 'probe';
  if (d.role === 'scout') return 'scout';
  return ({ infantry: 'infantry', land: 'vehicle', water: 'boat', space: 'space', ftl: 'ftl' } as Record<string, string>)[d.cat];
}

// ------------------------------------------------------------ selection panel
export type Sel =
  | { kind: 'unit'; id: number } | { kind: 'settlement'; id: number } | { kind: 'hex'; body: string; c: number; r: number }
  | { kind: 'body'; id: string } | { kind: 'system'; id: string } | null;

const stat = (ic: string, v: string, t: string, color = '') => `<span class="stat"${tip(t)}><span style="color:${color || '#9fb6c9'}">${icon(ic, '', 14)}</span>${v}</span>`;
const act = (actName: string, ic: string, t: string, key: string, o: { id?: string | number; arg?: string; dis?: string | null; cls?: string } = {}) =>
  `<button class="btn act ${o.cls ?? ''}" data-act="${actName}"${o.id !== undefined ? ` data-id="${esc(o.id)}"` : ''}${o.arg !== undefined ? ` data-arg="${esc(o.arg)}"` : ''}${o.dis ? ` disabled${tip(`<h4>${t}</h4>${esc(o.dis)}`)}` : tip(`<h4>${t}</h4>${key ? `Hotkey: ${key}` : ''}`)}>${icon(ic, '', 22)}${key ? `<kbd>${key}</kbd>` : ''}</button>`;

export function selectionPanel(s: GameState, sel: Sel): string {
  if (!sel) return '';
  switch (sel.kind) {
    case 'unit': { const u = unitById(s, sel.id); return u ? unitPanel(s, u) : ''; }
    case 'settlement': { const st = settlementById(s, sel.id); return st ? settlementSummary(s, st) : ''; }
    case 'hex': return hexPanel(s, sel.body, sel.c, sel.r);
    case 'body': return bodyPanel(s, sel.id);
    case 'system': return systemPanel(s, sel.id);
  }
}

function unitPanel(s: GameState, u: Unit) {
  const d = UNIT_MAP[u.type], own = u.owner === 'player', U = uni(s), l = u.loc;
  const m = getMods(s);
  const statsHtml = [
    u.refit === 'energy' ? stat('energy', `${d.atk + d.nrg}`, '<h4>Energy attack</h4>M13 Gauss rifles: all of this squad\'s firepower is energy, strong against shields.', '#9fe0ff') : '',
    u.refit !== 'energy' && d.atk + d.nrg > 0 ? stat('attack', `${d.atk}`, '<h4>Kinetic attack</h4>Mass-driver weapons. Weaker against shields.', '#ffb070') : '',
    u.refit !== 'energy' && d.nrg ? stat('energy', `${d.nrg}${own && !m.energyWeapons ? '*' : ''}`, `<h4>Energy attack</h4>Strong against shields.${own && !m.energyWeapons ? ' <span class="bad">Offline until Pulse Lasers.</span>' : ''}`, '#9fe0ff') : '',
    stat('defense', `${d.def}`, '<h4>Defense</h4>', '#c8d4e0'),
    d.shield ? stat('integrity', `${Math.round(d.shield * 100)}%`, '<h4>Shields</h4>Reduces kinetic damage taken.', '#5fd3e6') : '',
    stat('move', own ? `${fmt(u.mp, 1)}/${d.mp}` : `${d.mp}`, '<h4>Movement</h4>', '#8fd16a'),
    stat('sight', `${d.sight}`, '<h4>Sight</h4>', '#c8d4e0'),
    d.cargo ? stat('cargo', `${d.cargo * u.count}`, '<h4>Cargo capacity</h4>', '#f4d995') : '',
    own && upkeepText(d) ? stat('workers', upkeepText(d).replace(/ (food|water|scrap|fuel|power|components)/g, (_, w) => ' ' + w.slice(0, 4)), `<h4>Upkeep per turn</h4>${esc(upkeepText(d))}, paid by the capital's network. Shortages wear the unit down.`, '#f4d995') : '',
    d.sat ? stat('fuel', u.orbitSat ? `${u.orbitSat.fuel}/${u.orbitSat.max}` : `${maxFuel(s, d.sat)}`, `<h4>Station-keeping fuel</h4>Turns until the satellite falls. ${esc(SAT_INFO[d.sat].short)}, radius ${SAT_INFO[d.sat].radius}.`, u.orbitSat && u.orbitSat.fuel <= 3 ? '#ff6b5e' : '#ffb070') : '',
    rankOf(u) || (u.xp ?? 0) ? stat('star', RANK_NAME[rankOf(u)] || `${u.xp} xp`, `<h4>Experience</h4>${u.xp ?? 0} combat experience. Veteran at 3 (+10% attack and defense), Elite at 6 (+20%). +1 per fight survived, +2 per kill.`, rankOf(u) ? '#f4d995' : '#8fa3b6') : '',
    d.medic ? stat('workers', `heals ${d.medic}`, '<h4>Field medic</h4>Heals friendly units on and next to this hex each turn.', '#8fff9a') : '',
    d.radProof ? stat('warning', 'rad-proof', '<h4>Radiation proof</h4>Takes no damage in fallout.', '#c6e85a') : '',
  ].join('');
  const cargo = Object.entries(u.cargo).filter(([, v]) => v).map(([k, v]) => `<span class="stat">${resIco(k as Res, 13)}${fmt(v as number)}</span>`).join('');
  let actions = '', hint = '';
  if (own) {
    if (u.route != null) hint = `Supply convoy run by its settlement: ${esc(s.routes.find(r => r.id === u.route)?.name ?? '')}. Manage it from the Logistics screen.`;
    else if (l.k === 'surf') {
      const orders = (u.dest ? 1 : 0) + (u.waypoints?.length ?? 0);
      const rad = falloutAt(s, l.body, l.c, l.r) && radProtection(s, u) < 1 ? '<span class="bad">In radioactive fallout: taking damage each turn. Move out or shelter in a settlement.</span> ' : '';
      hint = rad + (u.auto === 'explore' ? 'Exploring automatically. Give any order to take back control.'
        : u.auto === 'improve' ? (engineerBusy(s, u) ? 'Automatic: building an improvement here, then moving on to the next site.' : 'Automatic: choosing and building improvements on their own. Give any order to take back control.')
        : engineerBusy(s, u) ? 'Building an improvement here. Moving away pauses construction.'
        : orders ? `Following orders: ${orders} waypoint${orders > 1 ? 's' : ''} queued. Shift+click to add more.`
        : u.mp > 0 ? 'Click a hex to move, a red hex to attack. Shift+click queues waypoints.' : 'No movement left this turn. Orders given now start next turn.');
      if (d.role === 'colony') actions += act('found', 'found', s.settlements.some(x => x.owner === 'player') ? 'Found outpost here' : 'Found the capital here (the survivors settle for good)', 'F', { id: u.id, cls: 'gold', dis: canFoundAt(s, l.body, l.c, l.r) });
      if (u.type === 'marines' && !u.refit && hasTech(s, 'w_laser')) actions += act('refit', 'energy', `Refit with M13 Gauss rifles: damage becomes energy (${Object.entries(REFIT_COST).map(([r, v]) => `${v} ${r}`).join(', ')}, inside a settlement)`, '', { id: u.id, cls: 'gold', dis: refitError(s, u) });
      if (debrisAt(s, l.body, l.c, l.r)) { const dw = debrisAt(s, l.body, l.c, l.r)!; actions += act('salvage', 'scrap', `Salvage the ${dw.name} wreck: ${Object.entries(dw.loot).map(([r, v]) => `${v} ${r}`).join(', ')} (engineers)`, 'V', { id: u.id, cls: 'gold', dis: salvageError(s, u) }); }
      if (siteAt(s, l.body, l.c, l.r)) actions += act('excavate', 'search', 'Excavate this expedition site: research, artifacts, supplies... or an ambush (scouts only)', 'X', { id: u.id, cls: 'gold', dis: excavateError(s, u) });
      if (lairFor(s, u)) actions += act('raze', 'fire', 'Raze and pillage this lair: nothing spawns here again (raider camps yield their loot)', 'Z', { id: u.id, cls: 'red', dis: razeError(s, u) });
      for (const c of carriersFor(s, u)) actions += act('board', 'vehicle', `Board the ${UNIT_MAP[c.type].name} (${passengers(s, c).length}/${UNIT_MAP[c.type].troops} aboard)`, '', { id: u.id, arg: String(c.id), cls: 'gold', dis: boardError(s, u, c) });
      if (d.troops) {
        const ps = passengers(s, u);
        hint += `<div class="cat" style="margin-top:6px">Troops aboard ${ps.length}/${d.troops}</div><div class="stats">${ps.length ? ps.map(p => btn('selunit', `${icon('infantry', '', 13)} ${esc(unitLabel(s, p))}`, { id: p.id, cls: 'sm' })).join('') : '<span class="dim small">Empty. Select an infantry squad next to it and choose Board.</span>'}</div>`;
        if (ps.length) actions += act('unload', 'move', 'Unload all troops onto this hex', 'U', { id: u.id, cls: 'gold', dis: unloadError(s, u) });
      }
      if (d.role !== 'worker') actions += act('explore', 'explore', u.auto === 'explore' ? 'Auto-exploring (click to stop)' : 'Auto-explore', 'E', { id: u.id, cls: u.auto === 'explore' ? 'on' : '' });
      else actions += act('explore', 'engineer', u.auto === 'improve' ? 'Auto-improving (click to stop)' : 'Auto-improve: build improvements automatically', 'E', { id: u.id, cls: u.auto === 'improve' ? 'on' : '' });
      actions += act('queuemode', 'route', queueMode ? 'Waypoint mode ON: taps add waypoints (click to stop)' : 'Waypoint mode: each tap adds a waypoint (same as Shift+click)', 'Q', { id: u.id, cls: queueMode ? 'on' : '' });
      actions += act('fortify', 'fortify', u.fortified ? 'Fortified (click to wake)' : 'Fortify / sentry: stop asking for orders', 'H', { id: u.id, cls: u.fortified ? 'on' : '' });
      actions += act('skip', 'skip', 'Skip this turn', 'K', { id: u.id });
      if (u.dest || u.waypoints?.length) actions += act('cancelmove', 'close', 'Cancel all move orders', 'C', { id: u.id });
      actions += act('disband', 'disband', 'Disband unit', 'Del', { id: u.id, cls: 'red' });
      if (d.role === 'worker') {
        const opts = BUILDINGS.filter(B => B.kind === 'improvement' && (!B.tech || hasTech(s, B.tech)));
        const owner = (B: BuildingDef) => improvementOwner(s, B, l.body, l.c, l.r);
        hint += `<div class="cat" style="margin-top:6px">Build improvement here</div><div class="stats">${opts.map(B => {
          const err = canImprove(s, u, B.id), st = owner(B);
          return btn('improve', `${icon('engineer', '', 13)} ${esc(B.name)} <span class="dim">${paceTurns(s, B.turns)}t</span>`, { id: u.id, arg: B.id, cls: 'sm' + (err ? '' : ' gold'),
            dis: err, tip: `<h4>${esc(B.name)}</h4>${esc(B.desc)}<br>${esc(bLine(B))}<br>Cost: ${costText(B.cost)}${st ? ` from ${esc(st.name)}` : ''}` });
        }).join('')}</div>`;
      }
    } else if (l.k === 'orbit') {
      const b = U.bodies[l.body], sys = U.systems[b.system];
      hint = `In orbit of ${esc(b.name)}.${d.survey && b.w ? (s.surveyed.includes(b.id) ? ' This world is mapped.' : ' Stay one turn to map it from orbit.') : ''}`;
      if (d.bombard && b.w) actions += act('bombmode', 'attack', 'Bombard the surface: choose a hostile hex below', 'B', { id: u.id, cls: 'red', dis: bombardError(s, u) });
      if (d.sat && b.w) {
        const info = SAT_INFO[d.sat], o = u.orbitSat;
        hint = o ? `Parked over hex ${o.c},${o.r} of ${esc(b.name)}: ${esc(info.short)} (radius ${info.radius}). <b class="${o.fuel <= 3 ? 'bad' : ''}">${o.fuel} turns of fuel left</b>, then it falls on that hex.`
          : `In orbit of ${esc(b.name)}. Park it over a hex to start working: ${esc(info.short)} within ${info.radius} hexes. Fuel lasts ${maxFuel(s, d.sat)} turns.`;
        actions += act('satmode', 'move', o ? `Reposition (costs ${REPOSITION_FUEL} fuel)` : 'Choose a hex to park over', '', { id: u.id, cls: 'gold', dis: deployError(s, u, { c: 0, r: 0 }) });
        const mine = s.settlements.filter(x => x.owner === 'player' && !x.orbital && x.body === b.id);
        if (mine.length) hint += `<div class="stats" style="margin-top:6px">${mine.map(st => btn('satover', `${icon('city', '', 13)} Over ${esc(st.name)}`, { id: u.id, arg: String(st.id), cls: 'sm', dis: o && o.c === st.c && o.r === st.r ? 'Already there' : deployError(s, u, st) })).join('')}</div>`;
      }
      if (d.role === 'colony' && b.w) { const t = colonyTechFor(s, b.id); actions += act('landmode', 'landing', 'Choose landing site', 'L', { id: u.id, cls: 'gold', dis: t && !hasTech(s, t) ? `Requires ${TECH_MAP[t].name}` : null }); }
      actions += act('fortify', 'fortify', u.fortified ? 'On station (click to wake)' : 'Hold station: stop asking for orders', 'H', { id: u.id, cls: u.fortified ? 'on' : '' });
      actions += act('disband', 'disband', d.sat ? 'Deorbit (it burns up harmlessly)' : 'Scrap ship', 'Del', { id: u.id, cls: 'red' });
      const dests = d.sat ? [] : sys.bodies.filter(x => x !== l.body && (s.exploredSystems.includes(sys.id) || x.endsWith(':jump')));   // satellites never leave their world
      hint += `<div class="stats" style="margin-top:6px">${dests.map(x => {
        const t = Math.max(1, Math.ceil(bodyDistance(U, l.body, x) / (d.mp * m.spaceSpeedMult)));
        return btn('flyto', `${icon('fly', '', 13)} ${esc(U.bodies[x].name)} <span class="dim">${t}t</span>`, { id: u.id, arg: x, cls: 'sm', dis: u.mp <= 0 ? 'Already moved this turn' : null });
      }).join('')}</div>`;
      if (d.cat === 'ftl') {
        const targets = s.knownSystems.filter(x => x !== b.system && lanePath(U, b.system, x)?.every(p => s.knownSystems.includes(p)));
        hint += `<div class="stats">${targets.map(x => { const p = lanePath(U, b.system, x)!; let t = 0; for (let i = 0; i < p.length - 1; i++) t += ftlLegTurns(s, u, p[i], p[i + 1]);
          return btn('jumpto', `${icon('jump', '', 13)} ${esc(U.systems[x].name)}${s.exploredSystems.includes(x) ? '' : ' ?'} <span class="dim">${t}t</span>`, { id: u.id, arg: x, cls: 'sm', dis: u.mp <= 0 ? 'Already moved this turn' : null }); }).join('')}</div>`;
      }
      const foes = s.units.filter(o => o.loc.k === 'orbit' && o.loc.body === l.body && o.owner !== 'player' && unitVisible(s, o));
      if (foes.length && d.atk + d.nrg > 0) hint += `<div class="stats">${foes.map(f => btn('spaceattack', `${icon('attack', '', 13)} ${esc(unitLabel(s, f))}`, { id: u.id, arg: String(f.id), cls: 'sm red', dis: u.acted ? 'Already attacked' : null })).join('')}</div>`;
    } else if (l.k === 'transit') hint = `In transit to ${esc(U.bodies[l.to].name)}: arrives in ${l.total - l.t} turn(s).`;
    else if (l.k === 'aboard') {
      const c = unitById(s, l.carrier);
      hint = `Riding inside ${c ? esc(unitLabel(s, c)) : 'a carrier'}: protected from fire and fallout. Unload the carrier to deploy.`;
      if (c) actions += act('selunit', 'vehicle', 'Select the carrier', '', { id: c.id }) + act('unload', 'move', 'Unload all troops', 'U', { id: c.id, dis: unloadError(s, c) });
    }
    else hint = `Folding to ${esc(U.systems[l.dest].name)}: ${l.legTotal - l.t} turn(s) to the next star.`;
  }
  const img = unitPortrait(unitModelKey(u), OWNER_COLOR(u.owner));
  return `<div class="head">${icon(catIcon(u), '', 14)} ${esc(d.cat === 'ftl' ? 'FTL craft' : d.cat === 'space' ? 'Sub-light craft' : d.cat)} · ${esc(d.role)}<span class="sp"></span><span style="color:${OWNER_COLOR(u.owner)}">${esc(OWNER_NAME(s, u.owner))}</span></div>
    <div class="sel-wrap"><div class="portrait">${img ? `<img src="${img}" alt="">` : icon(catIcon(u), '', 48)}</div>
    <div class="sel-info"><div class="sel-title">${esc(unitLabel(s, u))}</div><div class="sel-sub">${esc(d.desc)}</div>
    <div class="hpbar"${tip(`<h4>Health ${u.hp}/10</h4>Units heal 1 per turn when idle, 3 inside a friendly settlement.`)}><div style="width:${u.hp * 10}%;background:${hpColor(u.hp)}"></div></div>
    <div class="stats">${statsHtml}</div>${cargo ? `<div class="stats">${cargo}</div>` : ''}</div></div>
    ${actions ? `<div class="actions">${actions}</div>` : ''}${hint ? `<div class="hint">${hint}</div>` : ''}`;
}

function settlementSummary(s: GameState, st: Settlement) {
  const own = st.owner === 'player';
  const U = uni(s);
  const f = FACTION_MAP[st.owner];
  const img = buildingPortrait(BUILDING_MAP[st.buildings[0].type].model, OWNER_COLOR(st.owner));
  const actions = own ? `<div class="actions">${act('citymgr', 'build', 'Manage settlement', 'Enter', { id: st.id, cls: 'gold' })}${act('newroute', 'route', 'New supply route from here', 'R', { id: st.id })}
    ${!st.orbital && hasTech(s, 'p_orbital') ? act('foundstation', 'station', `Found orbital station (${Object.entries(STATION_COST).map(([k, v]) => `${v} ${k}`).join(', ')})`, '', { id: st.id, dis: canFoundStation(s, st) }) : ''}
    ${st.id !== s.hq && st.buildings.some(b => b.type === 'bunker' || b.type === 'station_core') ? act('makehq', 'star', 'Make headquarters', '', { id: st.id }) : ''}</div>` : '';
  return `<div class="head">${icon(st.orbital ? 'station' : 'city', '', 14)} ${st.orbital ? 'Orbital station' : 'Settlement'}<span class="sp"></span><span style="color:${OWNER_COLOR(st.owner)}">${esc(OWNER_NAME(s, st.owner))}</span></div>
    <div class="sel-wrap"><div class="portrait">${img ? `<img src="${img}" alt="">` : ''}</div><div class="sel-info"><div class="sel-title">${st.id === s.hq ? '★ ' : ''}${esc(st.name)}</div>
    <div class="sel-sub">${st.orbital ? 'In orbit of' : 'On'} ${esc(U.bodies[st.body].name)}${f ? ` · ${esc(f.species)}` : ''}</div>
    <div class="hpbar"${tip('<h4>Integrity</h4>Falls when attacked; recovers 5 per turn.')}><div style="width:${st.integrity}%;background:${st.integrity > 60 ? '#5fd3e6' : '#ff6b5e'}"></div></div>
    <div class="stats">${stat('pop', `${fmt(st.pop, 1)}k`, '<h4>Population</h4>')}${own ? stat('housing', fmt(st.stats.housing), '<h4>Housing</h4>') + stat('defense', fmt(st.stats.defense), '<h4>Defense</h4>Gun batteries and garrison.') + stat('dock', `${docksUsed(s, st)}/${st.stats.docks}`, '<h4>Route docks</h4>Each supply route uses one dock at both ends.') + stat('research', fmt(st.stats.research, 1), '<h4>Research</h4>', '#7fc8ff') : ''}</div>
    ${!own && f ? `<div class="small dim">${esc(f.desc)}</div>` : ''}</div></div>${actions}`;
}

function hexPanel(s: GameState, body: string, c: number, r: number) {
  if (!isExplored(s, body, c, r)) return `<div class="head">${icon('surface', '', 14)} Unexplored</div><div class="body">Send scouts to reveal this area.</div>`;
  const t = tileAt(getSurface(uni(s), body), c, r);
  const T = TERRAIN[t.t];
  const units = s.units.filter(u => u.loc.k === 'surf' && u.loc.body === body && u.loc.c === c && u.loc.r === r && unitVisible(s, u));
  const feat = t.f && !s.cleared.includes(`${body}:${c}:${r}`) ? FEATURE_INFO[t.f] : null;
  return `<div class="head">${icon('surface', '', 14)} ${esc(T.name)}<span class="sp"></span><span class="dim">${c}, ${r}</span></div><div class="body">
    <div>${esc(T.desc)} ${tileVisible(s, body, c, r) ? '' : '<span class="dim">(not in sight)</span>'}</div>
    <div class="stats">${stat('move', isFinite(T.cost) ? String(T.cost) : '—', '<h4>Movement cost</h4>')}${falloutAt(s, body, c, r) ? stat('warning', falloutAt(s, body, c, r) >= 1 ? 'heavy fallout' : 'fallout', '<h4>Radioactive fallout</h4>Units without protection take radiation damage every turn here. Settlements shelter their garrison.', '#c6e85a') : ''}</div>
    ${feat ? `<div style="margin-top:4px"><b style="color:${feat.color}">${feat.name}</b> <span class="dim">${feat.desc}</span></div>` : ''}
    ${units.map(u => `<div class="oi" data-act="selunit" data-id="${u.id}">${icon(catIcon(u), '', 14)}${esc(unitLabel(s, u))}<span class="r">${esc(OWNER_NAME(s, u.owner))}</span></div>`).join('')}</div>`;
}

function bodyPanel(s: GameState, id: string) {
  const U = uni(s), b = U.bodies[id];
  const exploredAny = (s.explored[id] ?? '').includes('1') || s.surveyed.includes(id);
  const tech = b.w ? colonyTechFor(s, id) : null;
  const sts = s.settlements.filter(x => x.body === id && (x.owner === 'player' || s.factions[x.owner]?.contacted));
  return `<div class="head">${icon('planet', '', 14)} ${esc(BODY_KIND_INFO[b.kind].name)}<span class="sp"></span><span class="dim">${esc(U.systems[b.system].name)}</span></div>
    <div class="body"><div class="sel-title">${esc(b.name)}</div>
    <div class="dim">${b.w ? `Surface ${b.w}×${b.h} hexes · ${s.surveyed.includes(id) ? '<span class="good">mapped</span>' : exploredAny ? 'partly explored' : '<span class="warn">unexplored</span>'}` : b.kind === 'jump' ? 'Fold point: FTL ships enter and leave the system here.' : 'No solid surface.'}</div>
    ${b.homeworldOf && s.factions[b.homeworldOf].contacted ? `<div>Homeworld of the <b style="color:${FACTION_MAP[b.homeworldOf].color}">${esc(FACTION_MAP[b.homeworldOf].name)}</b></div>` : ''}
    ${tech ? `<div class="small">Colonizing needs ${esc(TECH_MAP[tech].name)} ${hasTech(s, tech) ? '<span class="good">✓</span>' : '<span class="bad">✗</span>'}</div>` : ''}
    ${sts.map(x => `<div class="oi" data-act="selst" data-id="${x.id}">${icon(x.orbital ? 'station' : 'city', '', 14)}${esc(x.name)}</div>`).join('')}</div>
    <div class="actions">${btn('vieworbit', `${icon('planet', '', 16)} Orbit view`, { arg: id })}${b.w && exploredAny ? btn('viewsurf', `${icon('surface', '', 16)} Surface`, { arg: id, cls: 'gold' }) : ''}</div>`;
}

function systemPanel(s: GameState, id: string) {
  const U = uni(s), sys = U.systems[id];
  const explored = s.exploredSystems.includes(id);
  const f = sys.faction ? FACTION_MAP[sys.faction] : null;
  return `<div class="head">${icon('system', '', 14)} Star system</div><div class="body"><div class="sel-title">${esc(sys.name)}</div>
    <div class="dim">${explored ? `${sys.bodies.length - 1} worlds charted.` : 'Uncharted. Send a Fold Scout.'}</div>
    ${explored && f && s.factions[f.id].contacted ? `<div>Home of the <b style="color:${f.color}">${esc(f.name)}</b></div>` : ''}</div>
    ${explored ? `<div class="actions">${btn('viewsys', `${icon('system', '', 16)} Enter system`, { arg: id, cls: 'gold' })}</div>` : ''}`;
}

// ------------------------------------------------------------ end turn cluster
export interface Prompt { label: string; act: string; need: boolean }
export function endTurnPrompt(s: GameState, busy: boolean, idle: Unit[]): Prompt {
  if (busy) return { label: 'Resolving', act: '', need: false };
  if (s.victory || s.defeat) return { label: s.victory ? 'Victory' : 'Defeat', act: 'screen:objectives', need: false };
  if (!s.research.current && TECHS.some(t => researchable(s, t.id))) return { label: 'Choose research', act: 'screen:tech', need: true };
  if (idle.length) return { label: idle.length === 1 ? 'Unit needs orders' : `${idle.length} units need orders`, act: 'nextunit', need: true };
  return { label: 'Next turn', act: 'endturn', need: false };
}
export function endTurnCluster(p: Prompt, busy: boolean) {
  const center = busy ? 'WAIT' : p.need ? (p.act === 'nextunit' ? 'NEXT<br>UNIT' : 'CHOOSE<br>RESEARCH') : 'END<br>TURN';
  return `<div class="prompt">${esc(p.label)}</div><div class="big${p.need ? ' need' : ''}${busy ? ' busy' : ''}" data-act="${busy ? '' : 'prompt'}"${tip(p.need ? '<h4>' + esc(p.label) + '</h4>Shift+Enter ends the turn anyway.' : '<h4>End turn</h4>Enter')}>${center}</div>${p.need && !busy ? '<div class="force" data-act="endturn">End turn anyway</div>' : ''}`;
}

// ------------------------------------------------------------ city drawer (Civ city screen)
const CATS: [string, string[]][] = [
  ['Survival', ['hab', 'hydro', 'reclaimer']],
  ['Industry', ['recycler', 'smelter', 'fabricator', 'refinery']], ['Power', ['solar', 'fission', 'fusion', 'zpt']],
  ['Science', ['lab', 'xenolab', 'observatory']], ['Logistics', ['warehouse', 'depot', 'distcenter']],
  ['Military & yards', ['barracks', 'vehiclebay', 'navaldock', 'launch']], ['Station modules', ['ring', 'orbitalyard', 'foldyard', 'tether', 'turret']],
  ['Defenses (placed on a hex)', ['turret', 'missile', 'fence', 'sensor']],
  ['Wonders (placed on a hex)', ['archive', 'monument', 'terraformer']],
];
export const upkeepText = (d: { upkeep?: Stock; power?: number }) => [...Object.entries(d.upkeep ?? {}).map(([r, v]) => `${v} ${RES_INFO[r as Res].name.toLowerCase()}`), d.power ? `${d.power} power` : ''].filter(Boolean).join(', ');
const costText = (c: Stock) => Object.entries(c).map(([r, v]) => `${v} ${RES_INFO[r as Res].name.toLowerCase()}`).join(', ') || 'free';
function bLine(b: BuildingDef) {
  const p: string[] = [];
  if (b.inputs) p.push(Object.entries(b.inputs).map(([r, v]) => `${v} ${RES_INFO[r as Res].name.toLowerCase()}`).join(', ') + ' →');
  if (b.outputs) p.push(Object.entries(b.outputs).map(([r, v]) => `+${v} ${RES_INFO[r as Res].name.toLowerCase()}`).join(', '));
  if (b.research) p.push(`+${b.research} research`);
  if (b.energy > 0) p.push(`+${b.energy} energy${b.solar ? ' (solar)' : ''}`);
  { const u = buildingUpkeep(b.id); const t = Object.entries(u).map(([r, v]) => `${v} ${r === 'scrap' ? 'parts' : r}`).join(', '); if (t) p.push(`upkeep ${t}`); }
  if (b.housing) p.push(`+${b.housing} housing`);
  if (b.storage) p.push(`+${b.storage} storage`);
  if (b.docks) p.push(`+${b.docks} docks`);
  if (b.defense) p.push(`defense ${b.defense}`);
  if (b.facility && !['hq', 'observatory', 'tether'].includes(b.facility)) p.push('builds units');
  if (b.needFeature) p.push(`needs ${b.needFeature.map(f => FEATURE_INFO[f].name).join('/')}`);
  return p.join(' · ') || b.desc;
}

export function cityDrawer(s: GameState, st: Settlement, tab: string) {
  const S = st.stats;
  const yr = (r: Res) => `<div class="yield"${tip(`<h4>${RES_INFO[r].name}</h4>${fmt(st.stock[r] ?? 0)} stored, ${sgn(S.net[r] ?? 0)} per turn`)}>${resIco(r, 15)}${fmt(st.stock[r] ?? 0)}<i class="${dcls(S.net[r] ?? 0)}">${sgn(S.net[r] ?? 0)}</i></div>`;
  const yields = (['food', 'water', 'alloys', 'scrap', 'components', 'rare', 'fuel', 'salvage'] as Res[]).map(yr).join('')
    + `<div class="yield"${tip('<h4>Energy</h4>Produced / consumed')}><span style="color:#ffd166">${icon('energy', '', 15)}</span>${fmt(S.energyProd)}<i class="${S.energyRatio < 1 ? 'bad' : 'dim'}">/${fmt(S.energyCons)}</i></div>`
    + `<div class="yield"${tip('<h4>Workers</h4>Needed by buildings')}><span>${icon('workers', '', 15)}</span>${fmt(S.workers, 1)}<i class="${S.workRatio < 1 ? 'bad' : 'dim'}">${Math.round(S.workRatio * 100)}%</i></div>`
    + `<div class="yield"${tip('<h4>Research</h4>')}><span style="color:#7fc8ff">${icon('research', '', 15)}</span>${fmt(S.research, 1)}</div>`
    + `<div class="yield"${tip('<h4>Storage</h4>Per resource')}><span>${icon('storage', '', 15)}</span>${fmt(S.storage)}</div>`;
  let body = '';
  if (tab === 'build') {
    const fp = footprint(s, st);
    if (!st.orbital) body += `<div class="small dim" style="margin:2px 0 4px">City space ${cityUsed(st)}/${cityCap(st)}: grows with population.</div>`;
    for (const [cat, ids] of CATS) {
      if (st.orbital ? cat.startsWith('Defenses') : cat === 'Station modules') continue;
      const opts = ids.map(id => BUILDING_MAP[id]).filter(B => B && B.buildable !== false && (!B.tech || hasTech(s, B.tech)) && (st.orbital ? B.where !== 'surface' : B.where !== 'orbital'));
      if (!opts.length) continue;
      body += `<div class="cat">${cat}</div>`;
      for (const B of opts) {
        const special = !st.orbital && B.kind === 'special';
        const placeErr = st.orbital || !special ? canPlace(s, st, B, st.c, st.r) : (fp.some(h => !canPlace(s, st, B, h.c, h.r)) ? null : canPlace(s, st, B, -99, -99) === 'Outside the settlement footprint' ? 'No free hex in the footprint' : canPlace(s, st, B, -99, -99));
        const n = st.buildings.filter(x => x.type === B.id).length;
        const why = placeErr ?? (!canAfford(st.stock, B.cost) ? 'Not enough materials stored here' : null);
        const img = buildingPortrait(B.model, '#5fd3e6');
        body += `<div class="opt${why ? ' dis' : ''}" ${why ? tip(`<h4>${B.name}</h4>${esc(why)}`) : `data-act="place" data-id="${st.id}" data-arg="${B.id}"${tip(`<h4>${B.name}</h4>${esc(B.desc)}`)}`}>
          ${img ? `<img src="${img}" alt="">` : ''}<div class="t"><b>${esc(B.name)}${n ? ` <span class="dim tiny">×${n}</span>` : ''}</b><span>${esc(bLine(B))}</span></div>
          <div class="c">${costHtml(B.cost, st.stock)}<div class="dim">${paceTurns(s, B.turns)} turns</div></div></div>`;
      }
    }
    if (!st.orbital) {
      const imps = BUILDINGS.filter(B => B.kind === 'improvement' && (!B.tech || hasTech(s, B.tech)));
      const built = st.buildings.filter(b => BUILDING_MAP[b.type].kind === 'improvement');
      body += `<div class="cat">Tile improvements (built by Engineers)</div><div class="small dim" style="margin-bottom:4px">Train an Engineer Crew (Units tab), move it onto a site inside the footprint and choose an improvement from its panel.</div>`
        + imps.map(B => { const sites = improvementSpots(s, st, B).length, have = built.filter(b => b.type === B.id).length;
          return `<div class="q"${tip(`<h4>${B.name}</h4>${esc(B.desc)}<br>${esc(bLine(B))}<br>Cost: ${costText(B.cost)}`)}>${icon('engineer', '', 13)} ${esc(B.name)}${have ? ` <span class="dim">×${have}</span>` : ''}<span class="sp"></span><span class="small ${sites ? 'good' : 'dim'}">${B.anywhere ? 'any land' : sites ? `${sites} site${sites > 1 ? 's' : ''}` : 'no site'}</span></div>`; }).join('');
    }
  } else if (tab === 'units') {
    const groups: [string, string][] = [['infantry', 'Infantry'], ['land', 'Land vehicles'], ['water', 'Naval'], ['space', 'Sub-light craft'], ['ftl', 'FTL craft']];
    if (st.queue.length) body += `<div class="cat">Production queue</div>` + st.queue.map((q, i) => { const d = UNIT_MAP[q.unit]; const total = q.total ?? d.turns, waiting = !(q.paid ?? q.left < total) && !canAfford(st.stock, d.cost);
      return `<div class="q">${esc(d.name)}${waiting ? `<span class="small bad">waiting for ${costHtml(d.cost, st.stock)}</span>` : `<div class="pbar"><div style="width:${(1 - q.left / total) * 100}%"></div></div><span class="small">${q.left}t</span>`}${btn('cancelq', icon('close', '', 12), { id: st.id, arg: String(i), cls: 'sm' })}</div>`; }).join('');
    for (const [cat, title] of groups) {
      const us = UNITS.filter(x => x.human && !x.routeOnly && x.cat === cat && !canTrain(s, st, x.id));
      if (!us.length) continue;
      body += `<div class="cat">${title}</div>`;
      for (const x of us) {
        const img = unitPortrait(x.model, '#4fe3ff');
        const line = (x.role === 'combat' ? `attack ${x.atk}/${x.nrg} · defense ${x.def}` : x.role === 'worker' ? 'builds improvements' : x.role) + (upkeepText(x) ? ` · upkeep ${upkeepText(x)}` : '') + (x.radProof ? ' · rad-proof' : '');
        body += `<div class="opt" data-act="train" data-id="${st.id}" data-arg="${x.id}"${tip(`<h4>${x.name}</h4>${esc(x.desc)}`)}>${img ? `<img src="${img}" alt="">` : ''}<div class="t"><b>${esc(x.name)}</b><span>${line} · move ${x.mp} · sight ${x.sight}</span></div><div class="c">${costHtml(x.cost, st.stock)}<div class="dim">${paceTurns(s, x.turns)} turns</div></div></div>`;
      }
    }
    if (!body) body = '<div class="dim">Build a Barracks, Vehicle Bay, Naval Dock, Launch Complex or station shipyard to produce units here.</div>';
  } else {
    const rows = RESOURCES.filter(r => r !== 'colonists' && ((st.stock[r] ?? 0) > 0.05 || Math.abs(S.net[r] ?? 0) > 0.01));
    body = `<div class="cat">Stockpile</div><table class="tbl">${rows.map(r => `<tr><td>${resIco(r, 14)} ${RES_INFO[r].name}</td><td>${fmt(st.stock[r] ?? 0)}</td><td class="${dcls(S.net[r] ?? 0)}">${sgn(S.net[r] ?? 0)}/turn</td></tr>`).join('')}</table>`;
    const groups = new Map<string, { n: number; b: number }>();
    for (const b of st.buildings) { const g = groups.get(b.type) ?? { n: 0, b: 0 }; g.n++; if (b.left) g.b++; groups.set(b.type, g); }
    body += `<div class="cat">Structures ${st.orbital ? `(${st.buildings.length}/${maxModules(st)} modules)` : `(radius ${st.radius})`}</div>` + [...groups].map(([t, g]) => `<div class="q">${esc(BUILDING_MAP[t].name)} ×${g.n}${g.b ? ` <span class="warn small">${g.b} under construction</span>` : ''}</div>`).join('');
  }
  return `<div class="head">${icon(st.orbital ? 'station' : 'city', '', 14)} ${st.orbital ? 'Station' : 'Settlement'} management<span class="sp"></span><button class="btn sm" data-act="closecity">${icon('close', '', 12)}</button></div>
    <div class="banner"><div class="pop">${Math.round(st.pop)}</div><div><h2>${st.id === s.hq ? '★ ' : ''}${esc(st.name)}</h2><div class="small dim">Housing ${fmt(st.stats.housing)} · Integrity ${Math.round(st.integrity)}% · Docks ${docksUsed(s, st)}/${st.stats.docks}${st.stats.starving ? ' · <span class="bad">STARVING</span>' : ''}</div>${(() => { const n = networks(s).find(x => x.stock === st.stock); return n && n.members.length > 1 ? `<div class="small" style="color:#5fd3e6">Shares the ${esc(n.label)} stockpile</div>` : ''; })()}</div></div>
    <details class="yields-box"${document.body.classList.contains('phone') ? '' : ' open'}><summary>${icon('storage', '', 14)} Resources &amp; output <span class="dim small">(tap to ${document.body.classList.contains('phone') ? 'show' : 'hide'})</span></summary><div class="yields">${yields}</div></details>
    <div class="tabs">${[['build', 'Buildings'], ['units', 'Units'], ['info', 'Stockpile']].map(([k, l]) => `<div class="tab${tab === k ? ' on' : ''}" data-act="citytab" data-id="${k}">${l}</div>`).join('')}</div>
    <div class="drawer-body">${body}</div>`;
}

// ------------------------------------------------------------ full screens
export function screenHtml(s: GameState, id: string): string {
  const head = (ic: string, title: string, extra = '') => `<div class="head">${icon(ic, '', 18)} ${title}<span class="sp"></span>${extra}<button class="btn sm" data-act="closescreen">${icon('close', '', 14)} Close</button></div>`;
  switch (id) {
    case 'tech': return head('tech', 'Technology', `<span class="dim" style="text-transform:none;letter-spacing:0;font:500 14px var(--f-ui)">Click to research · Clicking a locked tech queues its whole path · Shift-click adds to queue</span>&nbsp;&nbsp;`) + `<div class="scr-body">${techTree(s)}</div>`;
    case 'logistics': return head('logistics', 'Logistics network', btn('newroute', `${icon('route', '', 14)} New route`, { cls: 'gold sm' }) + '&nbsp;') + `<div class="scr-body">${logistics(s)}</div>`;
    case 'diplomacy': return head('diplomacy', 'Diplomacy') + `<div class="scr-body">${diplomacy(s)}</div>`;
    case 'objectives': return head('objective', 'Objectives') + `<div class="scr-body">${objectives(s)}</div>`;
    case 'log': return head('log', 'Event log') + `<div class="scr-body">${[...s.log].reverse().slice(0, 250).map(l => `<div class="logl l-${l.kind}"${l.at ? ` data-act="goto" data-arg="${esc(JSON.stringify(l.at))}" style="cursor:pointer"` : ''}><span class="t">T${l.turn}</span>${icon(l.kind === 'bad' ? 'warning' : l.kind === 'combat' ? 'attack' : l.kind === 'story' ? 'star' : l.kind === 'good' ? 'fortify' : 'log', '', 16)}<span>${esc(cleanMsg(l.text))}</span></div>`).join('')}</div>`;
    case 'leader': return head('star', 'Leader &amp; humanity\'s path') + `<div class="scr-body">${leaderScreen(s)}</div>`;
    case 'audio': return head('sound', 'Sound') + `<div class="scr-body" style="max-width:640px">${soundPanel()}</div>`;
    case 'help': return head('help', 'How to play') + `<div class="scr-body" style="max-width:900px;font-size:16px">${HELP}</div>`;
  }
  return '';
}

// ------------------------------------------------------------ leader and paths
function leaderScreen(s: GameState) {
  const L = s.leader, P = s.paths;
  if (!L || !P) return '';
  const bg = BACKGROUNDS.find(b => b.id === L.background);
  const next = LEADER_XP[L.level], prev = LEADER_XP[L.level - 1] ?? 0;
  const xpBar = next ? `<div class="meter"><div style="width:${((L.xp - prev) / (next - prev)) * 100}%;background:var(--gold)"></div><span>${L.xp}/${next} XP</span></div>` : '<span class="good">Max level</span>';
  const chip = (b: { name: string; desc: string } | undefined, cls = '') => b ? `<div class="ld-chip ${cls}"${tip(`<h4>${esc(b.name)}</h4>${esc(b.desc)}`)}><b>${esc(b.name)}</b><span>${esc(b.desc)}</span></div>` : '';
  const offer = L.offer?.length ? `<div class="cat" style="margin-top:12px">Choose a perk (level ${L.level})</div><div class="mm-opts">${L.offer.map(id => { const p = PERKS.find(x => x.id === id)!; return `<button class="mm-opt" data-act="perk" data-id="${id}"><b>${esc(p.name)}</b><span>${esc(p.desc)}</span></button>`; }).join('')}</div>` : '';
  const leader = `<div class="ld-sheet"><div class="ld-portrait" style="--c:${L.color}">${icon(L.portrait, '', 54)}</div>
    <div style="flex:1"><h2 style="margin:0">${esc(L.name)}</h2><div class="dim">${esc(bg?.name ?? '')} · level ${L.level}</div><div style="max-width:380px;margin-top:6px">${xpBar}</div>
    <div class="small dim" style="margin-top:4px">Experience comes from objectives, expeditions, events, research and battles won.</div></div></div>
    <div class="cat">Background</div><div class="ld-chips">${chip(bg, 'gold')}</div>
    <div class="cat">Traits</div><div class="ld-chips">${L.traits.map(t => chip(TRAITS.find(x => x.id === t))).join('')}</div>
    <div class="cat">Perks</div><div class="ld-chips">${L.perks.length ? L.perks.map(p => chip(PERKS.find(x => x.id === p))).join('') : '<span class="dim small">None yet: the first perk comes at level 2.</span>'}</div>${offer}`;
  const paths = (['purity', 'hybrid', 'xeno'] as const).map(id => {
    const def = PATHS[id], lv = pathLevel(P[id]), nextPts = PATH_LEVELS[lv];
    const docs = DOCTRINES.filter(d => d.path === id).map(d => {
      const done = P.doctrines.includes(d.id), err = done ? null : doctrineError(s, d.id);
      return `<div class="doc${done ? ' done' : ''}"><b>${d.tier}. ${esc(d.name)}</b><div class="small">${esc(d.desc)}</div><div class="small dim"><i>${esc(d.look)}</i></div>
        ${done ? '<span class="good small">Enacted</span>' : `<div class="row" style="gap:6px;align-items:center">${btn('doctrine', 'Enact', { id: d.id, cls: 'sm gold', dis: err })}<span class="small">${costHtml(d.cost, hqOf(s)?.stock ?? {})}</span></div>`}</div>`;
    }).join('');
    const chosen = P.chosen === id, locked = !!P.chosen && !chosen;
    return `<div class="path${chosen ? ' chosen' : ''}${locked ? ' locked' : ''}" style="--pc:${def.color}"><div class="path-h"><h3>${esc(def.name)}</h3><span class="lv">Level ${lv}</span></div>
      <div class="small">${esc(def.desc)}</div>
      <div class="meter" style="margin:8px 0"><div style="width:${nextPts ? (P[id] / nextPts) * 100 : 100}%;background:${def.color}"></div><span>${Math.floor(P[id])}${nextPts ? '/' + nextPts : ''} points</span></div>
      <div class="small dim">${esc(def.levelDesc)}</div>${chosen ? '<div class="small good" style="margin-top:4px">Humanity\'s chosen path</div>' : locked ? '<div class="small dim" style="margin-top:4px">Closed: humanity chose another path (level bonuses still apply)</div>' : ''}
      <div class="docs">${docs}</div></div>`;
  }).join('');
  return `<div class="ld-wrap"><div class="ld-left">${leader}</div><div class="ld-right"><p class="dim" style="margin-top:0">Path points come from research, events, expeditions, artifacts and your leader's traits. Levels give passive bonuses on every path. <b>Doctrines</b> are enacted, and the first one commits humanity to that path for good: our soldiers, vehicles and settlements change to match.</p><div class="paths">${paths}</div></div></div>`;
}

function depthOf(t: TechDef, memo: Map<string, number>): number {
  if (memo.has(t.id)) return memo.get(t.id)!;
  const d = t.prereqs.length ? 1 + Math.max(...t.prereqs.map(p => depthOf(TECH_MAP[p], memo))) : 0;
  memo.set(t.id, d); return d;
}
/** Touch-friendly stand-in for Shift: while on, map taps queue waypoints. */
let queueMode = false;
export function setQueueMode(v: boolean) { queueMode = v; }
/** Which category the research screen shows ('all' = every lane). */
let techCat = 'all';
export function setTechCat(c: string) { techCat = c; }
function techTree(s: GameState) {
  const techs = TECHS.filter(t => !t.faction);
  const memo = new Map<string, number>();
  const lanesAll = Object.keys(BRANCH_INFO).filter(b => techs.some(t => t.branch === b));
  const xeno = TECHS.filter(t => t.faction);
  if (techCat !== 'all' && techCat !== 'xeno' && !lanesAll.includes(techCat)) techCat = 'all';
  const rate = researchRate(s) / paceOf(s);   // effective points per turn at this game's pace
  // ---- status strip: current project, rate and queue
  const cur = s.research.current ? TECH_MAP[s.research.current] : null;
  const curHtml = cur
    ? `<div class="rs-cur" style="--bc:${BRANCH_INFO[cur.branch].color}"><span class="k">Researching</span><b>${esc(cur.name)}</b><div class="rs-bar"><i style="width:${(s.research.progress / cur.cost) * 100}%"></i></div><span class="dim small">${Math.floor(s.research.progress)}/${cur.cost} · ${rate > 0 ? Math.ceil((cur.cost - s.research.progress) / rate) + ' turns' : 'stalled'}</span></div>`
    : `<div class="rs-cur idle"><span class="k">Researching</span><b class="bad">Nothing: pick a technology</b></div>`;
  const queue = s.research.queue.filter(q => q !== s.research.current);
  const queueHtml = `<div class="rs-queue"><span class="k">Queue</span>${queue.length ? queue.map((q, i) => `<span class="rs-q" style="--bc:${BRANCH_INFO[TECH_MAP[q].branch].color}" data-act="tech" data-id="${q}"${tip('Shift-click to remove from the queue')}><em>${i + 1}</em>${esc(TECH_MAP[q].name)}</span>`).join('') : '<span class="dim small">empty: shift-click technologies to queue them</span>'}</div>`;
  const status = `<div class="rs-strip">${curHtml}<div class="rs-rate">${icon('research', '', 16)}<b>${rate.toFixed(1)}</b><span class="dim small">per turn</span></div>${queueHtml}</div>`;
  // ---- category tabs
  const count = (b: string) => { const l = techs.filter(t => t.branch === b); return `${l.filter(t => hasTech(s, t.id)).length}/${l.length}`; };
  const tab = (id: string, name: string, col: string, n: string) => `<div class="rtab${techCat === id ? ' on' : ''}" style="--c:${col}" data-act="techcat" data-id="${id}">${esc(name)}<span>${n}</span></div>`;
  const tabs = `<div class="rtabs">${tab('all', 'All', '#9fb3c8', `${techs.filter(t => hasTech(s, t.id)).length}/${techs.length}`)}${lanesAll.map(b => tab(b, BRANCH_INFO[b as keyof typeof BRANCH_INFO].name, BRANCH_INFO[b as keyof typeof BRANCH_INFO].color, count(b))).join('')}${tab('xeno', 'Xeno', BRANCH_INFO.xeno.color, `${xeno.filter(t => hasTech(s, t.id)).length}/${xeno.length}`)}</div>`;
  const xenoHtml = `<div class="fgrid">${xeno.map(t => {
    const known = s.factions[t.faction!].contacted, done = hasTech(s, t.id);
    return `<div class="fcard${known || done ? '' : ' unknown'}" style="--fc:${FACTION_MAP[t.faction!].color}"><b>${known || done ? esc(t.name) : 'Unknown technology'}</b>${done ? ' <span class="good">✓</span>' : ''}<div class="small dim">${known ? esc(FACTION_MAP[t.faction!].name) + ' · ' + esc(t.desc) : 'Held by an undiscovered civilization.'}</div></div>`;
  }).join('')}</div>`;
  if (techCat === 'xeno') return status + tabs + `<div class="dim" style="margin:4px 0 10px">Alien technologies are not researched: they are traded for in accords or captured with an enemy capital.</div>` + xenoHtml;
  // ---- swim lanes: one band per category, columns by prerequisite depth
  const lanes = techCat === 'all' ? lanesAll : [techCat];
  const shown = techs.filter(t => lanes.includes(t.branch));
  for (const t of techs) depthOf(t, memo);
  // compact the columns to the depths actually shown
  const depths = [...new Set(shown.map(t => memo.get(t.id)!))].sort((x, y) => x - y);
  const colOf = new Map(depths.map((d, i) => [d, i]));
  const LW = 142, CW = 228, RH = 80, PAD = 12, HEAD = 22;
  const pos = new Map<string, [number, number]>();
  let y = HEAD, bands = '';
  for (const b of lanes) {
    const list = shown.filter(t => t.branch === b);
    const byCol = new Map<number, TechDef[]>();
    for (const t of list) { const c = colOf.get(memo.get(t.id)!)!; (byCol.get(c) ?? byCol.set(c, []).get(c)!).push(t); }
    let rows = 1;
    for (const [c, l] of byCol) { l.sort((p, q) => p.cost - q.cost); l.forEach((t, i) => pos.set(t.id, [LW + c * CW, y + PAD + i * RH])); rows = Math.max(rows, l.length); }
    const h = rows * RH + PAD * 2 - 8;
    const bi = BRANCH_INFO[b as keyof typeof BRANCH_INFO];
    bands += `<div class="lane" style="top:${y}px;height:${h}px;--c:${bi.color}"><div class="lane-h"><b>${esc(bi.name)}</b><span>${count(b)} researched</span></div></div>`;
    y += h + 6;
  }
  const W = LW + depths.length * CW, H = y;
  let lines = '';
  // links only inside a category: prerequisites from other categories are named on the card instead
  for (const t of shown) for (const p of t.prereqs) {
    const a = pos.get(p), bb = pos.get(t.id); if (!a || !bb || TECH_MAP[p].branch !== t.branch) continue;
    const x1 = a[0] + 214, y1 = a[1] + 36, x2 = bb[0], y2 = bb[1] + 36;
    const lit = hasTech(s, p);
    lines += `<path d="M${x1} ${y1} C ${x1 + 22} ${y1}, ${x2 - 22} ${y2}, ${x2} ${y2}" stroke="${lit ? '#5f8fa8' : '#2a3a4c'}" stroke-width="${lit ? 2 : 1.5}" fill="none"/>`;
  }
  const cards = shown.map(t => {
    const [x, yy] = pos.get(t.id)!;
    const done = hasTech(s, t.id), isCur = s.research.current === t.id, avail = researchable(s, t.id);
    const qi = s.research.queue.indexOf(t.id);
    const turns = rate > 0 ? Math.ceil(t.cost / rate) : '∞';
    // prerequisites from other categories are easy to miss in a filtered view: name them on the card
    const outside = t.prereqs.filter(p => TECH_MAP[p].branch !== t.branch && !hasTech(s, p));
    if (t.artifact && !s.artifacts?.includes(t.artifact)) return `<div class="tcard locked" style="left:${x}px;top:${yy}px;--bc:${BRANCH_INFO[t.branch].color}"><b>Undiscovered artifact</b><div class="meta">${icon('search', '', 12)} Expeditions</div><div class="ds">Send scouts to excavate expedition sites to find it.</div></div>`;
    return `<div class="tcard ${done ? 'done' : isCur ? 'cur' : avail ? 'avail' : 'locked'}" style="left:${x}px;top:${yy}px;--bc:${BRANCH_INFO[t.branch].color}" ${done ? '' : `data-act="tech" data-id="${t.id}"`}${tip(`<h4>${esc(t.name)}</h4>${esc(t.desc)}${t.prereqs.length ? `<div class="dim small">Requires ${t.prereqs.map(p => esc(TECH_MAP[p].name)).join(', ')}</div>` : ''}`)}>
      <b>${esc(t.name)}</b><div class="meta">${icon('research', '', 12)}${t.cost}${done ? '' : ` · ${turns}t`}${t.resCost ? ' ' + costHtml(t.resCost, hqOf(s)?.stock ?? {}) : ''}</div><div class="ds">${outside.length ? `<span class="needs">Needs ${outside.map(p => esc(TECH_MAP[p].name)).join(', ')}</span>` : esc(t.desc)}</div>
      ${qi >= 0 ? `<span class="qn">${qi + 1}</span>` : ''}${isCur ? `<div class="pb" style="width:${(s.research.progress / t.cost) * 100}%"></div>` : ''}</div>`;
  }).join('');
  const heads = depths.map((_, i) => `<div class="colhead" style="left:${LW + i * CW}px">Tier ${i + 1}</div>`).join('');
  return status + tabs + `<div class="techtree" style="width:${W}px;height:${H}px">${bands}<svg width="${W}" height="${H}">${lines}</svg>${heads}${cards}</div>`
    + (techCat === 'all' ? `<div class="cat" style="margin-top:18px">Xeno technologies (${xeno.filter(t => hasTech(s, t.id)).length}/${xeno.length})</div>` + xenoHtml : '');
}

function logistics(s: GameState) {
  const nets = networks(s);
  const netHtml = `<div class="cat">Supply networks</div><p class="dim small">Settlements linked by a supply route with its convoy on the road share one stockpile and one power grid. If raiders destroy a convoy, that link is cut until the convoy is rebuilt.</p>
    <table class="tbl"><tr><th>Network</th><th>Settlements</th><th>Storage</th></tr>${nets.map(n => `<tr><td><b>${esc(n.label)}</b></td><td>${n.members.map(x => esc(x.name)).join(', ')}</td><td>${fmt(n.members.reduce((a, x) => a + x.stats.storage, 0))}</td></tr>`).join('')}</table>`;
  if (!s.routes.length) return netHtml + '<p class="dim">No supply routes yet. Link a new outpost to your capital with <b>New route</b> to share resources.</p>';
  return netHtml + `<div class="cat" style="margin-top:12px">Routes</div><table class="tbl"><tr><th>Route</th><th>Type</th><th>Convoy</th><th>Trade</th><th>Carrying</th><th>Record</th><th></th></tr>${s.routes.map(r => {
    const c = unitById(s, r.convoy);
    const man = (l: typeof r.out) => l.map(m => `<span class="cost">${resIco(m.res, 13)}${m.target}</span>`).join('') || '<span class="dim">—</span>';
    const foreign = settlementById(s, r.to)?.owner !== 'player';
    return `<tr><td><b>${esc(r.name)}</b>${r.active ? '' : ' <span class="warn small">paused</span>'}</td><td>${r.kind}</td>
      <td>${c ? `${c.count}× ${esc(UNIT_MAP[r.transport].name)} <span class="dim">(${r.phase === 'out' ? 'outbound' : 'returning'})</span>` : `<span class="bad">destroyed</span> <span class="dim small">rebuilt when affordable</span> ${btn('refill', 'Rebuild now', { id: r.id, cls: 'sm' })}`}</td>
      <td>${foreign ? `sell ${man(r.out)} buy ${man(r.back)}` : '<span class="dim">shared pool</span>'}</td>
      <td>${c ? Object.entries(c.cargo).filter(([, v]) => v).map(([k, v]) => `<span class="cost">${resIco(k as Res, 13)}${fmt(v as number)}</span>`).join('') || '<span class="dim">empty</span>' : ''}</td>
      <td class="small">${r.stats.trips} trips · ${fmt(r.stats.delivered)} delivered${r.stats.stolen ? ` · <span class="bad">${fmt(r.stats.stolen)} stolen</span>` : ''}${r.stats.lost ? ` · <span class="bad">${r.stats.lost} lost</span>` : ''}</td>
      <td style="white-space:nowrap">${btn('findconvoy', 'Find', { id: r.id, cls: 'sm', dis: c ? null : 'No convoy' })}${foreign ? btn('editroute', 'Edit', { id: r.id, cls: 'sm' }) : ''}${btn('toggleroute', r.active ? 'Pause' : 'Resume', { id: r.id, cls: 'sm' })}${btn('delroute', icon('close', '', 12), { id: r.id, cls: 'sm red' })}</td></tr>`;
  }).join('')}</table>`;
}

function diplomacy(s: GameState) {
  const accords = FACTIONS.filter(f => f.starfaring && s.factions[f.id].status === 'accord').length;
  return `<p class="dim"><b>Relations:</b> envoys and trade build trust; at 60 sign an <b>Accord</b>, at 80 form an <b>Alliance</b> (they join our wars, share scouting and research, send aid, and lend auxiliary troops). Wars can end in peace (reparations) or submission. Betraying a treaty angers everyone. A civilization's technology can only be <b>traded for</b> (envoys and trade raise relations; an Accord at 60 hands it over), <b>taken by conquest</b> (capture their capital) or <b>surrendered by a vassal</b> (beat them in war, then demand submission). Study and trade raise Knowledge, which shows how well we understand them. Star-faring accords: <b class="gold">${accords}/5</b> for the Concord victory.</p>
  <div class="fgrid">${FACTIONS.map(f => {
    const fs = s.factions[f.id];
    if (!fs.contacted) return `<div class="fcard unknown" style="--fc:#556"><div class="top">${emblem(f.id, '#556', 56)}<div><h3 style="color:#778">Unknown civilization</h3><div class="small dim">Somewhere in the ${f.starfaring ? 'stars' : 'dark'}. Explore to make contact.</div></div></div></div>`;
    const cap = s.settlements.find(x => x.owner === f.id && !x.orbital);
    const stc = fs.status === 'war' ? '#ff6b5e' : fs.status === 'alliance' ? '#5fd3e6' : fs.status === 'accord' ? '#8fd16a' : fs.status === 'occupied' || fs.status === 'vassal' ? '#ffc04d' : '#8fa3b6';
    const envErr = fs.envoyCooldown > 0 ? `Envoy returns in ${fs.envoyCooldown} turns` : s.credits < envoyCost(f.id) ? `Need ${envoyCost(f.id)} credits` : fs.status === 'occupied' ? 'Occupied' : null;
    return `<div class="fcard" style="--fc:${f.color}"><div class="top">${emblem(f.id, f.color, 56)}<div style="flex:1"><h3>${esc(f.name)}</h3><div class="small dim">${esc(f.species)} · ${f.starfaring ? 'Star-faring' : 'Pre-FTL'} · ${f.temperament}</div></div><span class="badge2" style="color:${stc}">${fs.status}</span></div>
      <div class="mrow" style="margin-top:8px"><span>Relations</span><div class="meter"><div style="width:${(fs.relation + 100) / 2}%;background:${fs.relation >= 0 ? '#8fd16a' : '#ff6b5e'}"></div><span>${fmt(fs.relation)}</span></div></div>
      <div class="mrow"><span>Knowledge</span><div class="meter"><div style="width:${fs.knowledge}%;background:#ff5fd2"></div><span>${fmt(fs.knowledge)}%</span></div></div>
      ${(() => { const wars = (s.factionWars ?? []).filter(p => p.split('|').includes(f.id)).map(p => p.split('|').find(x => x !== f.id)!).filter(o => s.factions[o].contacted); return wars.length ? `<div class="small bad" style="margin-top:4px">At war with: ${wars.map(o => esc(FACTION_MAP[o].name)).join(', ')}</div>` : ''; })()}
      ${fs.status === 'alliance' ? '<div class="small good" style="margin-top:4px">Allied: joins our wars, shares scouting and +5% research, sends aid every 12 turns, lends auxiliaries</div>' : ''}
      <div class="small" style="margin:6px 0">Technology: <b>${esc(f.tech.name)}</b> ${hasTech(s, f.tech.id) ? '<span class="good">✓ acquired</span>' : `<span class="dim">— ${esc(f.tech.desc)}</span>`}</div>
      <div class="small">Wants ${f.wants.map(r => resIco(r, 14)).join('')} &nbsp; Sells ${f.offers.map(r => resIco(r, 14)).join('')}</div>
      <div class="actions" style="padding:8px 0 0">${btn('envoy', `Envoy ${envoyCost(f.id)}₡`, { id: f.id, cls: 'sm', dis: envErr })}${btn('accord', f.starfaring ? 'Accord' : 'Uplift pact', { id: f.id, cls: 'sm gold', dis: ['accord', 'alliance', 'occupied', 'vassal'].includes(fs.status) ? 'Already ours' : fs.relation < 60 ? 'Needs 60 relations' : null })}${cap ? btn('newroute', 'Trade route', { arg: String(cap.id), cls: 'sm', dis: fs.status === 'war' || fs.relation < -20 ? 'They refuse to trade' : null }) : ''}${cap ? btn('selst', 'Capital', { id: cap.id, cls: 'sm' }) : ''}${fs.status === 'war' ? btn('submit', 'Demand submission', { id: f.id, cls: 'sm gold', dis: submissionError(s, f.id) }) + btn('peace', `Make peace ${peaceCost(s, f.id)}₡`, { id: f.id, cls: 'sm', dis: peaceError(s, f.id) }) : ''}${fs.status === 'accord' ? btn('alliance', 'Form alliance 100₡', { id: f.id, cls: 'sm gold', dis: allianceError(s, f.id) }) : ''}${fs.status === 'alliance' ? btn('leavealliance', 'Leave alliance', { id: f.id, cls: 'sm' }) : ''}</div>
      <div class="actions" style="padding:4px 0 0">${(['trade', 'research', 'nap'] as const).map(k => btn('treaty', hasTreaty(s, f.id, k) ? `${TREATY_INFO[k].name} ✓ ${(fs.treaties![k] ?? 0) - s.turn}t` : `${TREATY_INFO[k].name}${TREATY_INFO[k].cost ? ` ${TREATY_INFO[k].cost}₡` : ''}`, { id: f.id, arg: k, cls: 'sm' + (hasTreaty(s, f.id, k) ? ' on' : ''), dis: treatyError(s, f.id, k) })).join('')}${btn('war', 'Declare war', { id: f.id, cls: 'sm red', dis: fs.status === 'war' || fs.status === 'occupied' || fs.status === 'vassal' ? 'Not now' : null })}</div></div>`;
  }).join('')}</div>`;
}

function objectives(s: GameState) {
  return `${s.victory ? `<h2 class="good">Victory: ${esc(({ liberation: 'Liberation', concord: 'The Grand Concord', restoration: 'Terra Reborn' } as Record<string, string>)[s.victory])}</h2>` : ''}${s.defeat ? '<h2 class="bad">Defeat</h2>' : ''}
    <table class="tbl"><tr><th></th><th>Objective</th><th>Goal</th><th>How</th></tr>${OBJECTIVES.map((o, i) => `<tr><td>${i < s.objective ? '<span class="good">✓</span>' : i === s.objective ? '<span class="gold">▶</span>' : ''}</td><td><b class="${i === s.objective ? 'gold' : i < s.objective ? 'dim' : ''}">${esc(o.title)}</b></td><td>${esc(o.text)}</td><td class="dim small">${esc(o.hint)}</td></tr>`).join('')}</table>`;
}

const HELP = `<p>The Vharr burned Terra. From Cheyenne Deep, scout the wasteland, reverse-engineer alien wrecks, climb to orbit, settle the Sol system, fold space and face the fifteen civilizations beyond.</p>
<h3 class="gold">Turns</h3><p>Give orders, then press the <b>End Turn</b> button (Enter). If something needs your attention the button shows it: <b>Choose research</b> or <b>Unit needs orders</b>. Click it to jump there, or press Shift+Enter to end the turn anyway. Fortify (H) units you don't want to be asked about. After your turn, every faction, raider band and creature moves, then the world updates.</p>
<h3 class="gold">Maps</h3><p>Switch between <b>Galaxy, System, Orbit and Surface</b> with the buttons above the minimap. Left-drag pans, right-drag rotates, mouse wheel zooms, and WASD or the arrow keys also pan. Lenses show resources and supply routes.</p>
<h3 class="gold">Orders</h3><p>Select a unit and click (or right-click) a hex to move. Far targets become standing orders carried out over several turns; the gold path shows the route and a number marks where each turn ends. <b>Shift+click</b> adds a waypoint to the unit's queue so it walks a whole patrol or journey on its own. Scouts can <b>Auto-explore</b> (E): they pick their own way into unexplored ground and avoid known hostiles.</p>
<h3 class="gold">Settlements</h3><p>Click a city banner to open its management screen. Most buildings are part of the city itself: no hex to pick, they share the settlement tile, and how many fit grows with population. Only <b>defenses</b> (gun and missile batteries, perimeters, sensor towers) and <b>wonders</b> are placed on a hex of their own inside the footprint. Each settlement has its own stockpile, power and workforce.</p>
<h3 class="gold">Engineers and improvements</h3><p>Mines, salvage yards, derricks, wells, orchards, solar fields and roads are <b>tile improvements</b>. Train an Engineer Crew in any settlement, move it onto a deposit inside a footprint and choose what to build. The crew must stay on site until it is finished. New improvements are unlocked by research.</p>
<h3 class="gold">Logistics</h3><p>Link settlements with a supply route and, while its convoy is on the road, they share <b>one stockpile and one power grid</b>: no cargo lists to manage. The origin pays for the trucks, barges or ships, which drive the route on their own; you can see but not command them. Raiders and beasts ambush convoys and steal what they carry. If a convoy is destroyed the link is cut and the network splits until the origin rebuilds it, so clear camps, guard roads and research convoy armor. Trade routes to alien factions keep buy and sell lists.</p>
<h3 class="gold">Upkeep</h3><p>Everything costs something to keep: soldiers eat food and drink water, vehicles and military buildings need spare parts (scrap), aircraft and ships burn fuel, and robots draw power from the capital's grid. Army upkeep is paid by the capital's network; shortages wear units down.</p>
<h3 class="gold">Fallout</h3><p>Green clouds of radioactive fallout drift across the wasteland. Units without protection take damage each turn inside them; settlements shelter their garrison. Hazmat Squads, APCs, helicopters and robots are immune; research NBC Protective Suits and Sealed Crew Cabins to protect the rest.</p>
<h3 class="gold">Sound</h3><p>Each map and world type has its own soundscape and music. The score switches to a combat arrangement when our forces are fighting, armed hostiles reach our troops or settlements, or a faction we are at war with has forces nearby. Volume sliders are on the Sound button in the left bar; M mutes.</p>
<h3 class="gold">Victory</h3><p>Capture the Vharr Throne, sign Accords with five star-faring powers, or build five Atmospheric Terraformers on Terra.</p>`;

export function soundPanel() {
  const S = audio.settings;
  const row = (k: string, label: string, hint: string) => `<div class="snd-row"><label>${label}<small>${hint}</small></label>
    <input type="range" min="0" max="100" value="${Math.round((S as any)[k] * 100)}" data-snd="${k}"><span class="v">${Math.round((S as any)[k] * 100)}</span></div>`;
  return `<p class="dim">Music switches from the calm soundtrack to a combat track when fighting breaks out near you, hostile forces close in,
    or an enemy you are at war with is in the area. Ambience and effects are synthesized live for each map and world type.</p>
    ${row('master', 'Master volume', '')}${row('music', 'Music', 'Calm and combat soundtrack')}${row('ambience', 'Ambience', 'Wind, sea, wildlife, station hum')}${row('sfx', 'Effects', 'Weapons, engines, footsteps, interface')}
    <div class="row" style="margin-top:12px;gap:12px;align-items:center">${btn('mute', S.muted ? `${icon('sound', '', 16)} Unmute` : `${icon('mute', '', 16)} Mute all`, { cls: 'gold' })}<span class="dim small">Hotkey: M</span></div>
    <p class="small dim" style="margin-top:10px">Now playing: <b>${esc(audio.nowPlaying)}</b></p>`;
}

// ------------------------------------------------------------ popups
export interface PopupData { title: string; text: string; kind: 'contact' | 'objective' | 'raid' | 'tech' | 'victory' | 'defeat' | 'intro' | 'event' | 'perk' | 'expedition' | 'path' | 'proposal'; faction?: string;
  /** decision cards: each button runs an action instead of Continue */
  choices?: { label: string; sub?: string; act: string; id: string; dis?: string | null }[]; art?: string; color?: string }
export function popupHtml(p: PopupData) {
  const f = p.faction ? FACTION_MAP[p.faction] : null;
  return `<div class="frame"><div class="head">${icon(p.kind === 'raid' || p.kind === 'defeat' ? 'warning' : p.kind === 'contact' ? 'diplomacy' : p.kind === 'tech' ? 'tech' : 'star', '', 16)} ${esc(p.title)}</div>
    <div style="position:relative"><canvas class="pop-art" width="536" height="190" data-kind="${p.art ?? p.kind}" data-color="${f?.color ?? p.color ?? ''}"></canvas>${f ? `<div style="position:absolute;right:28px;top:20px">${emblem(f.id, f.color, 120)}</div>` : ''}</div>
    <div class="pop-text">${p.text}</div>${p.choices ? `<div class="pop-choices">${p.choices.map(c => `<button class="pop-choice" data-act="${c.act}" data-id="${esc(c.id)}"${c.dis ? ` disabled title="${esc(c.dis)}"` : ''}><b>${esc(c.label)}</b>${c.sub ? `<span>${c.sub}</span>` : ''}</button>`).join('')}</div>` : `<div class="pop-btns">${f ? btn('popdiplo', 'Open diplomacy', { cls: '' }) : ''}${btn('popok', p.kind === 'raid' ? 'To arms' : 'Continue', { cls: 'gold' })}</div>`}</div>`;
}
export function paintPopupArt(cv: HTMLCanvasElement) {
  const g = cv.getContext('2d'); if (!g) return;
  const W = cv.width, H = cv.height, kind = cv.dataset.kind, col = cv.dataset.color || '#5fd3e6';
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, kind === 'raid' ? '#2a0a08' : '#050a14'); grad.addColorStop(1, kind === 'raid' ? '#120404' : '#0a1420');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  let seed = (kind ?? '').length * 77 + 13;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 220; i++) { const a = rnd(); g.fillStyle = `rgba(255,255,255,${a * a})`; g.fillRect(rnd() * W, rnd() * H, a > 0.9 ? 2 : 1, a > 0.9 ? 2 : 1); }
  const neb = g.createRadialGradient(W * 0.3, H * 0.4, 5, W * 0.3, H * 0.4, 220);
  neb.addColorStop(0, col + '55'); neb.addColorStop(1, 'transparent'); g.fillStyle = neb; g.fillRect(0, 0, W, H);
  const px = kind === 'contact' ? W * 0.32 : W * 0.5, py = H * 1.25, pr = H * 0.95;
  const pg = g.createRadialGradient(px - pr * 0.3, py - pr * 0.5, pr * 0.1, px, py, pr);
  pg.addColorStop(0, kind === 'raid' ? '#8a4a30' : kind === 'objective' || kind === 'intro' ? '#7a6050' : '#3a6a7a'); pg.addColorStop(1, '#05080c');
  g.fillStyle = pg; g.beginPath(); g.arc(px, py, pr, 0, 7); g.fill();
  g.strokeStyle = (kind === 'raid' ? '#ff6b5e' : col) + '88'; g.lineWidth = 2; g.beginPath(); g.arc(px, py, pr + 3, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
  if (kind === 'raid') for (let i = 0; i < 5; i++) { const x = W * 0.55 + i * 34, y = 40 + (i % 2) * 26; g.fillStyle = '#ff4030'; g.beginPath(); g.moveTo(x, y); g.lineTo(x - 22, y - 7); g.lineTo(x - 22, y + 7); g.fill(); g.strokeStyle = 'rgba(255,90,60,.5)'; g.beginPath(); g.moveTo(x - 22, y); g.lineTo(x - 70, y); g.stroke(); }
  if (kind === 'tech') { g.strokeStyle = '#7fc8ff'; g.lineWidth = 1.5; for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(W * 0.72, H * 0.45, 70, 24, i * 1.05, 0, 7); g.stroke(); } g.fillStyle = '#cfefff'; g.beginPath(); g.arc(W * 0.72, H * 0.45, 8, 0, 7); g.fill(); }
}
