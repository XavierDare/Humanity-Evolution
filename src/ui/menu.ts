// Main menu: shown at start-up and from the in-game Menu button. New game setup (difficulty, pace, seed),
// continue / load the saved game, and settings (sound, interface layout).
import { DIFFICULTY, PACE, type Difficulty, type Pace } from '../sim/state';
import { icon } from './icons';
import { DEMO, DEMO_TURNS, STORE_URL, VERSION } from '../edition';
import { CREDITS } from './credits';
import { BACKGROUNDS, LEADER_COLORS, PORTRAITS, TRAITS } from '../data/progression';
import type { LeaderSetup } from '../sim/progression';

export type MenuPage = 'main' | 'new' | 'leader' | 'settings' | 'credits' | 'load' | 'save';
/** One save slot as listed on the Load and Save pages. */
export interface SaveInfo { key: string; label: string; auto: boolean; detail: string | null; when: string | null }
export interface MenuState {
  page: MenuPage;
  difficulty: Difficulty;
  pace: Pace;
  seed: string;
  /** summary of the newest saved game (for Continue), or null when there is none */
  save: string | null;
  /** every save slot, filled or empty */
  slots: SaveInfo[];
  /** start the new game with the guided tutorial */
  tutorial: boolean;
  /** a game is running behind the menu (opened from inside the game) */
  inGame: boolean;
  leader: LeaderSetup;
}

