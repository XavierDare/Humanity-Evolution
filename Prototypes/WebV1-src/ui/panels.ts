import { RES_INFO, RESOURCES, type Res, type Stock } from '../data/types';
import { BUILDINGS, BUILDING_MAP } from '../data/buildings';
import { UNITS, UNIT_MAP } from '../data/units';
import { BRANCH_INFO, TECHS, TECH_MAP, type Branch } from '../data/techs';
import { FACTIONS, FACTION_MAP, SYSTEM_MAP } from '../data/galaxy';
import {
  ALL_REGIONS, REGION_MAP, SITE_MAP, canAfford, getMods, hasTech, unitsAssigned, type GameState,
} from '../sim/state';
import { canBuildHere, canBuildUnit, facilityName } from '../sim/economy';
import { cargoCapacity, describeLegs, legDays, routeLegs, tripDays } from '../sim/logistics';
import { claimCheck, projectStages, researchable, totalResearch } from '../sim/sim';
import {
  canPatrol, canSurvey, envoyCost, fleetPowerIn, invasionStrength, regionVisible,
} from '../sim/factions';
import { unitPower } from '../sim/combat';
import { OBJECTIVES } from '../sim/objectives';
import type { Selection } from './map';

export type Tab = 'overview' | 'site' | 'logistics' | 'military' | 'research' | 'xenos' | 'log';
export interface UIState { tab: Tab; selected: Selection; view: string }

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const fmt = (n: number, d = 0) => {
  if (n === null || n === undefined) return '∞';
  if (!isFinite(n)) return '∞';
  const a = Math.abs(n);
  if (a >= 10000) return (n / 1000).toFixed(1) + 'k';
  return n.toFixed(a < 10 && d === 0 && n % 1 !== 0 ? 1 : d);
};
export const resChip = (r: Res, v?: number, have?: number) => {
  const short = have !== undefined && v !== undefined && have + 1e-9 < v;
  return `<span class="chip${short ? ' short' : ''}" title="${RES_INFO[r].name}" style="--c:${RES_INFO[r].color}">${RES_INFO[r].icon}${v !== undefined ? ' ' + fmt(v) : ''}</span>`;
};
export const costChips = (c: Stock, have?: Stock) =>
  Object.entries(c).map(([r, v]) => resChip(r as Res, v as number, have ? (have[r as Res] ?? 0) : undefined)).join('');
const bar = (f: number, color = '#4fe3ff', label = '') =>
  `<div class="bar"><div style="width:${Math.max(0, Math.min(100, f * 100)).toFixed(1)}%;background:${color}"></div>${label ? `<span>${label}</span>` : ''}</div>`;
const threatColor = (t: number) => `hsl(${Math.max(0, 120 - t * 1.6)},80%,50%)`;
const btn = (act: string, label: string, opts: { id?: string | number; arg?: string; disabled?: string | null; cls?: string; title?: string } = {}) =>
  `<button class="${opts.cls ?? ''}" data-act="${act}"${opts.id !== undefined ? ` data-id="${esc(String(opts.id))}"` : ''}${opts.arg ? ` data-arg="${esc(opts.arg)}"` : ''}${opts.disabled ? ` disabled title="${esc(opts.disabled)}"` : opts.title ? ` title="${esc(opts.title)}"` : ''}>${label}</button>`;

export const START_DATE = Date.UTC(2031, 5, 1);
export function dateStr(day: number) {
  const d = new Date(START_DATE + Math.floor(day) * 86400000);
  return d.toISOString().slice(0, 10);
}

// ------------------------------------------------------------ top bar
export function renderTopBar(s: GameState, speed: number) {
  const r = s.research.current ? TECH_MAP[s.research.current] : null;
  const pop = Object.values(s.sites).filter(x => x.owned).reduce((a, b) => a + b.pop, 0);
  const speeds = [['❚❚', 0], ['1×', 1], ['3×', 2], ['8×', 3], ['20×', 4]] as const;
  return `
    <div class="brand">TERRA ASCENDANT</div>
    <div class="tb-item"><b>Day ${Math.floor(s.day)}</b><small>${dateStr(s.day)}</small></div>
    <div class="speed">${speeds.map(([l, v]) => btn('speed', l, { id: v, cls: speed === v ? 'on' : '' })).join('')}</div>
    <div class="tb-item" title="Total population (thousands)">👥 <b>${fmt(pop, 1)}k</b></div>
    <div class="tb-item" title="Credits — from population and xeno trade">₡ <b>${fmt(s.credits)}</b></div>
    <div class="tb-item tb-research" title="Current research">🔬 ${r ? `${esc(r.name)} ${bar(s.research.progress / r.cost, '#ffd166')}` : TECHS.some(t => researchable(s, t.id)) ? '<i class="warn">No research!</i>' : '<i class="muted">All research complete</i>'} <small>${fmt(totalResearch(s), 1)}/day</small></div>
    <div class="tb-item" title="Headquarters">★ ${esc(SITE_MAP[s.hq].name)}</div>
    <div class="tb-spacer"></div>
    ${btn('help', '?', { title: 'How to play' })}
    ${btn('save', '💾 Save')}${btn('load', '📂 Load')}${btn('newgame', 'New')}
  `;
}

