import { defineConfig } from 'vite';
// Relative base so the build loads from file:// (Electron, offline HTML); inline fonts, music and other assets (the offline build is one file).
export default defineConfig({ base: './', build: { assetsInlineLimit: 4 * 1024 * 1024, chunkSizeWarningLimit: 6000 } });
