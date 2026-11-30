import { RES_INFO, RESOURCES, type Res, type Stock } from '../data/types';
import { BUILDINGS, BUILDING_MAP } from '../data/buildings';
import { UNITS, UNIT_MAP } from '../data/units';
import { BRANCH_INFO, TECHS, TECH_MAP, type Branch } from '../data/techs';
import { FACTIONS, FACTION_MAP } from '../data/factions';
import { BODY_KIND_INFO, bodyDistance, getSurface, lanePath, tileAt } from '../world/gen';
import { TERRAIN, FEATURE_INFO } from '../world/terrain';
import {
  canAfford, getMods, hasTech, settlementById, turnDate, uni, unitById, type GameState, type Settlement, type Unit,
} from '../sim/state';
import { canFoundStation, canPlace, canTrain, footprint, maxModules, STATION_COST } from '../sim/economy';
import { canFoundAt, colonyTechFor, ftlLegTurns, unitLabel } from '../sim/units';
import { isExplored, tileVisible, unitVisible } from '../sim/fog';
import { envoyCost } from '../sim/diplomacy';
import { OBJECTIVES, OWNER_NAME, hqOf, researchRate, researchable, totalPop } from '../sim/turn';
import { docksUsed } from '../sim/logistics';

export type Tab = 'select' | 'overview' | 'research' | 'logistics' | 'factions' | 'log';
export type Sel =
  | { kind: 'unit'; id: number } | { kind: 'settlement'; id: number } | { kind: 'hex'; body: string; c: number; r: number }
  | { kind: 'body'; id: string } | { kind: 'system'; id: string } | null;

export const esc = (t: string) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const fmt = (n: number | null | undefined, d = 0) => {
  if (n === null || n === undefined || !isFinite(n)) return '∞';
  if (Math.abs(n) >= 10000) return (n / 1000).toFixed(1) + 'k';
  return n.toFixed(Math.abs(n) < 10 && n % 1 !== 0 ? 1 : d);
};
export const chip = (r: Res, v?: number, have?: number) =>
  `<span class="chip${have !== undefined && v !== undefined && have + 1e-9 < v ? ' short' : ''}" title="${RES_INFO[r].name}" style="--c:${RES_INFO[r].color}">${RES_INFO[r].icon}${v !== undefined ? ' ' + fmt(v) : ''}</span>`;
export const costChips = (c: Stock, have?: Stock) => Object.entries(c).map(([r, v]) => chip(r as Res, v as number, have ? (have[r as Res] ?? 0) : undefined)).join('');
export const bar = (f: number, color = '#4fe3ff', label = '') =>
  `<div class="bar"><div style="width:${Math.max(0, Math.min(100, f * 100)).toFixed(1)}%;background:${color}"></div>${label ? `<span>${label}</span>` : ''}</div>`;
export const btn = (act: string, label: string, o: { id?: string | number; arg?: string; dis?: string | null; cls?: string; title?: string } = {}) =>
  `<button class="${o.cls ?? ''}" data-act="${act}"${o.id !== undefined ? ` data-id="${esc(String(o.id))}"` : ''}${o.arg !== undefined ? ` data-arg="${esc(o.arg)}"` : ''}${o.dis ? ` disabled title="${esc(o.dis)}"` : o.title ? ` title="${esc(o.title)}"` : ''}>${label}</button>`;
const signed = (n: number) => (n >= 0 ? '+' : '') + fmt(n);

// ------------------------------------------------------------ top bar
export function topBar(s: GameState, busy: boolean) {
  const r = s.research.current ? TECH_MAP[s.research.current] : null;
  return `<div class="brand">HUMANITY EVOLUTION</div>
    <div class="tb"><b>Turn ${s.turn}</b><small>${turnDate(s.turn)}</small></div>
    <div class="tb" title="Population (thousands)">👥 <b>${fmt(totalPop(s), 1)}k</b></div>
    <div class="tb" title="Credits">₡ <b>${fmt(s.credits)}</b></div>
    <div class="tb research" title="Research">🔬 ${r ? `${esc(r.name)} ${bar(s.research.progress / r.cost, '#ffd166')} <small>${fmt(researchRate(s), 1)}/turn</small>` : '<i class="warn">Choose research</i>'}</div>
    <div class="spacer"></div>
    ${btn('help', '?', { title: 'How to play' })}${btn('save', 'Save')}${btn('load', 'Load')}${btn('newgame', 'New')}
    ${btn('endturn', busy ? 'Resolving…' : 'End Turn ⏎', { cls: 'endturn', dis: busy ? 'Other factions are moving' : s.victory || s.defeat ? 'Game over' : null })}`;
}

// ------------------------------------------------------------ dispatcher
export function panel(s: GameState, tab: Tab, sel: Sel, placing: { st: number; b: string } | null): string {
  switch (tab) {
    case 'select': return selection(s, sel, placing);
    case 'overview': return overview(s);
    case 'research': return research(s);
    case 'logistics': return logistics(s);
    case 'factions': return factions(s);
    case 'log': return `<h2>Event log</h2><div class="log">${[...s.log].reverse().slice(0, 200).map((l, i) => `<div class="l-${l.kind}${l.at ? ' click' : ''}"${l.at ? ` data-act="goto" data-arg="${esc(JSON.stringify(l.at))}"` : ''}><small>T${l.turn}</small> ${esc(l.text)}</div>`).join('')}</div>`;
  }
}

