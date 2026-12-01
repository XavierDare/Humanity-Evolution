# Humanity Evolution — project instructions

**Status:** the product is the **turn-based 3D web game** in `src/` (TypeScript + Three.js + Vite, packaged with Electron).
An Unreal Engine port was planned (`docs/UNREAL_PLAN.md`, branch `unreal-m1`) but is on hold: the owner could not get
the Unreal tooling working. Keep the plan for reference; do not work on Unreal unless asked.

## UI direction
The owner rejected the earlier plain-panel UI. The interface must follow **Stellaris / Civilization** conventions:
top resource bar with per-turn deltas and breakdown tooltips, left screen strip, outliner, Civ-style unit panel with
3D portrait and action buttons, round End Turn button with "next action" prompt, city management screen, full-screen
tech tree / logistics / diplomacy screens, event pop-up cards, map lenses and a minimap. No emoji in the UI: use
`src/ui/icons.ts`. Fonts (Rajdhani, Exo 2) are bundled so the offline single-file build looks identical.

## Layout
- `src/world/`: seeded universe generation, hex grid, terrain
- `src/data/`: resources, buildings, units, techs, factions
- `src/sim/`: rules (no DOM). Turn engine, economy, units/combat, logistics, AI, diplomacy, fog
- `src/render/`: Three.js engine (galaxy/system/orbit/surface views), procedural models, textures
- `src/ui/`: HUD (`hud.ts`), icons, portraits, route dialog
- `tests/`: `mechanics.ts` (end-to-end checks), `bot.ts` (scripted playthrough), `sim-check.ts`

## Working rules
- Run `npx tsc --noEmit -p .` and `npx tsx tests/mechanics.ts` after changes; screenshot the UI with Playwright.
- Commit to a branch, never straight to `main`. Ask the owner before merging.
