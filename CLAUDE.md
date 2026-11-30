# Humanity Evolution — project instructions

**Status:** the game is moving to **Unreal Engine 5.7 (C++)**. The TypeScript versions in this repo are design
prototypes, not the product:

- `main` (this branch, `src/`): v1, real-time 2D browser prototype. Obsolete.
- `v2-turn-based-3d` branch: v2, turn-based 3D browser prototype (Three.js). **This is the reference design.**
  Port its systems and data. Do not port its UI: the owner rejected it.

Read `docs/UNREAL_PLAN.md` before doing anything. It has the full design, the Unreal architecture, the
Stellaris/Civilization-style UI spec, and the milestone order.

## Working rules
- Target UE 5.7, C++ first. Use Blueprints only for assets and visual tweaks. Keep game rules in C++ so they stay
  testable and reviewable as text.
- Use the Unreal Engine Skills plugin (Unreal MCP) to create and inspect assets, widgets and levels in the running
  Editor. Compile and run after every milestone, and take an Editor or PIE screenshot to check the UI.
- Keep the simulation (turns, economy, logistics, AI) independent of rendering, as v2 does. It goes in a
  `HumanityCore` module that has no actor dependencies.
- Port data tables (techs, buildings, units, factions, terrain) from the v2 branch files listed in the plan into
  UE Data Tables (CSV/JSON import) or `UPrimaryDataAsset`s.
- Commit and push to a branch, never straight to `main`. Ask the owner before merging.