// ------------------------------------------------------------ overview
function overview(s: GameState) {
  const o = OBJECTIVES[s.objective];
  const mine = s.settlements.filter(x => x.owner === 'player');
  const alerts: string[] = [];
  for (const st of mine) {
    if (st.stats.starving) alerts.push(`<li class="bad click" data-act="selst" data-id="${st.id}">${esc(st.name)}: starving or thirsty!</li>`);
    if (!st.orbital && st.pop > 0) {
      const nf = st.stats.net.food ?? 0, nw = st.stats.net.water ?? 0;
      if (nf < 0 && (st.stock.food ?? 0) / -nf < 6) alerts.push(`<li class="warn click" data-act="selst" data-id="${st.id}">${esc(st.name)}: food runs out in ${fmt((st.stock.food ?? 0) / -nf)} turns</li>`);
      if (nw < 0 && (st.stock.water ?? 0) / -nw < 6) alerts.push(`<li class="warn click" data-act="selst" data-id="${st.id}">${esc(st.name)}: water runs out in ${fmt((st.stock.water ?? 0) / -nw)} turns</li>`);
    }
    if (st.stats.energyRatio < 0.99) alerts.push(`<li class="warn click" data-act="selst" data-id="${st.id}">${esc(st.name)}: power shortage (${Math.round(st.stats.energyRatio * 100)}%)</li>`);
    if (st.stats.workRatio < 0.99) alerts.push(`<li class="warn click" data-act="selst" data-id="${st.id}">${esc(st.name)}: not enough workers (${Math.round(st.stats.workRatio * 100)}%)</li>`);
    if (st.integrity < 60) alerts.push(`<li class="bad click" data-act="selst" data-id="${st.id}">${esc(st.name)} is under attack (integrity ${Math.round(st.integrity)}%)</li>`);
  }
  for (const r of s.routes) if (!unitById(s, r.convoy)) alerts.push(`<li class="bad">Route ${esc(r.name)} lost its convoy — reassign transports in Logistics</li>`);
  if (!s.research.current && TECHS.some(t => researchable(s, t.id))) alerts.push('<li class="warn">No research selected</li>');
  const idle = s.units.filter(u => u.owner === 'player' && u.route == null && u.escortOf == null && u.mp > 0 && !u.dest && UNIT_MAP[u.type].role !== 'transport');
  return `${s.victory ? `<div class="victory">VICTORY — ${({ liberation: 'Liberation', concord: 'The Grand Concord', restoration: 'Terra Reborn' } as Record<string, string>)[s.victory]}</div>` : ''}
    ${s.defeat ? '<div class="victory bad">DEFEAT</div>' : ''}
    <h2>Objective ${Math.min(OBJECTIVES.length, s.objective + 1)} / ${OBJECTIVES.length}</h2>
    ${o ? `<div class="card objective"><h3>${esc(o.title)}</h3><p>${esc(o.text)}</p><p class="muted">💡 ${esc(o.hint)}</p>${o.reward ? `<p>Reward: ${costChips(o.reward)}</p>` : ''}</div>` : ''}
    <h3>Alerts</h3><ul class="alerts">${alerts.join('') || '<li class="good">All quiet.</li>'}</ul>
    <h3>Units awaiting orders (${idle.length})</h3>
    <div class="chips">${idle.slice(0, 24).map(u => `<button class="tiny" data-act="selunit" data-id="${u.id}">${esc(UNIT_MAP[u.type].name)}</button>`).join('') || '<span class="muted">None</span>'}</div>
    <h3>Settlements</h3>
    <table class="tbl"><tr><th>Name</th><th>World</th><th>Pop</th><th>🌾</th><th>💧</th></tr>
    ${mine.map(st => `<tr class="click" data-act="selst" data-id="${st.id}"><td>${st.id === s.hq ? '★ ' : ''}${esc(st.name)}</td><td>${esc(uni(s).bodies[st.body].name)}${st.orbital ? ' (orbit)' : ''}</td>
      <td>${fmt(st.pop, 1)}/${fmt(st.stats.housing)}</td><td class="${(st.stats.net.food ?? 0) < 0 ? 'bad' : ''}">${fmt(st.stock.food ?? 0)} (${signed(st.stats.net.food ?? 0)})</td>
      <td class="${(st.stats.net.water ?? 0) < 0 ? 'bad' : ''}">${fmt(st.stock.water ?? 0)} (${signed(st.stats.net.water ?? 0)})</td></tr>`).join('')}</table>
    <h3>Completed</h3><ul class="done">${OBJECTIVES.slice(0, s.objective).map(x => `<li>✔ ${esc(x.title)}</li>`).join('') || '<li class="muted">—</li>'}</ul>`;
}

// ------------------------------------------------------------ selection
function selection(s: GameState, sel: Sel, placing: { st: number; b: string } | null): string {
  if (placing) {
    const st = settlementById(s, placing.st);
    return `<div class="card placing"><h3>Placing: ${esc(BUILDING_MAP[placing.b].name)}</h3><p>Click a green hex inside ${esc(st?.name ?? '')}'s footprint.</p>${btn('cancelplace', 'Cancel')}</div>`;
  }
  if (!sel) return '<p class="muted">Select a unit, settlement or world. Left-drag pans, right-drag rotates, scroll zooms.</p>';
  switch (sel.kind) {
    case 'unit': { const u = unitById(s, sel.id); return u ? unitPanel(s, u) : '<p class="muted">Unit lost.</p>'; }
    case 'settlement': { const st = settlementById(s, sel.id); return st ? settlementPanel(s, st) : '<p class="muted">Settlement lost.</p>'; }
    case 'hex': return hexPanel(s, sel.body, sel.c, sel.r);
    case 'body': return bodyPanel(s, sel.id);
    case 'system': return systemPanel(s, sel.id);
  }
}

