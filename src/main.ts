import './style.css';
import { UNIT_MAP } from './data/units';
import { BUILDING_MAP } from './data/buildings';
import { FACTIONS, FACTION_MAP } from './data/factions';
import { TECH_MAP } from './data/techs';
import { hexDist, hexesInRange, neighbors, type Hex } from './world/hex';
import { getSurface, tileAt } from './world/gen';
import { TERRAIN, FEATURE_INFO, yieldText } from './world/terrain';
import { DIFFICULTY, PACE, type Difficulty, type Pace, type LogEntry, isHostile, migrate, settlementAt, settlementById, uni, unitById, unitsAt, type GameState, type Unit } from './sim/state';
import { newGame, endTurn, startResearch, researchable, hqOf, OWNER_NAME, OBJECTIVES } from './sim/turn';
import { boardCarrier, razeLair, unloadCarrier, refitUnit, attackHex, autoExplore, canFoundAt, clearOrders, foundSettlement, killUnit, moveCost, orderJump, orderTransit, pathTo, queueMove, reachableHexes, spaceAttack, unitLabel } from './sim/units';
import { findPath } from './world/hex';
import { autoImprove, footprint, poolNetworks, cancelQueue, engineerBusy, enqueueUnit, foundStation, placeBuilding, startImprovement, validHexes } from './sim/economy';
import { deleteRoute, reassignConvoy } from './sim/logistics';
import { answerProposal, declareWar, demandSubmission, formAlliance, leaveAlliance, makePeace, proposalAcceptError, proposalText, proposalTitle, sendEnvoy, signAccord, signTreaty } from './sim/diplomacy';
import { isExplored, tileVisible, unitVisible } from './sim/fog';
import { Engine, OWNER_COLOR, type Pick, type ViewRef } from './render/engine';
import {
  catIcon, cityDrawer, cleanMsg, endTurnCluster, endTurnPrompt, esc, objectiveCard, outliner, paintPopupArt, popupHtml, screenHtml,
  selectionPanel, strip, topBar, tracker, type PopupData, type Sel,
  setTechCat, setQueueMode, soundPanel,
} from './ui/hud';
import { icon } from './ui/icons';
import { setPedia } from './ui/pedia';
import { DEMO, DEMO_TURNS, STORE_URL } from './edition';
import { advanceTutorial, tutorialCard } from './ui/tutorial';
import { buildReport, reportHtml, type Report } from './ui/summary';
import { decide, decisionChoices, decisionText, decisionTitle, offerAmnesty, setCivic } from './sim/society';
import { menuHtml, type MenuPage, type MenuState, type SaveInfo } from './ui/menu';
import { EVENT_MAP, PATHS, PERKS, type EventEffect } from './data/progression';
import { bombard } from './sim/spacewar';
import { SAT_INFO, coverage, debrisAt, deploySatellite, salvageWreck } from './sim/satellites';
import { DEFAULT_LEADER, eventChoiceError, resolveEvent, choosePerk, enactDoctrine, ensureProgression, excavate, excavateError } from './sim/progression';
import { RouteDialog } from './ui/routeDialog';
import { audio, type Env } from './audio/audio';
import { falloutAt } from './sim/fallout';
import { FACTION_MAP as FMAP } from './data/factions';

// ------------------------------------------------------------ save slots
const SAVE_KEY = 'humanity-evolution-save';   // slot 1: also the quick save (and where older versions saved)
const SLOTS: { key: string; label: string; auto: boolean }[] = [
  { key: SAVE_KEY, label: 'Slot 1 (quick save)', auto: false },
  { key: 'humanity-evolution-save-2', label: 'Slot 2', auto: false },
  { key: 'humanity-evolution-save-3', label: 'Slot 3', auto: false },
  ...[0, 1, 2].map(i => ({ key: `humanity-evolution-auto-${i}`, label: `Autosave ${i + 1}`, auto: true })),
];
function readSlot(key: string): GameState | null { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as GameState : null; } catch { return null; } }
function ago(t?: number) {
  if (!t) return null;
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 60 * 24 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString();
}
function slotInfos(): SaveInfo[] {
  return SLOTS.map(x => {
    const g = readSlot(x.key);
    return { ...x, detail: g ? `${g.leader?.name ?? 'Commander'}, turn ${g.turn}, ${DIFFICULTY[g.options?.difficulty ?? 'normal'].name}` : null, when: ago(g?.savedAt) };
  });
}
/** The newest save of all slots (Continue). */
function newestKey(): string | null {
  let best: string | null = null, t = -1;
  for (const x of SLOTS) { const g = readSlot(x.key); if (g && (g.savedAt ?? 0) > t) { t = g.savedAt ?? 0; best = x.key; } }
  return best;
}
let s: GameState = load() ?? newGame();
/** main menu state (null = closed); it opens at start-up over a world rendering behind it */
let menu: MenuState | null = { page: 'main', difficulty: 'normal', pace: 'standard', seed: '', save: saveSummary(), slots: slotInfos(), tutorial: !newestKey(), inGame: false, leader: { ...DEFAULT_LEADER } };
let menuSig = '';
let sel: Sel = null;
let screen: string | null = null;
let cityId: number | null = null;
let cityTab = 'build';
let placing: { st: number; b: string } | null = null;
let landing: number | null = null;
/** satellite being positioned: the next hex clicked on its world parks it there */
let satPlacing: number | null = null;
/** warship choosing a hex to bombard */
let bombing: number | null = null;
const collapsed = new Set<string>(['cv']);
/** the last turn's report (ui/summary.ts) and whether its card is open */
let report: Report | null = null;
let reportOpen = false;
const popups: PopupData[] = [];
let logCursor = s.turn === 1 ? 0 : s.log.length;

function load(key = newestKey()): GameState | null {
  try { const raw = key && localStorage.getItem(key); const g = raw ? migrate(JSON.parse(raw)) : null; if (g) { poolNetworks(g); ensureProgression(g); } return g; } catch { return null; }
}
// ------------------------------------------------------------ phone layout
const LAYOUT_KEY = 'humanity-evolution-layout';
function layoutPref(): 'auto' | 'desktop' | 'phone' {
  try { const v = localStorage.getItem(LAYOUT_KEY); if (v === 'desktop' || v === 'phone') return v; } catch { /* storage blocked */ }
  return 'auto';
}
/** Phone layout: chosen in settings, or automatic on small touch screens. */
function isPhone() {
  const p = layoutPref(); if (p !== 'auto') return p === 'phone';
  const touch = window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window;
  return touch && Math.min(window.innerWidth, window.innerHeight) < 620 || Math.min(window.innerWidth, window.innerHeight) < 500;
}
// ------------------------------------------------------------ graphics quality
const QUALITY_KEY = 'humanity-evolution-quality';
type QualityPref = 'auto' | 'high' | 'balanced' | 'low';
function qualityPref(): QualityPref {
  try { const v = localStorage.getItem(QUALITY_KEY); if (v === 'high' || v === 'balanced' || v === 'low') return v; } catch { /* storage blocked */ }
  return 'auto';
}
function applyQuality() { if (!engine) return; const p = qualityPref(); const q = p === 'auto' ? (isPhone() ? 'balanced' : 'high') : p; if (engine.quality !== q) engine.setQuality(q); }
function applyLayout() {
  const on = isPhone();
  document.body.classList.toggle('phone', on);
  document.body.classList.toggle('portrait', window.innerHeight > window.innerWidth);
  engine?.setTouchMode(on);
  applyQuality();
}
let queueMode = false;
window.addEventListener('resize', () => applyLayout());
window.addEventListener('orientationchange', () => setTimeout(applyLayout, 200));

