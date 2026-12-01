# Humanity Evolution

A turn-based 3D space strategy game. The Vharr burned Terra. From a mountain bunker, scout a ruined
planet, reverse-engineer alien wrecks, climb to orbit, settle the Sol system, fold space and deal with
the fifteen civilizations beyond, by study, trade, diplomacy or conquest. Every resource has to be
physically hauled, and convoys can be ambushed.

Built with TypeScript, Three.js and Vite; packaged for desktop with Electron.

## Play

```bash
npm install
npm run dev          # browser: http://localhost:5173
npm run desktop      # desktop window (Electron)
npm run dist:win     # Windows zip with Humanity Evolution.exe → release/
npm run dist:linux   # Linux AppImage → release/
npm test             # headless mechanics + stability tests
```

## How it plays

**Turns.** You give orders, press **End Turn** (Enter), and then every xeno faction takes its turn,
followed by scavenger raiders and wildlife. The world then updates: production, construction,
research, convoys, and ships in flight. AI moves you can see are animated, and Space skips the playback.

**Four map scales, all 3D and procedurally generated from the game seed:**
- **Galaxy:** 16 star systems joined by fold lanes. Uncharted until a Fold Scout visits.
- **Star system:** planets, moons, asteroid belts and the fold point, with ships in orbit and in transit.
- **Planet orbit:** the world itself (textured from its real terrain), its moons, your orbital stations.
- **Surface:** a hex map (up to 44×26) with terrain, elevation, forests, ruins, mountains and resource
  deposits, where cities and outposts are built and units fight. Small citizens and carts walk between buildings.

**Fog of war.** Terra is mostly unknown after the apocalypse. Recon teams and rovers reveal terrain,
Survey Probes map whole worlds from orbit, and Fold Scouts chart new stars and make first contact.

**Units by domain:**
| Domain | Units |
|---|---|
| Infantry | Marine Squad, Recon Team, Exo-Troopers, Engineer Crew |
| Land vehicles | Scout Rover, Settler Convoy, Gun-Truck, Railgun Tank |
| Water | Patrol Boat, Hover APC (amphibious) |
| Sub-light craft (in-system) | Survey Probe, Colony Lander, Mass-Driver Corvette, Torch Gunship |
| FTL craft | Fold Scout, Fold Colony Ship, Fold Frigate, Dreadnought |
| Supply vehicles (run by routes) | Armored Hauler, Cargo Barge, Orbital Lifter, Bulk Freighter, Fold Freighter |

Hostiles include Scavenger Bands (they hunt convoys from raider camps), Ash Stalkers and xeno beasts
(from nests), derelict Vharr Sentinel Drones guarding crash sites, Leviathans at sea, xeno armies and
starships, and Vharr raid fleets that fold into Sol once you reach orbit.

**Orders.** Click a hex to move; far targets become standing orders and the path shows a number where
each turn ends. Shift+click queues waypoints. Scouts can auto-explore (E).

**Settlements.** Each has its own stockpile, power grid and workforce. Most buildings are part of the city
itself and share its tile; how many fit grows with population. Only defenses (gun and missile batteries,
defensive perimeters, sensor towers) and wonders (Deep Archive, Memorial of the Fallen, Atmospheric
Terraformer) go on a hex of their own inside the footprint. **Tile improvements** (mines, salvage yards,
derricks, extractors, wells, xeno-orchards, solar fields, roads) are built by Engineer Crews standing on the
site, and more are unlocked by research. Naval docks need a coastal city. Launch Complexes let you found **orbital
stations** above a world, which then grow with modules (Habitat Ring, Orbital Shipyard, Fold Drive Yard,
Orbital Tether).

**Logistics.** Routes are run by the settlements: the origin pays for the vehicles, which then drive, sail
or fly the map on a loop by themselves (visible, but not commanded), following a
manifest ("keep the destination stocked to N, never take the origin below R"). The route type depends
on the two ends: ground, sea, lift (surface↔station), tether (instant, unraidable), in-system space, or
interstellar. Raiders, beasts and hostile fleets attack convoys and steal cargo, so clear the camps, guard
the roads with troops and research convoy armor. A destroyed convoy is rebuilt when the origin can afford it.

**Supply networks.** Settlements linked by a supply route whose convoy is on the road share one stockpile and
power grid. Losing the convoy splits the network until it is rebuilt. Units and buildings have upkeep (food and
water for soldiers, spare parts for vehicles and military buildings, fuel for aircraft and ships, power for robots).

**Wasteland.** Terra is a scorched desert of ash, dead cities and glassed craters, with drifting radioactive
fallout clouds that damage units lacking NBC protection, sealed cabins or a radiation-proof design.

**Sound.** Everything is synthesized live with the Web Audio API (no audio files): a soundscape and generative
score per environment (galaxy, system, orbit, and each world type), with calm and combat arrangements that
crossfade on fighting, nearby threats or war; positional weapon, impact, engine and footstep sounds; and
interface and event cues. Volume per channel in the Sound panel, M to mute.

**Weapons.** Human units fight with kinetic mass drivers that improve along the Mass Driver research
line. Energy weapons come from reverse-engineered alien tech and are better against shielded enemies.

**Xenos.** Fifteen factions (7 star-faring, 8 pre-FTL), each with a unique technology. You can learn it
by **Study** (an Observation Post near their capital), **Trade** (route the goods they want to their
capital), **Diplomacy** (envoys, then an Accord at 60 relations) or **Conquest** (besiege their capital).

**Victory:** capture the Vharr Throne, sign Accords with 5 star-faring powers, or build 5 Atmospheric
Terraformers on Terra.

## Code layout

| Path | What |
|---|---|
| `src/world/` | Seeded RNG/noise, hex math and pathfinding, galaxy/system/planet/surface generation, terrain |
| `src/data/` | Resources, buildings, units, tech tree, factions |
| `src/sim/` | Turn engine, economy, units & combat, logistics, AI, diplomacy, fog of war (no DOM; testable headless) |
| `src/render/` | Three.js engine: four views, procedural low-poly models, planet textures, animation playback |
| `src/ui/` | Side panels, route dialog |
| `tests/` | `mechanics.ts` checks every major system end to end; `sim-check.ts` runs a long stability test |