function unitPanel(s: GameState, u: Unit) {
  const d = UNIT_MAP[u.type];
  const own = u.owner === 'player';
  const out = [`<h2>${esc(unitLabel(s, u))}</h2><p class="muted">${esc(d.desc)}</p>`];
  out.push(`<div class="row">${bar(u.hp / 10, u.hp > 6 ? '#8fd16a' : u.hp > 3 ? '#ffc04d' : '#ff6464', `HP ${u.hp}/10`)}</div>`);
  out.push(`<div class="grid4"><div><small>Owner</small><b>${esc(OWNER_NAME(s, u.owner))}</b></div><div><small>Type</small><b>${d.cat} · ${d.role}</b></div>
    <div><small>Kinetic / Energy</small><b>${d.atk} / ${d.nrg}${own && d.nrg && !getMods(s).energyWeapons ? ' (offline)' : ''}</b></div><div><small>Defense · Shield</small><b>${d.def} · ${Math.round(d.shield * 100)}%</b></div>
    <div><small>Moves</small><b>${own ? `${fmt(u.mp, 1)}/${d.mp}` : d.mp}</b></div><div><small>Sight</small><b>${d.sight}</b></div>${d.cargo ? `<div><small>Cargo</small><b>${d.cargo * u.count}</b></div>` : ''}</div>`);
  const cargo = Object.entries(u.cargo).filter(([, v]) => v);
  if (cargo.length) out.push(`<p>Cargo: ${cargo.map(([k, v]) => chip(k as Res, v)).join('')}</p>`);
  if (!own) return out.join('');
  if (u.route != null) { const r = s.routes.find(x => x.id === u.route); out.push(`<p class="good">Running route: ${esc(r?.name ?? '')} (${r?.phase === 'out' ? 'outbound' : 'returning'})</p>`); return out.join(''); }
  if (u.escortOf != null) { out.push(`<p class="good">Escorting convoy ${esc(unitLabel(s, unitById(s, u.escortOf)!))}</p>${btn('unescort', 'Release from escort duty', { id: u.id })}`); return out.join(''); }
  const U = uni(s);
  const l = u.loc;
  if (l.k === 'surf') {
    out.push('<p class="hint">Click a <b class="cyan">highlighted hex</b> to move, a <b class="red">red hex</b> to attack. Destinations beyond reach become multi-turn orders.</p>');
    if (d.role === 'colony') {
      const err = canFoundAt(s, l.body, l.c, l.r);
      out.push(btn('found', 'Found outpost here', { id: u.id, dis: err, cls: 'primary' }) + (err ? ` <small class="warn">${esc(err)}</small>` : ''));
    }
    if (u.dest) out.push(`<p>Moving to (${u.dest.c}, ${u.dest.r}). ${btn('cancelmove', 'Cancel order', { id: u.id, cls: 'tiny' })}</p>`);
    out.push(btn('skip', 'Hold position', { id: u.id, cls: 'tiny' }) + btn('disband', 'Disband', { id: u.id, cls: 'tiny danger' }));
  } else if (l.k === 'orbit') {
    const b = U.bodies[l.body];
    const sys = U.systems[b.system];
    out.push(`<p>In orbit of <b>${esc(b.name)}</b> (${esc(sys.name)}).${d.survey ? (s.surveyed.includes(b.id) ? ' This world is mapped.' : b.w ? ' Surveying: stay one turn to map it.' : '') : ''}</p>`);
    const known = sys.bodies.filter(x => x !== l.body && (s.exploredSystems.includes(sys.id) || x.endsWith(':jump')));
    out.push(`<h3>Fly to</h3><div class="chips">${known.map(x => {
      const turns = Math.max(1, Math.ceil(bodyDistance(U, l.body, x) / (d.mp * getMods(s).spaceSpeedMult)));
      return btn('flyto', `${esc(U.bodies[x].name)} <small>${turns}t</small>`, { id: u.id, arg: x, cls: 'tiny', dis: u.mp <= 0 ? 'Already moved this turn' : null });
    }).join('')}</div>`);
    if (d.cat === 'ftl') {
      const targets = s.knownSystems.filter(x => x !== b.system && lanePath(U, b.system, x)?.every(p => s.knownSystems.includes(p)));
      out.push(`<h3>Fold jump to</h3><div class="chips">${targets.map(x => {
        const path = lanePath(U, b.system, x)!; let t = 0; for (let i = 0; i < path.length - 1; i++) t += ftlLegTurns(s, u, path[i], path[i + 1]);
        return btn('jumpto', `${esc(U.systems[x].name)}${s.exploredSystems.includes(x) ? '' : ' (?)'} <small>${t}t</small>`, { id: u.id, arg: x, cls: 'tiny', dis: u.mp <= 0 ? 'Already moved this turn' : null });
      }).join('') || '<span class="muted">No charted destinations.</span>'}</div>`);
    }
    if (d.role === 'colony' && b.w) {
      const tech = colonyTechFor(s, b.id);
      const err = tech && !hasTech(s, tech) ? `Requires ${TECH_MAP[tech].name}` : null;
      out.push(btn('landmode', 'Choose landing site…', { id: u.id, cls: 'primary', dis: err }) + (err ? ` <small class="warn">${esc(err)}</small>` : ''));
    }
    const foes = s.units.filter(o => o.loc.k === 'orbit' && o.loc.body === l.body && o.owner !== 'player' && unitVisible(s, o));
    if (foes.length && d.atk + d.nrg > 0) out.push(`<h3>Engage</h3><div class="chips">${foes.map(f => btn('spaceattack', `⚔ ${esc(unitLabel(s, f))}`, { id: u.id, arg: String(f.id), cls: 'tiny danger', dis: u.acted ? 'Already attacked' : null })).join('')}</div>`);
    out.push(btn('vieworbit', 'View orbit', { arg: l.body, cls: 'tiny' }) + btn('disband', 'Disband', { id: u.id, cls: 'tiny danger' }));
  } else if (l.k === 'transit') {
    out.push(`<p>In transit to <b>${esc(U.bodies[l.to].name)}</b>: arrives in ${l.total - l.t} turn(s).</p>`);
  } else {
    out.push(`<p>Fold transit to <b>${esc(U.systems[l.dest].name)}</b>: leg ${l.leg + 1}/${l.path.length - 1}, ${l.legTotal - l.t} turn(s) to next star.</p>`);
  }
  return out.join('');
}