/** One line describing the saved game for the menu, or null. */
function saveSummary(): string | null {
  try {
    const k = newestKey(); const g = k && readSlot(k); if (!g) return null;
    const d = DIFFICULTY[g.options?.difficulty ?? 'normal'].name;
    return `turn ${g.turn}, ${d}`;
  } catch { return null; }
}
function renderMenu() {
  const el = $('menu');
  document.body.classList.toggle('menu-open', !!menu);
  if (!menu) { if (menuSig) { el.classList.remove('show'); el.innerHTML = ''; menuSig = ''; } return; }
  const settings = `<div class="mm-cat">Interface</div><div class="mm-opts">${(['auto', 'desktop', 'phone'] as const).map(k => `<button class="mm-opt${layoutPref() === k ? ' on' : ''}" data-act="menu-layout" data-id="${k}"><b>${{ auto: 'Automatic', desktop: 'Desktop', phone: 'Phone' }[k]}</b><span>${{ auto: 'Phone layout on small touch screens', desktop: 'Full strategy interface', phone: 'Compact layout with big touch targets' }[k]}</span></button>`).join('')}</div>
    <div class="mm-cat">Graphics</div><div class="mm-opts">${(['auto', 'high', 'balanced', 'low'] as const).map(k => `<button class="mm-opt${qualityPref() === k ? ' on' : ''}" data-act="menu-quality" data-id="${k}"><b>${{ auto: 'Automatic', high: 'High', balanced: 'Balanced', low: 'Low' }[k]}</b><span>${{ auto: 'Balanced on phones, High elsewhere', high: 'Full resolution, soft shadows, glow, busy cities', balanced: 'Lower resolution and shadows, smaller crowds', low: 'For weak devices: no shadows or glow' }[k]}</span></button>`).join('')}</div>
    <div class="mm-cat">Sound</div>${soundPanel()}`;
  const sig = JSON.stringify(menu) + layoutPref() + qualityPref() + JSON.stringify(audio.settings.muted);
  if (sig === menuSig) return;
  menuSig = sig;
  el.innerHTML = menuHtml(menu, settings);
  el.classList.add('show');
}
function openMenu(page: MenuPage = 'main') { menu = { page, difficulty: s.options?.difficulty ?? 'normal', pace: s.options?.pace ?? 'standard', seed: '', save: saveSummary(), slots: slotInfos(), tutorial: false, inGame: true, leader: { ...DEFAULT_LEADER, traits: [...DEFAULT_LEADER.traits] } }; renderMenu(); }
function beginGame(g: GameState, fresh: boolean) {
  s = g; sel = null; cityId = null; screen = null; placing = null; landing = null; popups.length = 0; report = null;
  logCursor = fresh ? 0 : s.log.length;
  menu = null; renderMenu(); goHome(); refresh();
}
/** The name box is re-rendered with the page: read it before every re-render. */
function keepLeaderName() { const el = $('ld-name') as HTMLInputElement | null; if (el && menu) menu.leader.name = el.value; }
function handleMenu(a: string, id: string) {
  if (!menu) return;
  switch (a) {
    case 'menu-new': keepLeaderName(); menu.page = 'new'; break;
    case 'menu-leader': menu.seed = ($('mm-seed') as HTMLInputElement | null)?.value.trim() ?? menu.seed; menu.page = 'leader'; break;
    case 'menu-portrait': keepLeaderName(); menu.leader.portrait = id; break;
    case 'menu-color': keepLeaderName(); menu.leader.color = id; break;
    case 'menu-bg': keepLeaderName(); menu.leader.background = id; break;
    case 'menu-trait': { keepLeaderName(); const t = menu.leader.traits; menu.leader.traits = t.includes(id) ? t.filter(x => x !== id) : [...t, id].slice(-2); break; }
    case 'menu-settings': menu.page = 'settings'; break;
    case 'menu-credits': menu.page = 'credits'; break;
    case 'menu-back': menu.page = 'main'; break;
    case 'menu-diff': menu.difficulty = id as Difficulty; break;
    case 'menu-pace': menu.pace = id as Pace; break;
    case 'menu-tut': menu.tutorial = id === 'on'; break;
    case 'menu-layout': try { localStorage.setItem(LAYOUT_KEY, id); } catch { /* storage blocked */ } applyLayout(); break;
    case 'menu-quality': try { localStorage.setItem(QUALITY_KEY, id); } catch { /* storage blocked */ } applyQuality(); break;
    case 'menu-resume': menu = null; break;
    case 'menu-save': menu.slots = slotInfos(); menu.page = 'save'; break;
    case 'menu-load': menu.slots = slotInfos(); menu.page = 'load'; break;
    case 'menu-saveto': save(false, id); menu.slots = slotInfos(); menu.save = saveSummary(); break;
    case 'menu-delete': try { localStorage.removeItem(id); } catch { /* storage blocked */ } menu.slots = slotInfos(); menu.save = saveSummary(); toast('Save deleted.'); break;
    case 'menu-loadfrom': { const g = load(id); if (g) { beginGame(g, false); toast('Game loaded.'); } else toast('That save could not be read.', false); return; }
    case 'menu-start': {
      keepLeaderName();
      const raw = menu.seed;
      const seed = raw ? (Math.abs(parseInt(raw, 10)) || [...raw].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 2147483647, 7)) : undefined;
      const g = newGame(seed, { difficulty: menu.difficulty, pace: menu.pace }, menu.leader);
      if (menu.tutorial) g.tutorial = { step: 0, t0: g.turn, base: g.nextId };
      beginGame(g, true);
      toast(`New game: ${DIFFICULTY[s.options!.difficulty].name} difficulty, ${PACE[s.options!.pace].name} pace.`);
      return;
    }
    case 'menu-continue': { const g = load(); if (g) { beginGame(g, false); toast('Game loaded.'); } else toast('No saved game found.', false); return; }
  }
  renderMenu();
}
function save(quiet = false, key = SAVE_KEY) {
  s.savedAt = Date.now();
  const label = SLOTS.find(x => x.key === key)?.label ?? 'slot';
  try { localStorage.setItem(key, JSON.stringify(s)); if (!quiet) toast(`Game saved to ${label}.`); } catch { if (!quiet) toast('Could not save: browser storage is full or unavailable.', false); }
}

// Build the UI inside its own root: never replace <body>, because hosts may put our <style> tags there.
const appRoot = document.createElement('div');
appRoot.id = 'app';
document.body.appendChild(appRoot);
appRoot.innerHTML = `
  <div id="viewport"><div id="labels"></div></div>
  <div id="lensveil"><div class="tag"></div></div>
  <div id="topbar"></div><div id="strip"></div>
  <div id="leftcol"><div id="tutorial" class="frame"></div><div id="tracker" class="frame" data-act="screen" data-id="tech"></div><div id="objective" class="frame" data-act="screen" data-id="objectives"></div></div>
  <div id="outliner" class="frame"></div>
  <div id="city" class="frame"></div>
  <div id="selpanel" class="frame"></div>
  <div id="mapctl" class="frame"><div id="modes"></div><div id="lenses"></div><canvas id="minimap" width="568" height="300"></canvas></div>
  <div id="endturn"></div>
  <div id="phase"></div><div id="modebar"></div>
  <div id="screen"><div class="frame" id="scrframe"></div></div>
  <div id="report"></div><div id="notes"></div><div id="popup"></div><div id="modal"></div><div id="confirm"></div><div id="tip"></div><div id="toasts"></div><div id="menu"></div>
  <div id="rotate"><div class="ph"></div><p>Turn your phone sideways</p><span>Humanity Evolution plays in landscape on phones.</span><button class="btn sm" data-act="rotateok">Play upright anyway</button></div>`;
const $ = (id: string) => document.getElementById(id)!;
const engine = new Engine($('viewport'), $('labels'));
const dialog = new RouteDialog(() => s, msg => { toast(msg); refresh(); });

function toast(msg: string, ok = true) {
  if (!ok) audio.play('error', { minGap: 0.3 });
  const el = document.createElement('div'); el.className = 'toast' + (ok ? '' : ' err'); el.textContent = msg;
  $('toasts').appendChild(el); setTimeout(() => el.remove(), 3700);
}
function askConfirm(text: string, okLabel: string, onOk: () => void) {
  const el = $('confirm');
  el.innerHTML = `<div class="dialog frame" style="width:min(440px,92vw)"><div class="head">Confirm</div><div class="body"><p></p><div class="row end"><button class="btn" data-c="no">Cancel</button><button class="btn gold" data-c="yes"></button></div></div></div>`;
  el.querySelector('p')!.textContent = text; el.querySelector('[data-c="yes"]')!.textContent = okLabel;
  el.classList.add('open');
  el.onclick = e => { const c = (e.target as HTMLElement).closest('[data-c]') as HTMLElement | null; if (!c && e.target !== el) return; el.classList.remove('open'); if (c?.dataset.c === 'yes') onOk(); refresh(); };
}

// ------------------------------------------------------------ views
function setView(v: ViewRef) { engine.setView(s, v); placing = null; landing = null; if (bombing != null && (v.kind !== 'surface' || v.id !== (unitById(s, bombing)?.loc as any)?.body)) bombing = null; if (satPlacing != null && (v.kind !== 'surface' || v.id !== (unitById(s, satPlacing)?.loc as any)?.body)) satPlacing = null; audio.setEnvironment(envFor(v)); refresh(); }

// ------------------------------------------------------------ sound
function envFor(v: ViewRef): Env {
  if (v.kind === 'galaxy' || v.kind === 'system' || v.kind === 'orbit') return v.kind;
  const k = uni(s).bodies[v.id]?.kind as string;
  return (['terran', 'ruined', 'ocean', 'jungle', 'desert', 'ice', 'tundra', 'lava', 'barren', 'toxic', 'crystal', 'asteroid'].includes(k) ? k : 'barren') as Env;
}
/**
 * How tense the moment is, 0..1: recent fighting on screen, hostiles closing on our units or settlements in
 * this view, or the forces of a faction we are at war with present here. Above ~0.5 the combat score plays.
 */