// ------------------------------------------------------------ panel dispatcher
export function renderPanel(s: GameState, ui: UIState): string {
  switch (ui.tab) {
    case 'overview': return overview(s);
    case 'site': return ui.selected?.type === 'system' ? systemPanel(s, ui.selected.id) : ui.selected?.type === 'site' ? sitePanel(s, ui.selected.id) : '<p class="muted">Select a site on the map.</p>';
    case 'logistics': return logistics(s);
    case 'military': return military(s);
    case 'research': return research(s);
    case 'xenos': return xenos(s);
    case 'log': return logPanel(s);
  }
}

// ------------------------------------------------------------ overview
function overview(s: GameState) {
  const obj = OBJECTIVES[s.objective];
  const owned = Object.values(s.sites).filter(x => x.owned);
  const alerts: string[] = [];
  for (const st of owned) {
    const n = SITE_MAP[st.id].name;
    if (st.stats.starving) alerts.push(`<li class="bad">${n}: population is starving or dehydrated!</li>`);
    else if (st.stats.foodDays < 30) alerts.push(`<li class="warn">${n}: food runs out in ${fmt(st.stats.foodDays)} days</li>`);
    else if (st.stats.waterDays < 30) alerts.push(`<li class="warn">${n}: water runs out in ${fmt(st.stats.waterDays)} days</li>`);
    if (st.stats.energyRatio < 0.99) alerts.push(`<li class="warn">${n}: power deficit (${Math.round(st.stats.energyRatio * 100)}% supply)</li>`);
    if (st.stats.workRatio < 0.99) alerts.push(`<li class="warn">${n}: worker shortage (${Math.round(st.stats.workRatio * 100)}% staffed)</li>`);
    if (st.queue.length && !st.queue.some(q => q.paid)) alerts.push(`<li class="warn">${n}: construction stalled — waiting for materials</li>`);
  }
  for (const r of s.routes) if (r.transports <= 0) alerts.push(`<li class="bad">Route ${esc(r.name)} has no transports</li>`);
  if (!s.research.current && TECHS.some(t => researchable(s, t.id))) alerts.push('<li class="warn">No active research — open the Research tab</li>');
  const victoryText = s.victory ? `<div class="victory">VICTORY — ${({ liberation: 'Liberation of the Galaxy', concord: 'The Grand Concord', restoration: 'Terra Reborn' } as Record<string, string>)[s.victory]}</div>` : '';
  return `
    ${victoryText}
    ${s.defeat ? '<div class="victory bad">DEFEAT — Humanity is extinct</div>' : ''}
    <h2>Objective ${Math.min(s.objective + 1, OBJECTIVES.length)}/${OBJECTIVES.length}</h2>
    ${obj ? `<div class="card objective"><h3>${esc(obj.title)}</h3><p>${esc(obj.text)}</p><p class="muted">💡 ${esc(obj.hint)}</p>
      ${obj.reward ? `<p>Reward: ${costChips(obj.reward)}</p>` : ''}</div>` : '<div class="card">All objectives complete.</div>'}
    <h3>Alerts</h3>
    <ul class="alerts">${alerts.join('') || '<li class="good">All settlements stable.</li>'}</ul>
    <h3>Settlements</h3>
    <table class="tbl"><tr><th>Site</th><th>Pop</th><th>🌾</th><th>💧</th><th>⚡</th></tr>
    ${owned.map(st => `<tr class="click" data-act="select" data-id="${st.id}">
      <td>${s.hq === st.id ? '★ ' : ''}${esc(SITE_MAP[st.id].name)}</td><td>${fmt(st.pop, 1)}/${fmt(st.stats.housing)}</td>
      <td class="${(st.stats.net.food ?? 0) < 0 ? 'bad' : 'good'}">${fmt(st.stock.food ?? 0)} (${signed(st.stats.net.food ?? 0)})</td>
      <td class="${(st.stats.net.water ?? 0) < 0 ? 'bad' : 'good'}">${fmt(st.stock.water ?? 0)} (${signed(st.stats.net.water ?? 0)})</td>
      <td class="${st.stats.energyRatio < 1 ? 'bad' : ''}">${fmt(st.stats.energyProd)}/${fmt(st.stats.energyCons)}</td></tr>`).join('')}
    </table>
    <h3>Completed</h3>
    <ul class="done">${OBJECTIVES.slice(0, s.objective).map(o => `<li>✔ ${esc(o.title)}</li>`).join('') || '<li class="muted">—</li>'}</ul>
  `;
}
const signed = (n: number) => (n >= 0 ? '+' : '') + fmt(n, Math.abs(n) < 10 ? 1 : 0);