function settlementPanel(s: GameState, st: Settlement) {
  const own = st.owner === 'player';
  const U = uni(s);
  const out = [`<h2>${st.id === s.hq ? '★ ' : ''}${esc(st.name)}</h2><p class="muted">${st.orbital ? 'Orbital station above' : 'Settlement on'} ${esc(U.bodies[st.body].name)} · ${esc(OWNER_NAME(s, st.owner))}</p>`];
  if (!own) {
    const f = FACTION_MAP[st.owner];
    if (f) out.push(`<div class="card"><b style="color:${f.color}">${esc(f.name)}</b><p>${esc(f.species)}. ${esc(f.desc)}</p>${btn('tab', 'Diplomacy', { id: 'factions' })}</div>`);
    out.push(`<p>Integrity ${bar(st.integrity / 100, '#ff6464', `${Math.round(st.integrity)}%`)}</p><p class="hint">Attack it with adjacent combat units to besiege it. Capturing a capital conquers the faction.</p>`);
    return out.join('');
  }
  const S = st.stats;
  out.push(`<div class="grid4">
    <div><small>Population</small><b>${fmt(st.pop, 1)}k / ${fmt(S.housing)}</b></div>
    <div><small>Workers</small><b class="${S.workRatio < 1 ? 'bad' : ''}">${fmt(S.workers, 1)} (${Math.round(S.workRatio * 100)}%)</b></div>
    <div><small>Energy</small><b class="${S.energyRatio < 1 ? 'bad' : ''}">${fmt(S.energyProd, 1)} / ${fmt(S.energyCons, 1)}</b></div>
    <div><small>Research</small><b>${fmt(S.research, 1)}</b></div>
    <div><small>Storage</small><b>${fmt(S.storage)}</b></div>
    <div><small>Docks</small><b>${docksUsed(s, st)} / ${S.docks}</b></div>
    <div><small>Defense</small><b>${fmt(S.defense)}</b></div>
    <div><small>Integrity</small><b class="${st.integrity < 60 ? 'bad' : ''}">${Math.round(st.integrity)}%</b></div></div>`);
  const rows = RESOURCES.filter(r => r !== 'colonists' && ((st.stock[r] ?? 0) > 0.05 || Math.abs(S.net[r] ?? 0) > 0.01));
  out.push(`<h3>Stockpile</h3><table class="tbl">${rows.map(r => `<tr><td>${chip(r)} ${RES_INFO[r].name}</td><td>${fmt(st.stock[r] ?? 0)}</td><td class="${(S.net[r] ?? 0) < -0.01 ? 'bad' : (S.net[r] ?? 0) > 0.01 ? 'good' : 'muted'}">${signed(S.net[r] ?? 0)}/turn</td></tr>`).join('') || '<tr><td class="muted">Empty</td></tr>'}</table>`);
  out.push('<div class="actions">');
  if (st.id !== s.hq && st.buildings.some(b => b.type === 'bunker' || b.type === 'station_core')) out.push(btn('makehq', '★ Make HQ', { id: st.id, cls: 'tiny' }));
  out.push(btn('newroute', 'New route from here', { id: st.id, cls: 'tiny' }));
  if (!st.orbital && hasTech(s, 'p_orbital')) { const err = canFoundStation(s, st); out.push(btn('foundstation', `Found orbital station`, { id: st.id, cls: 'tiny primary', dis: err, title: 'Cost: ' + Object.entries(STATION_COST).map(([k, v]) => `${v} ${k}`).join(', ') })); }
  out.push(btn(st.orbital ? 'vieworbit' : 'viewsurf', st.orbital ? 'View station' : 'View on map', { id: st.id, arg: st.body, cls: 'tiny' }));
  out.push('</div>');
  // buildings
  const groups = new Map<string, { n: number; building: number }>();
  for (const b of st.buildings) { const g = groups.get(b.type) ?? { n: 0, building: 0 }; g.n++; if (b.left) g.building++; groups.set(b.type, g); }
  out.push(`<h3>Structures ${st.orbital ? `(${st.buildings.length}/${maxModules(st)} modules)` : `(footprint radius ${st.radius})`}</h3><div class="blist">${[...groups].map(([t, g]) => `<span class="bitem" title="${esc(BUILDING_MAP[t].desc)}">${esc(BUILDING_MAP[t].name)} ×${g.n}${g.building ? ` <small class="warn">(${g.building} building)</small>` : ''}</span>`).join('')}</div>`);
  const underway = st.buildings.filter(b => b.left);
  if (underway.length) out.push(`<p class="small">Under construction: ${underway.map(b => `${esc(BUILDING_MAP[b.type].name)} (${b.left}t)`).join(', ')}</p>`);
  // build menu
  out.push('<h3>Build</h3><div class="buildmenu">');
  const fp = footprint(s, st);
  for (const B of BUILDINGS) {
    if (B.buildable === false || (B.tech && !hasTech(s, B.tech))) continue;
    if (st.orbital ? B.where === 'surface' : B.where === 'orbital') continue;
    const spots = st.orbital ? (canPlace(s, st, B, 0, 0) ? 0 : 1) : fp.filter(h => !canPlace(s, st, B, h.c, h.r)).length;
    const err = !spots ? (st.orbital ? canPlace(s, st, B, 0, 0) : needText(s, st, B.id)) : !canAfford(st.stock, B.cost) ? 'Not enough materials here' : null;
    out.push(`<div class="bopt" title="${esc(B.desc)}"><div><b>${esc(B.name)}</b> <small class="muted">${B.turns}t</small></div><div class="small">${bSummary(B.id)}</div>
      <div>${costChips(B.cost, st.stock)} ${btn('place', '+', { id: st.id, arg: B.id, cls: 'tiny primary', dis: err })}</div></div>`);
  }
  out.push('</div>');
  // units
  const trainable = UNITS.filter(x => x.human && !canTrain(s, st, x.id));
  if (trainable.length) {
    out.push('<h3>Train / build units</h3><div class="buildmenu">');
    for (const x of trainable) out.push(`<div class="bopt" title="${esc(x.desc)}"><div><b>${esc(x.name)}</b> <small class="muted">${x.turns}t · ${x.cat}</small></div>
      <div class="small">${x.role === 'transport' ? `Cargo ${x.cargo}` : x.role === 'combat' ? `⚔ ${x.atk}/${x.nrg} · 🛡 ${x.def}` : x.role} · move ${x.mp} · sight ${x.sight}</div>
      <div>${costChips(x.cost, st.stock)} ${btn('train', '+', { id: st.id, arg: x.id, cls: 'tiny primary' })}</div></div>`);
    out.push('</div>');
  }
  if (st.queue.length) out.push(`<h3>Production queue</h3>${st.queue.map((q, i) => `<div class="row"><span>${esc(UNIT_MAP[q.unit].name)}</span>${q.left === UNIT_MAP[q.unit].turns && !canAfford(st.stock, UNIT_MAP[q.unit].cost) ? `<small class="warn">needs ${costChips(UNIT_MAP[q.unit].cost, st.stock)}</small>` : bar(1 - q.left / UNIT_MAP[q.unit].turns, '#8fd16a', `${q.left}t left`)}${btn('cancelq', '✕', { id: st.id, arg: String(i), cls: 'tiny' })}</div>`).join('')}`);
  return out.join('');
}

