import './style.css';
import { UNIT_MAP } from './data/units';
import { BUILDING_MAP } from './data/buildings';
import { hexDist, neighbors, type Hex } from './world/hex';
import { getSurface, type BodyDef } from './world/gen';
import { isHostile, settlementAt, settlementById, uni, unitById, unitsAt, type GameState } from './sim/state';
import { newGame, endTurn, startResearch, hqOf, OWNER_NAME } from './sim/turn';
import { attackHex, foundSettlement, killUnit, moveUnitTo, orderJump, orderTransit, pathTo, reachableHexes, spaceAttack } from './sim/units';
import { canPlace, cancelQueue, enqueueUnit, foundStation, placeBuilding, validHexes } from './sim/economy';
import { deleteRoute, reassignConvoy } from './sim/logistics';
import { declareWar, sendEnvoy, signAccord } from './sim/diplomacy';
import { isExplored } from './sim/fog';
import { Engine, type Pick, type ViewRef } from './render/engine';
import { HELP_HTML, hexTooltip, panel, topBar, type Sel, type Tab } from './ui/panels';
import { RouteDialog } from './ui/routeDialog';

const SAVE_KEY = 'humanity-evolution-save';
let s: GameState = load() ?? newGame();
let sel: Sel = null;
let tab: Tab = 'overview';
let placing: { st: number; b: string } | null = null;
let landing: number | null = null;

function load(): GameState | null {
  try { const raw = localStorage.getItem(SAVE_KEY); const g = raw ? JSON.parse(raw) : null; return g?.version === 2 ? g : null; } catch { return null; }
}
function save(quiet = false) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); if (!quiet) toast('Game saved.'); } catch { if (!quiet) toast('Could not save (browser storage unavailable).', false); }
}

document.body.innerHTML = `
  <div id="top"></div>
  <div id="main">
    <div id="viewport"><div id="labels"></div><div id="crumbs"></div><div id="phase"></div><div id="tip"></div><div id="modebar"></div></div>
    <div id="side"><div id="tabs"></div><div id="panel"></div></div>
  </div>
  <div id="modal"></div>
  <div id="confirm" class="overlay"></div>
  <div id="help" class="overlay"><div class="dialog">${HELP_HTML}<div class="row end"><button data-close>Start playing</button></div></div></div>
  <div id="toasts"></div>`;
const $ = (id: string) => document.getElementById(id)!;
const engine = new Engine($('viewport'), $('labels'));
const dialog = new RouteDialog(() => s, msg => { toast(msg); refresh(); });

function toast(msg: string, ok = true) {
  const el = document.createElement('div'); el.className = 'toast ' + (ok ? 'ok' : 'err'); el.textContent = msg;
  $('toasts').appendChild(el); setTimeout(() => el.remove(), 3500);
}
function askConfirm(text: string, okLabel: string, onOk: () => void) {
  const el = $('confirm');
  el.innerHTML = `<div class="dialog small-dialog"><p></p><div class="row end"><button data-c="no">Cancel</button><button data-c="yes" class="primary"></button></div></div>`;
  el.querySelector('p')!.textContent = text; el.querySelector('[data-c="yes"]')!.textContent = okLabel;
  el.classList.add('open');
  el.onclick = e => { const c = (e.target as HTMLElement).closest('[data-c]') as HTMLElement | null; if (!c && e.target !== el) return; el.classList.remove('open'); if (c?.dataset.c === 'yes') onOk(); refresh(); };
}