// ------------------------------------------------------------ site
function sitePanel(s: GameState, id: string) {
  const d = SITE_MAP[id], st = s.sites[id];
  const reg = REGION_MAP[d.region], rs = s.regions[d.region];
  const out: string[] = [];
  out.push(`<h2>${s.hq === id ? '★ ' : ''}${esc(d.name)}</h2><p class="muted">${esc(d.desc)}</p>`);
  out.push(`<div class="row"><span>Region: ${esc(reg.name)}</span><span>Threat ${bar(rs.threat / 100, threatColor(rs.threat), fmt(rs.threat))}</span></div>`);
  const deps = Object.entries(d.deposits).filter(([, v]) => v);
  if (deps.length) out.push(`<div class="row"><span>Deposits:</span><span>${deps.map(([r, v]) => `${resChip(r as Res)} ×${v}`).join(' ')}</span><span title="Solar output multiplier">☀ ×${d.solar}</span></div>`);

  if (d.faction && !st.owned) {
    const f = FACTION_MAP[d.faction], fs = s.factions[d.faction];
    out.push(`<div class="card"><h3 style="color:${f.color}">${esc(f.name)}</h3>
      ${fs.contacted ? `<p>${esc(f.species)} · ${f.starfaring ? 'Star-faring' : 'Pre-FTL'} · ${f.temperament}</p>
      <p>Wants: ${f.wants.map(r => resChip(r)).join('')} Offers: ${f.offers.map(r => resChip(r)).join('')}</p>
      ${btn('tab', 'Open Xenos panel', { id: 'xenos' })} ${btn('newroute', 'Trade route here', { arg: id })}` : '<p class="muted">Not yet contacted.</p>'}</div>`);
  }

  // Projects
  for (const p of s.projects.filter(p => p.site === id)) {
    const stages = projectStages(p.id);
    const stg = stages[p.stage];
    out.push(`<div class="card project"><h3>${p.id === 'haven' ? 'Haven Station' : 'Terra Restoration'} — Stage ${Math.min(p.stage + 1, stages.length)}/${stages.length}</h3>`);
    if (stg) {
      out.push(`<p><b>${esc(stg.name)}</b>: ${esc(stg.desc)}</p>`);
      if (!hasTech(s, stg.tech)) out.push(`<p class="warn">Requires research: ${esc(TECH_MAP[stg.tech].name)}</p>`);
      for (const [r, need] of Object.entries(stg.cost) as [Res, number][]) {
        const have = p.delivered[r] ?? 0;
        out.push(`<div class="row">${resChip(r)} ${bar(have / need, RES_INFO[r].color, `${fmt(have)} / ${fmt(need)}`)}</div>`);
      }
      out.push('<p class="muted">Materials are drawn from this site\'s stockpile — deliver them with supply routes.</p>');
    } else out.push('<p class="good">Complete.</p>');
    out.push('</div>');
  }

  if (!st.owned) {
    if (id === 'haven') {
      out.push(s.projects.some(p => p.id === 'haven') ? `<p>Construction depot: ${stockTable(st, true)}</p>` : '<p class="muted">Research Orbital Construction to begin building Haven Station.</p>');
    } else if (!d.faction) {
      const err = claimCheck(s, id);
      out.push(`<div class="card"><h3>Found Outpost</h3><p>Cost (from HQ): ${d.claimCost ? costChips(d.claimCost, s.sites[s.hq].stock) : 'free'} + 2k settlers</p>
        ${btn('claim', 'Found Outpost', { id, disabled: err, cls: 'primary' })} ${err ? `<span class="warn">${esc(err)}</span>` : ''}</div>`);
    }
    return out.join('');
  }

  const S = st.stats;
  out.push(`<div class="grid4">
    <div><small>Population</small><b>${fmt(st.pop, 1)}k / ${fmt(S.housing)}</b></div>
    <div><small>Workers</small><b class="${S.workRatio < 1 ? 'bad' : ''}">${fmt(S.workersNeeded, 1)} (${Math.round(S.workRatio * 100)}%)</b></div>
    <div><small>Energy</small><b class="${S.energyRatio < 1 ? 'bad' : ''}">${fmt(S.energyProd, 1)} / ${fmt(S.energyCons, 1)}</b></div>
    <div><small>Research</small><b>${fmt(S.research, 1)}/d</b></div>
    <div><small>Storage</small><b>${fmt(S.storage)}</b></div>
    <div><small>Route docks</small><b class="${S.docksUsed >= S.docks ? 'warn' : ''}">${S.docksUsed} / ${S.docks}</b></div>
    <div><small>Load rate</small><b>${fmt(S.loadRate * getMods(s).loadMult)}/d</b></div>
    <div><small>Food / water</small><b>${fmt(S.foodDays)}d / ${fmt(S.waterDays)}d</b></div>
  </div>`);
  out.push(`<h3>Stockpile</h3>${stockTable(st, false)}`);
  const hqOk = Object.keys(st.buildings).some(b => b === 'bunker' || b === 'station_core');
  if (hqOk && s.hq !== id) out.push(btn('relocate', '★ Make this the HQ', { id }));

  // Buildings
  out.push('<h3>Structures</h3><div class="blist">');
  for (const [b, n] of Object.entries(st.buildings)) {
    if (!n) continue;
    const B = BUILDING_MAP[b];
    out.push(`<div class="bitem"><span title="${esc(B.desc)}">${esc(B.name)} ×${n}</span>${B.buildable !== false ? btn('demolish', '✕', { id, arg: b, title: 'Demolish (refund 40%)', cls: 'tiny' }) : ''}</div>`);
  }
  out.push('</div>');

  // Queue
  if (st.queue.length) {
    out.push('<h3>Construction queue</h3>');
    st.queue.forEach((q, i) => {
      const def = q.kind === 'building' ? BUILDING_MAP[q.id] : UNIT_MAP[q.id];
      out.push(`<div class="row qitem"><span>${esc(def.name)}</span>${q.paid ? bar(q.progress / def.days, '#8fd16a', `${fmt(q.progress, 1)}/${def.days}d`) : `<span class="${canAfford(st.stock, def.cost) ? 'muted' : 'warn'}">${canAfford(st.stock, def.cost) ? 'queued' : 'needs'} ${costChips(def.cost, st.stock)}</span>`}${btn('cancelq', '✕', { id, arg: String(i), cls: 'tiny' })}</div>`);
    });
  }

  // Build menu
  out.push('<h3>Build</h3><div class="buildmenu">');
  for (const B of BUILDINGS) {
    const err = canBuildHere(s, id, B);
    if (err === 'Cannot be built' || err === 'Requires research' || err === 'Wrong environment' || err?.startsWith('No ')) continue;
    out.push(`<div class="bopt" title="${esc(B.desc)}">
      <div><b>${esc(B.name)}</b> <small class="muted">${B.days}d</small></div>
      <div class="small">${buildingSummary(B.id)}</div>
      <div>${costChips(B.cost, st.stock)} ${btn('build', '+', { id, arg: B.id, disabled: err, cls: 'tiny primary' })}</div></div>`);
  }
  out.push('</div>');
  const units = UNITS.filter(u => !canBuildUnit(s, id, u.id));
  if (units.length) {
    out.push('<h3>Vehicles & ships</h3><div class="buildmenu">');
    for (const u of units) {
      out.push(`<div class="bopt" title="${esc(u.desc)}"><div><b>${esc(u.name)}</b> <small class="muted">${u.days}d · owned ${s.units[u.id] ?? 0}</small></div>
        <div class="small">${u.role === 'transport' ? `Cargo ${u.cargo}` : u.role === 'escort' ? `Kinetic ${u.ballistic} · Energy ${u.energy} · Hull ${u.hull}` : 'Survey'} · ${u.legs.join('/')}</div>
        <div>${costChips(u.cost, st.stock)} ${btn('buildunit', '+', { id, arg: u.id, cls: 'tiny primary' })}</div></div>`);
    }
    out.push('</div>');
  }
  return out.join('');
}