function needText(s: GameState, st: Settlement, b: string) {
  const B = BUILDING_MAP[b];
  if (B.max && st.buildings.filter(x => x.type === b).length >= B.max) return 'Limit reached';
  if (B.needFeature) return `Needs a ${B.needFeature.map(f => FEATURE_INFO[f].name).join(' / ')} inside the footprint`;
  if (B.coastal) return 'Needs a coastal hex in the footprint';
  return 'No free hex in the footprint (grow the population to expand it)';
}

function bSummary(id: string) {
  const b = BUILDING_MAP[id];
  const p: string[] = [];
  if (b.inputs) p.push(Object.entries(b.inputs).map(([r, v]) => `${RES_INFO[r as Res].icon}${v}`).join(' ') + '→');
  if (b.outputs) p.push(Object.entries(b.outputs).map(([r, v]) => `${RES_INFO[r as Res].icon}${v}`).join(' '));
  if (b.research) p.push(`🔬${b.research}`);
  if (b.energy) p.push(`⚡${b.energy > 0 ? '+' : ''}${b.energy}${b.solar ? '☀' : ''}`);
  if (b.workers) p.push(`👷${b.workers}`);
  if (b.housing) p.push(`🏠${b.housing}`);
  if (b.storage) p.push(`📦${b.storage}`);
  if (b.docks) p.push(`⚓${b.docks}`);
  if (b.defense) p.push(`🛡${b.defense}`);
  if (b.needFeature) p.push(`on ${b.needFeature.map(f => FEATURE_INFO[f].name).join('/')}`);
  return p.join(' · ');
}

