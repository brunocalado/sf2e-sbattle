# Running a Starship Battle

How to set up and run tactical starship combat with **SF2e Starship Battle**, following the
Starfinder Tech Core chapter "Tactical Starship Combat". Players can start with the
[quick reference](GUIDE.md): what each battle station does, with the page of each rule.

The short version:

1. Create a player starship and its enemies.
2. Give the player starship an interior scene, once.
3. Click **Starship Battle**, place the ships, assign the crew, and start.
4. Let the crew take their opening actions while initiative is rolled, then begin the combat.
5. Crew members act from the station bar; everyone targets on the sensor panel.

The module needs the **Canvas FX** module installed and enabled: it draws the effects that reach the
whole screen. If it is off when the world opens, the GM is asked to turn it on. It also needs the
[SF2e Toolkit](https://github.com/brunocalado/sf2e-toolkit) module, which carries the look of its windows, panels and chat cards.

A Game Master must be connected during a battle: the GM's client checks and applies every
station action.

- [1. Create the starships](#1-create-the-starships)
- [2. Fill in the player starship's sheet](#2-fill-in-the-player-starships-sheet)
- [3. Give the player starship an interior (once)](#3-give-the-player-starship-an-interior-once)
- [4. Start a battle](#4-start-a-battle)
- [5. The opening: before the combat begins](#5-the-opening-before-the-combat-begins)
- [6. During the battle](#6-during-the-battle)
- [7. After the battle](#7-after-the-battle)
- [Settings](#settings)
- [Not automated yet](#not-automated-yet)
- [Troubleshooting](#troubleshooting)

## 1. Create the starships

In the **Actors** directory, the GM clicks **Create Starship**.

- **Player starship**: pick one of the three frames (Bulwark, Explorer, Skirmisher) and a level.
  The frame fills in Hull Points, Shield Points, AC, saves, Speed and sensor range. Every player
  starship starts with a Pilot's Console and a Generator, which can't be removed.
- **Enemy starship**: pick its level and size, and the dialog fills in a stat block from the book's
  guidelines (Hull Points, Shield Points, AC, saves, Perception, Speed and sensor range). Type over
  any number to match a published stat block. Add its Strikes and abilities with the **NPC sheet**
  button on its starship sheet, using the system's own NPC editor. Make a Strike ranged there if its
  card should read "Ranged Strike". Its range in feet is never used: the range in zones on the
  starship sheet is.

A new starship has the starship immunities of Tech Core (bleed, poison, void and ten more). For an
enemy that is alive, turn on **Living starship**: it is created without them. If its stat block lists
other immunities, enter them on the system's NPC sheet.

A starship is an NPC actor with the `starship` trait, so the system's targeting, attacks and
damage work on it unchanged. Hull Points are its HP; Shield Points are its temporary HP, which
damage spends first unless it is bypassing.

**Starship hazards** (hazard actors with the `starship` trait) need no setup: you drop them into
the battle dialog, straight from a compendium if you like.

## 2. Fill in the player starship's sheet

Open the player starship. Everything is edited in place.

![A player starship's sheet, with Hull and Shield Points, saves, battle stations and a gunnery's weapon](images/starship-sheet.webp)

- **Battle stations**: a starship holds up to six, counting the Pilot's Console and the Generator it
  starts with. Add Gunnery, Scanners, Magic Conduit, Drone Console, or more Pilot's Consoles and
  Generators. Each has an id such as `gunnery-1`; the grade comes from the
  starship's level. The switch on each row is on while the station works; turn it off to mark it
  Malfunctioning.
- **Weapons**: each Gunnery holds one weapon. Pick one of the Tech Core's ranged starship weapons
  that can Strike, or **Custom** (a Coilgun to edit), and click **Install weapon**. You can then
  edit its name, category, group, damage die and type, range in zones, traits and whether it is
  ordnance. Damage dice and tracking follow the gunnery's grade.
- **Sensor range**: Scanners add to it (+1 zone at commercial grade, more at higher grades); the
  sheet shows the result as "now N".
- **Expansion bays**: their number and contents, as notes.
- **Status**: compromised, wrecked, off-kilter, inoperable. The GM has − and + buttons on
  compromised and wrecked to fix a value by hand when a rule was applied wrongly. After a Jump
  Start the sheet shows when it was last tried, with a GM **Clear** button.

During a battle, the sheet folds its setup controls (the interior buttons, adding and removing
stations, editing weapons) into a closed **Configuration** section. Open it if you need them.

## 3. Give the player starship an interior (once)

The battle takes place on the starship's interior: a square-grid map where crew tokens stand at
battle stations. You prepare it once; every battle is a copy of it.

You have two options, both on the player starship's sheet (GM only):

- **Default interior**: creates a ready-made deck scene with walls, doors and every station
  already on its console. Use this if you have no ship map of your own. Players see the whole deck
  on it, because its token vision is off; turn on the scene's token vision if you want each player
  to see only what their character sees. Clicking it again asks before making another interior.
- **Use viewed scene**: open any scene you built (background, grid, walls, lights) and click
  this. The module adds a **Sensor Dock** Region and one **Battle Station** Region per station,
  lined up along the bottom-left of the map. Drag each station Region onto its console. The dock
  is where the ship tokens wait during a battle; where it sits doesn't matter.

Adding a station later? Click **Use viewed scene** again on the interior: it adds Regions only for
stations that have none and moves nothing.

A Battle Station Region is an ordinary Region with the "Battle Station" behavior. Its two fields
name the starship and the station id (`pilot-1`, `gunnery-1`…), so you can also make or edit one
by hand on the Regions layer.

The **Interior** button on the sheet takes you back to the interior scene.

## 4. Start a battle

Click **Starship Battle** in the **Scenes** directory, or **New battle** on the player starship's
sheet. The New Starship Battle dialog opens.

![The New Starship Battle dialog, with the sensor map layout, the player starship, the enemies and each crew member's station](images/new-battle.webp)

- **Sensor map**: the book's two layouts, 15 zones vertical or 12 zones horizontal.
- **Player starship**: which ship, its starting zone, and its heading (click the arrow to reverse
  it).
- **Enemies**: drag enemy starships and starship hazards from the Actors directory or a
  compendium onto the drop area. Set each one's zone and heading. Hazards have no heading.
  Enemies of the same name are numbered: Raider 1, Raider 2.
  **Add enemy…** opens a searchable list of the enemy starships and starship hazards in the world
  and its compendiums. An enemy taken from a compendium is imported once into an actor folder
  named "Starship Battle — Imported" and reused in later battles.
- **Crew**: the party's characters (or, with no party, every player-owned character). Pick each
  one's station. The dialog remembers these choices for the next battle. The book allows one crew
  member per station: the dialog marks both rows when two share one, but the battle still starts and
  places them side by side.

Click **Start battle**. The module:

- copies the interior into a new scene named `<Starship> — Battle N`, walls and lights included,
  and activates it for everyone;
- puts every ship token in the sensor dock with its zone and heading;
- puts each crew token on its station (crew with no station wait below the dock);
- fills the generator to full Shield Points;
- creates a combat with the crew, the enemy starships and the hazards. The player starship
  itself does not roll initiative and is not in it.

The interior is never touched. Delete old battle scenes whenever you like.

## 5. The opening: before the combat begins

The combat is created but **not begun**. This is the moment to roll initiative with the combat
tracker as usual: each player rolls the statistic they choose, and the GM rolls the enemies and
hazards with the tracker's button.

While the combat hasn't begun, the stations below offer their exploration activity's free action. Each
crew member at one of them can take it once per battle. The station bar marks it **free** until it is
used:

| Station | Opening action | Effect |
|---|---|---|
| Pilot's Console | Evade | +2 AC until the pilot's first turn, and +1 to that pilot's Evade during their first turn |
| Gunnery | Lock On | until the end of the gunner's first turn |
| Scanners | Seek Starships | reveals hidden ships within sensor range |
| Scanners (tactical) | Scan Target | identifies the target model's battle stations |

Seek Starships is rolled in secret. The GM gets a whispered card with each hidden ship in sensor
range, its DC and whether it was found.

When everyone is ready, the GM begins the combat in the tracker.

## 6. During the battle

### The sensor panel

The sensor panel docks on screen for every scene with a sensor map. It shows each ship's zone and
heading, lights the player starship's sensor range, and marks your target. The ship whose turn it is
has a ring around it; on a crew member's turn, that is the player starship. Under the panel's title are
the player starship's Hull and Shield Points and its conditions.

![The sensor panel, with the player starship in zone 4 and three enemy ships in zones 8, 10 and 13](images/sensor-panel.webp)

- **Click a ship** to target its token. Shift-click adds to your targets. Station actions and
  Strikes aim at your one target. A defeated ship is faded and crossed out; a plain click passes it
  by, Shift-click still targets it.
- **GM**: drag a ship to another zone to move it; double-click it to reverse its heading. The
  tooltip on a targeted ship shows its distance from the ship whose turn it is, and whether that
  ship is behind it.
- **GM**: to add an enemy starship or a starship hazard to a battle that is already running, click
  **+** in the panel's header and pick it, or drag it from the Actors directory or a compendium onto
  a zone. A dialog asks for its zone and heading, whether it starts hidden and whether it rolls
  initiative now. The turn stays with whoever is acting.
- **Anyone** can drag the panel by its header; double-click the header to dock it again. Each
  screen remembers its own place.
- **Hover a ship** to read its name, its zone, how far it is from the player starship and whether
  it is in sensor range.
- The thin bars under a ship are its Hull and Shield Points. Players see an enemy's only after
  **Scan Target** has identified its model.
- **GM**: right-click a ship for **Open sheet**, **Select token**, **Toggle hidden** and **Reverse
  heading**. For a ship that flees, surrenders or is captured, the same menu has **Add to
  initiative**, **Remove from initiative** (the ship stays on the map), **Mark defeated** or **Clear
  defeated**, and **Remove from battle…**, which deletes its token once you confirm.

A **hidden** token is a ship the crew hasn't detected. The GM sees it dimmed on the panel; players
don't see it until Seek Starships reveals it. Hide or show a ship with **Toggle hidden** in its
right-click menu, or from its token HUD.

### The station bar

A crew token standing in a Battle Station Region **helms** that station. While a player owns such a
token, a station bar appears above the hotbar with that station's actions.

![The station bar for a gunnery, with its Strikes, Lock On and a note that the target is out of range](images/station-bar.webp)

The GM sees the bar while any crew member helms a station. **View as** chooses whose station it
shows: the current turn's, or any crew member's. Tokens the GM selects are shown too. On a battle
scene the GM's bar is always there.

**Late arrivals**: the button beside **View as** adds a crew member to a battle that is already
running. Pick the character and the station; their token goes there and they join the combat, to
roll their own initiative unless you switch **Roll initiative now** on. To take someone out, choose
them in **View as** and click the second button. Their token leaves the scene and the character is
untouched.

A player with several crew members sees, during the combat, only the station whose turn it is
open. The others fold to their title: click it to open one.

When a player first gets a station's bar, their view pans to the station. The crosshairs button on
each station (**Focus my station**) pans back to it. Drag the bar by the grip on its top edge;
double-click the grip to dock it again. Each screen remembers one place for the tall sensor panel and one for the wide. If two crew members stand in one station, the bar warns but
both can act.

**Other action…**, on every station, posts an action the module doesn't run: type its name, choose
its cost and, if it needs one, a check and its DC. The check is rolled first, with the system's
dialog. It needs no GM connected, and nothing is applied: the GM rules on it. It is the way to use a
Magic Conduit or a Drone Console, whose own actions the module doesn't run.

To change station, move your token to another one. Doors stop it like any wall: stand next to the
door, then click the door's icon to open it. The system may refuse a door out of your character's
reach.

If an action can't be used, its button is outlined and its tooltip says why. The line under the
buttons gives the one or two reasons that stop the most of them (out of range, not your turn, no
target…), and a malfunctioning station shows a **Malfunctioning** chip in its header.

In a started combat, a crew member uses their station on their own turn only. Boost Thrusters can be
used once per round at each Pilot's Console.

The GM can set most of these rules aside:

- A plain click on a blocked button explains what stops it. Shift+click takes the action anyway, and
  the chat card names what was set aside. Holding Shift highlights the buttons it would fire.
- Actions above the station's grade are shown to the GM too, and can be taken the same way.
- Some things stop the GM as well, because the module can't work without them: a ship missing from
  the sensor map, no heading, no single target, a hazard as the target of Target Lock or Scan Target,
  and Boost Thrusters past the edge of the map (use Change Heading first, or drag the ship).

| Station | Actions |
|---|---|
| Pilot's Console | Boost Thrusters (choose zones), Evade (1 or 2 actions), Change Heading |
| Generator | Generate Shields |
| Gunnery | Fire (one button per multiple attack penalty step) or Area Fire, by the weapon, and Lock On |
| Scanners | Seek Starships, Target Lock, Scan Target (tactical grade) |
| Any station | Repair Station (while the station is malfunctioning) |
| Generator, Scanners, Magic Conduit | Jump Start (while the starship is inoperable; warns within an hour of the last attempt) |

Checks the crew member makes (Repair Station, Jump Start, Scan Target) roll on the player's own
client with the system's dialog, modifiers and Hero Points. The bar has selects for the skill and,
for Jump Start, the DC. Every result is posted to chat. When one of these checks is rerolled (a Hero
Point, or any other reroll), the action is resolved again with the result that counts, and the old
card is struck through. If the starship changed in between, nothing is applied and the GM gets a
whisper to settle it by hand.

### Firing a gunnery

Target an enemy on the sensor panel, then click a Fire button on the gunnery's bar. The Strike
uses the gunner's own modifiers and proficiency in the weapon's category, and its attack card has
the usual damage and critical buttons. The bar refuses a shot that is out of range, ordnance fired
against the starship's heading, out of the gunner's turn, or from a malfunctioning gunnery; a GM
can Shift+click past those. A Strike from behind the target's heading makes the target off-guard
to it.

The gunner has the weapon among their Strikes only while a combat runs on the battle scene; before
that the bar says "Weapons fire during a battle's combat."

A gunnery with an area weapon has one **Area Fire** button (2 actions) instead of the Strikes, with
the save DC on it: the gunner's class DC plus the weapon's tracking. Click it, then click the area
on the sensor panel: a side for a cone or a line, the border between two zones for a burst. Esc
cancels. A line hits one target in each zone, so where several share a zone you pick one. A ship alone in its zone is already picked. The hint and the button say so when nobody is. A cone
leaves out the starship that fires it; a burst does not.

- Enemies and hazards roll their Reflex saves at once. A hazard without a Reflex save is not
  affected.
- The player starship's save waits on the card: anyone in the crew presses **Roll Reflex**.
- The gunner presses **Roll damage** once for all the targets. Enemies and hazards take their share
  by the result: none, half, full or double.
- For the player starship the GM presses **Apply damage**, so the crew can reroll the save first.
- Targets hidden from the players are on a second card that only the GM sees.

A GM can Shift+click Area Fire to pick any area, past the range and the heading. A weapon's area is
set in its **Area** field on the starship sheet.

### Enemy turns

On an enemy starship's turn, or while you have its token selected, the GM's station bar has a
group for it:

- its **Strikes**, with a button for each multiple attack penalty step. Target the player starship
  first (click it on the sensor panel);
- **Boost Thrusters**, with the number of zones, and **Change Heading**. Each posts a card to chat, which
  only the GMs see while the ship is hidden. Boost Thrusters is once per turn; Shift+click takes it again.
  Dragging the ship on the panel is free and posts nothing;
- what any enemy starship can do, each with its card:
  - **Evade**, for one or two actions: +1 or +2 to AC until its next turn;
  - **Fortify Shield Points**, on a ship that has them. It gives back half the maximum, or 5 when that is
    10 or lower; type another value on the starship sheet if the stat block has one;
  - **Repair Self**: its level in Hull Points, and one malfunctioning station works again;
  - **Seek Starships**: a secret Perception roll. Only the GMs see the total, and you decide what it finds;
- its **abilities**, which post to chat.

Set a Strike's **range in zones** on the enemy's starship sheet, and the bar warns when the target
is too far; leave it empty and the range is not checked. Shift+click takes the shot anyway.

An enemy's **Area Fire** has its own button, with the save DC on it, and works as a gunnery's: pick
the area on the sensor panel, roll the damage from the card, and apply it to the player starship once
its crew has rolled the save. To enter one from a stat block, add an attack to the enemy's own sheet
in the system and open it:

- set its **action** to Area Fire, and its **area** to the shape and the size in feet, 10 feet for
  each zone: a 5-zone line is a 50-foot line;
- set the attack modifier to the stat block's DC minus 10: +10 for DC 20;
- for a burst, set its range in zones on the starship sheet, as for a Strike.

The bar does not check the heading for an enemy's ordnance.

On a starship hazard's turn, or while you have its token selected, the group has the hazard's Strikes, its
abilities and **Post routine**, which whispers the routine to the GMs with its checks and damage as links.
A hazard with no routine acts only when it is triggered, and the bar says so.

The damage card of a Strike at a starship has a button for you, **Apply to** and the starship's name.
It applies the damage to that starship, whichever token is selected. Shift+click it to apply the damage
again after you undo it. For half or double damage use the system's own buttons on the same card. They
act on the selected token: Ctrl+click a ship on the panel selects it without panning to it.

For saves and Hull Points, right-click the enemy on the panel and choose **Open sheet**. An enemy's
battle token is unlinked, so the battle changes the token's own copy. The sheet in the Actors
directory is only its template: while the battle is on it says so, with a button to the token's
sheet.

### Hazards

When a ship moves into or through a starship hazard's zone, the GM gets a whispered card with the
hazard's reactions and free actions (a button posts each one to chat) and the checks that disable
it. The module doesn't roll them for you: triggers differ from hazard to hazard.

### Damage

- Shield Points absorb damage first. **Bypassing** damage skips them: a Strike with the bypassing
  trait does it, or the GM's **Bypassing damage…** button on the starship sheet. The damage card
  says where the damage went ("Shields 11 → 4, Hull 24 (unchanged)").
- A **player starship at 0 Hull Points** becomes compromised (2 on a critical hit, plus its
  wrecked value) and inoperable (−4 to AC, Perception and Reflex, and off-guard), and every battle
  station malfunctions. It enters initiative as a **hull integrity** turn directly before the turn
  that dropped it: each round a flat check raises or lowers compromised. At compromised 10 the
  starship is destroyed. More damage while compromised raises it again. Nonlethal damage only
  leaves it inoperable.
- Regaining Hull Points ends compromised and inoperable, and adds 1 wrecked. The battle stations stay
  malfunctioning until each one is repaired, unless the Hull Points came from a Jump Start, which
  also gets every station working again.
- An **enemy starship at 0 Hull Points** is marked defeated.

Each change is posted to chat. The card of a hit has an **Undo** button for the GM and, while the
starship is compromised, **+1 compromised** for a critical failure on a save.

A compromised player starship shows a red alert, a glow around the whole screen, and malfunctioning
stations throw sparks.

### Effects

Starship actions play on the sensor panel for every client, with sound: beams and missiles (which
stop short on a miss), an Area Fire sweeping its zones, shield ripples, hull sparks and shakes,
thruster trails, scans, locks and a destroyed starship breaking apart. Effects of a ship hidden from the players play for the GM only.
A hit that spends the last Shield Points has a sound of its own.

The worst moments reach the whole screen: a critical hit on the player starship's hull and an enemy
starship's last hit shake it lightly, and the player starship becoming compromised or being destroyed
shakes it hard and flashes it red.

## 7. After the battle

End the combat in the tracker. The battle scene is a disposable copy: delete it when you no
longer need it. The interior, the starship's stations and the crew's station choices stay for the
next battle.

## Settings

- **Sound effects** (per client): on by default; turn it off to play without the module's sounds. The
  visual effects stay.
- **Reduce effects** (per client): turns off the shakes and flashes, on the sensor panel and across
  the whole screen, the red alert's pulse and the slow drift of the sensor panel's stars.
- **Station labels** (per client): shows each station's name on the map, and who helms it. The
  labels hide when the map is zoomed far out.
- **Reset HUD positions** (per client): docks the sensor panel and the station bar again, if you
  dragged them somewhere awkward.

## Not automated yet

The [quick reference](GUIDE.md#not-automated-and-where-it-is-in-the-book) lists what the module leaves to
the table, with the station, the grade and the page of each. Run these by hand; **Other action…** on the
station bar puts them in chat.

## Troubleshooting

- **"Start battle" is disabled**: there is no player starship, or it has no interior. The dialog
  says which.
- **No station bar**: you don't own the token, it isn't inside a Battle Station Region, the Region's
  behavior names another starship or station id, or you are viewing a different scene. The GM always
  has the bar on a battle scene.
- **"A Game Master must be connected to use battle stations"**: no GM is connected.
- **"The Game Master's client did not answer the station action"**: a GM is connected, but the action
  failed or took too long on their client. Try again, or ask the GM to reload.
- **No sound**: check that **Sound effects** is on in the module's settings, and Foundry's own volume
  sliders.
- **The buttons on an old chat card do nothing**: the card was posted by an earlier version of the
  module. Repeat the action to get a new card.
- **"Use viewed scene" refuses**: you are viewing a battle scene. View the interior instead.