function buildingSummary(id: string) {
  const b = BUILDING_MAP[id];
  const parts: string[] = [];
  if (b.inputs) parts.push(Object.entries(b.inputs).map(([r, v]) => `${RES_INFO[r as Res].icon}${v}`).join(' ') + ' →');
  if (b.outputs) parts.push(Object.entries(b.outputs).map(([r, v]) => `${RES_INFO[r as Res].icon}${v}`).join(' ') + (b.deposit ? ` ×${b.deposit}` : ''));
  if (b.research) parts.push(`🔬${b.research}`);
  if (b.energy) parts.push(`⚡${b.energy > 0 ? '+' : ''}${b.energy}${b.solar ? '×☀' : ''}`);
  if (b.workers) parts.push(`👷${b.workers}`);
  if (b.housing) parts.push(`🏠${b.housing}`);
  if (b.storage) parts.push(`📦${b.storage}`);
  if (b.docks) parts.push(`⚓${b.docks}`);
  if (b.facility) parts.push(`[${facilityName(b.facility)}]`);
  return parts.join(' · ');
}

function stockTable(st: GameState['sites'][string], compact: boolean) {
  const rows = RESOURCES.filter(r => r !== 'colonists' && ((st.stock[r] ?? 0) > 0.05 || Math.abs(st.stats.net[r] ?? 0) > 0.001));
  if (!rows.length) return '<p class="muted">Empty.</p>';
  return `<table class="tbl stock">${rows.map(r => {
    const n = st.stats.net[r] ?? 0;
    const full = (st.stock[r] ?? 0) >= st.stats.storage - 0.5;
    return `<tr><td>${resChip(r)} ${RES_INFO[r].name}</td><td class="${full ? 'warn' : ''}" title="${full ? 'Storage full' : ''}">${fmt(st.stock[r] ?? 0)}</td>${compact ? '' : `<td class="${n < -0.001 ? 'bad' : n > 0.001 ? 'good' : 'muted'}">${signed(n)}/d</td>`}</tr>`;
  }).join('')}</table>`;
}