export function hexPanel(s: GameState, body: string, c: number, r: number) {
  const U = uni(s);
  const t = tileAt(getSurface(U, body), c, r);
  if (!isExplored(s, body, c, r)) return `<h2>Unexplored</h2><p class="muted">Send scouts to reveal this area.</p>`;
  const T = TERRAIN[t.t];
  const vis = tileVisible(s, body, c, r);
  const units = s.units.filter(u => u.loc.k === 'surf' && u.loc.body === body && u.loc.c === c && u.loc.r === r && unitVisible(s, u));
  const cleared = s.cleared.includes(`${body}:${c}:${r}`);
  return `<h2>${esc(T.name)}</h2><p class="muted">${esc(T.desc)} ${vis ? '' : '(not currently in sight)'}</p>
    <p>Hex (${c}, ${r}) on ${esc(U.bodies[body].name)} · move cost ${isFinite(T.cost) ? T.cost : '—'}${T.water ? ' (water)' : ''}</p>
    ${t.f && !cleared ? `<div class="card"><b style="color:${FEATURE_INFO[t.f].color}">${FEATURE_INFO[t.f].name}</b><p>${FEATURE_INFO[t.f].desc}</p></div>` : ''}
    ${units.length ? `<h3>Here</h3>${units.map(u => `<div class="click" data-act="selunit" data-id="${u.id}">${esc(unitLabel(s, u))} <small>(${esc(OWNER_NAME(s, u.owner))}) HP ${u.hp}</small></div>`).join('')}` : ''}`;
}

function bodyPanel(s: GameState, id: string) {
  const U = uni(s);
  const b = U.bodies[id];
  const st = s.settlements.filter(x => x.body === id && (x.owner === 'player' || s.factions[x.owner]?.contacted));
  const surveyed = s.surveyed.includes(id);
  const exploredAny = !!(s.explored[id] ?? '').includes('1');
  const ships = s.units.filter(u => u.loc.k === 'orbit' && u.loc.body === id && unitVisible(s, u));
  const tech = b.w ? colonyTechFor(s, id) : null;
  return `<h2>${esc(b.name)}</h2><p class="muted">${BODY_KIND_INFO[b.kind].name}${b.parent ? ` · moon of ${esc(U.bodies[b.parent].name)}` : ''} · ${esc(U.systems[b.system].name)}</p>
    ${b.w ? `<p>Surface ${b.w}×${b.h} hexes · ${surveyed ? '<span class="good">mapped from orbit</span>' : exploredAny ? 'partially explored' : '<span class="warn">unexplored — send a Survey Probe or land</span>'}</p>` : b.kind === 'jump' ? '<p>Fold point: FTL ships enter and leave the system here.</p>' : '<p>No solid surface. Stations only.</p>'}
    ${b.homeworldOf && s.factions[b.homeworldOf].contacted ? `<p>Homeworld of the <b style="color:${FACTION_MAP[b.homeworldOf].color}">${esc(FACTION_MAP[b.homeworldOf].name)}</b>.</p>` : ''}
    ${tech ? `<p class="small">Colonizing needs: ${esc(TECH_MAP[tech].name)} ${hasTech(s, tech) ? '✔' : '✖'}</p>` : ''}
    ${st.length ? `<h3>Settlements</h3>${st.map(x => `<div class="click" data-act="selst" data-id="${x.id}">${esc(x.name)} ${x.orbital ? '(orbit)' : ''}</div>`).join('')}` : ''}
    ${ships.length ? `<h3>In orbit</h3>${ships.map(u => `<div class="click" data-act="selunit" data-id="${u.id}">${esc(unitLabel(s, u))} <small>(${esc(OWNER_NAME(s, u.owner))})</small></div>`).join('')}` : ''}
    <div class="actions">${btn('vieworbit', 'View orbit', { arg: id, cls: 'primary' })}${b.w && (exploredAny || surveyed) ? btn('viewsurf', 'View surface', { arg: id }) : ''}</div>`;
}

function systemPanel(s: GameState, id: string) {
  const U = uni(s);
  const sys = U.systems[id];
  const explored = s.exploredSystems.includes(id);
  const f = sys.faction ? FACTION_MAP[sys.faction] : null;
  return `<h2>${esc(sys.name)}</h2>${explored ? `<p>${sys.bodies.length - 1} worlds charted.</p>${f && s.factions[f.id].contacted ? `<p>Home of the <b style="color:${f.color}">${esc(f.name)}</b>.</p>` : ''}${btn('viewsys', 'Enter system', { arg: id, cls: 'primary' })}`
    : '<p class="muted">Uncharted. Send a Fold Scout to explore it.</p>'}`;
}

