import { defineConfig } from 'vite';
// Relative base so the built game loads from file:// inside Electron.
export default defineConfig({ base: './' });