// ------------------------------------------------------------ views
function setView(v: ViewRef) {
  engine.setView(s, v);
  placing = null; landing = null;
  refresh();
}
function crumbs() {
  const U = uni(s), v = engine.view;
  const parts: string[] = [];
  const b = (kind: string, id: string, label: string, on: boolean) => `<button class="${on ? 'on' : ''}" data-act="view" data-arg="${kind}|${id}">${label}</button>`;
  if (s.research.done.includes('p_ftl') || s.exploredSystems.length > 1) parts.push(b('galaxy', '', 'Galaxy', v.kind === 'galaxy'));
  const sys = v.kind === 'galaxy' ? null : v.kind === 'system' ? v.id : U.bodies[v.id].system;
  if (sys) parts.push(b('system', sys, U.systems[sys].name, v.kind === 'system'));
  else parts.push(b('system', 'sol', 'Sol', false));
  if (v.kind === 'orbit' || v.kind === 'surface') {
    const body = U.bodies[v.id];
    parts.push(b('orbit', body.id, `${body.name} orbit`, v.kind === 'orbit'));
    if (body.w) parts.push(b('surface', body.id, `${body.name} surface`, v.kind === 'surface'));
  }
  const hq = hqOf(s);
  return parts.join('<span class="sep">›</span>') + `<span class="sep"> </span>` + b('surface', hq.orbital ? 'sol:terra' : hq.body, '⌂ Home', false);
}

// ------------------------------------------------------------ selection & orders
function selectedUnit() { return sel?.kind === 'unit' ? unitById(s, sel.id) : undefined; }

function updateOverlays() {
  const u = selectedUnit();
  engine.selectedUnit = u?.id ?? null;
  if (placing) {
    const st = settlementById(s, placing.st)!;
    engine.showPlacement(validHexes(s, st, BUILDING_MAP[placing.b]), st.body);
    return;
  }
  if (landing != null && engine.view.kind === 'surface') {
    const b = uni(s).bodies[engine.view.id];
    const list: Hex[] = [];
    for (let r = 0; r < b.h; r++) for (let c = 0; c < b.w; c++) if (isExplored(s, b.id, c, r) && !foundErr(b, c, r)) list.push({ c, r });
    engine.showPlacement(list, b.id);
    return;
  }
  if (u && u.owner === 'player' && u.loc.k === 'surf' && u.route == null && u.escortOf == null) {
    const b = uni(s).bodies[u.loc.body];
    const reach = [...reachableHexes(s, u).keys()].map(k => ({ c: k % b.w, r: Math.floor(k / b.w) })).filter(h => h.c !== (u.loc as any).c || h.r !== (u.loc as any).r);
    const d = UNIT_MAP[u.type];
    const atk = !u.acted && d.atk + d.nrg > 0 ? neighbors(u.loc.c, u.loc.r, b.w, b.h).filter(h => unitsAt(s, b.id, h.c, h.r).some(o => isHostile(s, 'player', o.owner)) || (settlementAt(s, b.id, h.c, h.r) && isHostile(s, 'player', settlementAt(s, b.id, h.c, h.r)!.owner))) : [];
    engine.showReach(u.mp > 0 ? reach : [], atk, b.id);
  } else engine.showReach([], [], '');
}
function foundErr(b: BodyDef, c: number, r: number) {
  return foundSettlementCheck(b.id, c, r);
}
import { canFoundAt } from './sim/units';
const foundSettlementCheck = (body: string, c: number, r: number) => canFoundAt(s, body, c, r);

const NAMES = ['Ironvale', 'Saltreach', 'Glassford', 'New Denver', 'Hope Station', 'Redwater', 'Cinder Gap', 'Last Light', 'Fallowmere', 'Kestrel Point', 'Ashby', 'Tycho Base', 'Ares Landing', 'Frostholm', 'Meridian', 'Coldwell', 'Sentinel', 'Brightwater', 'Novaya', 'Port Ceres'];
const nextName = () => NAMES[s.settlements.filter(x => x.owner === 'player').length % NAMES.length] + (s.settlements.filter(x => x.owner === 'player').length >= NAMES.length ? ' II' : '');