// ------------------------------------------------------------ system (galaxy selection)
function systemPanel(s: GameState, id: string) {
  const sys = SYSTEM_MAP[id];
  const fac = sys.faction ? FACTION_MAP[sys.faction] : null;
  const surveyed = s.surveyed.includes(id);
  const out = [`<h2>${esc(sys.name)}</h2>`];
  if (!surveyed) {
    const err = canSurvey(s, id);
    out.push('<p class="muted">Unsurveyed system. Long-range sensors show a star and planetary bodies.</p>');
    out.push(btn('survey', 'Send Fold Scout', { id, disabled: err, cls: 'primary' }) + (err ? ` <span class="warn">${esc(err)}</span>` : ''));
    return out.join('');
  }
  if (fac) out.push(`<p>Home of the <b style="color:${fac.color}">${esc(fac.name)}</b>. ${esc(fac.desc)}</p>`);
  const rs = s.regions['sys:' + id];
  out.push(`<div class="row"><span>System threat</span>${bar(rs.threat / 100, threatColor(rs.threat), fmt(rs.threat))}</div>`);
  out.push(btn('view', 'Enter system', { id, cls: 'primary' }));
  return out.join('');
}

// ------------------------------------------------------------ logistics
function logistics(s: GameState) {
  const out: string[] = [];
  out.push(`<div class="row"><h2>Logistics Network</h2>${btn('newroute', '+ New Route', { cls: 'primary' })}</div>`);
  out.push('<p class="muted">Every settlement has its own stockpile. Nothing moves unless a convoy carries it — and convoys can be ambushed. Escort them, patrol the regions they cross, and research Logistics.</p>');
  const asg = unitsAssigned(s);
  out.push('<h3>Transport & escort pool</h3><table class="tbl"><tr><th>Unit</th><th>Owned</th><th>Idle</th><th>Travels</th></tr>');
  for (const u of UNITS) {
    if (!(s.units[u.id] ?? 0)) continue;
    out.push(`<tr><td>${esc(u.name)}</td><td>${s.units[u.id]}</td><td>${(s.units[u.id] ?? 0) - (asg[u.id] ?? 0)}</td><td class="small">${u.legs.join(', ')}</td></tr>`);
  }
  out.push('</table>');
  out.push(`<h3>Routes (${s.routes.length})</h3>`);
  if (!s.routes.length) out.push('<p class="muted">No routes yet.</p>');
  for (const r of s.routes) {
    const legs = routeLegs(s, r);
    const days = tripDays(s, legs, r.transport);
    const c = r.convoy;
    const phaseText: Record<string, string> = { load: 'Loading', go: 'Outbound', unload: 'Unloading', return: 'Returning', idle: r.transports ? 'Waiting for cargo' : 'NO TRANSPORTS' };
    let prog = 0;
    if (c.phase === 'go' || c.phase === 'return') {
      let done = 0; const seq = c.phase === 'go' ? legs : [...legs].reverse();
      for (let i = 0; i < c.legIdx && i < seq.length; i++) done += legDays(s, seq[i], r.transport);
      prog = (done + c.legT) / Math.max(0.1, days);
    } else if (c.dur > 0) prog = c.t / c.dur;
    const escorts = Object.entries(r.escorts).filter(([, n]) => n > 0).map(([u, n]) => `${n}× ${UNIT_MAP[u].name}`).join(', ');
    const risk = legs.filter(l => l.region).map(l => `<span style="color:${threatColor(s.regions[l.region!].threat)}">${esc(REGION_MAP[l.region!].name)} ${fmt(s.regions[l.region!].threat)}</span>`).join(' → ');
    const cargo = Object.entries(c.cargo).filter(([, v]) => v).map(([k, v]) => resChip(k as Res, v)).join('');
    out.push(`<div class="card route${r.active ? '' : ' paused'}">
      <div class="row"><b>${esc(r.name)}</b><span>${btn('editroute', 'Edit', { id: r.id, cls: 'tiny' })}${btn('toggleroute', r.active ? 'Pause' : 'Resume', { id: r.id, cls: 'tiny' })}${btn('delroute', 'Delete', { id: r.id, cls: 'tiny danger' })}</span></div>
      <div class="small">${r.transports}× ${esc(UNIT_MAP[r.transport].name)} (cap ${cargoCapacity(s, r)}) · ${escorts || '<span class="bad">unescorted</span>'} · ${fmt(days, 1)}d each way</div>
      <div class="small">Path: ${describeLegs(legs)}</div>
      <div class="small">Risk: ${risk || '<span class="good">none</span>'}</div>
      <div class="row">${bar(prog, c.phase === 'go' ? '#ffd166' : '#9fd0ff', phaseText[c.phase])}<span>${cargo}</span></div>
      <div class="small">Out: ${r.out.map(m => `${resChip(m.res)}≤${m.target}`).join(' ') || '—'} · Back: ${r.back.map(m => `${resChip(m.res)}≤${m.target}`).join(' ') || '—'}</div>
      <div class="small muted">Trips ${r.stats.trips} · delivered ${fmt(r.stats.delivered)} · raids ${r.stats.raids} (repelled ${r.stats.repelled}) · stolen ${fmt(r.stats.stolen)} · ships lost ${r.stats.lostShips}</div>
    </div>`);
  }
  out.push(`<p class="muted small">Network totals: ${fmt(s.stats.deliveredTotal)} delivered, ${fmt(s.stats.stolenTotal)} stolen, ${s.stats.shipsLost} vessels lost.</p>`);
  return out.join('');
}