function tension() {
  const recent = Math.max(0, 1 - (performance.now() - engine.lastCombat) / 25000);
  let level = recent > 0 ? 0.6 + recent * 0.4 : 0;
  // our forces fought this turn or last, anywhere
  for (let i = s.log.length - 1; i >= 0 && s.log[i].turn >= s.turn - 1; i--) if (s.log[i].kind === 'combat' || s.log[i].text.startsWith('⚠')) { level = Math.max(level, 0.6); break; }
  const v = engine.view, U = uni(s);
  const sysOf = (u: Unit) => u.loc.k === 'surf' || u.loc.k === 'orbit' ? U.bodies[u.loc.body].system : u.loc.k === 'transit' ? u.loc.system : null;
  const viewSys = v.kind === 'galaxy' ? null : v.kind === 'system' ? v.id : U.bodies[v.id].system;
  for (const o of s.units) {
    if (o.owner === 'player' || !isHostile(s, 'player', o.owner) || !unitVisible(s, o)) continue;
    if (v.kind === 'surface') {
      if (o.loc.k !== 'surf' || o.loc.body !== v.id) continue;
      const ol = o.loc;
      // an armed hostile right next to our troops or inside a settlement's footprint
      if (UNIT_MAP[o.type].atk + UNIT_MAP[o.type].nrg <= 0) continue;
      const seaBeast = UNIT_MAP[o.type].cat === 'water';   // can't reach troops or towns on land
      const near = s.units.some(u => u.owner === 'player' && u.route == null && u.loc.k === 'surf' && u.loc.body === ol.body && hexDist(u.loc, ol) <= 1 && (!seaBeast || UNIT_MAP[u.type].cat === 'water' || !!UNIT_MAP[u.type].amphib))
        || (!seaBeast && s.settlements.some(x => x.owner === 'player' && !x.orbital && x.body === ol.body && hexDist(x, ol) <= x.radius));
      if (near) level = Math.max(level, 0.6);
    } else if (viewSys && sysOf(o) === viewSys && (o.name === 'raid' || UNIT_MAP[o.type].atk + UNIT_MAP[o.type].nrg > 0) && UNIT_MAP[o.type].cat !== 'land' && UNIT_MAP[o.type].cat !== 'infantry' && UNIT_MAP[o.type].cat !== 'water') level = Math.max(level, 0.7);
    // open war with a known faction whose forces are here
    const f = s.factions[o.owner];
    if (f?.contacted && f.status === 'war' && FMAP[o.owner] && viewSys && sysOf(o) === viewSys) level = Math.max(level, 0.55);
  }
  return level;
}
let audioUnlocked = false;
const unlockAudio = () => { if (audioUnlocked) return; audioUnlocked = true; audio.unlock(); audio.setEnvironment(envFor(engine.view)); };
document.addEventListener('pointerdown', unlockAudio, true);
document.addEventListener('keydown', unlockAudio, true);
let audioDirty = false;
document.addEventListener('input', e => {
  const el = e.target as HTMLInputElement;
  if (!el.dataset.snd) return;
  audio.set(el.dataset.snd as any, Number(el.value) / 100);
  const v = el.parentElement?.querySelector('.v'); if (v) v.textContent = el.value;
});
function toggleMute() { audio.set('muted', !audio.settings.muted); audioDirty = true; toast(audio.settings.muted ? 'Sound muted (M).' : 'Sound on.'); }
let turnPending = false;
let shownScreen: string | null = null;
function ctx() {
  const U = uni(s), v = engine.view;
  const sys = v.kind === 'galaxy' ? 'sol' : v.kind === 'system' ? v.id : U.bodies[v.id].system;
  const body = v.kind === 'orbit' || v.kind === 'surface' ? v.id : (sel?.kind === 'body' ? sel.id : 'sol:terra');
  return { sys, body };
}
function modesHtml() {
  const U = uni(s), v = engine.view, c = ctx();
  const b = (k: string, id: string, ic: string, name: string, dis = false) => `<button class="btn sm${v.kind === k ? ' on' : ''}" data-act="mode" data-arg="${k}|${id}"${dis ? ' disabled' : ''} data-tip="${esc(`<h4>${name}</h4>`)}">${icon(ic, '', 15)}</button>`;
  const surfBody = U.bodies[c.body].w ? c.body : 'sol:terra';
  return b('galaxy', '', 'galaxy', 'Galaxy map', !(s.research.done.includes('p_ftl') || s.exploredSystems.length > 1))
    + b('system', c.sys, 'system', `${U.systems[c.sys].name} system`) + b('orbit', c.body, 'planet', `${U.bodies[c.body].name} orbit`) + b('surface', surfBody, 'surface', `${U.bodies[surfBody].name} surface`)
    + `<button class="btn sm" data-act="home" data-tip="${esc('<h4>Home</h4>Jump to your capital')}">${icon('star', '', 15)}</button>`;
}
function lensesHtml() {
  const L = engine.lens;
  const b = (id: string, label: string) => `<button class="btn sm${L === id ? ' on' : ''}" data-act="lens" data-id="${id}">${label}</button>`;
  return b('none', 'No lens') + b('resources', 'Resources') + b('logistics', 'Routes');
}

// ------------------------------------------------------------ idle units & prompts
/** Deselect a unit once it has nothing left to do this turn, so the next click selects again. */
function releaseIfSpent(u: Unit) {
  // movement plays out over the animation; check once the sim has applied it
  if (sel?.kind === 'unit' && sel.id === u.id && spent(u)) { sel = null; cityId = null; }
}
function idleUnits(): Unit[] {
  return s.units.filter(u => u.owner === 'player' && u.route == null && !u.fortified && !u.dest && !u.waypoints?.length && !u.auto && u.mp > 0 && u.mp >= UNIT_MAP[u.type].mp
    && UNIT_MAP[u.type].role !== 'transport' && !engineerBusy(s, u) && (u.loc.k === 'surf' || u.loc.k === 'orbit'));
}
function nextUnit() {
  const idle = idleUnits(); if (!idle.length) return;
  const cur = sel?.kind === 'unit' ? idle.findIndex(u => u.id === (sel as { id: number }).id) : -1;
  const u = idle[(cur + 1) % idle.length];
  selectUnit(u.id);
}
function selectUnit(id: number) {
  sel = { kind: 'unit', id }; cityId = null; gotoUnit(id); refresh();
}
function gotoUnit(id: number) {
  let u = unitById(s, id); if (!u) return;
  if (u.loc.k === 'aboard') u = unitById(s, u.loc.carrier) ?? u;   // a squad riding in an APC: look at the APC
  const l = u.loc;
  if (l.k === 'surf') { if (engine.view.kind !== 'surface' || engine.view.id !== l.body) setView({ kind: 'surface', id: l.body }); engine.focusHex(l.body, l); }
  else if (l.k === 'orbit') { if (engine.view.kind !== 'orbit' || engine.view.id !== l.body) setView({ kind: 'orbit', id: l.body }); }
  else if (l.k === 'transit') setView({ kind: 'system', id: l.system });
  else setView({ kind: 'galaxy', id: '' });
}
function openCity(id: number) {
  const st = settlementById(s, id); if (!st) return;
  cityId = id; sel = { kind: 'settlement', id };
  if (!st.orbital) { if (engine.view.kind !== 'surface' || engine.view.id !== st.body) setView({ kind: 'surface', id: st.body }); engine.focusHex(st.body, st); }
  else if (engine.view.kind !== 'orbit' || engine.view.id !== st.body) setView({ kind: 'orbit', id: st.body });
  refresh();
}

// ------------------------------------------------------------ what a unit can still do this turn
/** Hostile hexes this unit could fire on now (within its reach and in sight). */
function attackTargets(u: Unit): Hex[] {
  const d = UNIT_MAP[u.type];
  if (u.loc.k !== 'surf' || u.acted || d.atk + d.nrg <= 0) return [];
  const l = u.loc, b = uni(s).bodies[l.body];
  return hexesInRange(l, d.range ?? 1, b.w, b.h).filter(h => (h.c !== l.c || h.r !== l.r) && tileVisible(s, l.body, h.c, h.r)
    && (unitsAt(s, l.body, h.c, h.r).some(o => isHostile(s, 'player', o.owner) && unitVisible(s, o)) || (settlementAt(s, l.body, h.c, h.r) && isHostile(s, 'player', settlementAt(s, l.body, h.c, h.r)!.owner))));
}
/** A unit with no movement and nothing to shoot is done for the turn. */
const spent = (u: Unit) => u.mp <= 0 && !attackTargets(u).length;

// ------------------------------------------------------------ overlays on the map
function updateOverlays() {
  const u = sel?.kind === 'unit' ? unitById(s, sel.id) : undefined;
  engine.selectedUnit = u?.id ?? null;
  // a selected (or open, or building) settlement shows its borders: the hexes its improvements and specials can use
  const bst = placing ? settlementById(s, placing.st) : cityId != null ? settlementById(s, cityId) : sel?.kind === 'settlement' ? settlementById(s, sel.id) : undefined;
  if (bst && !bst.orbital) engine.showInfluence(footprint(s, bst), bst.body, OWNER_COLOR(bst.owner)); else engine.showInfluence(null, '', '');
  if (placing) { const st = settlementById(s, placing.st)!; engine.showPlacement(validHexes(s, st, BUILDING_MAP[placing.b]), st.body); return; }
  if (landing != null && engine.view.kind === 'surface') {
    const b = uni(s).bodies[engine.view.id]; const list: Hex[] = [];
    for (let r = 0; r < b.h; r++) for (let c = 0; c < b.w; c++) if (isExplored(s, b.id, c, r) && !canFoundAt(s, b.id, c, r)) list.push({ c, r });
    engine.showPlacement(list, b.id); return;
  }
  if (u && u.owner === 'player' && u.loc.k === 'surf' && u.route == null) {
    const b = uni(s).bodies[u.loc.body];
    const reach = [...reachableHexes(s, u).keys()].map(k => ({ c: k % b.w, r: Math.floor(k / b.w) })).filter(h => h.c !== (u.loc as any).c || h.r !== (u.loc as any).r);
    const atk = attackTargets(u);
    engine.showReach(u.mp > 0 ? reach : [], atk, b.id);
    const plan = plannedRoute(u);
    engine.showOrders(plan?.path ?? null, b.id, plan?.marks ?? [], plan?.stops ?? []);
  } else { engine.showReach([], [], ''); engine.showOrders(null, '', [], []); engine.showPath(null, ''); }
}

