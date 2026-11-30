# Humanity Evolution: Unreal Engine plan

## 1. The game in one paragraph
Post-apocalyptic 4X. The Vharr burned Terra, and humanity survives in a mountain bunker (Cheyenne Deep). The
player scouts a ruined planet, reverse-engineers alien wrecks, climbs to orbit, settles the Sol system, unlocks FTL,
and deals with 15 alien civilizations (7 star-faring, 8 pre-FTL) by study, trade, diplomacy or conquest. The
signature mechanic is **logistics**: every settlement has its own stockpile, and goods move only on real convoys,
which raiders, beasts and hostile fleets can ambush.

## 2. Reference implementation (branch `v2-turn-based-3d`)
Port these; they are tested (`tests/mechanics.ts` passes 10 end-to-end checks).

| v2 file | Contains | Unreal destination |
|---|---|---|
| `src/data/types.ts` | 11 resources, modifier list (`Mods`) | `EResource` enum, `FHEModifiers` struct |
| `src/data/techs.ts` | ~55 techs in 8 branches, costs, prereqs, effects | DataTable `DT_Techs` |
| `src/data/buildings.ts` | ~45 buildings/modules: costs, workers, energy, inputs/outputs, required deposits | DataTable `DT_Buildings` |
| `src/data/units.ts` | ~35 units across infantry/land/water/sub-light/FTL plus hostiles | DataTable `DT_Units` |
| `src/data/factions.ts` | 15 factions, homeworld types, 16 systems, fold lanes | DataTable `DT_Factions`, `DT_Systems` |
| `src/world/terrain.ts` | 19 terrain types, 11 deposit features | DataTable `DT_Terrain` |
| `src/world/rng.ts`, `gen.ts` | Seeded universe: systems → planets/moons/belts → hex surfaces | `UHEWorldGenerator` |
| `src/world/hex.ts` | Odd-r hex grid, distance, A*, reachability | `FHexGrid` utility |
| `src/sim/*.ts` | Turn engine, economy, units/combat, logistics, AI, diplomacy, fog | `HumanityCore` subsystems (below) |

Balance learnings from the scripted playthrough (`tests/bot.ts`):
- Salvage must be reachable early (an unguarded small wreck 3–4 hexes from the start, plus a salvage trickle from scavenging ruins).
- Exotic matter (needed for FTL) sits behind the guarded Mothership wreck, so the player has to fight for it.
- Vharr raids must be beatable mid-game and must withdraw. Use the `vraider` unit; stations need gun batteries.

## 3. Architecture
```
Source/HumanityEvolution/
  Core/          (no AActor deps)  GameState structs, TurnManager, Economy, Logistics, Combat, AI, Diplomacy, Fog, WorldGen
  World/         AHexMapActor (instanced static meshes per terrain), ASystemMapActor, AGalaxyMapActor, APlanetGlobeActor
  Units/         AUnitPawn (visual only, driven by Core state), movement interpolation, selection decals
  Settlements/   ASettlementActor (building meshes on hexes, ambient citizens via Niagara or ISM crowds)
  Camera/        AStrategyCameraPawn (edge-scroll, WASD, wheel zoom, rotate; per-view limits)
  UI/            UMG widgets (C++ base classes + WBP_ assets made through Unreal MCP)
  Save/          USaveGame wrapping the Core state
```
- **Game state** lives in a `UHEGameInstanceSubsystem` (Core). Actors only render it and send commands to it.
- **Turns:** `UTurnManager::EndTurn()` runs AI owners in order (each xeno faction, then raiders, then wildlife), then upkeep. Each phase emits `FSimEvent`s; the presentation layer plays them back with a banner ("Ossuan Choir is moving…") and lets the player skip.
- **Map scales:** one persistent level with four "map modes" (galaxy, system, orbit, surface) shown and hidden by a
  `UMapModeSubsystem`. It mirrors the Stellaris galaxy-to-system zoom and Civ's single tactical map.

## 4. UI spec (Stellaris + Civilization style)
Dark sci-fi panels, beveled frames, faction-colored accents, icon-forward layout, tooltips everywhere.

**Top resource bar (Stellaris):** full-width strip. Turn and date, then empire totals with per-turn deltas
(food, water, alloys, components, salvage, fuel, exotics, research, credits, population). Hovering a resource
shows a breakdown by settlement. A menu button sits on the right.

**Left outliner (Stellaris):** collapsible list of settlements, fleets/armies, convoys and routes, and idle units.
Clicking an entry jumps the camera to it.

**Bottom-right End Turn cluster (Civilization):** a large circular End Turn button. Above it, a "next action"
prompt ("Unit needs orders", "Choose research", "Settlement idle"); clicking the prompt cycles through items
that need attention.

**Bottom-left selection panel (Civilization):** unit portrait/icon, HP, moves, attack/defense, and action buttons
(Move, Attack, Fortify, Found Outpost, Land, Fly to, Jump, Disband) in a row with hotkeys.

**Settlement screen (Civ city view):** the camera zooms to the settlement, owned hexes highlight, and
placement shows valid hexes with yield previews. A right-hand panel lists the stockpile with deltas, a building
list, build options grouped by category, and a production queue.

**Full-screen overlays (Stellaris tabs):** Technology tree (branch columns, prereq lines), Logistics
(route list plus route editor with manifest rows and a convoy risk preview), Diplomacy (faction portraits,
relation and knowledge meters, actions), Event log.

**Map overlays:** lenses as in Civ 6 (Resources, Threat, Logistics routes, Territory), toggled from the minimap.
Minimap at bottom-right, above the End Turn cluster.

**Event popups (Stellaris):** first contact, discoveries, objectives and raids, each a modal card with art
placeholder, text and a choice or OK button.

## 5. Milestones (compile and screenshot after each)
1. **Project skeleton:** UE 5.7 C++ project `HumanityEvolution`, modules `HumanityEvolution` + `HumanityCore`, strategy camera, empty map modes. Commit.
2. **Data:** import all DataTables from the v2 TS data; a commandlet or editor utility validates references.
3. **World gen + hex surface:** seeded generation; Terra surface as instanced hex tiles with height, terrain materials, deposit props, fog of war.
4. **Units and turns:** selection, reachable-hex highlight, A* move with animation, attack, End Turn with AI phases, raiders and wildlife.
5. **Settlements and economy:** found outposts, place buildings on hexes, production, population, research.
6. **UI pass:** everything in section 4 (top bar, outliner, End Turn cluster, selection panel, settlement screen, tech tree).
7. **Logistics:** routes, real convoys on the map, escorts, ambushes, route editor UI.
8. **Space:** orbit and system views, probes and surveys, stations, lifters, colony landers.
9. **FTL and xenos:** galaxy map, fold scouts, first contact, diplomacy, trade, conquest, Vharr raids.
10. **Polish:** VFX (Niagara), audio, save/load, Windows packaging.

## 6. Setup on the owner's PC
1. Install **Unreal Engine 5.7** from the Epic Games Launcher.
2. Install **Visual Studio 2022** with the "Game development with C++" workload (Unreal needs it to compile C++).
3. Install the **Claude desktop app** (or Claude Code), enable the **Unreal Engine Skills** plugin, and follow its README to enable the Unreal MCP plugin in the Editor.
4. Clone this repo, open Claude in that folder, and ask it to start Milestone 1.