// ------------------------------------------------------------ military
function military(s: GameState) {
  const out: string[] = ['<h2>Security & Patrols</h2>',
    '<p class="muted">Warships assigned to a region suppress its threat level over time, protecting every route that crosses it. Raiders with heavier shields (Shield %) resist kinetic mass drivers; energy weapons excel against them.</p>'];
  const asg = unitsAssigned(s);
  const escorts = UNITS.filter(u => u.role === 'escort' && (s.units[u.id] ?? 0) > 0);
  out.push('<h3>Escort doctrine</h3><table class="tbl"><tr><th>Unit</th><th>Owned/idle</th><th>vs unshielded</th><th>vs shielded</th></tr>');
  for (const u of UNITS.filter(u => u.role === 'escort' && (!u.tech || hasTech(s, u.tech)))) {
    out.push(`<tr><td>${esc(u.name)}</td><td>${s.units[u.id] ?? 0}/${(s.units[u.id] ?? 0) - (asg[u.id] ?? 0)}</td><td>${fmt(unitPower(s, u.id, 0), 1)}</td><td>${fmt(unitPower(s, u.id, 0.7), 1)}</td></tr>`);
  }
  out.push('</table>');
  if (!getMods(s).energyWeapons) out.push('<p class="warn small">Energy weapons offline — research Pulse Lasers to activate energy hardpoints.</p>');
  out.push('<h3>Regions</h3>');
  for (const reg of ALL_REGIONS) {
    if (!regionVisible(s, reg.id)) continue;
    const rs = s.regions[reg.id];
    const patrol = s.patrols[reg.id] ?? {};
    const power = fleetPowerIn(s, reg.id);
    const base = reg.baseThreat + rs.notoriety + rs.pressure;
    const units = escorts.filter(u => canPatrol(reg.id, u.id));
    out.push(`<div class="card region"><div class="row"><b>${esc(reg.name)}</b>${bar(rs.threat / 100, threatColor(rs.threat), `threat ${fmt(rs.threat)}`)}</div>
      <div class="small muted">${esc(reg.raiders)} · shield ${Math.round(reg.shield * 100)}% · raider strength ≈ ${fmt(rs.threat * reg.scale)} · base ${fmt(base)} (${fmt(rs.notoriety)} notoriety, ${fmt(rs.pressure)} hostile pressure)</div>
      <div class="row small">Patrol power: <b>${fmt(power, 1)}</b>
      ${units.map(u => `<span class="pctl">${esc(u.name)}: ${patrol[u.id] ?? 0} ${btn('patrol', '−', { id: reg.id, arg: u.id + ':-1', cls: 'tiny', disabled: (patrol[u.id] ?? 0) <= 0 ? 'none assigned' : null })}${btn('patrol', '+', { id: reg.id, arg: u.id + ':1', cls: 'tiny', disabled: (s.units[u.id] ?? 0) - (asg[u.id] ?? 0) <= 0 ? 'no idle units' : null })}</span>`).join('') || '<span class="muted">no suitable units</span>'}</div>
    </div>`);
  }
  return out.join('');
}