/** Where each turn of movement ends along a path, given the movement left now. */
function turnMarks(u: Unit, path: Hex[], startMp: number, startTurn = 1) {
  const body = (u.loc as any).body as string, full = UNIT_MAP[u.type].mp;
  const marks: { i: number; turn: number }[] = [];
  let mp = startMp, turn = startTurn, steps = 0;
  if (mp <= 0) { mp = full; turn++; }
  for (let i = 1; i < path.length; i++) {
    const cost = moveCost(s, u, body, path[i].c, path[i].r, true);
    if (mp <= 0 || (cost > mp && steps > 0)) { marks.push({ i: i - 1, turn }); turn++; mp = full; steps = 0; }
    mp = Math.max(0, mp - cost); steps++;
  }
  marks.push({ i: path.length - 1, turn });
  return { marks, mp, turn };
}
/** The unit's standing orders as one continuous path, with turn numbers and waypoint stops. */
function plannedRoute(u: Unit) {
  if (u.loc.k !== 'surf' || (!u.dest && !u.waypoints?.length)) return null;
  const b = uni(s).bodies[u.loc.body];
  const pts = [u.dest, ...(u.waypoints ?? [])].filter(Boolean) as Hex[];
  let from: Hex = { c: u.loc.c, r: u.loc.r };
  const path: Hex[] = [from]; const stops: number[] = [];
  for (const p of pts) {
    const seg = findPath(from, p, b.w, b.h, (c, r) => moveCost(s, u, b.id, c, r, true));
    if (!seg) break;
    path.push(...seg.slice(1)); stops.push(path.length - 1); from = p;
  }
  if (path.length < 2) return null;
  return { path, stops, ...turnMarks(u, path, u.mp) };
}

const NAMES = ['Ironvale', 'Saltreach', 'Glassford', 'New Denver', 'Hope Station', 'Redwater', 'Cinder Gap', 'Last Light', 'Fallowmere', 'Kestrel Point', 'Ashby', 'Tycho Base', 'Ares Landing', 'Frostholm', 'Meridian', 'Coldwell', 'Sentinel', 'Brightwater', 'Novaya', 'Port Ceres'];
const nextName = () => { const n = s.settlements.filter(x => x.owner === 'player').length; return n === 0 ? 'Cheyenne Deep' : NAMES[(n - 1) % NAMES.length] + (n > NAMES.length ? ' II' : ''); };
/** Look at the capital, or before it is founded, at the founding convoy (else any unit of ours). */
function goHome() {
  const hq = hqOf(s);
  if (hq?.orbital) { setView({ kind: 'orbit', id: hq.body }); return; }
  if (hq) { setView({ kind: 'surface', id: hq.body }); engine.focusHex(hq.body, hq); return; }
  const u = s.units.find(x => x.owner === 'player' && UNIT_MAP[x.type].role === 'colony' && x.loc.k === 'surf') ?? s.units.find(x => x.owner === 'player' && x.loc.k === 'surf');
  setView({ kind: 'surface', id: u && u.loc.k === 'surf' ? u.loc.body : 'sol:terra' });
  if (u && u.loc.k === 'surf') engine.focusHex(u.loc.body, u.loc);
}

engine.onPick = (p: Pick | null, button: number, shift = false) => {
  if (engine.busy || popups.length || screen || menu) return;
  shift = shift || queueMode;
  // supply convoys belong to their settlements: clicking one selects the ground under it
  if (p?.kind === 'unit') { const pu = unitById(s, p.id); if (pu?.route != null) p = pu.loc.k === 'surf' ? { kind: 'hex', body: pu.loc.body, c: pu.loc.c, r: pu.loc.r } : null; }
  const hexOf = (q: Pick | null): { body: string; c: number; r: number } | null => {
    if (!q) return null;
    if (q.kind === 'hex') return q;
    if (q.kind === 'unit') { const u = unitById(s, q.id); if (u?.loc.k === 'surf') return { body: u.loc.body, c: u.loc.c, r: u.loc.r }; }
    if (q.kind === 'settlement') { const st = settlementById(s, q.id); if (st && !st.orbital) return { body: st.body, c: st.c, r: st.r }; }
    return null;
  };
  if (placing) {
    const h = hexOf(p); const st = settlementById(s, placing.st)!;
    if (h && h.body === st.body) { const err = placeBuilding(s, st, placing.b, h.c, h.r); if (err) toast(err, false); else { toast(`${BUILDING_MAP[placing.b].name}: construction started.`); placing = null; } }
    else placing = null;
    return refresh();
  }
  if (bombing != null) {
    const h = hexOf(p), u = unitById(s, bombing);
    if (h && u) { if (engine.fighting) return; const err = bombard(s, u, h); if (err) toast(err, false); else audio.play('explosion'); }
    bombing = null;
    return refresh();
  }
  if (satPlacing != null) {
    const h = hexOf(p), u = unitById(s, satPlacing);
    if (h && u) { const err = deploySatellite(s, u, h); if (err) toast(err, false); else { toast(`${UNIT_MAP[u.type].name} parked over ${h.c},${h.r}.`); audio.play('launch'); sel = { kind: 'unit', id: u.id }; } }
    satPlacing = null;
    return refresh();
  }
  if (landing != null) {
    const h = hexOf(p); const u = unitById(s, landing);
    if (h && u) { const err = foundSettlement(s, u, h.body, h.c, h.r, nextName()); if (err) toast(err, false); else { landing = null; const st = s.settlements[s.settlements.length - 1]; openCity(st.id); return; } }
    else landing = null;
    return refresh();
  }
  const u = sel?.kind === 'unit' ? unitById(s, sel.id) : undefined;
  const h = hexOf(p);
  // while a unit is under orders, a click anywhere but on its own hex (the selection marker) is an order:
  // attack a hostile next to it, march toward a distant one, or move there, even onto other units or a city
  // a unit that has spent its turn gives clicks back to selection (shift/right-click still queue orders for next turn)
  const commanding = u && u.owner === 'player' && u.loc.k === 'surf' && u.route == null && (!spent(u) || shift || button === 2);
  if (commanding && u.loc.k === 'surf' && h && h.body === u.loc.body && (shift || h.c !== u.loc.c || h.r !== u.loc.r)) {
    const st = settlementAt(s, h.body, h.c, h.r);
    const hostile = unitsAt(s, h.body, h.c, h.r).some(o => isHostile(s, 'player', o.owner)) || (st && isHostile(s, 'player', st.owner));
    if (hostile && !shift && attackTargets(u).some(t => t.c === h.c && t.r === h.r) && engine.fighting) return;   // one attack at a time: wait for the last exchange
    if (hostile && !shift && attackTargets(u).some(t => t.c === h.c && t.r === h.r)) { const err = attackHex(s, u, h.c, h.r); if (err) toast(err, false); else releaseIfSpent(u); return refresh(); }
    const go = (to: Hex) => { const err = queueMove(s, u, to, shift); if (!err) { audio.play(shift ? 'queue' : 'move'); if (shift) toast(`Waypoint queued (${(u.dest ? 1 : 0) + (u.waypoints?.length ?? 0)} in orders).`); } return err; };
    let err: string | null;
    if (hostile) {
      // close in: the nearest free hex next to the target
      const b = uni(s).bodies[h.body], from = u.loc;
      const nbs = neighbors(h.c, h.r, b.w, b.h).filter(n => !unitsAt(s, h.body, n.c, n.r).some(o => isHostile(s, 'player', o.owner))).sort((a, c) => hexDist(from, a) - hexDist(from, c));
      err = 'No way to reach the target.';
      for (const n of nbs) { if (n.c === from.c && n.r === from.r) { err = null; break; } const e2 = go(n); if (!e2) { err = null; if (!shift) toast('Moving to engage.'); break; } }
    } else err = go(h);
    if (!err) { releaseIfSpent(u); return refresh(); }
    // the order is impossible: fall back to selecting what was clicked (if anything), otherwise explain
    const something = p?.kind !== 'hex' || unitsAt(s, h.body, h.c, h.r).some(o => o.route == null) || st;
    if (!something || button === 2) { toast(err, false); return refresh(); }
  }
  if (!p) { sel = null; cityId = null; return refresh(); }
  if (p.kind === 'unit') { sel = { kind: 'unit', id: p.id }; cityId = null; if (unitById(s, p.id)?.owner === 'player') audio.play('select'); }
  else if (p.kind === 'settlement') { const st = settlementById(s, p.id); if (st?.owner === 'player') return openCity(p.id); sel = { kind: 'settlement', id: p.id }; cityId = null; }
  else if (p.kind === 'hex') {
    const own = unitsAt(s, p.body, p.c, p.r).filter(x => x.owner === 'player' && x.route == null);
    const st = settlementAt(s, p.body, p.c, p.r);
    if (own.length) { const i = sel?.kind === 'unit' ? own.findIndex(x => x.id === (sel as any).id) : -1; sel = { kind: 'unit', id: own[(i + 1) % own.length].id }; cityId = null; audio.play('select'); }
    else if (st && isExplored(s, p.body, p.c, p.r)) { if (st.owner === 'player') return openCity(st.id); sel = { kind: 'settlement', id: st.id }; }
    else { sel = p; cityId = null; }
  } else if (p.kind === 'body') {
    if (engine.view.kind === 'orbit' && engine.view.id === p.id) { const b = uni(s).bodies[p.id]; if (b.w) return setView({ kind: 'surface', id: p.id }); }
    if (sel?.kind === 'body' && sel.id === p.id) return setView({ kind: 'orbit', id: p.id });
    sel = p;
  } else if (p.kind === 'system') {
    if (sel?.kind === 'system' && sel.id === p.id && s.exploredSystems.includes(p.id)) return setView({ kind: 'system', id: p.id });
    sel = p;
  }
  refresh();
};

