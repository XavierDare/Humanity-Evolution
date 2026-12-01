// Entry point: fetch the model libraries (shown as a loading bar), then start the game.
import { loadAssets } from './render/assets/registry';

const bar = document.getElementById('boot-bar');
const label = document.getElementById('boot-label');
loadAssets((done, total) => {
  if (bar) bar.style.width = `${Math.round((done / total) * 100)}%`;
  if (label) label.textContent = `Loading models ${done}/${total}`;
})
  .then(() => import('./main'))
  .then(() => document.getElementById('boot')?.remove())
  .catch(err => { if (label) label.textContent = `Could not load the game: ${err?.message ?? err}. Reload the page to try again.`; });
