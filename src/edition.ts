// Build edition. `VITE_DEMO=1 npm run build` makes the free demo: the full game up to DEMO_TURNS, then an end-of-demo
// card pointing to the store page (VITE_STORE_URL). Saves made in the demo carry over to the full game.
export const DEMO = import.meta.env.VITE_DEMO === '1';
export const DEMO_TURNS = Number(import.meta.env.VITE_DEMO_TURNS ?? 120);
export const STORE_URL = String(import.meta.env.VITE_STORE_URL ?? 'https://itch.io');
export const VERSION = '0.3.0';