engine.onHover = p => {
  if (!p || engine.busy) { hideTip(); engine.showPath(null, ''); return; }
  let html = '';
  if (p.kind === 'hex') {
    if (!isExplored(s, p.body, p.c, p.r)) html = '<h4>Unexplored</h4>';
    else {
      const t = tileAt(getSurface(uni(s), p.body), p.c, p.r);
      const feat = t.f && !s.cleared.includes(`${p.body}:${p.c}:${p.r}`) ? FEATURE_INFO[t.f] : null;
      const us = s.units.filter(u => u.loc.k === 'surf' && u.loc.body === p.body && u.loc.c === p.c && u.loc.r === p.r && unitVisible(s, u));
      const fo = falloutAt(s, p.body, p.c, p.r);
      const yl = yieldText(t.t), site = s.sites?.some(x => x.body === p.body && x.c === p.c && x.r === p.r);
      const cov = (['solar', 'comms', 'weather', 'spy', 'nav'] as const).filter(k => coverage(s, k, p.body, p.c, p.r)).map(k => `<span style="color:${SAT_INFO[k].color}">${k}</span>`).join(', ');
      html = `<h4>${TERRAIN[t.t].name}</h4>${cov ? `<div class="small">Satellite cover: ${cov}</div>` : ''}${yl ? `<div class="dim small">Yield ${yl}</div>` : ''}${site ? '<div style="color:#ffd166">Expedition site: send a scout to excavate</div>' : ''}${debrisAt(s, p.body, p.c, p.r) ? `<div style="color:#ffb070">Fallen ${esc(debrisAt(s, p.body, p.c, p.r)!.name)}: engineers can salvage it</div>` : ''}${fo ? `<div style="color:#c6e85a">${fo >= 1 ? 'Heavy radioactive fallout' : 'Radioactive fallout'}</div>` : ''}${feat ? `<div style="color:${feat.color}">${feat.name}</div>` : ''}${us.map(u => `<div class="kv"><span>${esc(unitLabel(s, u))}</span><span style="color:${u.owner === 'player' ? '#5fd3e6' : '#ff9a8a'}">${esc(OWNER_NAME(s, u.owner))} · ${u.hp}/10</span></div>`).join('')}`;
    }
    const u = sel?.kind === 'unit' ? unitById(s, sel.id) : undefined;
    if (!(u && u.owner === 'player' && u.loc.k === 'surf' && u.loc.body === p.body && !placing && u.route == null)) engine.showPath(null, '');
    else {
      // preview: from the end of the current orders when shift is held (queueing), else from the unit
      const plan = shiftHeld ? plannedRoute(u) : null;
      const from = plan ? plan.path[plan.path.length - 1] : { c: u.loc.c, r: u.loc.r };
      const b = uni(s).bodies[p.body];
      const path = findPath(from, p, b.w, b.h, (c, r) => moveCost(s, u, p.body, c, r, !!plan));
      engine.showPath(path, p.body, path ? turnMarks(u, path, plan ? plan.mp : u.mp, plan ? plan.turn : 1).marks : []);
    }
  } else if (p.kind === 'unit') { const u = unitById(s, p.id); if (u) html = `<h4>${esc(unitLabel(s, u))}</h4>${esc(OWNER_NAME(s, u.owner))} · health ${u.hp}/10`; }
  else if (p.kind === 'settlement') { const st = settlementById(s, p.id); if (st) html = `<h4>${esc(st.name)}</h4>${esc(OWNER_NAME(s, st.owner))}`; }
  else if (p.kind === 'body') { const b = uni(s).bodies[p.id]; html = `<h4>${esc(b.name)}</h4>${engine.view.kind === 'orbit' && engine.view.id === p.id && b.w ? 'Click to land' : 'Double-click for orbit view'}`; }
  else if (p.kind === 'system') html = `<h4>${esc(uni(s).systems[p.id].name)}</h4>${s.exploredSystems.includes(p.id) ? 'Double-click to enter' : 'Uncharted'}`;
  showTip(html);
};

// ------------------------------------------------------------ tooltips
let mouse = { x: 0, y: 0 };
function showTip(html: string) { const t = $('tip'); if (!html) return hideTip(); t.innerHTML = html; t.style.display = 'block'; placeTip(); }
function hideTip() { $('tip').style.display = 'none'; }
function placeTip() { const t = $('tip'); const w = t.offsetWidth, h = t.offsetHeight; let x = mouse.x + 16, y = mouse.y + 16; if (x + w > innerWidth - 8) x = mouse.x - w - 12; if (y + h > innerHeight - 8) y = mouse.y - h - 12; t.style.transform = `translate(${x}px,${y}px)`; }
document.addEventListener('mousemove', e => { mouse = { x: e.clientX, y: e.clientY }; if ($('tip').style.display === 'block') placeTip(); });
document.addEventListener('mouseover', e => {
  const el = (e.target as HTMLElement).closest?.('[data-tip]') as HTMLElement | null;
  if (el && !($('viewport').contains(el) && !el.closest('.lbl'))) showTip(el.dataset.tip ?? '');
  else if (!(e.target as HTMLElement).closest?.('#viewport canvas')) hideTip();
});

// ------------------------------------------------------------ event notifications (fade out on their own)
const noteQueue: LogEntry[] = [];
let noteAt = 0;
function pumpNotes() {
  if (!noteQueue.length || engine.busy || performance.now() - noteAt < 420) return;
  noteAt = performance.now();
  showNote(noteQueue.shift()!);
}
function showNote(l: LogEntry) {
  const box = $('notes');
  const el = document.createElement('div');
  el.className = `note n-${l.kind}`;
  const ic = l.kind === 'bad' ? 'warning' : l.kind === 'combat' ? 'attack' : l.kind === 'story' ? 'star' : l.kind === 'good' ? 'fortify' : 'log';
  el.innerHTML = `<span class="ni">${icon(ic, '', 18)}</span><span class="nt"></span>${l.at ? `<span class="ng">${icon('next', '', 12)}</span>` : ''}`;
  el.querySelector('.nt')!.textContent = cleanMsg(l.text);
  if (l.at) { el.dataset.act = 'goto'; el.dataset.arg = JSON.stringify(l.at); el.style.cursor = 'pointer'; }
  box.prepend(el);
  while (box.children.length > 5) box.lastElementChild!.remove();
  // long enough to read: ~4 s plus reading time, capped
  const ms = Math.min(10000, 3800 + l.text.length * 45);
  const hide = () => { el.classList.add('out'); setTimeout(() => el.remove(), 450); };
  let timer = setTimeout(hide, ms);
  el.addEventListener('mouseenter', () => clearTimeout(timer));          // hovering keeps it up
  el.addEventListener('mouseleave', () => { timer = setTimeout(hide, 1800); });
}
setInterval(pumpNotes, 120);