// ------------------------------------------------------------ research
function research(s: GameState) {
  const out: string[] = ['<h2>Research</h2>'];
  const cur = s.research.current ? TECH_MAP[s.research.current] : null;
  const rate = totalResearch(s);
  if (cur) out.push(`<div class="card"><b>${esc(cur.name)}</b> ${bar(s.research.progress / cur.cost, '#ffd166', `${fmt(s.research.progress)} / ${cur.cost}`)}<small>${rate > 0 ? fmt((cur.cost - s.research.progress) / rate) + ' days' : 'no labs!'}</small></div>`);
  if (s.research.queue.length) out.push(`<div class="small">Queue: ${s.research.queue.map(q => `${esc(TECH_MAP[q].name)} ${btn('unqueue', '✕', { id: q, cls: 'tiny' })}`).join(' · ')}</div>`);
  out.push('<p class="muted small">Some research consumes materials from your HQ stockpile when it starts — ship alien salvage home! Click a tech to research now; ＋ queues it.</p>');
  const hq = s.sites[s.hq].stock;
  for (const br of Object.keys(BRANCH_INFO) as Branch[]) {
    const techs = TECHS.filter(t => t.branch === br);
    if (br === 'xeno') {
      const got = techs.filter(t => hasTech(s, t.id));
      out.push(`<h3 style="color:${BRANCH_INFO[br].color}">${BRANCH_INFO[br].name} (${got.length}/${techs.length})</h3>
        <p class="small muted">Acquired only from xeno factions: study, trade, diplomacy or occupation.</p>
        <div class="techs">${techs.map(t => `<div class="tech ${hasTech(s, t.id) ? 'done' : 'locked'}"><b>${hasTech(s, t.id) ? esc(t.name) : s.factions[t.faction!].contacted ? esc(t.name) : '???'}</b><small>${s.factions[t.faction!].contacted ? esc(FACTION_MAP[t.faction!].name) : 'Unknown civilization'}</small>${s.factions[t.faction!].contacted ? `<div class="small">${esc(t.desc)}</div>` : ''}</div>`).join('')}</div>`);
      continue;
    }
    out.push(`<h3 style="color:${BRANCH_INFO[br].color}">${BRANCH_INFO[br].name}</h3><div class="techs">`);
    for (const t of techs) {
      const done = hasTech(s, t.id);
      const avail = researchable(s, t.id);
      const isCur = s.research.current === t.id;
      const queued = s.research.queue.includes(t.id);
      const cls = done ? 'done' : isCur ? 'current' : avail ? 'avail' : 'locked';
      const prereq = t.prereqs.filter(p => !hasTech(s, p)).map(p => TECH_MAP[p].name).join(', ');
      out.push(`<div class="tech ${cls}"${avail && !isCur ? ` data-act="research" data-id="${t.id}"` : ''} title="${esc(t.desc)}">
        <b>${esc(t.name)}</b><small>${t.cost} RP ${t.resCost ? costChips(t.resCost, hq) : ''}</small>
        <div class="small">${esc(t.desc)}</div>
        ${!done && prereq ? `<div class="small muted">Needs: ${esc(prereq)}</div>` : ''}
        ${!done && !isCur ? `<span class="qbtn">${btn('queue', queued ? '✓' : '＋', { id: t.id, cls: 'tiny', title: 'Add to queue' })}</span>` : ''}
      </div>`);
    }
    out.push('</div>');
  }
  return out.join('');
}

// ------------------------------------------------------------ xenos
function xenos(s: GameState) {
  const out: string[] = ['<h2>Xeno Factions</h2>'];
  if (!hasTech(s, 'p_ftl')) {
    out.push('<p class="muted">Fifteen civilizations wait beyond the fold. Research the Fold Drive, then survey star systems with Fold Scouts to make contact.</p>');
    out.push(`<p>Known enemy: <b style="color:${FACTION_MAP.vharr.color}">${FACTION_MAP.vharr.name}</b> — ${esc(FACTION_MAP.vharr.desc)}</p>`);
    return out.join('');
  }
  out.push('<p class="muted small">Four ways to learn their secrets: <b>Study</b> (build an Observation Post on a colony in their system), <b>Trade</b> (route goods they want to their homeworld — raises relations and knowledge), <b>Diplomacy</b> (envoys → Accord at 60 relations), or <b>Occupation</b> (station a fleet in their system and invade).</p>');
  const contacted = FACTIONS.filter(f => s.factions[f.id].contacted);
  out.push(`<p class="small">Contacted ${contacted.length}/15 · Accords with star-faring powers: ${FACTIONS.filter(f => f.starfaring && s.factions[f.id].status === 'accord').length}/5 needed for Concord victory</p>`);
  for (const f of contacted) {
    const fs = s.factions[f.id];
    const statusCls = fs.status === 'war' ? 'bad' : fs.status === 'accord' ? 'good' : fs.status === 'occupied' ? 'warn' : '';
    const power = fleetPowerIn(s, 'sys:' + f.system);
    const def = invasionStrength(s, f.id);
    const envErr = fs.envoyCooldown > 0 ? `Envoy returns in ${Math.ceil(fs.envoyCooldown)}d` : s.credits < envoyCost(s, f.id) ? `Need ${envoyCost(s, f.id)}₡` : fs.status === 'occupied' ? 'Occupied' : null;
    out.push(`<div class="card faction" style="border-left-color:${f.color}">
      <div class="row"><b style="color:${f.color}">${esc(f.name)}</b><span class="${statusCls}">${fs.status.toUpperCase()}</span></div>
      <div class="small">${esc(f.species)} · ${esc(SYSTEM_MAP[f.system].name)} · ${f.starfaring ? '<b>Star-faring</b>' : 'Pre-FTL'} · ${f.temperament}</div>
      <div class="row small">Relations ${bar((fs.relation + 100) / 200, fs.relation >= 0 ? '#8fd16a' : '#ff5f5f', fmt(fs.relation))}</div>
      <div class="row small">Knowledge ${bar(fs.knowledge / 100, '#ff5fd2', `${fmt(fs.knowledge)}%`)}</div>
      <div class="small">Tech: <b>${esc(f.tech.name)}</b> ${hasTech(s, f.tech.id) ? '<span class="good">✔ acquired</span>' : `— ${esc(f.tech.desc)}`}</div>
      <div class="small">Wants ${f.wants.map(r => resChip(r)).join('')} · Sells ${f.offers.map(r => resChip(r)).join('')} · traded ${fmt(fs.traded)}</div>
      <div class="actions">
        ${btn('envoy', `Envoy (${envoyCost(s, f.id)}₡)`, { id: f.id, disabled: envErr })}
        ${btn('accord', f.starfaring ? 'Sign Accord' : 'Uplift Pact', { id: f.id, disabled: fs.relation < 60 || fs.status === 'accord' || fs.status === 'occupied' ? 'Requires 60 relations' : null })}
        ${btn('newroute', 'Trade route', { arg: 'hw_' + f.id, disabled: fs.status === 'war' || fs.status === 'occupied' || fs.relation < -20 ? 'Relations too poor' : null })}
        ${btn('invade', `Invade (${fmt(power)} vs ${fmt(def)})`, { id: f.id, cls: 'danger', disabled: fs.status === 'occupied' ? 'Occupied' : power <= 0 ? 'Assign warships to patrol their system first' : null })}
        ${btn('view', 'View system', { id: f.system })}
      </div>
    </div>`);
  }
  return out.join('');
}