engine.onPick = (p: Pick | null, button: number) => {
  if (engine.busy) return;
  const hexOf = (q: Pick | null): { body: string; c: number; r: number } | null => {
    if (!q) return null;
    if (q.kind === 'hex') return q;
    if (q.kind === 'unit') { const u = unitById(s, q.id); if (u?.loc.k === 'surf') return { body: u.loc.body, c: u.loc.c, r: u.loc.r }; }
    return null;
  };
  // building placement
  if (placing) {
    const h = hexOf(p) ?? (p?.kind === 'settlement' ? null : null);
    const st = settlementById(s, placing.st)!;
    if (h && h.body === st.body) {
      const err = placeBuilding(s, st, placing.b, h.c, h.r);
      if (err) toast(err, false); else { toast(`${BUILDING_MAP[placing.b].name} under construction.`); placing = null; sel = { kind: 'settlement', id: st.id }; }
    } else placing = null;
    return refresh();
  }
  if (landing != null) {
    const h = hexOf(p); const u = unitById(s, landing);
    if (h && u) { const err = foundSettlement(s, u, h.body, h.c, h.r, nextName()); if (err) toast(err, false); else { landing = null; const st = s.settlements[s.settlements.length - 1]; sel = { kind: 'settlement', id: st.id }; } }
    else landing = null;
    return refresh();
  }
  // orders for the selected surface unit
  const u = selectedUnit();
  const h = hexOf(p);
  if (u && u.owner === 'player' && u.loc.k === 'surf' && h && h.body === u.loc.body && u.route == null && u.escortOf == null && (h.c !== u.loc.c || h.r !== u.loc.r)) {
    const hostile = unitsAt(s, h.body, h.c, h.r).some(o => isHostile(s, 'player', o.owner)) || (settlementAt(s, h.body, h.c, h.r) && isHostile(s, 'player', settlementAt(s, h.body, h.c, h.r)!.owner));
    const reach = reachableHexes(s, u);
    const b = uni(s).bodies[h.body];
    const inReach = reach.has(h.r * b.w + h.c);
    if (hostile && hexDist(u.loc, h) === 1) { const err = attackHex(s, u, h.c, h.r); if (err) toast(err, false); return refresh(); }
    if (inReach || button === 2 || (p?.kind === 'hex' && isExplored(s, h.body, h.c, h.r) && !hostile)) {
      if (!inReach && button !== 2 && p?.kind !== 'hex') { /* fallthrough to select */ }
      else { const err = moveUnitTo(s, u, h); if (err) toast(err, false); return refresh(); }
    }
  }
  // selection
  if (!p) { sel = null; return refresh(); }
  if (p.kind === 'unit') sel = { kind: 'unit', id: p.id };
  else if (p.kind === 'settlement') sel = { kind: 'settlement', id: p.id };
  else if (p.kind === 'hex') {
    const own = unitsAt(s, p.body, p.c, p.r).filter(x => x.owner === 'player');
    const st = settlementAt(s, p.body, p.c, p.r);
    if (own.length) { const cur = selectedUnit(); const i = cur ? own.findIndex(x => x.id === cur.id) : -1; sel = { kind: 'unit', id: own[(i + 1) % own.length].id }; }
    else if (st && isExplored(s, p.body, p.c, p.r)) sel = { kind: 'settlement', id: st.id };
    else sel = p;
  } else if (p.kind === 'body') {
    if (engine.view.kind === 'orbit' && engine.view.id === p.id) { const b = uni(s).bodies[p.id]; if (b.w) return setView({ kind: 'surface', id: p.id }); }
    if (sel?.kind === 'body' && sel.id === p.id) return setView({ kind: 'orbit', id: p.id });
    sel = p;
  } else if (p.kind === 'system') {
    if (sel?.kind === 'system' && sel.id === p.id && s.exploredSystems.includes(p.id)) return setView({ kind: 'system', id: p.id });
    sel = p;
  }
  tab = 'select';
  refresh();
};

