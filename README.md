# SF2e Starship Battle

In Starfinder Tech Core, a starship battle puts every character at a station while the ships move between the zones of a sensor map. Run by hand, the GM has to track each ship's zone, heading and Shield Points, what is in range, and which stations are malfunctioning.

SF2e Starship Battle runs that battle in Foundry. The crew stand on the starship's interior map, each token on its station, and a bar above the hotbar shows that station's actions. A sensor panel shows the ships in their zones, and the GM's client checks every action, applies the damage and posts it to chat.

![A starship battle: ships trade beams on the sensor panel, the screen flashes red and shakes, and an enemy fighter is destroyed](docs/battle.webp)

The full battle, with sound, is on YouTube: [watch the video](https://youtu.be/iss3ExjbTnU).

[![Buy Me a Coffee](https://img.shields.io/badge/Buy_Me_a_Coffee-Donate-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/mestredigital) [![More Modules](https://img.shields.io/badge/Foundry%20VTT-More%20Modules-red?style=for-the-badge&logo=gamepad)](https://mestredigital.online/pages/projetos-en)

**[Read the user guide](docs/WIKI.md)** · **[Quick reference for the table](docs/GUIDE.md)**

The module is in alpha. Its data and scenes may change between versions, and a world set up with an older version may need its starships and interior made again.

## What it does

### Starships

The GM makes starships with the **Create Starship** button in the Actors directory. A player starship starts from one of the three Tech Core frames (Bulwark, Explorer, Skirmisher) and a level. An enemy starship starts from its stat block, and its Strikes and abilities are edited in the system's NPC sheet. A starship is an NPC with the `starship` trait, so the system's targeting, attacks and damage work on it as they are. Starship hazards from a compendium need no setup.

The starship sheet shows Hull and Shield Points, AC, saves you click to roll, Speed and sensor range, the battle stations with their grade and malfunction switch, each gunnery's weapon, the expansion bays and the starship's status.

![A player starship's sheet, with Hull and Shield Points, saves, battle stations and a gunnery's weapon](docs/images/starship-sheet.webp)

A player starship has an interior: any scene you built, or the ready-made deck that **Default interior** creates. The module adds a Region for each battle station, and a crew token standing in one helms that station. **Starship Battle** in the Scenes directory copies the interior into a battle scene, places the ships on the sensor map and the crew on their stations, fills the generator's Shield Points and creates the combat.

### The sensor panel

The sensor panel docks on screen in the book's two layouts, 15 zones vertical or 12 horizontal. It shows each ship's zone and heading, the player starship's sensor range, the current combatant and your target. Clicking a ship targets its token. The GM drags ships between zones and double-clicks one to reverse its heading. The **+** button adds an enemy starship or a hazard to a battle that is already running.

![A battle on the starship's deck: the sensor panel on the left, the crew at their stations and the station bar at the bottom](docs/images/battle-scene.webp)

Anyone can drag the panel by its header, and each screen remembers its own place.

### The station bar

The station bar sits above the hotbar and shows the actions of the station your token helms. When an action can't be used, the bar says why.

![The station bar for a gunnery, with its Strikes, Lock On and a note that the target is out of range](docs/images/station-bar.webp)

| Station | Actions |
|---|---|
| Pilot's Console | Boost Thrusters, Evade, Change Heading |
| Generator | Generate Shields |
| Gunnery | Fire (one button per multiple attack penalty step) or Area Fire, by the weapon, and Lock On |
| Scanners | Seek Starships, Target Lock, Scan Target (tactical grade) |
| Any station | Repair Station, while the station is malfunctioning |
| Generator, Scanners, Magic Conduit | Jump Start, while the starship is inoperable |

While initiative is rolled and before the GM begins the combat, each crew member at the Pilot's Console, a Gunnery or the Scanners can take the free actions of their exploration activity, each once per battle: Evade for the pilot, Lock On for a gunner, Seek Starships and Scan Target (tactical grade) at the Scanners.

A gunnery with an area weapon has **Area Fire** instead of Strikes. The gunner picks the cone, line or burst on the sensor panel, everything in it rolls a Reflex save, and one damage roll is applied to each target by its result.

On an enemy starship's turn, the GM's station bar shows that ship's Strikes, Area Fire, movement and abilities. The GM can also add a crew member who arrives late to a station, or take one out. The bar can be dragged by the grip on its top edge.

### Damage and effects

Damage spends Shield Points first, unless it is bypassing. A player starship at 0 Hull Points becomes compromised and inoperable, its battle stations malfunction, and it gets a hull integrity turn in initiative with a flat check each round. At compromised 10 it is destroyed. An enemy starship at 0 Hull Points is marked defeated. Each change goes to chat with GM buttons for **+1 compromised** and **Undo**.

Strikes, shield hits, hull hits, thrusters, scans and locks play an effect and a sound on the sensor panel for every connected client. A compromised player starship shows a red alert: a glow around the whole screen. The **Reduce effects** client setting turns off the shakes, the flashes, the red alert's pulse and the slow drift of the panel's stars, and **Sound effects** turns off the module's sounds.

Two more client settings concern the screen. **Station labels** shows each station's name on the map and who helms it. **Reset HUD positions** docks the sensor panel and the station bar again after they were dragged.

## Quick start

1. Create a player starship and its enemies.
2. Give the player starship an interior scene, once.
3. Click **Starship Battle**, place the ships, assign the crew, and start.
4. Let the crew take their opening actions while initiative is rolled, then begin the combat.
5. Crew members act from the station bar, and everyone targets on the sensor panel.

A Game Master must be connected during a battle, because the GM's client checks and applies every station action. The full guide, with the damage rules and troubleshooting, is in [Running a Starship Battle](docs/WIKI.md). For the table, the [quick reference](docs/GUIDE.md) has one short section for each battle station and one for the GM, with the page of each rule.

## Not automated yet

Boost Battle Station, Hack Comms, Auto-Fire, actions above commercial grade other than Scan Target, drone console and magic conduit actions, starship spells, and actions granted by upgrades. Run these by hand at the table. **Other action…** on the station bar posts one of them to chat with its cost and, if it needs one, a skill check.

## Installation

Install it from the Foundry VTT module browser, or use this manifest link:

```
https://github.com/brunocalado/sf2e-sbattle/releases/latest/download/module.json
```

It needs Foundry VTT v14, the Starfinder Second Edition system (`sf2e`) version 1.7.2 or later, the [Canvas FX](https://github.com/brunocalado/canvas-fx) module version 1.2.0 or later, and the [SF2e Toolkit](https://github.com/brunocalado/sf2e-toolkit) module.

## Feedback

If you find a bug or have an idea, [open an issue](https://github.com/brunocalado/sf2e-sbattle/issues). The [changelog](CHANGELOG.md) lists what changed in each version.

## License

The module's code is licensed under the GNU General Public License version 3. The ORC License and Paizo's Community Use Policy below cover only the Paizo material the module uses: the Starfinder Tech Core rules it automates and the Paizo names and terms it mentions. They do not apply to the code.

The default interior's map and its walls are © 2026 Mestre Digital, licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Most of the sounds are CC0, by Kenney, rubberduck, NHMWretched and Tim_Verberne; the others were made for this module. Every asset, with its source and license, is listed in [docs/ASSETS.md](docs/ASSETS.md).

The game rules come from Starfinder Tech Core and are used under the ORC License.

ORC Notice: This product is licensed under the ORC License located at the Library of Congress at TX 9-307-067 and available online at various locations including [paizo.com/orclicense](https://paizo.com/orclicense), [azoralaw.com/orclicense](https://azoralaw.com/orclicense), and others. All warranties are disclaimed as set forth therein.

*Starfinder Tech Core* © 2026 Paizo Inc. Authors: James Abendroth, Alexander Augunas, Kate Baker, James Beck, Vishesh Bhartiya, Harry Bigle, Joseph Blomquist, Tineke Bolleman, Jessica Catalan, Brite Cheney, John Curtin, Alison Cybe, Kim Frandsen, Sasha Laranoa Harving, Dustin Knight, Derry Luttrell, Mahpiya, Randal Meyer, Solomon St. John, Tony Saunders, Abbey Schnell, Sam W Tennyson, Aras Yazgan.

SF2e Starship Battle uses trademarks and/or copyrights owned by Paizo Inc., used under Paizo's Community Use Policy ([paizo.com/licenses/communityuse](https://paizo.com/licenses/communityuse)). We are expressly prohibited from charging you to use or access this content. SF2e Starship Battle is not published, endorsed, or specifically approved by Paizo. For more information about Paizo Inc. and Paizo products, visit [paizo.com](https://paizo.com).

To contact the author, open an issue at [github.com/brunocalado/sf2e-sbattle](https://github.com/brunocalado/sf2e-sbattle/issues).

## 🧰 My Starfinder 2e Modules

| Module | Description |
| :--- | :--- |
| 🧑‍🚀 [**Character Builder**](https://github.com/brunocalado/sf2e-builder) | Creates a character in one window, from ancestry to equipment, and plans levels 2 to 20. |
| ⚔️ [**Combater**](https://github.com/brunocalado/sf2e-combater) | Counts actions and reactions, suggests full turns, and records what the party knows about each enemy. |
| ☢️ [**Hazarder**](https://github.com/brunocalado/sf2e-hazarder) | Runs hazards: their turns, their actions, and the checks that disable them. |
| 📜 [**Quick Rules**](https://github.com/brunocalado/sf2e-quickrules) | One search for every rule, condition, action, trait, spell and item. |
| 🚀 [**Starship Battle**](https://github.com/brunocalado/sf2e-sbattle) | Tactical starship combat, with the crew at their stations and a sensor map. |
| 🎲 [**Stellar Rolls**](https://github.com/brunocalado/sf2e-stellar-rolls) | The GM asks for a check, and everyone watches the dice land on a 3D table made from the map. |
| 🛒 [**Store**](https://github.com/brunocalado/sf2e-store) | A shop window where players search, buy and sell the official equipment. |
| 🐾 [**Summons**](https://github.com/brunocalado/sf2e-summons) | Puts summoned creatures on the map and removes them when the spell ends. |
| 🎨 [**Toolkit**](https://github.com/brunocalado/sf2e-toolkit) | The look shared by these modules. It does nothing alone; the others require it. |
| 👁️ [**Visioner**](https://github.com/brunocalado/sf2e-visioner) | Tracks who can see whom, and how much cover each target has. |
