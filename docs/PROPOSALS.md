# Proposals for evaluation and planning

This file is a brief for the agent that will work on SF2e Starship Battle. It describes three
pieces of work the author has approved in principle. **Your job is to evaluate each one, check it
against the rules and the code, and write a plan for the author to approve. Do not implement
anything until the author approves a plan.**

The proposals came from comparing this module with another Foundry module for starship combat in
Starfinder 2e. That module uses its own homebrew rules. Nothing from it is to be copied: neither
its rules nor its code.

## Ground rules

- **Official rules only.** This module automates Starfinder Tech Core as written, plus the core
  rules it relies on (Player Core, GM Core). No homebrew, no house rules, no "improvements" to the
  rules. If the book is silent or ambiguous, stop and ask the author; don't decide.
- **Starfinder 2e only.** The module targets the `sf2e` system (1.7.2+) on Foundry VTT v14.
  Supporting other systems is out of scope.
- **Verify against the book.** The author owns Starfinder Tech Core. The agent that wrote this
  brief could not read the book. Every rule statement below that isn't quoted from the module's own
  code is to be confirmed in the book, with a page reference, before it goes into a plan.
- **Keep the module's architecture.**
  - The GM's client checks and applies every station action through a native Foundry query
    (`CONFIG.queries`, `User#query`). No socketlib or other socket libraries.
  - A starship is a system NPC with the `starship` trait, so the system's attacks, saves and
    damage keep working on it.
  - Crew members roll their own checks on their own client, so the system's dialog, modifiers and
    Hero Points stay theirs.
- **Licensing.** The code is GPL-3.0. Rules are used under the ORC License; Paizo names and terms
  under Paizo's Community Use Policy. See the License section of `README.md`.

---

## 1. Hero Point rerolls on station checks

### Goal

When a crew member rerolls a station check, for example by spending a Hero Point, the action
should be resolved with the new result instead of the old one.

### Rule basis (to confirm)

- Player Core: spending a Hero Point lets a character reroll a check, and they must use the second
  result. It is a fortune effect.
- Other fortune and misfortune effects that reroll a check, from feats, spells or items, are rules
  too. The system's reroll menu offers several options ("Hero Point", "Keep new", "Keep higher",
  "Keep lower"). The plan should say which of them the module honors.

### Current behaviour

These three actions are rolled by the crew member: **Repair Station**, **Jump Start** and **Scan
Target**. Their `roll` definitions are in `scripts/station-actions.js`, in `STATION_ACTIONS`
(around lines 50–75). The flow:

1. `scripts/station-bar.js` (around line 554) calls `rollForAction`, which rolls the check through
   `statistic.roll()` (around line 652) and keeps the created chat message.
2. The client sends the message id to the GM in the `stationAction` query.
3. On the GM's client, `checkRollMessage()` (`scripts/station-actions.js`, around line 603)
   validates the message. It **refuses rerolls** (`check.isReroll`, around line 612).
4. `runStationAction()` marks the original message as spent (`flags.sf2e-sbattle.spent`, around
   line 710) and runs the action at once with the original outcome.

As a result, a Hero Point reroll after the action has resolved changes nothing: the effect has
already been applied, and the reroll message can't be used for a new action.

What each action does with its outcome, which a reroll would have to replace:

- `repairStation()` (around line 247): clears the malfunction on a success. On a critical success,
  sets `immuneBy`. On a critical failure in combat, sets `repairLockedBy`.
- `jumpStart()` (around line 265): records the attempt and its outcome
  (`flags.sf2e-sbattle.starship.jumpStart`) and clears every station's malfunction. On a success or
  critical success, it also rolls Hull Points and Shield Points (2d6 or 4d6, plus the DC's bonus)
  and applies them. As a side effect, regaining Hull Points ends compromised and raises wrecked
  (`scripts/damage.js`).
- `scanTarget()` (around line 410): records the model's identified battle stations, all of them on
  a success, one random unknown one on a failure.

Not affected:

- **Gunnery Strikes.** They are real system Strikes (`scripts/gunnery.js`), and the system's attack
  card handles rerolls already. Confirm this in a test.
- **Seek Starships.** The GM's client rolls it blind for the crew member (`seekStarships()`, around
  line 445).
- **Target Lock.** It rolls the target's Will save. That is the GM's roll; decide whether NPC
  rerolls matter.

### What to evaluate