engine.onHover = p => {
  const tip = $('tip');
  if (!p || engine.busy) { tip.style.display = 'none'; engine.showPath(null, ''); return; }
  let text = '';
  if (p.kind === 'hex') {
    text = hexTooltip(s, p.body, p.c, p.r);
    const u = selectedUnit();
    if (u && u.owner === 'player' && u.loc.k === 'surf' && u.loc.body === p.body && !placing && u.route == null) engine.showPath(pathTo(s, u, p), p.body);
  } else if (p.kind === 'unit') { const u = unitById(s, p.id); if (u) text = `${UNIT_MAP[u.type].name} · ${OWNER_NAME(s, u.owner)} · HP ${u.hp}`; }
  else if (p.kind === 'settlement') { const st = settlementById(s, p.id); if (st) text = `${st.name} · ${OWNER_NAME(s, st.owner)}`; }
  else if (p.kind === 'body') text = uni(s).bodies[p.id].name + (engine.view.kind === 'orbit' && engine.view.id === p.id && uni(s).bodies[p.id].w ? ' — click to land' : ' — double-click for orbit view');
  else if (p.kind === 'system') text = uni(s).systems[p.id].name + (s.exploredSystems.includes(p.id) ? ' — double-click to enter' : ' (uncharted)');
  tip.textContent = text; tip.style.display = text ? 'block' : 'none';
};
$('viewport').addEventListener('pointermove', e => { const r = $('viewport').getBoundingClientRect(); $('tip').style.transform = `translate(${e.clientX - r.left + 14}px, ${e.clientY - r.top + 14}px)`; });

let phaseOwner: string | null = null;
engine.onPhase = o => {
  phaseOwner = o;
  const el = $('phase');
  if (!o || o === 'upkeep' || o === 'player') { el.style.display = 'none'; return; }
  el.textContent = `${OWNER_NAME(s, o)} are moving…`;
  el.style.display = 'block';
};

