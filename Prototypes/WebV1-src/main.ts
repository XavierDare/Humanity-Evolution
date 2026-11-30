import './style.css';
import { newGame, SITE_MAP, log, type GameState } from './sim/state';
import { tick, startResearch, claim, relocateHQ } from './sim/sim';
import { cancelQueue, canBuildHere, canBuildUnit, demolish, enqueue } from './sim/economy';
import { deleteRoute } from './sim/logistics';
import { envoyCost, invade, sendEnvoy, signAccord, survey, canPatrol } from './sim/factions';
import { BUILDING_MAP } from './data/buildings';
import { SYSTEM_MAP } from './data/galaxy';
import { MapView } from './ui/map';
import { HELP_HTML, renderPanel, renderTopBar, type Tab, type UIState } from './ui/panels';
import { RouteDialog } from './ui/routeDialog';
import { unitsFree } from './sim/state';

const SAVE_KEY = 'terra-ascendant-save';
const SPEEDS = [0, 1, 3, 8, 20]; // days per second

let s: GameState = loadAutosave() ?? freshGame();
let speed = 1;
const ui: UIState = { tab: 'overview', selected: { type: 'site', id: 'cheyenne' }, view: 'terra' };

function freshGame() {
  const g = newGame();
  log(g, 'Day 0. The Vharr fleet is gone, but Terra is a graveyard. 12,000 survivors remain in Cheyenne Deep. Keep them alive.', 'story');
  log(g, 'Tip: open the Overview tab for your objective, click a site to manage it, and use Logistics to move resources between sites.', 'info');
  return g;
}

function loadAutosave(): GameState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function save(quiet = false) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); if (!quiet) toast('Game saved.'); }
  catch { if (!quiet) toast('Save failed (storage unavailable).', false); }
}

// ------------------------------------------------------------ DOM
document.body.innerHTML = `
  <div id="topbar"></div>
  <div id="main">
    <div id="mapwrap">
      <div id="viewtabs"></div>
      <canvas id="map"></canvas>
    </div>
    <div id="side">
      <div id="tabs"></div>
      <div id="panel"></div>
    </div>
  </div>
  <div id="ticker"></div>
  <div id="modal"></div>
  <div id="help" class="overlay"><div class="dialog">${HELP_HTML}<div class="row end"><button data-close>Close</button></div></div></div>
  <div id="confirm" class="overlay"></div>
  <div id="toasts"></div>
  <input type="file" id="loadfile" accept=".json" style="display:none">
`;
const $ = (id: string) => document.getElementById(id)!;
const map = new MapView($('map') as HTMLCanvasElement);
const dialog = new RouteDialog(() => s, (msg, ok) => { toast(msg, ok); refresh(true); });

map.onSelect = sel => { ui.selected = sel; map.selected = sel; ui.tab = 'site'; refresh(true); };
map.onView = v => setView(v);
map.selected = ui.selected;

function setView(v: string) {
  ui.view = v; map.view = v; map.hover = null;
  refresh(true);
}

/** In-game confirmation dialog (native confirm() is unavailable in some embeds). */
function askConfirm(text: string, okLabel: string, onOk: () => void) {
  const el = $('confirm');
  el.innerHTML = `<div class="dialog small-dialog"><p></p><div class="row end"><button data-c="no">Cancel</button><button data-c="yes" class="primary"></button></div></div>`;
  el.querySelector('p')!.textContent = text;
  el.querySelector('[data-c="yes"]')!.textContent = okLabel;
  el.classList.add('open');
  el.onclick = e => {
    const c = (e.target as HTMLElement).closest('[data-c]') as HTMLElement | null;
    if (!c && e.target !== el) return;
    el.classList.remove('open');
    if (c?.dataset.c === 'yes') onOk();
    refresh(true);
  };
}

