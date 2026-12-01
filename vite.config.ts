import { defineConfig } from 'vite';
// Relative base so the build loads from file:// (Electron, offline HTML); inline fonts and small assets.
export default defineConfig({ base: './', build: { assetsInlineLimit: 1024 * 1024, chunkSizeWarningLimit: 6000 } });
