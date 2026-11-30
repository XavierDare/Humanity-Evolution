# Terra Ascendant

A post-apocalyptic space strategy game about **logistics**. The Vharr burned Terra. From a mountain bunker,
rebuild, reverse-engineer alien wreckage, climb to orbit, spread across Sol, fold space, and deal with the
fifteen civilizations beyond, by study, trade, diplomacy or conquest.

Built with TypeScript + Vite (no engine runtime needed) and packaged for desktop with Electron.

## Play

```bash
npm install
npm run dev          # play in the browser at http://localhost:5173
npm run desktop      # play in a desktop window (Electron)
```

Build a Windows release (zip with `Terra Ascendant.exe`) or a Linux AppImage:

```bash
npm run dist:win
npm run dist:linux
```

Output goes to `release/`. Building the Windows zip works from Linux; a signed installer would need Windows (or wine).

## The game, era by era

1. **Survival (Terra).** Keep Cheyenne Deep fed, watered and powered. Found outposts across the wasteland: ruins
   to scavenge, iron to mine, ice to melt, and alien crash sites full of salvage guarded by derelict drones.
2. **Reverse-engineering.** Ship alien salvage home and research it: Xeno-Material Analysis → Drive Core
   Reverse-Engineering → **Sub-Light Thrusters**; Captured Power Cells → **Pulse Lasers**, Fusion, Deflectors.
3. **Orbit.** Build a Launch Complex and Orbital Lifters, then construct **Haven Station** in stages
   (Core → Habitat Ring → **Orbital Tether** to the Salt Flats → Drydock). It can become your new HQ.
4. **Sol.** Colonize Luna, Mars, Mercury, the Belt, Europa, Jupiter and Titan; Bulk Freighters and Shipyards.
5. **The Fold.** Fold-Space Theory + exotic matter → **Fold Drive**. Fifteen star systems, each home to a unique
   xeno faction (7 star-faring, 8 pre-FTL), each holding a unique technology.

### Logistics is the core mechanic

- Every site has its **own stockpile, power grid and workforce**. Construction pays from the local stockpile.
- **Routes** run looping convoys with a manifest: *"keep the destination stocked to N, never take the origin below R"*,
  plus a return manifest. Colonists are cargo too.
- Routes are **level-specific**: Haulers on the ground, Lifters surface↔orbit (need a Launch Complex), Bulk Freighters
  inside Sol, Fold Freighters between stars. You build transfer hubs to link levels.
- Every route uses a **dock** at both ends (Supply Depot, Distribution Center).
- Each leg crosses a **region with a threat level**. Convoys get ambushed: cargo stolen, ships destroyed. Successful raids
  embolden raiders (threat rises). Protect convoys with **escorts** and suppress regions with **patrols**.
- A dedicated **Logistics research branch**: Convoy Doctrine, Black-Box Tracking, Distribution Centers, Containerization,
  Sensor Nets, Orbital Tether, Bulk Freight, Logistics AI, Fold Freight Networks, Compressed Storage.

### Weapons

Humans fight with **mass drivers** (Coilguns → Railguns → Tungsten Penetrators → Spinal Mounts). Alien-derived
**energy weapons** (Pulse Lasers → Plasma Lances → Graviton Lances) excel against shielded raiders. Kinetics lose
effectiveness against shields unless pierced.

### Xeno factions

Learn each faction's technology by **Study** (Observation Post on a colony in their system), **Trade** (route the goods
they want to their homeworld for credits, relations and knowledge), **Diplomacy** (envoys → Accord/Uplift Pact at 60
relations) or **Occupation** (station a fleet in their system and invade; other civilizations will remember).

### Victory

- **Liberation**: occupy the Vharr Throne.
- **Concord**: sign Accords with five star-faring powers.
- **Terra Reborn**: complete the Terra Restoration megaproject (needs Myrrh'ani Xeno-Botany).

## Code layout

| Path | What |
|---|---|
| `src/data/` | Data tables: resources, buildings, units, techs, Terra/Sol/galaxy sites, regions, factions |
| `src/sim/` | Pure simulation: economy, logistics & raids, combat, factions, megaprojects, objectives |
| `src/ui/` | Canvas map renderer, side panels, route-planning dialog |
| `electron/` | Desktop wrapper |
| `tests/bot.ts` | Scripted playthrough that checks the whole progression is reachable (`npm test`) |

The simulation has no DOM dependencies, so balance can be tested headlessly: `npx tsx tests/bot.ts`.