function toast(msg: string, ok = true) {
  const el = document.createElement('div');
  el.className = 'toast ' + (ok ? 'ok' : 'err');
  el.textContent = msg;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

const TABS: [Tab, string][] = [['overview', 'Overview'], ['site', 'Site'], ['logistics', 'Logistics'], ['military', 'Security'], ['research', 'Research'], ['xenos', 'Xenos'], ['log', 'Log']];

let lastPanel = '', lastTop = '', lastTabs = '', lastViews = '';
function refresh(force = false) {
  const top = renderTopBar(s, speed);
  if (top !== lastTop) { $('topbar').innerHTML = top; lastTop = top; }
  const tabs = TABS.map(([t, l]) => `<button data-act="tab" data-id="${t}" class="${ui.tab === t ? 'on' : ''}">${l}</button>`).join('');
  if (tabs !== lastTabs) { $('tabs').innerHTML = tabs; lastTabs = tabs; }
  const views: [string, string][] = [['terra', 'Terra']];
  if (s.research.done.includes('p_thrusters') || s.projects.length) views.push(['sol', 'Sol System']);
  if (s.research.done.includes('p_ftl')) views.push(['galaxy', 'Galaxy']);
  if (!['terra', 'sol', 'galaxy'].includes(ui.view)) views.push([ui.view, SYSTEM_MAP[ui.view]?.name ?? ui.view]);
  const vt = views.map(([v, l]) => `<button data-act="view" data-id="${v}" class="${ui.view === v ? 'on' : ''}">${l}</button>`).join('');
  if (vt !== lastViews) { $('viewtabs').innerHTML = vt; lastViews = vt; }
  const panelEl = $('panel');
  const active = document.activeElement;
  if (!force && active && panelEl.contains(active) && (active.tagName === 'INPUT' || active.tagName === 'SELECT')) return;
  const html = renderPanel(s, ui);
  if (html !== lastPanel || force) {
    const scroll = panelEl.scrollTop;
    panelEl.innerHTML = html; lastPanel = html;
    panelEl.scrollTop = scroll;
  }
  const last = s.log[s.log.length - 1];
  $('ticker').innerHTML = s.log.slice(-2).reverse().map((l, i) => `<div class="l-${l.kind}" style="opacity:${1 - i * 0.3}">D${Math.floor(l.day)} · ${l.text.replace(/</g, '&lt;')}</div>`).join('');
  void last;
}

// ------------------------------------------------------------ actions
document.addEventListener('click', e => {
  const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
  if (!el || (el as HTMLButtonElement).disabled) return;
  if ($('modal').contains(el)) return;
  const act = el.dataset.act!, id = el.dataset.id ?? '', arg = el.dataset.arg ?? '';
  const res = (err: string | null | undefined, okMsg?: string) => { if (err) toast(err, false); else if (okMsg) toast(okMsg); };
  switch (act) {
    case 'tab': ui.tab = id as Tab; break;
    case 'speed': speed = Number(id); break;
    case 'view': setView(id); break;
    case 'select': ui.selected = { type: 'site', id }; map.selected = ui.selected; ui.tab = 'site';
      setView(SITE_MAP[id].view); break;
    case 'claim': res(claim(s, id)); break;
    case 'relocate': res(relocateHQ(s, id)); break;
    case 'build': {
      const err = canBuildHere(s, id, BUILDING_MAP[arg]);
      if (err) res(err); else { enqueue(s, id, 'building', arg); res(null, `${BUILDING_MAP[arg].name} queued.`); }
      break;
    }
    case 'buildunit': { const err = canBuildUnit(s, id, arg); if (err) res(err); else enqueue(s, id, 'unit', arg); break; }
    case 'cancelq': cancelQueue(s, id, Number(arg)); break;
    case 'demolish': askConfirm(`Demolish one ${BUILDING_MAP[arg].name}? You get 40% of its cost back.`, 'Demolish', () => demolish(s, id, arg)); break;
    case 'research': res(startResearch(s, id)); break;
    case 'queue': {
      const q = s.research.queue;
      if (q.includes(id)) s.research.queue = q.filter(x => x !== id); else q.push(id);
      break;
    }
    case 'unqueue': s.research.queue = s.research.queue.filter(x => x !== id); break;
    case 'newroute': dialog.open(arg ? (SITE_MAP[arg].faction || !s.sites[arg].owned ? { to: arg } : { from: arg }) : {}); break;
    case 'editroute': { const r = s.routes.find(x => x.id === Number(id)); if (r) dialog.open({ edit: r }); break; }
    case 'toggleroute': { const r = s.routes.find(x => x.id === Number(id)); if (r) r.active = !r.active; break; }
    case 'delroute': askConfirm('Delete this route? Cargo in transit returns to its origin.', 'Delete route', () => deleteRoute(s, Number(id))); break;
    case 'patrol': {
      const [unit, d] = arg.split(':'); const delta = Number(d);
      if (!canPatrol(id, unit)) break;
      const p = (s.patrols[id] ??= {});
      if (delta > 0 && unitsFree(s, unit) > 0) p[unit] = (p[unit] ?? 0) + 1;
      if (delta < 0 && (p[unit] ?? 0) > 0) p[unit]--;
      break;
    }
    case 'envoy': res(sendEnvoy(s, id)); void envoyCost; break;
    case 'accord': res(signAccord(s, id)); break;
    case 'invade': askConfirm('Launch the invasion? Other civilizations will remember this, and a failed attack costs ships.', 'Invade', () => res(invade(s, id))); break;
    case 'survey': res(survey(s, id)); break;
    case 'save': save(); break;
    case 'load': ($('loadfile') as HTMLInputElement).click(); break;
    case 'newgame': askConfirm('Start a new game? Progress since your last save will be lost.', 'New game', () => { s = freshGame(); setView('terra'); ui.selected = { type: 'site', id: 'cheyenne' }; map.selected = ui.selected; }); break;
    case 'help': $('help').classList.add('open'); break;
  }
  refresh(true);
});
// Export/import save files (Save button also downloads a file on shift-click)
$('topbar').addEventListener('contextmenu', e => {
  const b = (e.target as HTMLElement).closest('[data-act="save"]');
  if (!b) return;
  e.preventDefault();
  const blob = new Blob([JSON.stringify(s)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `terra-ascendant-day${Math.floor(s.day)}.json`; a.click();
});
$('loadfile').addEventListener('change', async e => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  try { s = JSON.parse(await f.text()); toast('Save file loaded.'); refresh(true); } catch { toast('Invalid save file', false); }
});
$('help').addEventListener('click', e => { if ((e.target as HTMLElement).matches('[data-close], .overlay')) $('help').classList.remove('open'); });

// Load button: if a local save exists offer it, otherwise open a file
const origLoad = () => {
  const g = loadAutosave();
  if (g) { s = g; toast('Loaded last save.'); refresh(true); } else ($('loadfile') as HTMLInputElement).click();
};
document.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest('[data-act="load"]');
  if (b) { e.stopImmediatePropagation(); origLoad(); }
}, true);

