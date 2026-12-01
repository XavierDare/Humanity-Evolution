// Main menu: shown at start-up and from the in-game Menu button. New game setup (difficulty, pace, seed),
// continue / load the saved game, and settings (sound, interface layout).
import { DIFFICULTY, PACE, type Difficulty, type Pace } from '../sim/state';
import { icon } from './icons';
import { CREDITS } from './credits';

export type MenuPage = 'main' | 'new' | 'settings' | 'credits';
export interface MenuState {
  page: MenuPage;
  difficulty: Difficulty;
  pace: Pace;
  seed: string;
  /** summary of the saved game, or null when there is none */
  save: string | null;
  /** a game is running behind the menu (opened from inside the game) */
  inGame: boolean;
}

const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export function menuHtml(m: MenuState, settingsBody: string) {
  const title = `<div class="mm-title"><div class="mm-logo">${icon('star', '', 34)}</div><h1>Humanity Evolution</h1><p>From the ashes of Terra to the stars</p></div>`;
  if (m.page === 'new') {
    const pick = <K extends string>(kind: string, cur: K, opts: Record<K, { name: string; desc: string }>) =>
      `<div class="mm-opts">${(Object.keys(opts) as K[]).map(k => `<button class="mm-opt${k === cur ? ' on' : ''}" data-act="menu-${kind}" data-id="${k}"><b>${esc(opts[k].name)}</b><span>${esc(opts[k].desc)}</span></button>`).join('')}</div>`;
    return `<div class="mm-panel">${title}
      <h2>New game</h2>
      <div class="mm-cat">Difficulty <small>enemy damage and how many raiders and beasts roam</small></div>${pick('diff', m.difficulty, DIFFICULTY)}
      <div class="mm-cat">Game pace <small>how long building, training and research take</small></div>${pick('pace', m.pace, PACE)}
      <div class="mm-cat">World seed <small>leave empty for a random world, or type a number to replay one</small></div>
      <input id="mm-seed" class="mm-input" inputmode="numeric" placeholder="random" value="${esc(m.seed)}">
      <div class="mm-row">${btnM('menu-back', 'Back')}${btnM('menu-start', `${icon('newgame', '', 18)} Start`, 'gold big')}</div></div>`;
  }
  if (m.page === 'credits') {
    return `<div class="mm-panel">${title}<h2>Credits</h2>
      <p class="mm-note">3D models from Sketchfab, licensed under <a href="http://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. They were converted to flat-shaded low-poly meshes (decimated, recoloured, rescaled and reoriented).</p>
      <table class="mm-credits">${CREDITS.map(c => `<tr><td>${esc(c.use)}</td><td><a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title)}</a></td><td>${esc(c.author)}</td></tr>`).join('')}</table>
      <p class="mm-note">Other models, music and textures were supplied by the project owner.</p>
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
      ${btnM('menu-load', `${icon('load', '', 18)} Load saved game${m.save ? ` <small>${esc(m.save)}</small>` : ''}`, 'big', m.save ? null : 'No saved game yet')}
      ${m.inGame ? btnM('menu-save', `${icon('save', '', 18)} Save game`, 'big') : ''}
      ${btnM('menu-settings', `${icon('settings', '', 18)} Settings`, 'big')}
    </div>
    <p class="mm-foot">Turn-based strategy · saves stay in this browser · <a href="#" data-act="menu-credits">Credits</a></p></div>`;
}

function btnM(act: string, label: string, cls = '', dis: string | null = null) {
  return `<button class="btn mm-btn ${cls}" data-act="${act}"${dis ? ` disabled title="${esc(dis)}"` : ''}>${label}</button>`;
}