// ------------------------------------------------------------ research
function research(s: GameState) {
  const out = ['<h2>Research</h2>'];
  const cur = s.research.current ? TECH_MAP[s.research.current] : null;
  const rate = researchRate(s);
  if (cur) out.push(`<div class="card"><b>${esc(cur.name)}</b> ${bar(s.research.progress / cur.cost, '#ffd166', `${fmt(s.research.progress)} / ${cur.cost}`)} <small>${rate > 0 ? Math.ceil((cur.cost - s.research.progress) / rate) + ' turns' : 'no labs!'}</small></div>`);
  if (s.research.queue.length) out.push(`<p class="small">Queue: ${s.research.queue.map(q => `${esc(TECH_MAP[q].name)} ${btn('unqueue', '✕', { id: q, cls: 'tiny' })}`).join(' · ')}</p>`);
  out.push('<p class="small muted">Some research consumes materials from your HQ when started. Click a tech to research it; ＋ adds it to the queue.</p>');
  const hq = hqOf(s).stock;
  for (const br of Object.keys(BRANCH_INFO) as Branch[]) {
    const techs = TECHS.filter(t => t.branch === br);
    out.push(`<h3 style="color:${BRANCH_INFO[br].color}">${BRANCH_INFO[br].name}</h3><div class="techs">`);
    for (const t of techs) {
      const done = hasTech(s, t.id);
      if (t.faction) {
        const known = s.factions[t.faction].contacted;
        out.push(`<div class="tech ${done ? 'done' : 'locked'}"><b>${known || done ? esc(t.name) : '???'}</b><small>${known ? esc(FACTION_MAP[t.faction].name) : 'Unknown civilization'}</small>${known ? `<div class="small">${esc(t.desc)}</div>` : ''}</div>`);
        continue;
      }
      const avail = researchable(s, t.id), isCur = s.research.current === t.id, queued = s.research.queue.includes(t.id);
      const need = t.prereqs.filter(p => !hasTech(s, p)).map(p => TECH_MAP[p].name).join(', ');
      out.push(`<div class="tech ${done ? 'done' : isCur ? 'current' : avail ? 'avail' : 'locked'}"${avail && !isCur ? ` data-act="research" data-id="${t.id}"` : ''} title="${esc(t.desc)}">
        <b>${esc(t.name)}</b><small>${t.cost} RP ${t.resCost ? costChips(t.resCost, hq) : ''}</small><div class="small">${esc(t.desc)}</div>
        ${!done && need ? `<div class="small muted">Needs: ${esc(need)}</div>` : ''}${!done && !isCur ? `<span class="qbtn">${btn('queue', queued ? '✓' : '＋', { id: t.id, cls: 'tiny' })}</span>` : ''}</div>`);
    }
    out.push('</div>');
  }
  return out.join('');
}

// ------------------------------------------------------------ logistics
function logistics(s: GameState) {
  const out = [`<div class="row"><h2>Logistics</h2>${btn('newroute', '+ New route', { cls: 'primary' })}</div>`,
    '<p class="small muted">Every settlement keeps its own stockpile. Convoys are real vehicles and ships: they drive the map, and raiders, beasts and hostile fleets can ambush them. Assign escorts and clear raider camps along the way.</p>'];
  if (!s.routes.length) out.push('<p class="muted">No routes yet.</p>');
  for (const r of s.routes) {
    const c = unitById(s, r.convoy);
    const esc2 = r.escorts.map(e => unitById(s, e)).filter(Boolean) as Unit[];
    out.push(`<div class="card route${r.active ? '' : ' paused'}"><div class="row"><b>${esc(r.name)}</b><span>${btn('selconvoy', 'Find', { id: r.id, cls: 'tiny', dis: c ? null : 'No convoy' })}${btn('editroute', 'Edit', { id: r.id, cls: 'tiny' })}${btn('toggleroute', r.active ? 'Pause' : 'Resume', { id: r.id, cls: 'tiny' })}${btn('delroute', '✕', { id: r.id, cls: 'tiny danger' })}</span></div>
      <div class="small">${r.kind} route · ${c ? `${c.count}× ${esc(UNIT_MAP[r.transport].name)} (HP ${c.hp}) · ${r.phase === 'out' ? 'outbound' : 'returning'}` : `<span class="bad">convoy destroyed</span> ${btn('refill', 'Assign transports', { id: r.id, cls: 'tiny' })}`}</div>
      <div class="small">Escorts: ${esc2.length ? esc2.map(e => esc(UNIT_MAP[e.type].name)).join(', ') : '<span class="bad">none</span>'}</div>
      <div class="small">Out: ${r.out.map(m => `${chip(m.res)}≤${m.target}`).join(' ') || '—'} · Back: ${r.back.map(m => `${chip(m.res)}≤${m.target}`).join(' ') || '—'}</div>
      ${c && Object.keys(c.cargo).length ? `<div class="small">Aboard: ${Object.entries(c.cargo).map(([k, v]) => chip(k as Res, v)).join('')}</div>` : ''}
      <div class="small muted">Trips ${r.stats.trips} · delivered ${fmt(r.stats.delivered)} · stolen ${fmt(r.stats.stolen)} · ambushes ${r.stats.ambushes} · vehicles lost ${r.stats.lost}</div></div>`);
  }
  return out.join('');
}