document.addEventListener('keydown', e => {
  if ((e.target as HTMLElement).matches('input, select, textarea')) return;
  if (e.key === ' ') { speed = speed ? 0 : 1; e.preventDefault(); }
  if (e.key >= '1' && e.key <= '4') speed = Number(e.key);
  if (e.key === 'Escape') { dialog.close(); $('help').classList.remove('open'); $('confirm').classList.remove('open'); }
  if (e.key === 'Tab') {
    e.preventDefault();
    const order = ['terra', 'sol', 'galaxy'].filter(v => v === 'terra' || (v === 'sol' && (s.research.done.includes('p_thrusters') || s.projects.length)) || (v === 'galaxy' && s.research.done.includes('p_ftl')));
    setView(order[(order.indexOf(ui.view) + 1) % order.length] ?? 'terra');
  }
  refresh(true);
});

// ------------------------------------------------------------ loop
let acc = 0, lastT = performance.now(), lastUi = 0, lastSaveDay = Math.floor(s.day);
function frame(now: number) {
  const dt = Math.min(0.25, (now - lastT) / 1000);
  lastT = now;
  if (!dialog.draft) {
    acc += dt * SPEEDS[speed];
    let steps = 0;
    while (acc >= 1 && steps < 20) { tick(s, 1); acc -= 1; steps++; }
    if (steps >= 20) acc = 0;
  }
  map.draw(s);
  if (now - lastUi > 250) { refresh(); lastUi = now; }
  if (s.day - lastSaveDay >= 30) { save(true); lastSaveDay = Math.floor(s.day); }
  requestAnimationFrame(frame);
}
// Prime stats so the first frame shows real numbers
if (s.day === 0) tick(s, 0);
refresh(true);
requestAnimationFrame(frame);
let seenHelp = false;
try { seenHelp = !!localStorage.getItem('terra-ascendant-seen-help'); localStorage.setItem('terra-ascendant-seen-help', '1'); } catch { /* storage unavailable */ }
if (!seenHelp) $('help').classList.add('open');

// expose for debugging / tests
(window as any).game = { get state() { return s; }, tick: (n = 1) => { for (let i = 0; i < n; i++) tick(s, 1); refresh(true); } };