// ------------------------------------------------------------ popups
/** One line summing up what an event choice does, for its button. */
function effectText(f: EventEffect) {
  const parts: string[] = [];
  for (const [r, v] of Object.entries(f.res ?? {})) parts.push(`${(v as number) > 0 ? '+' : ''}${v} ${r}`);
  if (f.research) parts.push(`+${f.research} research`);
  if (f.pop) parts.push(`${f.pop > 0 ? '+' : ''}${f.pop}k people`);
  for (const [p, v] of Object.entries(f.aff ?? {})) parts.push(`+${v} ${PATHS[p as keyof typeof PATHS].short}`);
  if (f.unit) parts.push(`+1 ${UNIT_MAP[f.unit].name}`);
  if (f.hostile) parts.push('hostiles attack');
  if (f.xp) parts.push(`+${f.xp} leader XP`);
  return esc(parts.join(' · '));
}
function scanLog() {
  for (; logCursor < s.log.length; logCursor++) {
    const t = s.log[logCursor].text;
    const chime = (n: Parameters<typeof audio.play>[0]) => audio.play(n, { minGap: 1.2 });
    // big story beats get a full pop-up card; everything else a notification that fades
    const bigCard = t.startsWith('Turn 1.') || /First contact with|Objective complete:|Vharr warships have folded|Xeno technology acquired|Expedition:|Humanity commits to|Doctrine enacted/.test(t);
    if (!bigCard) { noteQueue.push(s.log[logCursor]); if (noteQueue.length > 12) noteQueue.splice(0, noteQueue.length - 12); }
    if (t.includes('Research complete')) chime('research');
    else if (/ completed\.$/.test(t)) chime('complete');
    else if (/ ready\.$/.test(t)) chime('unitready');
    else if (t.startsWith('★') && t.includes('founded')) chime('found');
    else if (t.startsWith('🚀 Space battle')) chime('spacebattle');
    else if (t.includes('troops have landed')) chime('landing');
    else if (/war fleet|We are at war|declared war on us/.test(t)) chime('war');
    else if (/^(📜|🤝|☮)/.test(t)) chime('treaty');
    else if (/bombarded .* from orbit/.test(t) && engine.view.kind !== 'surface') chime('bombard');
    else if (t.startsWith('⚠') || t.startsWith('☠')) chime('alert');
    if (t.startsWith('Turn 1.') && logCursor < 3) popups.push({ kind: 'intro', title: 'The Long Night', text: esc(t) + '<br><br><span class="dim">Scout the wasteland, find salvage and water, and keep your people alive. Press F1 (or the ? button on the left) for the Codex.</span>' });
    const fc = /First contact with the (.+?) \(/.exec(t);
    if (fc) { const f = FACTIONS.find(x => x.name === fc[1]); if (f) popups.push({ kind: 'contact', title: 'First Contact', faction: f.id, text: `<b style="color:${f.color}">${esc(f.name)}</b>, ${esc(f.species.toLowerCase())}.<br><br>${esc(f.desc)}<br><br><span class="dim">Their technology: <b>${esc(f.tech.name)}</b>. ${esc(f.tech.desc)}</span>` }); }
    const ob = /Objective complete: (.+)\.$/.exec(t);
    if (ob) {
      // each objective has its own story beat and reward; the next goal is shown as a separate card below
      const done = OBJECTIVES.find(o => o.title === ob[1]), idx = done ? OBJECTIVES.indexOf(done) : -1, next = OBJECTIVES[idx + 1];
      const reward = done?.reward ? Object.entries(done.reward).map(([r, v]) => `${v} ${r}`).join(', ') : '';
      popups.push({ kind: 'objective', art: ['intro', 'tech', 'objective', 'contact'][idx % 4], title: ob[1], text: `<p style="margin-top:0">${esc(done?.story ?? '')}</p>
        <div class="pop-reward">${icon('star', '', 14)} Objective ${idx + 1} of ${OBJECTIVES.length} complete${reward ? ` · Reward: <b>${esc(reward)}</b>` : ''} · Leader +25 XP</div>
        ${next ? `<div class="pop-next"><span class="k">Next objective</span><b>${esc(next.title)}</b><div>${esc(next.text)}</div><div class="dim small">${esc(next.hint)}</div></div>` : ''}` });
    }
    const ex = /Expedition: (.+?) (found|recovered|hauled|walked)(.*)$/.exec(t);
    if (ex) popups.push({ kind: 'expedition', art: t.includes('ambush') ? 'raid' : 'tech', title: t.includes('found the') && t.includes('researched') ? 'Artifact Recovered' : 'Expedition Report', text: `Our ${esc(ex[1])} ${esc(ex[2] + ex[3])}` });
    const pc = /Humanity commits to (.+?)\. (.+)$/.exec(t);
    if (pc) popups.push({ kind: 'path', art: 'contact', title: pc[1], text: `${esc(pc[2])}<br><br><span class="dim">Our soldiers, vehicles and settlements will change as more doctrines of this path are enacted.</span>` });
    const dc = /Doctrine enacted: (.+?)\. (.+)$/.exec(t);
    if (dc && !pc) popups.push({ kind: 'path', art: 'tech', title: dc[1], text: esc(dc[2]) });
    if (t.includes('Vharr warships have folded into Sol')) popups.push({ kind: 'raid', title: 'Vharr Raid', text: `${esc(cleanMsg(t))}<br><br><span class="dim">Corvettes and station gun batteries can drive them off. Raiders withdraw after a few turns.</span>` });
    const xt = /Xeno technology acquired through (.+?): (.+?)! (.+)$/.exec(t);
    if (xt) popups.push({ kind: 'tech', title: 'Xeno Technology', text: `Through ${esc(xt[1])}, our scientists have mastered <b class="gold">${esc(xt[2])}</b>.<br><br>${esc(xt[3])}` });
  }
  // decisions waiting for the player: random events and the leader's perk choice
  if (s.pendingEvent && !popups.some(p => p.kind === 'event')) {
    const e = EVENT_MAP[s.pendingEvent];
    if (e) popups.push({ kind: 'event', art: e.art, title: e.title, text: esc(e.text), choices: e.choices.map((c, i) => ({ label: c.label, sub: effectText(c.effect), act: 'evchoice', id: String(i), dis: eventChoiceError(s, i) })) });
  }
  if (s.proposal && !popups.some(p => p.kind === 'proposal')) {
    const f = FACTIONS.find(x => x.id === s.proposal!.fid)!;
    popups.push({ kind: 'proposal', faction: f.id, art: s.proposal.kind === 'help' || s.proposal.kind === 'tribute' ? 'raid' : 'contact', title: `${f.name}: ${proposalTitle(s.proposal.kind)}`, text: esc(proposalText(s)),
      choices: [{ label: s.proposal.kind === 'tribute' ? 'Pay the tribute' : s.proposal.kind === 'help' ? 'Join the war' : 'Accept', act: 'propyes', id: '', dis: proposalAcceptError(s) }, { label: s.proposal.kind === 'tribute' ? 'Refuse' : 'Decline', sub: s.proposal.kind === 'help' || s.proposal.kind === 'tribute' ? 'They will take it badly' : '', act: 'propno', id: '' }] });
  }
  if (s.decision && !popups.some(p => p.kind === 'decision')) {
    popups.push({ kind: 'decision', art: 'raid', title: decisionTitle(s), text: esc(decisionText(s)),
      choices: decisionChoices(s).map((c, i) => ({ label: c.label, sub: esc(c.sub), act: 'decide', id: String(i), dis: c.dis })) });
  }
  if (s.leader?.offer?.length && !popups.some(p => p.kind === 'perk')) {
    popups.push({ kind: 'perk', art: 'objective', title: `${s.leader.name}: level ${s.leader.level}`, text: 'Experience has taught your leader something new. Choose a perk.',
      choices: s.leader.offer.map(id => { const p = PERKS.find(x => x.id === id)!; return { label: p.name, sub: esc(p.desc), act: 'perkpop', id }; }) });
  }
  if (s.victory && !(s as any)._vshown) { (s as any)._vshown = true; popups.push({ kind: 'victory', title: 'Victory', text: `<b class="gold">${esc(({ liberation: 'Liberation', concord: 'The Grand Concord', restoration: 'Terra Reborn' } as Record<string, string>)[s.victory])}</b>. Humanity endures, and will be remembered among the stars.` }); }
  if (s.defeat && !(s as any)._dshown) { (s as any)._dshown = true; popups.push({ kind: 'defeat', title: 'Silence', text: 'The last human settlement has gone silent.' }); }
}
let popupShown: PopupData | null = null;
function showPopup() {
  const el = $('popup');
  if (!popups.length || engine.busy) { if (!popups.length) { el.classList.remove('show'); popupShown = null; } return; }
  if (popupShown === popups[0]) return;
  popupShown = popups[0];
  el.innerHTML = popupHtml(popups[0]); el.classList.add('show');
  audio.play(popups[0].kind === 'victory' ? 'victory' : popups[0].kind === 'raid' ? 'alert' : popups[0].kind === 'proposal' ? 'proposal' : 'popup');
  const cv = el.querySelector('canvas') as HTMLCanvasElement | null; if (cv) paintPopupArt(cv);
}

// ------------------------------------------------------------ actions
document.addEventListener('click', e => {
  const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
  if (!el || (el as HTMLButtonElement).disabled || $('modal').contains(el)) return;
  const a = el.dataset.act!, id = el.dataset.id ?? '', arg = el.dataset.arg ?? '';
  if (!a) return;
  if (a === 'menu-open') { openMenu(); return; }
  if (a === 'rotateok') { document.body.classList.add('rotate-ok'); return; }
  if (a.startsWith('menu-')) { audio.play('click'); handleMenu(a, id); return; }
  if (menu && !$('menu').contains(el)) return;
  const res = (err: string | null | undefined, ok?: string) => { if (err) toast(err, false); else if (ok) toast(ok); };
  const st = () => settlementById(s, Number(id))!;
  const un = () => unitById(s, Number(id))!;
  hideTip();
  if (a === 'place' || a === 'train' || a === 'improve') audio.play('build');
  else if (a === 'flyto') audio.play('launch');
  else if (a === 'jumpto') audio.play('jump');
  else if (a !== 'endturn' && a !== 'selunit' && a !== 'prompt') audio.play('click');
  switch (a) {
    case 'screen': screen = screen === id ? null : id; break;
    case 'closescreen': screen = null; break;
    case 'og': collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id); break;
    case 'selunit': screen = null; audio.play('select'); selectUnit(Number(id)); return;
    case 'selst': screen = null; { const x = st(); if (x.owner === 'player') return openCity(x.id); sel = { kind: 'settlement', id: x.id }; cityId = null; if (!x.orbital) { setView({ kind: 'surface', id: x.body }); engine.focusHex(x.body, x); } } break;
    case 'goto': { screen = null; const at = JSON.parse(arg); if (engine.view.kind !== 'surface' || engine.view.id !== at.body) setView({ kind: 'surface', id: at.body }); engine.focusHex(at.body, at); sel = { kind: 'hex', ...at }; break; }
    case 'citymgr': return openCity(Number(id));
    case 'closecity': cityId = null; placing = null; break;
    case 'citytab': cityTab = id; break;
    case 'place': { const x = st(); if (x.orbital || BUILDING_MAP[arg].kind !== 'special') { res(placeBuilding(s, x, arg, x.c, x.r), `${BUILDING_MAP[arg].name}: construction started in ${x.name}.`); } else { placing = { st: x.id, b: arg }; engine.focusHex(x.body, x); } break; }
    case 'train': res(enqueueUnit(s, st(), arg), `${UNIT_MAP[arg].name} added to the production queue.`); break;
    case 'cancelq': cancelQueue(s, st(), Number(arg)); break;
    case 'makehq': s.hq = Number(id); toast('Headquarters moved.'); break;
    case 'foundstation': res(foundStation(s, st(), `${uni(s).bodies[st().body].name} Station`)); break;
    case 'found': { const u = un(); if (u.loc.k === 'surf') { const err = foundSettlement(s, u, u.loc.body, u.loc.c, u.loc.r, nextName()); if (err) return res(err); return openCity(s.settlements[s.settlements.length - 1].id); } break; }
    case 'fortify': { const u = un(); u.fortified = !u.fortified; if (u.fortified) { clearOrders(u); nextUnit(); return; } break; }
    case 'skip': { const u = un(); u.mp = 0; clearOrders(u); nextUnit(); return; }
    case 'cancelmove': clearOrders(un()); break;
    case 'explore': toggleExplore(un()); break;
    case 'board': { const u = un(), c = unitById(s, Number(arg)); if (c) res(boardCarrier(s, u, c), `${unitLabel(s, u)} boarded the ${UNIT_MAP[c.type].name}.`); break; }
    case 'raze': res(razeLair(s, un())); break;
    case 'excavate': { const u = un(); const err = excavateError(s, u); if (err) { toast(err, false); break; } excavate(s, u); audio.play('complete'); break; }
    case 'perk': res(choosePerk(s, id), 'Perk gained.'); break;
    case 'doctrine': res(enactDoctrine(s, id)); audio.play('research'); break;
    case 'queuemode': queueMode = !queueMode; setQueueMode(queueMode); toast(queueMode ? 'Waypoint mode: each tap adds a waypoint.' : 'Waypoint mode off.'); break;
    case 'unload': { const c = un(); res(unloadCarrier(s, c), 'Troops deployed.'); break; }
    case 'refit': res(refitUnit(s, un()), 'Squad refit with M13 Gauss rifles.'); break;
    case 'improve': res(startImprovement(s, un(), arg), `${BUILDING_MAP[arg].name}: the crew starts work.`); break;
    case 'findconvoy': { const r = s.routes.find(x => x.id === Number(id)); if (r?.convoy != null) { screen = null; gotoUnit(r.convoy); } break; }
    case 'disband': { const u = un(); askConfirm(`Disband ${UNIT_MAP[u.type].name}?`, 'Disband', () => { killUnit(s, u); sel = null; }); return; }
    case 'bombmode': { const u = un(); if (u.loc.k === 'orbit') { setView({ kind: 'surface', id: u.loc.body }); bombing = u.id; sel = { kind: 'unit', id: u.id }; toast('Click a hostile hex to bombard.'); } break; }
    case 'satmode': { const u = un(); if (u.loc.k === 'orbit') { setView({ kind: 'surface', id: u.loc.body }); satPlacing = u.id; sel = { kind: 'unit', id: u.id }; toast('Click the hex to park the satellite over.'); } break; }
    case 'salvage': res(salvageWreck(s, un())); break;
    case 'satover': { const u = un(), st = settlementById(s, Number(arg)); if (st) res(deploySatellite(s, u, st), `${UNIT_MAP[u.type].name} parked over ${st.name}.`); break; }
    case 'landmode': { const u = un(); if (u.loc.k === 'orbit') { setView({ kind: 'surface', id: u.loc.body }); landing = u.id; toast('Choose a landing site: click a green hex.'); } break; }
    case 'flyto': res(orderTransit(s, un(), arg)); break;
    case 'jumpto': res(orderJump(s, un(), arg)); break;
    case 'spaceattack': res(spaceAttack(s, un(), unitById(s, Number(arg))!)); break;
    case 'techcat': setTechCat(id); break;
    case 'tech': {
      const t = TECH_MAP[id];
      if ((e as MouseEvent).shiftKey) { const q = s.research.queue; s.research.queue = q.includes(id) ? q.filter(x => x !== id) : [...q, id]; break; }
      if (researchable(s, id)) { res(startResearch(s, id), `Researching ${t.name}.`); break; }
      // queue the whole prerequisite path
      const path: string[] = [];
      const visit = (x: string) => { if (s.research.done.includes(x) || path.includes(x)) return; for (const p of TECH_MAP[x].prereqs) visit(p); path.push(x); };
      visit(id);
      s.research.queue = [...path, ...s.research.queue.filter(x => !path.includes(x))];
      if (!s.research.current) for (const q of s.research.queue) if (researchable(s, q) && !startResearch(s, q)) break;
      toast(`Queued ${path.length} technologies toward ${t.name}.`);
      break;
    }
    case 'newroute': screen = null; dialog.open(arg ? { to: Number(arg) } : id ? { from: Number(id) } : {}); return;
    case 'editroute': dialog.open({ edit: Number(id) }); return;
    case 'toggleroute': { const r = s.routes.find(x => x.id === Number(id)); if (r) { r.active = !r.active; poolNetworks(s); } break; }
    case 'delroute': askConfirm('Delete this route? Its cargo returns home and half the vehicles\' value is recovered.', 'Delete route', () => deleteRoute(s, Number(id))); return;
    case 'refill': { const r = s.routes.find(x => x.id === Number(id))!; res(reassignConvoy(s, r, r.n), 'New convoy on the road.'); break; }
    case 'envoy': res(sendEnvoy(s, id), 'Envoy dispatched.'); break;
    case 'accord': res(signAccord(s, id)); break;
    case 'peace': res(makePeace(s, id)); break;
    case 'treaty': res(signTreaty(s, id, arg as any)); break;
    case 'decide': { const err = decide(s, Number(id)); if (err) { toast(err, false); break; } popups.shift(); popupShown = null; break; }
    case 'civic': { const [slot, cid] = id.split(':'); res(setCivic(s, slot, cid), 'Civic enacted.'); break; }
    case 'amnesty': res(offerAmnesty(s, Number(id)), 'They accept the amnesty.'); break;
    case 'propyes': case 'propno': { const err = answerProposal(s, a === 'propyes'); if (err) { toast(err, false); break; } popups.shift(); popupShown = null; break; }
    case 'alliance': res(formAlliance(s, id)); break;
    case 'leavealliance': askConfirm(`Leave the alliance with the ${FACTION_MAP[id].name}? The accord stays, but relations drop.`, 'Leave alliance', () => leaveAlliance(s, id)); return;
    case 'submit': res(demandSubmission(s, id), `The ${FACTION_MAP[id].name} are now our vassals.`); break;
    case 'war': askConfirm(`Declare war on the ${FACTION_MAP[id].name}? Their forces will attack our units and settlements.${['accord', 'alliance'].includes(s.factions[id].status) ? ' This breaks our treaty: every civilization will trust us less.' : ''}`, 'Declare war', () => declareWar(s, id)); return;
    case 'save': save(); break;
    case 'load': { const g = load(); if (g) { s = g; sel = null; cityId = null; logCursor = s.log.length; popups.length = 0; goHome(); toast('Game loaded.'); } else toast('No saved game found.', false); return; }
    case 'newgame': openMenu('new'); return;
    case 'help': screen = 'help'; break;
    case 'mute': toggleMute(); break;
    case 'prompt': { const p = endTurnPrompt(s, engine.busy, idleUnits()); if (p.act === 'endturn') doEndTurn(); else if (p.act === 'nextunit') nextUnit(); else if (p.act.startsWith('screen:')) screen = p.act.slice(7); break; }
    case 'endturn': doEndTurn(); return;
    case 'pedia': setPedia(id); screen = 'help'; break;
    case 'tutskip': s.tutorial = undefined; break;
    case 'reportopen': reportOpen = true; break;
    case 'reportclose': reportOpen = false; break;
    case 'nextunit': screen = null; nextUnit(); break;
    case 'tutsel': { const cv = s.units.find(u => u.owner === 'player' && u.type === id); if (cv) { screen = null; selectUnit(cv.id); } return; }
    case 'tutcity': { const x = s.settlements.find(t => t.owner === 'player'); if (x) { screen = null; return openCity(x.id); } toast('Found your capital first.', false); break; }
    case 'mode': { const [k, v] = arg.split('|'); setView(k === 'galaxy' ? { kind: 'galaxy', id: '' } : { kind: k as any, id: v }); return; }
    case 'home': goHome(); return;
    case 'lens': {
      engine.setLens(id as any);
      const veil = $('lensveil'), info: Record<string, [string, string]> = { resources: ['#ffd166', 'Resources lens'], logistics: ['#5fd3e6', 'Supply routes lens'] };
      veil.classList.toggle('on', id in info);
      if (id in info) { veil.style.setProperty('--lc', info[id][0]); (veil.firstElementChild as HTMLElement).textContent = info[id][1]; }
      break;
    }
    case 'vieworbit': setView({ kind: 'orbit', id: arg }); return;
    case 'viewsurf': setView({ kind: 'surface', id: arg }); return;
    case 'viewsys': setView({ kind: 'system', id: arg }); return;
    case 'popok': popups.shift(); popupShown = null; break;
    case 'evchoice': { const err = resolveEvent(s, Number(id)); if (err) { toast(err, false); break; } popups.shift(); popupShown = null; break; }
    case 'perkpop': { const err = choosePerk(s, id); if (err) { toast(err, false); break; } popups.shift(); popupShown = null; toast('Perk gained.'); break; }
    case 'popdiplo': popups.shift(); popupShown = null; screen = 'diplomacy'; break;
  }
  refresh();
});
$('minimap').addEventListener('click', e => { const r = (e.target as HTMLElement).getBoundingClientRect(); engine.minimapClick((e.clientX - r.left) * (568 / r.width), (e.clientY - r.top) * (300 / r.height)); });