// ------------------------------------------------------------ factions
function factions(s: GameState) {
  const out = ['<h2>Xeno factions</h2>', '<p class="small muted">Learn each faction\'s technology by <b>Study</b> (Observation Post in an outpost near their capital), <b>Trade</b> (route goods they want to their capital), <b>Diplomacy</b> (envoys → Accord at 60) or <b>Conquest</b> (besiege their capital).</p>'];
  const known = FACTIONS.filter(f => s.factions[f.id].contacted);
  out.push(`<p class="small">Contacted ${known.length}/15 · Star-faring accords ${FACTIONS.filter(f => f.starfaring && s.factions[f.id].status === 'accord').length}/5</p>`);
  if (!known.length) out.push(`<p>Our only known enemy: <b style="color:${FACTION_MAP.vharr.color}">${FACTION_MAP.vharr.name}</b>. ${esc(FACTION_MAP.vharr.desc)}</p>`);
  for (const f of known) {
    const fs = s.factions[f.id];
    const cap = s.settlements.find(x => x.owner === f.id && !x.orbital) ?? s.settlements.find(x => x.name.startsWith(f.name));
    const envErr = fs.envoyCooldown > 0 ? `Envoy returns in ${fs.envoyCooldown}t` : s.credits < envoyCost(f.id) ? `Need ${envoyCost(f.id)}₡` : fs.status === 'occupied' ? 'Occupied' : null;
    out.push(`<div class="card faction" style="border-left-color:${f.color}"><div class="row"><b style="color:${f.color}">${esc(f.name)}</b><span class="${fs.status === 'war' ? 'bad' : fs.status === 'accord' ? 'good' : ''}">${fs.status.toUpperCase()}</span></div>
      <div class="small">${esc(f.species)} · ${f.starfaring ? '<b>Star-faring</b>' : 'Pre-FTL'} · ${f.temperament}</div>
      <div class="row small">Relations ${bar((fs.relation + 100) / 200, fs.relation >= 0 ? '#8fd16a' : '#ff6464', fmt(fs.relation))}</div>
      <div class="row small">Knowledge ${bar(fs.knowledge / 100, '#ff5fd2', `${fmt(fs.knowledge)}%`)}</div>
      <div class="small">Tech: <b>${esc(f.tech.name)}</b> ${hasTech(s, f.tech.id) ? '<span class="good">✔</span>' : '— ' + esc(f.tech.desc)}</div>
      <div class="small">Wants ${f.wants.map(r => chip(r)).join('')} · Sells ${f.offers.map(r => chip(r)).join('')}</div>
      <div class="actions">${btn('envoy', `Envoy ${envoyCost(f.id)}₡`, { id: f.id, dis: envErr, cls: 'tiny' })}${btn('accord', f.starfaring ? 'Accord' : 'Uplift pact', { id: f.id, cls: 'tiny', dis: fs.relation < 60 || fs.status === 'accord' || fs.status === 'occupied' ? 'Needs 60 relations' : null })}
      ${cap ? btn('newroute', 'Trade route', { arg: String(cap.id), cls: 'tiny', dis: fs.status === 'war' || fs.relation < -20 ? 'They refuse' : null }) : ''}
      ${btn('war', 'Declare war', { id: f.id, cls: 'tiny danger', dis: fs.status === 'war' || fs.status === 'occupied' ? 'Already' : null })}
      ${cap ? btn('selst', 'Capital', { id: cap.id, cls: 'tiny' }) : ''}</div></div>`);
  }
  return out.join('');
}

export function hexTooltip(s: GameState, body: string, c: number, r: number): string {
  if (!isExplored(s, body, c, r)) return 'Unexplored';
  const t = tileAt(getSurface(uni(s), body), c, r);
  const parts = [TERRAIN[t.t].name];
  if (t.f && !s.cleared.includes(`${body}:${c}:${r}`)) parts.push(FEATURE_INFO[t.f].name);
  const units = s.units.filter(u => u.loc.k === 'surf' && u.loc.body === body && u.loc.c === c && u.loc.r === r && unitVisible(s, u));
  for (const u of units) parts.push(`${unitLabel(s, u)} (${OWNER_NAME(s, u.owner)}, HP ${u.hp})`);
  return parts.join(' · ');
}

export const HELP_HTML = `<h2>How to play Humanity Evolution</h2>
<p>The Vharr burned Terra. From Cheyenne Deep, rebuild, explore, reverse-engineer alien wrecks, climb to orbit, settle Sol, fold space and face the fifteen civilizations beyond.</p>
<h3>Turns</h3><p>Give orders to your units and settlements, then press <b>End Turn</b> (or Enter). Every xeno faction then takes its turn, followed by raiders and wildlife, and finally the world updates: production, construction, research, convoys and ships in flight.</p>
<h3>Four map scales</h3><p><b>Galaxy</b> → <b>Star system</b> → <b>Planet orbit</b> (moons, stations, ships) → <b>Surface</b> (hex map where cities and outposts are built). Use the breadcrumb bar at the top-left to move between them. Almost everything starts hidden.</p>
<h3>Units</h3><ul><li><b>Infantry</b> and <b>land vehicles</b> move on land; <b>boats</b> on water; <b>hovercraft</b> on both.</li><li><b>Sub-light craft</b> (probes, lifters, landers, corvettes, freighters) fly between worlds inside one star system.</li><li><b>FTL craft</b> fold between stars along charted lanes.</li></ul>
<p>Select a surface unit and click a <b>highlighted hex</b> to move or a <b>red hex</b> to attack. Space units get destinations in the panel.</p>
<h3>Settlements</h3><p>Every settlement has its own stockpile. Buildings are placed on hexes inside its footprint, which grows with population. Mines, salvage yards and derricks need the matching deposit under them.</p>
<h3>Logistics</h3><p>Routes run real convoys that drive or fly the map. Raiders hunt them, so assign escorts and clear raider camps. Lifters connect a Launch Complex to an orbital station; freighters link stations; Fold Freighters cross the stars.</p>
<h3>Victory</h3><p><b>Liberation</b>: capture the Vharr Throne. <b>Concord</b>: Accords with 5 star-faring powers. <b>Terra Reborn</b>: five Atmospheric Terraformers on Terra.</p>
<p class="muted">Camera: left-drag pans, right-drag rotates, wheel zooms, WASD/arrow keys pan. Esc cancels. The game autosaves every 5 turns.</p>`;
