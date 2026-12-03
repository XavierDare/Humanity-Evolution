# Releasing Humanity Evolution

## Before the first sale

Read `docs/LICENSES.md`: a few supplied assets (BTR-80, Soldier, Sniper-body, sniper gun, drone concept) and the five
music tracks must be confirmed or replaced first.

## Builds

| Command | Output (in `release/`) |
|---|---|
| `npm run dist:win` | Windows installer (`.exe`, NSIS) and portable `.zip` |
| `npm run dist:mac` | macOS `.dmg` and `.zip` for Intel and Apple silicon (run on a Mac) |
| `npm run dist:linux` | Linux `.AppImage` and `.tar.gz` |
| `npm run demo:win` / `demo:mac` / `demo:linux` | the same for the free demo, in `release/demo/` |
| `npm run demo:web` | the demo as a web build in `dist/` (for an itch.io browser demo: zip `dist/` and upload as HTML) |

The demo is the full game up to turn 120, then an end-of-demo card with a link to the store page. Set the link in
`.env.demo` (`VITE_STORE_URL=`) before building it. Saves carry over to the full game.

Windows installers need Windows (or Wine) and macOS packages need a Mac, so the easiest way to get every platform is the
GitHub workflow:

1. Merge `v6-audio` into `main` (GitHub only lets you start a workflow by hand once it is on the default branch).
2. On GitHub: **Actions → Desktop builds → Run workflow**. Or push a tag such as `v0.3.0`.
3. After 10–15 minutes, the run's page lists six downloads: full game and demo for Windows, macOS and Linux.

Nothing is code-signed yet: Windows SmartScreen shows "Unknown publisher" (More info → Run anyway) and macOS asks to
right-click → Open the first time. That is normal for small indie releases on itch.io; buy signing certificates later
if it becomes a problem (Windows: an OV or EV certificate; macOS: the Apple Developer Program, US$99 a year).

## itch.io

1. Create a project: Kind **Downloadable**, pricing **Paid** (suggested US$7.99 early access) with "allow more".
2. Upload the Windows, macOS and Linux builds, tagging each with its platform.
3. Upload the web demo as a second, free project (Kind **HTML**, 1920×1080, fullscreen button on), or as a free
   download on the same page.
4. Cover image 630×500 and screenshots: see `marketing/`.
5. Optional: install the itch.io `butler` tool to push updates from the command line.

## Store page text (draft)

**Short description:** Turn-based 3D space strategy. Rebuild a ruined Earth, run supply lines through the wasteland,
reach orbit, fold space and face fifteen alien civilizations.

**Long description:**

The Vharr burned Terra. From the bunkers of Cheyenne Deep, the last of humanity climbs back out.

- **Rebuild a dead world.** Scout the wasteland, excavate alien wrecks, found settlements, and keep your people fed,
  watered and powered while raiders hit your convoys and radioactive storms drift across the map.
- **Reach for the stars.** Launch satellites, build orbital stations and shipyards, settle the Moon and Mars, then fold
  space to the systems beyond.
- **Fifteen alien civilizations**, each with its own people, cities, unique units and agenda. Trade, sign treaties,
  forge alliances, make vassals, or go to war on the ground and in orbit.
- **Choose what humanity becomes.** Stay purely human, splice with alien life, or transcend the flesh. Each path changes
  your armies, your people and how they look.
- **Hold your civilization together.** Civics, stability, three factions inside humanity, and crises from plague to
  rogue AI in the middle years.
- **Three ways to win:** conquer the Vharr throne, unite five star-faring powers in the Grand Concord, or restore Terra.

**Tags:** strategy, 4X, turn-based, space, sci-fi, post-apocalyptic, hex grid, singleplayer.

## Version

The version is in `package.json` and `src/edition.ts`; raise both for each release.
