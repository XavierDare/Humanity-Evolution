# Humanity Evolution — art bible

**Style:** weathered low-poly military sci-fi. Faceted, chamfered hulls in worn ceramic and gunmetal, panel lines
and stripes in each owner's colour; humanity's teal signal lights against a rust-and-ash wasteland. Alien factions
read as organic and glowing in their own colour. Everything that is powered has a light: windows, engines, beacons.

**Palette** (single source: `src/render/palette.ts`)
| Job | Hex | Name |
|---|---|---|
| Hull primary | `#C8CCD4` | worn ceramic |
| Hull secondary | `#3A3F46` | gunmetal |
| Military | `#4E5A50` | olive drab |
| Shadow / trim | `#1C2026` | void blue |
| Wasteland | `#6E5D52` | ash |
| Human accent | `#4FE3FF` | signal teal |
| Heat / engines | `#FF8A3D` | thruster orange |
| Windows | `#FFD9A0` | warm lamp |
| Hazard | `#E8B23A` | hazard yellow |

**Mood:** low hazy sun through fallout: a warm key light (`#FFE2C0`, ~40° elevation) raking across the hexes, a cool
blue sky bounce and warm ground bounce in the ambient, shadows deep but blue, never black. Emissive parts (windows,
engines, beacons, alien glows) carry bloom; nothing else does. ACES tone mapping, light vignette.

**Model rules**
- Silhouette first: each unit must be identifiable as a black shape from the gameplay camera.
- Bevel edges (rounded boxes), taper hulls, tilt parts: nothing important is a plain axis-aligned box.
- Two-tone minimum plus the owner colour as a stripe or panel; one emissive detail per model.
- Nothing is a statue: radar dishes turn, beacons blink, drones and hovercraft bob, alien parts pulse.