// ------------------------------------------------------------ UI actions
document.addEventListener('click', e => {
  const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
  if (!el || (el as HTMLButtonElement).disabled || $('modal').contains(el)) return;
  const act = el.dataset.act!, id = el.dataset.id ?? '', arg = el.dataset.arg ?? '';
  const res = (err: string | null | undefined, ok?: string) => { if (err) toast(err, false); else if (ok) toast(ok); };
  const st = () => settlementById(s, Number(id))!;
  const un = () => unitById(s, Number(id))!;
  switch (act) {
    case 'tab': tab = id as Tab; break;
    case 'endturn': doEndTurn(); return;
    case 'view': { const [k, v] = arg.split('|'); setView(k === 'galaxy' ? { kind: 'galaxy', id: '' } : { kind: k as any, id: v }); return; }
    case 'viewsys': setView({ kind: 'system', id: arg }); return;
    case 'vieworbit': setView({ kind: 'orbit', id: arg }); return;
    case 'viewsurf': { const x = id ? settlementById(s, Number(id)) : null; setView({ kind: 'surface', id: arg }); if (x) engine.focusHex(x.body, x); return; }
    case 'selst': { const x = st(); sel = { kind: 'settlement', id: x.id }; tab = 'select'; if (!x.orbital) { if (engine.view.kind !== 'surface' || engine.view.id !== x.body) setView({ kind: 'surface', id: x.body }); engine.focusHex(x.body, x); } else setView({ kind: 'orbit', id: x.body }); break; }
    case 'selunit': { const u = un(); sel = { kind: 'unit', id: u.id }; tab = 'select'; gotoUnit(u.id); break; }
    case 'goto': { const at = JSON.parse(arg); if (engine.view.kind !== 'surface' || engine.view.id !== at.body) setView({ kind: 'surface', id: at.body }); engine.focusHex(at.body, at); sel = { kind: 'hex', ...at }; tab = 'select'; break; }
    case 'place': { placing = { st: Number(id), b: arg }; const x = st(); if (!x.orbital) { if (engine.view.kind !== 'surface' || engine.view.id !== x.body) setView({ kind: 'surface', id: x.body }); placing = { st: Number(id), b: arg }; engine.focusHex(x.body, x); }
      else { res(placeBuilding(s, x, arg, 0, 0), `${BUILDING_MAP[arg].name} under construction.`); placing = null; } tab = 'select'; break; }
    case 'cancelplace': placing = null; break;
    case 'train': res(enqueueUnit(s, st(), arg)); break;
    case 'cancelq': cancelQueue(s, st(), Number(arg)); break;
    case 'makehq': s.hq = Number(id); toast('Headquarters moved.'); break;
    case 'foundstation': res(foundStation(s, st(), `${uni(s).bodies[st().body].name} Station`)); break;
    case 'found': { const u = un(); if (u.loc.k === 'surf') { const err = foundSettlement(s, u, u.loc.body, u.loc.c, u.loc.r, nextName()); res(err); if (!err) sel = { kind: 'settlement', id: s.settlements[s.settlements.length - 1].id }; } break; }
    case 'landmode': { const u = un(); if (u.loc.k === 'orbit') { setView({ kind: 'surface', id: u.loc.body }); landing = u.id; toast('Click a green hex to land the colony.'); } break; }
    case 'flyto': res(orderTransit(s, un(), arg)); break;
    case 'jumpto': res(orderJump(s, un(), arg)); break;
    case 'spaceattack': res(spaceAttack(s, un(), unitById(s, Number(arg))!)); break;
    case 'skip': { const u = un(); u.mp = 0; u.dest = undefined; break; }
    case 'cancelmove': un().dest = undefined; break;
    case 'unescort': un().escortOf = undefined; break;
    case 'disband': { const u = un(); askConfirm(`Disband ${UNIT_MAP[u.type].name}?`, 'Disband', () => { killUnit(s, u); sel = null; }); return; }
    case 'research': res(startResearch(s, id)); break;
    case 'queue': { const q = s.research.queue; s.research.queue = q.includes(id) ? q.filter(x => x !== id) : [...q, id]; break; }
    case 'unqueue': s.research.queue = s.research.queue.filter(x => x !== id); break;
    case 'newroute': dialog.open(arg ? { to: Number(arg) } : id ? { from: Number(id) } : {}); return;
    case 'editroute': dialog.open({ edit: Number(id) }); return;
    case 'toggleroute': { const r = s.routes.find(x => x.id === Number(id)); if (r) r.active = !r.active; break; }
    case 'delroute': askConfirm('Delete this route? Its convoy becomes idle and its cargo returns home.', 'Delete', () => deleteRoute(s, Number(id))); return;
    case 'refill': { const r = s.routes.find(x => x.id === Number(id))!; res(reassignConvoy(s, r, r.n), 'Convoy reassigned.'); break; }
    case 'selconvoy': { const r = s.routes.find(x => x.id === Number(id)); if (r?.convoy != null) { sel = { kind: 'unit', id: r.convoy }; tab = 'select'; gotoUnit(r.convoy); } break; }
    case 'envoy': res(sendEnvoy(s, id)); break;
    case 'accord': res(signAccord(s, id)); break;
    case 'war': askConfirm('Declare war? Their forces will attack our units and settlements.', 'Declare war', () => declareWar(s, id)); return;
    case 'save': save(); break;
    case 'load': { const g = load(); if (g) { s = g; sel = null; setView({ kind: 'surface', id: hqOf(s).orbital ? 'sol:terra' : hqOf(s).body }); toast('Loaded.'); } else toast('No saved game.', false); return; }
    case 'newgame': askConfirm('Start a new game? Progress since your last save will be lost.', 'New game', () => { s = newGame(); sel = null; setView({ kind: 'surface', id: 'sol:terra' }); }); return;
    case 'help': $('help').classList.add('open'); break;
  }
  refresh();
});
$('help').addEventListener('click', e => { if ((e.target as HTMLElement).matches('[data-close], .overlay')) $('help').classList.remove('open'); });