function toggleExplore(u: Unit) {
  if (UNIT_MAP[u.type].role === 'worker') return toggleImprove(u);
  if (u.auto === 'explore') { clearOrders(u); toast('Auto-explore stopped.'); return; }
  clearOrders(u); u.fortified = false; u.auto = 'explore';
  if (autoExplore(s, u)) toast(`${UNIT_MAP[u.type].name} is exploring on its own.`);
  if (u.auto && sel?.kind === 'unit' && sel.id === u.id) nextUnit();
}
/** Engineers on automatic pick and build improvements by themselves (the E key / Auto-improve button). */
function toggleImprove(u: Unit) {
  if (u.auto === 'improve') { clearOrders(u); toast('Automatic building stopped.'); return; }
  clearOrders(u); u.fortified = false; u.auto = 'improve';
  if (autoImprove(s, u)) toast('Engineers will choose and build improvements on their own.');
  else toast('Engineers set to automatic: no affordable site right now, they will start when one opens up.');
  if (sel?.kind === 'unit' && sel.id === u.id) nextUnit();
}
let shiftHeld = false;
window.addEventListener('keydown', e => { if (e.key === 'Shift') shiftHeld = true; });
window.addEventListener('keyup', e => { if (e.key === 'Shift') shiftHeld = false; });

