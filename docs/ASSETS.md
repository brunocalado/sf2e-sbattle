# Assets

Every font, image, texture or sound the module ships or points to, where it comes from and under
which licence. An asset is added here in the same commit that adds it to the module.

## Shipped with the module

| File | Used for | Source | Licence |
|---|---|---|---|
| `fonts/SpaceGrotesk.woff2` | Headings | Space Grotesk, The Space Grotesk Project Authors (https://github.com/floriankarsten/space-grotesk) | SIL Open Font License 1.1 (`fonts/SpaceGrotesk-OFL.txt`) |
| `fonts/Inter.woff2` | Body text | Inter, The Inter Project Authors (https://github.com/rsms/inter) | SIL Open Font License 1.1 (`fonts/Inter-OFL.txt`) |
| `fonts/JetBrainsMono.woff2` | Numbers and small labels | JetBrains Mono, The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono) | SIL Open Font License 1.1 (`fonts/JetBrainsMono-OFL.txt`) |

The fonts are the same files SF2e Builder ships, declared here under this module's own family
names (`"SF2eSB Space Grotesk"`, `"SF2eSB Inter"`, `"SF2eSB JetBrains Mono"`).

### Sounds

All are dedicated to the public domain under CC0 1.0
(https://creativecommons.org/publicdomain/zero/1.0/): no credit is required, and it is given here
anyway. The files are unmodified copies, renamed; the two from Freesound are its MP3 previews.

| File | Plays for | Source |
|---|---|---|
| `sounds/beam-1.mp3`, `sounds/beam-2.mp3` | A Strike or Area Fire with a weapon outside the projectile group (one at random) | `laser2`, `laser3` from Digital Audio, Kenney (https://kenney.nl/assets/digital-audio) |
| `sounds/missile.mp3` | A Strike or Area Fire with a projectile weapon | "Missile firing fl", NHMWretched (https://freesound.org/people/NHMWretched/sounds/151858/) |
| `sounds/shield-1.ogg`, `sounds/shield-2.ogg` | Damage that only Shield Points took (one at random) | `forceField_000`, `forceField_001` from Sci-fi Sounds, Kenney (https://kenney.nl/assets/sci-fi-sounds) |
| `sounds/shields-up.ogg` | Generate Shields | `forceField_003` from Sci-fi Sounds, Kenney (same page) |
| `sounds/shields-down.mp3` | A hit that spends the last Shield Points | `lowDown` from Digital Audio, Kenney (https://kenney.nl/assets/digital-audio) |
| `sounds/hull.ogg` | Damage to Hull Points | `explosionCrunch_000` from Sci-fi Sounds, Kenney (https://kenney.nl/assets/sci-fi-sounds) |
| `sounds/power-up.ogg` | Repair Station, Jump Start | `teleport_02` from 50 CC0 Sci-Fi SFX, rubberduck (https://opengameart.org/content/50-cc0-sci-fi-sfx) |
| `sounds/alarm.mp3` | A starship becoming more compromised | "Generic Spaceship Alarm 01", Tim_Verberne (https://freesound.org/people/Tim_Verberne/sounds/514080/) |

## Made for this module

### The default interior

© 2026 Mestre Digital. Licensed under Creative Commons Attribution-NonCommercial 4.0 International
(CC BY-NC 4.0, https://creativecommons.org/licenses/by-nc/4.0/), not under the module's GPL-3.0:
you may share and adapt them for non-commercial use, crediting the author. The picture of the model
below (`docs/blender-model.webp`) is under the same licence.

| File | What it is | Licence |
|---|---|---|
| `assets/interiors/default-deck.webp` | The default interior's deck map, 2400 × 3400 px at 100 px per square. | CC BY-NC 4.0 |
| `assets/interiors/default-deck.json` | Its walls, doors, console points and sensor dock. | CC BY-NC 4.0 |

The map was made in Blender and rendered from above. This is the model behind it:

![The default interior's 3D model open in Blender](blender-model.webp)

Blender is free and open source, and donations help pay for its development. If you like the map,
please consider supporting it at the Blender Development Fund, its official donation site:
https://fund.blender.org/

### Drawn in code

No image file: these are drawn in code and are part of the module, under its GPL-3.0 licence.

| Where | What it is |
|---|---|
| `styles/base.css` (`--grain`, `--hairlines`, `--plate-gradient`, `--brackets`) | The hull-plating texture of the starship sheet's panels, the station bar, the sensor panel and the module's dialogs: CSS gradients, corner marks, and a grain the browser draws from an SVG noise filter (`feTurbulence`). |
| `styles/sensor-panel.css` (`.sensor-zones`) | The sensor panel's starfield (CSS radial gradients). |
| `templates/sensor-panel.hbs` | The ship and hazard shapes on the sensor panel (inline SVG). |
| `styles/spectacle.css`, `scripts/spectacle.js` | The effects of starship actions on the sensor panel (bolts, ripples, sparks, brackets, the breaking ship), the red alert vignette and the sparks over malfunctioning stations: CSS and inline SVG animated with GSAP, which the sf2e system loads. |

### Synthesized sounds

Synthesized for this module with SoX (oscillators, noise and filters, no samples), under its GPL-3.0
licence.

| File | Plays for |
|---|---|
| `sounds/thrusters.ogg` | Boost Thrusters, Evade, Change Heading |
| `sounds/scan.ogg` | Seek Starships, Scan Target, Lock On, Target Lock |
| `sounds/explosion.ogg` | A starship destroyed |

## Referenced, not shipped

Loaded from Foundry or the game system already installed; the module only names them.

| Path | Used for | Comes with |
|---|---|---|
| `Compendium.sf2e.conditions.Item.AJh5ex99aV6VTggg` | Off-guard, granted by Inoperable | The sf2e system |