const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export function menuHtml(m: MenuState, settingsBody: string) {
  const title = `<div class="mm-title"><div class="mm-logo">${icon('star', '', 34)}</div><h1>Humanity Evolution</h1><p>${DEMO ? `Demo · the first ${DEMO_TURNS} turns · <a href="${STORE_URL}" target="_blank" rel="noopener">get the full game</a>` : 'From the ashes of Terra to the stars'}</p></div>`;
  if (m.page === 'new') {
    const pick = <K extends string>(kind: string, cur: K, opts: Record<K, { name: string; desc: string }>) =>
      `<div class="mm-opts">${(Object.keys(opts) as K[]).map(k => `<button class="mm-opt${k === cur ? ' on' : ''}" data-act="menu-${kind}" data-id="${k}"><b>${esc(opts[k].name)}</b><span>${esc(opts[k].desc)}</span></button>`).join('')}</div>`;
    return `<div class="mm-panel">${title}
      <h2>New game</h2>
      <div class="mm-cat">Difficulty <small>enemy damage and how many raiders and beasts roam</small></div>${pick('diff', m.difficulty, DIFFICULTY)}
      <div class="mm-cat">Game pace <small>how long building, training and research take</small></div>${pick('pace', m.pace, PACE)}
      <div class="mm-cat">World seed <small>leave empty for a random world, or type a number to replay one</small></div>
      <input id="mm-seed" class="mm-input" inputmode="numeric" placeholder="random" value="${esc(m.seed)}">
      <div class="mm-cat">Tutorial <small>a short guide through the first turns</small></div>${pick('tut', m.tutorial ? 'on' : 'off', { on: { name: 'On', desc: 'Step-by-step tips for your first game' }, off: { name: 'Off', desc: 'I know how to play' } })}
      <div class="mm-row">${btnM('menu-back', 'Back')}${btnM('menu-leader', `Next: your leader ${icon('next', '', 16)}`, 'gold big')}</div></div>`;
  }
  if (m.page === 'leader') {
    const L = m.leader;
    const card = (act: string, id: string, on: boolean, name: string, desc: string) => `<button class="mm-opt${on ? ' on' : ''}" data-act="${act}" data-id="${id}"><b>${esc(name)}</b><span>${esc(desc)}</span></button>`;
    return `<div class="mm-panel mm-wide">${title}
      <h2>Your leader</h2>
      <div class="ld-top"><div class="ld-portrait" style="--c:${L.color}">${icon(L.portrait, '', 54)}</div>
        <div class="ld-id"><div class="mm-cat" style="margin-top:0">Name</div><input id="ld-name" class="mm-input" maxlength="28" value="${esc(L.name)}">
          <div class="ld-pick">${PORTRAITS.map(p => `<button class="ld-ico${p === L.portrait ? ' on' : ''}" data-act="menu-portrait" data-id="${p}">${icon(p, '', 22)}</button>`).join('')}
          ${LEADER_COLORS.map(c => `<button class="ld-col${c === L.color ? ' on' : ''}" style="--c:${c}" data-act="menu-color" data-id="${c}"></button>`).join('')}</div></div></div>
      <div class="mm-cat">Background <small>who your leader was before the Fall: one strong bonus</small></div>
      <div class="mm-opts">${BACKGROUNDS.map(b => card('menu-bg', b.id, L.background === b.id, b.name, b.desc)).join('')}</div>
      <div class="mm-cat">Traits <small>pick two (${L.traits.length}/2): most cut both ways. More perks unlock as your leader gains experience.</small></div>
      <div class="mm-opts">${TRAITS.map(t => card('menu-trait', t.id, L.traits.includes(t.id), t.name, t.desc)).join('')}</div>
      <div class="mm-row">${btnM('menu-new', 'Back')}${btnM('menu-start', `${icon('newgame', '', 18)} Start`, 'gold big', L.traits.length === 2 ? null : 'Pick two traits')}</div></div>`;
  }
  if (m.page === 'credits') {
    return `<div class="mm-panel">${title}<h2>Credits</h2>
      <p class="mm-note">3D models from Sketchfab, licensed under <a href="http://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. They were converted to flat-shaded low-poly meshes (decimated, recoloured, rescaled and reoriented).</p>
      <table class="mm-credits">${CREDITS.map(c => `<tr><td>${esc(c.use)}</td><td><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title)}</a></td><td>${esc(c.author)}</td></tr>`).join('')}</table>
      <p class="mm-note">Other models, music and textures were supplied by the project owner.</p>
      <div class="mm-row">${btnM('menu-back', 'Back', 'gold')}</div></div>`;
  }
  if (m.page === 'load' || m.page === 'save') {
    const saving = m.page === 'save';
    const rows = m.slots.filter(x => saving ? !x.auto : x.detail).map(x => `<div class="mm-slot${x.detail ? '' : ' empty'}">
        <div class="mm-slot-info"><b>${esc(x.label)}</b><span>${x.detail ? `${esc(x.detail)}${x.when ? ` · saved ${esc(x.when)}` : ''}` : 'Empty'}</span></div>
        <div class="mm-slot-btns">${saving ? btnM('menu-saveto', x.detail ? 'Overwrite' : 'Save here', 'gold', null, x.key)
          : btnM('menu-loadfrom', 'Load', 'gold', null, x.key) + btnM('menu-delete', 'Delete', '', null, x.key)}</div></div>`).join('');
    return `<div class="mm-panel">${title}<h2>${saving ? 'Save game' : 'Load game'}</h2>
      <p class="mm-note">${saving ? 'Pick a slot. The game also autosaves every 5 turns (the last three autosaves are kept).' : 'Saves are kept in this browser.'}</p>
      <div class="mm-slots">${rows || '<p class="mm-note">No saved games yet.</p>'}</div>
      <div class="mm-row">${btnM('menu-back', 'Back', 'gold')}</div></div>`;
  }
  if (m.page === 'settings') {
    return `<div class="mm-panel">${title}<h2>Settings</h2>${settingsBody}<div class="mm-row">${btnM('menu-back', 'Back', 'gold')}</div></div>`;
  }
  return `<div class="mm-panel mm-main">${title}
    <div class="mm-col">
      ${m.inGame ? btnM('menu-resume', `${icon('next', '', 18)} Resume`, 'gold big') : ''}
      ${!m.inGame && m.save ? btnM('menu-continue', `${icon('next', '', 18)} Continue <small>${esc(m.save)}</small>`, 'gold big') : ''}
      ${btnM('menu-new', `${icon('newgame', '', 18)} New game`, m.save || m.inGame ? 'big' : 'gold big')}
      ${btnM('menu-load', `${icon('load', '', 18)} Load game`, 'big', m.slots.some(x => x.detail) ? null : 'No saved game yet')}
      ${m.inGame ? btnM('menu-save', `${icon('save', '', 18)} Save game`, 'big') : ''}
      ${btnM('menu-settings', `${icon('settings', '', 18)} Settings`, 'big')}
    </div>
    <p class="mm-foot">Turn-based strategy · v${VERSION}${DEMO ? ' demo' : ''} · saves stay on this device · <a href="#" data-act="menu-credits">Credits</a></p></div>`;
}

function btnM(act: string, label: string, cls = '', dis: string | null = null, id = '') {
  return `<button class="btn mm-btn ${cls}" data-act="${act}"${id ? ` data-id="${esc(id)}"` : ''}${dis ? ` disabled title="${esc(dis)}"` : ''}>${label}</button>`;
}