- **How the system makes a reroll.** Read the `sf2e` system source (`Check.rerollFromMessage` or its
  current name) and answer:
  - Does it create a new message, or update the old one?
  - Does it delete the old message?
  - What links the reroll to the original (flags, `context.isReroll`, the "keep" option)?
  - Is the final outcome on the new message the one that counts after "keep higher" or "keep
    lower"?
- **How to resolve with the new outcome.** Possible approaches, each with its trade-offs:
  - **A. Re-resolve.** On the GM's client, watch for a reroll of a spent station message (a
    `createChatMessage` or `updateChatMessage` hook, or a new query from the rolling client). Undo
    the first resolution and apply the new outcome. This needs an undo for each action: a snapshot
    of the fields the action changed, stored on the first resolution's chat message, the way
    `scripts/damage.js` stores an undo for hits.
  - **B. Apply the difference.** Compute what changes between the old and new outcome for each
    action and apply only that. This is simpler for Repair Station and Scan Target, and harder for
    Jump Start's rolled Hull and Shield Points.
  - **C. Delay resolution.** Resolve only when the player confirms. This changes the table flow and
    is probably worse. Evaluate it only to rule it out.
- **Edge cases:**
  - A reroll after something else has changed the same state, such as damage between the roll and
    the reroll.
  - A reroll after the combat round or turn has moved on.
  - Several rerolls of the same check.
  - A reroll made by a user who isn't the roller.
  - A GM override (Shift+click).
  - The chat card should say the action was re-resolved and show the new outcome.
- **Security.** It must keep the current guarantees: the reroll must belong to the same user and the
  same helming character, and one roll still answers one action.

### Acceptance criteria (draft)

- A Hero Point reroll of Repair Station, Jump Start or Scan Target ends with exactly the state the
  new outcome would have produced from the start. The chat log shows both results and which one
  counts.
- Rerolling a check the module didn't use for an action does nothing.
- No regression in the other station actions, the gunnery Strikes, or damage and undo.

---

## 2. Area Fire with area starship weapons

### Goal

Automate **Area Fire** for the Tech Core area starship weapons, using the sensor panel's zones to
choose the area.

### Current behaviour

- `scripts/constants.js` (around lines 189–192) deliberately leaves the area weapons out of
  `STARSHIP_WEAPONS`: fragment launcher, farseeker missiles, hypervelocity macron accelerator,
  pulse beam cannon and gravity cannon. The reason given there is that they can only fire with Area
  Fire, which the module doesn't automate.
- Area Fire and Auto-Fire are listed under "Not automated yet" in `README.md` and `docs/WIKI.md`.
  Auto-Fire is out of scope for this proposal. Mention in the plan whether the same work would make
  it easy to add later.
- Existing pieces to reuse:
  - zones and headings: `scripts/sensor.js`, `scripts/sensor-panel.js`;
  - gunnery range, ordnance-versus-heading and malfunction checks: `fireBlocks()` in
    `scripts/gunnery.js`;
  - damage through shields, then hull, then compromised, with chat cards and undo:
    `scripts/damage.js`;
  - effects and sounds for every client: `scripts/spectacle.js`;
  - the station bar and the GM query: `scripts/station-bar.js`, `scripts/station-actions.js`.

### Rules to read in Tech Core before planning

The author must supply or confirm each of these with a page reference. Don't assume PF2e or SF2e
Player Core Area Fire carries over unchanged to starships.

- What Area Fire costs in actions, and its traits.
- Its area on the sensor map: one zone, a zone and the zones next to it, a line along the heading,
  or something else. Does the shape depend on the weapon (burst, cone, line)?
- Who is affected: every starship and hazard in the area, including allies? Does the firing ship
  have to be outside it?
- The check: a basic save (which save?) against which DC (the gunner's class DC, weapon DC or
  something else)? How do the gunnery's grade and tracking enter it?
- Range and heading limits, and whether ordnance rules apply.
- How it interacts with the multiple attack penalty, with Lock On and Target Lock, and with bypassing
  damage.
- Each area weapon's stats: damage, type, area, range, traits and ordnance, for adding them to
  `STARSHIP_WEAPONS` or a new table.

### Proposed interaction (to adapt to the rules)

1. A crew member helming a gunnery with an area weapon sees an **Area Fire** button on the station
   bar, instead of or next to the Strike buttons.
2. Clicking it puts the sensor panel into a zone-picking mode. Only legal zones (in range, and
   allowed by the heading) can be clicked. The area the click would cover is highlighted for
   everyone, with the ships and hazards in it.