function gotoUnit(id: number) {
  const u = unitById(s, id); if (!u) return;
  const U = uni(s), l = u.loc;
  if (l.k === 'surf') { if (engine.view.kind !== 'surface' || engine.view.id !== l.body) setView({ kind: 'surface', id: l.body }); engine.focusHex(l.body, l); }
  else if (l.k === 'orbit') { if (engine.view.kind !== 'orbit' || engine.view.id !== l.body) setView({ kind: 'orbit', id: l.body }); }
  else if (l.k === 'transit') setView({ kind: 'system', id: l.system });
  else setView({ kind: 'galaxy', id: '' });
  void U;
}

function doEndTurn() {
  if (engine.busy || s.victory || s.defeat) return;
  placing = null; landing = null;
  endTurn(s);
  if (s.turn % 5 === 0) save(true);
  refresh();
}

window.addEventListener('keydown', e => {
  if ((e.target as HTMLElement).matches('input, select, textarea')) return;
  if (e.key === 'Enter') doEndTurn();
  if (e.key === 'Escape') { placing = null; landing = null; sel = null; dialog.close(); $('help').classList.remove('open'); refresh(); }
  if (e.key === ' ' && engine.busy) { engine.skipAnimations(); e.preventDefault(); }
});

// ------------------------------------------------------------ refresh loop
let last = { top: '', tabs: '', panel: '', crumbs: '', mode: '' };
function refresh() {
  engine.sync(s);
  updateOverlays();
  const top = topBar(s, engine.busy);
  if (top !== last.top) { $('top').innerHTML = top; last.top = top; }
  const TABS: [Tab, string][] = [['select', 'Selected'], ['overview', 'Overview'], ['research', 'Research'], ['logistics', 'Logistics'], ['factions', 'Xenos'], ['log', 'Log']];
  const tabs = TABS.map(([t, l]) => `<button data-act="tab" data-id="${t}" class="${tab === t ? 'on' : ''}">${l}</button>`).join('');
  if (tabs !== last.tabs) { $('tabs').innerHTML = tabs; last.tabs = tabs; }
  const cr = crumbs();
  if (cr !== last.crumbs) { $('crumbs').innerHTML = cr; last.crumbs = cr; }
  const mode = placing ? `Placing ${BUILDING_MAP[placing.b].name}: click a green hex · Esc to cancel` : landing != null ? 'Choose a landing site: click a green hex · Esc to cancel' : '';
  if (mode !== last.mode) { $('modebar').textContent = mode; $('modebar').style.display = mode ? 'block' : 'none'; last.mode = mode; }
  const p = $('panel');
  const a = document.activeElement;
  if (a && p.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'SELECT')) return;
  const html = panel(s, tab, sel, placing);
  if (html !== last.panel) { const sc = p.scrollTop; p.innerHTML = html; p.scrollTop = sc; last.panel = html; }
}

function loop() {
  engine.frame();
  requestAnimationFrame(loop);
}
setView({ kind: 'surface', id: 'sol:terra' });
setInterval(() => refresh(), 400);
loop();
let seen = false;
try { seen = !!localStorage.getItem('he-seen-help'); localStorage.setItem('he-seen-help', '1'); } catch { /* storage unavailable */ }
if (!seen) $('help').classList.add('open');
(window as any).game = {
  get state() { return s; }, engine, endTurn: () => doEndTurn(), refresh,
  hexScreen(body: string, c: number, r: number) {
    const v = engine.hexPos(body, { c, r }).project(engine.camera);
    const rect = engine.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + (v.x * 0.5 + 0.5) * rect.width, y: rect.top + (-v.y * 0.5 + 0.5) * rect.height };
  },
};
void getSurface; void canPlace; void phaseOwner;