/** The demo stops here: the game can still be saved (it carries over to the full game) and explored. */
function demoEnd() {
  popups.push({ kind: 'objective', title: 'End of the demo', text: `You have played the first ${DEMO_TURNS} turns of <b class="gold">Humanity Evolution</b>.<br><br>Save your game: it continues in the full version, with the rest of Sol, fold space, fifteen alien civilizations, civics, crises, megaprojects and three ways to win.<br><br><a href="${STORE_URL}" target="_blank" rel="noopener" class="gold">Get the full game</a>` });
  refresh();
}
function doEndTurn() {
  if (engine.busy || s.victory || s.defeat || popups.length) return;
  if (DEMO && s.turn >= DEMO_TURNS) { demoEnd(); return; }
  placing = null; landing = null;
  audio.play('endturn'); turnPending = true;
  const logFrom = s.log.length;
  endTurn(s);
  report = buildReport(s, logFrom, s.log.length, idleUnits().length);
  reportOpen = report.important;
  if (s.turn % 5 === 0) save(true, SLOTS.filter(x => x.auto)[(s.turn / 5) % 3].key);   // three rotating autosaves
  refresh();
}

window.addEventListener('keydown', e => {
  if ((e.target as HTMLElement).matches('input, select, textarea')) return;
  const u = sel?.kind === 'unit' ? unitById(s, sel.id) : undefined;
  const k = e.key.toLowerCase();
  if (e.key === 'Enter') {
    if (popups.length) { popups.shift(); popupShown = null; }
    else if (e.shiftKey) doEndTurn();
    else { const p = endTurnPrompt(s, engine.busy, idleUnits()); if (p.act === 'endturn') doEndTurn(); else if (p.act === 'nextunit') nextUnit(); else if (p.act.startsWith('screen:')) screen = p.act.slice(7); }
  } else if (e.key === 'Escape' && menu) { if (menu.page !== 'main') menu.page = 'main'; else if (menu.inGame) menu = null; renderMenu(); return;
  } else if (menu) { return;
  } else if (e.key === 'Escape') { if (popups.length) { popups.shift(); popupShown = null; } else if (screen) screen = null; else if (placing || landing != null || satPlacing != null || bombing != null) { placing = null; landing = null; satPlacing = null; bombing = null; } else if (cityId != null) cityId = null; else sel = null; dialog.close(); }
  else if (e.key === ' ' && engine.busy) { engine.skipAnimations(); e.preventDefault(); }
  else if (e.key === 'F1') { screen = screen === 'help' ? null : 'help'; e.preventDefault(); }
  else if (k === 't') screen = screen === 'tech' ? null : 'tech';
  else if (k === 'l') { if (u && UNIT_MAP[u.type].role === 'colony' && u.loc.k === 'orbit') { setView({ kind: 'surface', id: u.loc.body }); landing = u.id; } else screen = screen === 'logistics' ? null : 'logistics'; }
  else if (k === 'p') screen = screen === 'diplomacy' ? null : 'diplomacy';
  else if (k === 'o') screen = screen === 'objectives' ? null : 'objectives';
  else if (k === 'j') screen = screen === 'leader' ? null : 'leader';
  else if (k === 'k') screen = screen === 'civics' ? null : 'civics';
  else if (k === 'x' && u?.owner === 'player') { const err = excavateError(s, u); if (err) toast(err, false); else excavate(s, u); }
  else if (k === 'h' && u?.owner === 'player') { u.fortified = !u.fortified; if (u.fortified) { nextUnit(); return; } }
  else if (k === 'k' && u?.owner === 'player') { u.mp = 0; nextUnit(); return; }
  else if (k === 'f' && u?.owner === 'player' && u.loc.k === 'surf' && UNIT_MAP[u.type].role === 'colony') { const err = foundSettlement(s, u, u.loc.body, u.loc.c, u.loc.r, nextName()); if (err) toast(err, false); else return openCity(s.settlements[s.settlements.length - 1].id); }
  else if (k === 'n') { nextUnit(); return; }
  else if (k === 'm') toggleMute();
  else if (k === 'e' && u?.owner === 'player' && u.loc.k === 'surf' && u.route == null) toggleExplore(u);
  else if (k === 'c' && u?.owner === 'player') clearOrders(u);
  else if (k === 'v' && u?.owner === 'player') { const err = salvageWreck(s, u); if (err) toast(err, false); }
  else if (k === 'q' && u?.owner === 'player') { queueMode = !queueMode; setQueueMode(queueMode); }
  else if (k === 'z' && u?.owner === 'player') { const err = razeLair(s, u); if (err) toast(err, false); }
  else if (k === 'u' && u?.owner === 'player') { const c = u.loc.k === 'aboard' ? unitById(s, u.loc.carrier) : u; if (c && UNIT_MAP[c.type].troops) { const err = unloadCarrier(s, c); toast(err ?? 'Troops deployed.', !err); } }
  else if (k >= '1' && k <= '4') { const btns = $('modes').querySelectorAll('button'); (btns[Number(k) - 1] as HTMLButtonElement)?.click(); return; }
  else return;
  refresh();
});

// ------------------------------------------------------------ render
const cache: Record<string, string> = {};
// ------------------------------------------------------------ Codex search: filters the entry list in place
let pediaQ = '';
function applyPediaFilter() {
  const inp = document.getElementById('pedia-q') as HTMLInputElement | null; if (!inp) return;
  if (inp.value !== pediaQ) inp.value = pediaQ;
  const list = document.querySelector('.pd-list') as HTMLElement | null; if (!list) return;
  const q = pediaQ.trim().toLowerCase(), cat = list.dataset.cat;
  list.querySelectorAll<HTMLElement>('.pd-item').forEach(el => { el.hidden = q ? !(el.dataset.k ?? '').includes(q) : el.dataset.cat !== cat; });
}
document.addEventListener('input', e => { const t = e.target as HTMLElement; if (t.id === 'pedia-q') { pediaQ = (t as HTMLInputElement).value; applyPediaFilter(); } });
function put(id: string, html: string) { if (cache[id] !== html) { $(id).innerHTML = html; cache[id] = html; } }
function refresh() {
  renderMenu();
  engine.sync(s);
  updateOverlays();
  scanLog();
  put('topbar', topBar(s));
  put('strip', strip(s, screen));
  put('tracker', tracker(s));
  if (s.tutorial && screen === 'help') s.tutorial.pedia = true;
  advanceTutorial(s, { pediaSeen: !!s.tutorial?.pedia, tutorialTurns: s.turn - (s.tutorial?.t0 ?? s.turn) });
  put('tutorial', tutorialCard(s));
  put('report', menu || screen ? '' : reportHtml(report, reportOpen));
  put('objective', objectiveCard(s));
  const city = cityId != null ? settlementById(s, cityId) : undefined;
  if (cityId != null && !city) cityId = null;
  $('city').classList.toggle('show', !!city);
  $('outliner').style.display = city ? 'none' : '';
  if (city) put('city', cityDrawer(s, city, cityTab)); else put('outliner', outliner(s, sel, collapsed));
  const sp = selectionPanel(s, sel);
  $('selpanel').classList.toggle('show', !!sp);
  put('selpanel', sp);
  put('modes', modesHtml());
  put('lenses', lensesHtml());
  put('endturn', endTurnCluster(endTurnPrompt(s, engine.busy, idleUnits()), engine.busy));
  const mode = placing ? `Placing ${BUILDING_MAP[placing.b].name}: click a green hex inside the footprint · Esc cancels` : landing != null ? 'Choose a landing site: click a green hex · Esc cancels' : satPlacing != null ? 'Click the hex to park the satellite over · Esc cancels' : bombing != null ? 'Click a hostile hex to bombard from orbit · Esc cancels' : '';
  $('modebar').textContent = mode; $('modebar').style.display = mode ? 'block' : 'none';
  $('screen').classList.toggle('show', !!screen);
  audio.setTension(tension());
  if (screen === 'audio' && shownScreen === 'audio' && !audioDirty) { /* keep sliders live while dragging */ }
  else if (screen) { audioDirty = false; shownScreen = screen; const sc = ($('scrframe').querySelector('.scr-body') as HTMLElement | null)?.scrollTop ?? 0; put('scrframe', screenHtml(s, screen)); const b = $('scrframe').querySelector('.scr-body') as HTMLElement | null; if (b) b.scrollTop = sc; if (screen === 'help') applyPediaFilter(); }
  else { cache.scrframe = ''; shownScreen = null; }
  showPopup();
}
engine.onPhase = o => {
  const el = $('phase');
  if (!o && turnPending) { turnPending = false; audio.play('newturn'); }
  if (!o || o === 'upkeep' || o === 'player') { el.style.display = 'none'; refresh(); return; }
  el.textContent = `${OWNER_NAME(s, o)} ${o === 'raiders' || o === 'wild' ? 'are' : 'is'} moving`;
  el.style.display = 'block';
};

let lastMini = 0;
function loop(t: number) {
  engine.frame();
  if (t - lastMini > 400) { engine.drawMinimap($('minimap') as HTMLCanvasElement); lastMini = t; }
  requestAnimationFrame(loop);
}
applyLayout();
goHome();
setInterval(refresh, 500);
requestAnimationFrame(loop);
(window as any).game = {
  get state() { return s; }, get sel() { return sel; }, engine, endTurn: () => doEndTurn(), refresh, noteQueue,
  audio,
  pathLen(id: number, c: number, r: number) { const u = unitById(s, id); return u ? (pathTo(s, u, { c, r }, true)?.length ?? -1) : -1; },
  hexScreen(body: string, c: number, r: number) {
    const v = engine.hexPos(body, { c, r }).project(engine.camera);
    const rect = engine.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + (v.x * 0.5 + 0.5) * rect.width, y: rect.top + (-v.y * 0.5 + 0.5) * rect.height };
  },
};
void catIcon;