3. The choice goes to the GM's client through the existing query. The GM's client:
   - validates the choice (helming, station, malfunction, range, heading, turn and frequency);
   - rolls each target's save with the system's statistics;
   - applies damage through the existing pipeline, by degree of success;
   - posts the result: one card per target, or one summary card with a line per target. Plan which,
     keeping the "+1 compromised" and Undo buttons working per target.
4. An area effect plays on the panel for every client. Targets the players can't see play for the
   GM only, as the other effects already do.

### What to evaluate

- Whether the rules fit this interaction, and what must change if they don't.
- Where zone picking lives in `scripts/sensor-panel.js`, and how it keeps working with both layouts
  (15 vertical, 12 horizontal), with a dragged panel, and with GM-only hidden ships.
- How saves and damage should be rolled: the system's `statistic.roll()` with a DC on each
  target's actor. Avoid hand-made formulas.
- Enemy starships with area abilities: should the GM's enemy-turn bar offer the same zone picking?
- Tests: one target, several targets, a hidden target, an ally in the area, out of range, against
  the heading, a malfunctioning gunnery, a GM override, and undo.

### Acceptance criteria (draft)

- Each area weapon in the book can be installed in a gunnery and fired with Area Fire as the book
  describes. Each affected target gets the right save and damage, with shields first.
- The station bar refuses an illegal Area Fire and says why, as it does for Strikes.
- No regression in Strikes, damage, undo or effects.

---

## 3. A quick guide for players and the GM

### Goal

Give players a short reference for their station, and the GM a reference for running the battle,
without reproducing the book.

### Licensing constraints (to respect, not legal advice)

- The ORC License covers game mechanics: actions, costs, traits, DCs, effects by degree of
  success, and table numbers. Using them needs the ORC notice, which `README.md` already has.
- The ORC License does **not** cover Reserved Material: setting lore, names of the setting,
  characters, art, trade dress and flavor text. Check Tech Core's ORC notice or credits page for
  what Paizo marks as reserved.
- Paizo's Community Use Policy covers Paizo names and terms. The module must stay free.
- **Write in our own words and cite the page.** Summarize each rule in a line or two instead of
  copying the book's text, and give the page number. Players who want the full text open the book.

### Proposed content

**Players: one card per station** (Pilot's Console, Generator, Gunnery, Scanners, and the "any
station" actions Repair Station and Jump Start):

- action name, cost in actions, traits, frequency, minimum station grade;
- skill and DC;
- effect in one line per degree of success;
- book page;
- module-specific text, all our own: which button to press, what the module does automatically,
  what to resolve at the table, the opening free actions, and why a button can be disabled.

**GM:**

- how damage resolves: Shield Points, then Hull Points, then compromised, inoperable and wrecked,
  and destruction at compromised 10;
- the hull integrity turn and its flat check;
- malfunctioning stations and repairs;
- the opening free actions while initiative is rolled;
- enemy turns from the GM's station bar;
- every action that is not automated, with its page reference, and how to post it with **Other
  action…**.

### What to evaluate

- **Format and place.** Options:
  - a Markdown file in `docs/` linked from `README.md`;
  - a section in `docs/WIKI.md`;
  - a Journal compendium shipped with the module, so the guide can be opened in Foundry.
  
  Recommend one, or a combination, with the cost of keeping it in step with the code.
- **Localization.** The module has `lang/en.json` only. Decide whether the guide is English only
  for now.
- **Avoid duplication.** `docs/WIKI.md` already explains setup and play for the GM. The plan should
  say what moves, what is linked, and what is new.
- **Accuracy.** Each card must match what the module automates today. List the sources in the
  code, such as `STATION_ACTIONS` in `scripts/station-actions.js` and the station bar's reasons in
  `lang/en.json`, so the guide can be checked against them.
- **Page references.** The author must confirm them in the book.

### Acceptance criteria (draft)

- Every rule statement is paraphrased, short, and has a page reference. No flavor or Reserved
  Material.
- Every automated action and every "not automated" item is covered.
- The author approves the text before it is published.

---

## What to deliver

For each proposal, write a plan the author can approve:

- what you confirmed in the book (with pages) and in the system's source, and what is still open;
- the approach you recommend and the ones you rejected, with reasons;
- the files to change and what changes in each;
- data or flag changes, and whether existing worlds need a migration;
- a test checklist to run in Foundry;
- risks, and the questions only the author can answer.

Suggested order: **1** (it fixes an official rule), then **2** (the largest rules gap), then
**3** (the guide should describe the module after 1 and 2 land).