function logPanel(s: GameState) {
  return `<h2>Event Log</h2><div class="log">${[...s.log].reverse().slice(0, 150).map(l => `<div class="l-${l.kind}"><small>D${Math.floor(l.day)}</small> ${esc(l.text)}</div>`).join('')}</div>`;
}

export const HELP_HTML = `
<h2>How to play Terra Ascendant</h2>
<p>The Vharr burned Terra. You command the survivors in Cheyenne Deep. Rebuild, reverse-engineer the invaders' technology, climb to orbit, spread across Sol, then fold space and meet the fifteen civilizations beyond.</p>
<h3>Every site is its own economy</h3>
<p>Each settlement has its <b>own stockpile, power grid and workforce</b>. Buildings pay their costs from the local stockpile. Research materials and new outposts are paid from your <b>HQ</b>. If a site needs alloys, something has to carry them there.</p>
<h3>Logistics is the game</h3>
<ul>
<li><b>Routes</b> connect two sites. Each route runs a convoy of transports that loops forever, following its manifest: <i>"keep the destination stocked up to N, never take origin below its reserve."</i> Return manifests carry goods back.</li>
<li>Routes work level by level: <b>Haulers</b> drive the Terra surface, <b>Lifters</b> need a Launch Complex to reach orbit, <b>Bulk Freighters</b> work Sol, <b>Fold Freighters</b> cross the stars. Transfer goods between levels through hub sites.</li>
<li>Every route uses a <b>dock</b> at both ends. Supply Depots and Distribution Centers add docks and loading speed.</li>
<li>Each leg crosses a <b>region</b> with a threat level. Convoys can be <b>ambushed</b>: cargo stolen, ships destroyed. Successful raids embolden raiders and push threat higher.</li>
<li>Protect convoys with <b>escorts</b> (they travel with the convoy) and <b>patrols</b> (stationed in a region, they push its threat down).</li>
</ul>
<h3>Weapons</h3>
<p>Humanity fights with <b>mass drivers</b>: kinetic weapons that every human warship carries and that improve through the Mass Driver line. Reverse-engineered <b>energy weapons</b> come online with Pulse Lasers and excel against shielded alien raiders. Mixed fleets work best.</p>
<h3>Xenos</h3>
<p>Each of the 15 systems holds a unique civilization with a unique technology (7 are star-faring). Learn it by <b>Study</b>, <b>Trade</b>, <b>Diplomacy</b> or <b>Occupation</b>.</p>
<h3>Victory</h3>
<p><b>Liberation</b>: occupy the Vharr Throne. <b>Concord</b>: Accords with 5 star-faring powers. <b>Terra Reborn</b>: complete the Terra Restoration megaproject.</p>
<p class="muted">Controls: click sites on the map; Space pauses; 1–4 set speed; Tab cycles map views. The game autosaves every 30 days.</p>`;
