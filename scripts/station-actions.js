/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import { MODULE_ID, GRADES, STATION_TYPES, STATION_ICONS, OFF_GUARD } from "./constants.js";
import { isStarship, starshipData, stationGrade, levelDC, sensorRange } from "./starship.js";
import { sensorZones, sensorTokens, shipZone, shipHeading, zoneDistance } from "./sensor.js";
import { helmedStations } from "./helming.js";
import { areaBlocks, areaFire, readArea } from "./area-fire.js";
import { damageSettled, hullCombatants, restoreStarship } from "./damage.js";
import { degreeOfSuccess, stationLabel, loc, zones, rounds, list, chatCard, changeRow, outcomeChip } from "./helpers.js";

const { escapeHTML } = foundry.utils;
export const EVADE_SLUG = "sbattle-evade";
export const LOCK_ON_SLUG = "sbattle-lock-on";
export const TARGET_LOCK_SLUG = "sbattle-target-lock";
// A crew member's roll carries this roll option with a random id. The system deletes the message a
// reroll replaces and links the two by nothing, but the reroll keeps the first roll's options; the
// speaker and DC alone would not tell two repairs in a row apart.
export const ROLL_OPTION = "sbattle:roll:";

/* -------------------------------------------- */
/*  The actions                                 */
/* -------------------------------------------- */

// run(ctx) → { fx, text, state?, rows?, rolls?, flags?, posted? }: text, state and rows are parts of the
// chat card (chatCard), so names in them are never escaped here; flags go on the card beside fx, and
// posted(card) runs once it exists. ctx = { user, token, scene, starship, shipToken, station, combat, opening, target, data }.
// station: the station type, or the list of types, that offers the action.
// opening: true marks an exploration activity's free action, offered free once per crew member at
// the station they helm while the battle's combat is created but not begun (ctx.opening), when
// initiative is rolled: two characters sharing a station each bring their own activity. It is
// offered at the station the character helms, not for an exploration activity recorded per
// character: that would be one more thing to fill in before every battle, and the table knows what
// they were doing. Power Up's Boost Battle Station and Operate Drone's Deploy Drone join them once
// the module has those actions.
// requires(ctx) → why the action is not offered at all (the bar hides it), or null.
// check(ctx) → a block, a list of blocks, or null, as blocksFor returns them, for what only this action requires.
// stationTrait: false marks an action a malfunctioning station may still use.
// roll: the crew member rolls a skill check on their own client, so the system's dialog, modifiers
// and Hero Points stay theirs; the query then names the roll's chat message, which the GM checks.
//   skills(ctx) → skill slugs; dcs(ctx, skill) → [{ value, bonus }] the character may roll against.
//   owned(ctx) → what run may change, read from the documents: the card keeps it from before and
//   after, and nothing wider, so what else happened to the starship since is never taken back.
//   restore(ctx, owned) → the starship update that puts those back (hull combatants apart).
// skills(ctx): the statistics the crew member chooses between for a check the GM's client rolls.
// area: true has the user pick an area on the sensor panel first; read(ctx, data) takes what the payload
//   chose into ctx.data, and returns why it can't, or null.
// target: true sends the user's one target, a sensor token, as ctx.target.
// label: the action's name as a key under SF2E-SBATTLE; actionLabel() localizes it.
export const STATION_ACTIONS = {
  boostThrusters: { station: "pilot", minGrade: "commercial", cost: 1, frequency: "round",
                    label: "Actions.boostThrusters", stepper: "zones", check: canBoost, run: boostThrusters },
  evade:          { station: "pilot", minGrade: "commercial", cost: [1, 2], label: "Actions.evade", opening: true, run: evade },
  changeHeading:  { station: "pilot", minGrade: "commercial", cost: 1, label: "Actions.changeHeading",
                    check: hasHeading, run: changeHeading },
  generateShields:{ station: "generator", minGrade: "commercial", cost: 1, label: "Actions.generateShields",
                    check: shieldsNotFull, run: generateShields },
  repairStation:  { station: STATION_TYPES, minGrade: "commercial", cost: 1, stationTrait: false, label: "Actions.repairStation",
                    requires: ({ station }) => station.malfunctioning ? null : loc("Reasons.NotMalfunctioning"),
                    check: repairLockout, run: repairStation,
                    roll: { skills: () => ["computers", "crafting"], option: "action:repair-station",
                            dcs: ({ station, starship }) => [{ value: station.malfunctionDC ?? levelDC(starship.system.details.level.value), bonus: 0 }],
                            owned: repairOwned, restore: repairRestore } },
  jumpStart:      { station: ["generator", "magicConduit", "scanners"], minGrade: "commercial", cost: 2, stationTrait: false,
                    label: "Actions.jumpStart",
                    requires: ({ starship }) => starshipData(starship).conditions?.inoperable ? null : loc("Reasons.NotInoperable"),
                    check: jumpStartReady, run: jumpStart,
                    roll: { skills: ({ station }) => JUMP_START_SKILLS[station.type], dcs: jumpStartDCs, option: "action:jump-start",
                            owned: jumpStartOwned, restore: jumpStartRestore } },
  lockOn:         { station: "gunnery", minGrade: "commercial", cost: 1, label: "Actions.lockOn", target: true, opening: true,
                    check: ctx => targetBlock(ctx), run: lockOn },
  areaFire:       { station: "gunnery", minGrade: "commercial", cost: 2, label: "Actions.areaFire", area: true,
                    requires: ({ station }) => station.weapon?.area ? null : loc("Reasons.NoAreaWeapon"),
                    read: readArea, check: areaBlocks, run: areaFire },
  seekStarships:  { station: "scanners", minGrade: "commercial", cost: 1, label: "Actions.seekStarships", opening: true,
                    skills: () => ["computers", "perception"], check: onSensorMap, run: seekStarships },
  targetLock:     { station: "scanners", minGrade: "commercial", cost: 1, label: "Actions.targetLock", target: true,
                    check: ctx => targetBlock(ctx, { starshipOnly: true }), run: targetLock },
  scanTarget:     { station: "scanners", minGrade: "tactical", cost: 1, label: "Actions.scanTarget", target: true, opening: true,
                    check: ctx => targetBlock(ctx, { starshipOnly: true }), run: scanTarget,
                    roll: { skills: () => ["computers"], option: "action:scan-target",
                            dcs: ({ target }) => {
                              const dc = target?.actor?.saves?.will?.dc?.value;
                              return Number.isFinite(dc) ? [{ value: dc, bonus: 0 }] : [];
                            },
                            owned: scanOwned, restore: scanRestore } },
};

/** An action's name in the client's language. */
export const actionLabel = def => loc(def.label);

/** A grade's name in the client's language, lower case as it reads mid-sentence. */
export const gradeLabel = grade => loc(`Grades.${grade}`);

/** Whether a station of this type offers the action. */
export const actsOn = (def, type) => [def.station].flat().includes(type);

/** Whether the station's grade, set by the starship's level, has reached the action's. */
export const gradeReached = (def, station, starship) =>
  GRADES.indexOf(stationGrade(station.type, starship.system.details.level.value)) >= GRADES.indexOf(def.minGrade);

/** A crew member's statistic by slug: Perception is not one of the actor's skills. */
export const statisticOf = (actor, slug) => slug === "perception" ? actor?.perception : actor?.skills?.[slug];

const JUMP_START_SKILLS = { generator: ["crafting"], magicConduit: ["arcana", "occultism", "nature", "religion"], scanners: ["computers"] };
const HOUR = 3600;

/** DC 15, or the harder DCs an expert, master or legendary crew member may choose for more Hull and Shield Points. */
function jumpStartDCs({ token }, skill) {
  const rank = token.actor?.skills?.[skill]?.rank ?? 0;
  return [[15, 0, 0], [20, 8, 2], [30, 24, 3], [40, 40, 4]]
    .filter(([, , needs]) => rank >= needs).map(([value, bonus]) => ({ value, bonus }));
}

const stationsPath = `flags.${MODULE_ID}.starship.stations`;
const patchStation = (starship, id, patch) => ({
  [stationsPath]: starshipData(starship).stations.map(s => s.id === id ? { ...s, ...patch } : s),
});

const fx = (kind, ctx, extra = {}) => ({ kind, from: ctx.shipToken?.uuid ?? null, to: null, outcome: null, ...extra });

/**
 * Why an action can't be used now, and how hard that stops it. The module never stops the GM from
 * running the table, so most rule checks only guard the players:
 * - "strict": nobody proceeds; only what the module cannot work without (no sensor map, no heading,
 *   no single target on the map), not rule calls;
 * - "guard": a player is refused with the reason, a GM Shift+clicks through and the card says so;
 * - "advisory": anyone proceeds and the card says what was set aside.
 * `fixable`: the crew can clear it (the reason line takes the --pending edge).
 */
export const block = (reason, level, fixable = false) => ({ reason, level, fixable });

function hasHeading({ shipToken }) {
  if (!shipToken) return block(loc("Reasons.NotOnSensorMap"), "strict");
  if (!shipHeading(shipToken)) return block(loc("Reasons.NoHeading"), "strict");
  return null;
}

function canBoost(ctx) {
  const missing = hasHeading(ctx);
  if (missing) return missing;
  const blocks = [];
  if (starshipData(ctx.starship).conditions?.offKilter) blocks.push(block(loc("Reasons.OffKilter"), "guard", true));
  // A tow beam or a GM effect can still move a ship at Speed 0: the GM's override moves it 1 zone.
  if (!(Number(starshipData(ctx.starship).speed) >= 1)) blocks.push(block(loc("Reasons.SpeedZero"), "guard"));
  // Spending the once-per-round action for no movement would only waste it. No override can move a
  // ship past the last zone (boostThrusters clamps), so this is not a ruling to wave through: the
  // pilot Changes Heading, or the GM drags the ship on the panel.
  const next = shipZone(ctx.shipToken) + shipHeading(ctx.shipToken);
  if (next < 0 || next > sensorZones(ctx.scene) - 1) blocks.push(block(loc("Reasons.MapEdge"), "strict", true));
  return blocks;
}

async function boostThrusters(ctx) {
  const { shipToken, scene, data } = ctx;
  const from = shipZone(shipToken);
  const to = Math.clamp(from + data.zones * shipHeading(shipToken), 0, sensorZones(scene) - 1);
  await shipToken.setFlag(MODULE_ID, "zone", to);
  return {
    fx: fx("boost", ctx),
    text: loc("Chat.Boost", { starship: ctx.starship.name, distance: zones(Math.abs(to - from)) }),
    rows: [changeRow(loc("Chat.Zone"), from + 1, to + 1, { harm: false })],
  };
}

async function evade(ctx) {
  const { starship, token, station, data, combat } = ctx;
  // Fly the Ship's free Evade, while initiative is rolled: +2 until the pilot's first turn.
  const opening = !!data.opening;
  let bonus = opening ? 2 : data.actions;
  // Fly the Ship: "During your first turn in combat, if you Evade, increase the bonus by 1."
  const first = !opening && combat?.round === 1 && combat.combatant?.actorId === token.actor.id
    && combat.getFlag(MODULE_ID, "opening")?.[station.id]?.evade?.[token.actor.id] === true;
  if (first) bonus += 1;
  const since = opening ? { combat: ctx.opening.id, opening: true, pilot: token.actor.id }
    : combat ? { combat: combat.id, round: combat.round, combatant: combat.combatant?.id ?? null } : null;
  // A second Evade replaces the first instead of stacking with it.
  const old = starship.itemTypes.effect.filter(e => e.slug === EVADE_SLUG).map(e => e.id);
  if (old.length) await starship.deleteEmbeddedDocuments("Item", old);
  await starship.createEmbeddedDocuments("Item", [{
    name: loc(opening ? "Effects.EvadeOpening" : data.actions === 2 ? "Effects.EvadeTwo" : "Effects.Evade"),
    type: "effect",
    img: "icons/magic/movement/trail-streak-zigzag-teal.webp",
    system: {
      slug: EVADE_SLUG,
      description: { value: `<p>${loc(opening ? "Effects.EvadeFirst" : "Effects.EvadeNext", { bonus })}</p>` },
      // In a battle expireEvades alone ends it, so it has no duration of its own. The system would
      // count "1 round" from the pilot's turn, but it never re-prepares a bearer outside the combat,
      // and the starship is in initiative only while compromised. Then both deleted the effect at once,
      // and the GM read that it does not exist. Leaving it to the system just then would keep an
      // opening Evade past the pilot's first turn. Out of any battle the round stays, for the sheet.
      duration: since ? { unit: "unlimited", value: -1, expiry: null, sustained: false }
        : { unit: "rounds", value: 1, expiry: "turn-start", sustained: false },
      context: {
        origin: { actor: token.actor.uuid, token: token.uuid, item: null, spellcasting: null, rollOptions: [] },
        target: null, roll: null,
      },
      rules: [{ key: "FlatModifier", selector: "ac", type: "circumstance", value: bonus, label: loc("Effects.Evade") }],
    },
    // Out of any battle nothing counts rounds, so nothing expires it.
    flags: since ? { [MODULE_ID]: { evade: since } } : {},
  }]);
  return { fx: fx("evade", ctx),
    text: loc(opening ? "Chat.EvadeOpening" : "Chat.EvadeRound", { starship: starship.name, bonus }) };
}

async function changeHeading(ctx) {
  const { shipToken, starship } = ctx;
  await shipToken.setFlag(MODULE_ID, "heading", -shipHeading(shipToken));
  if (starshipData(starship).conditions?.offKilter) {
    await starship.update({ [`flags.${MODULE_ID}.starship.conditions.offKilter`]: false });
  }
  return { fx: fx("heading", ctx), text: loc("Chat.Heading", { starship: starship.name }) };
}

/**
 * Spending an action to gain no Shield Points is a player's misclick more often than a plan, so
 * players are stopped; a GM may still roll it (a feat that triggers on it).
 */
function shieldsNotFull({ starship }) {
  const max = Number(starshipData(starship).shieldMax) || 0;
  return (starship.system.attributes.hp.temp ?? 0) >= max ? block(loc("Reasons.ShieldsFull"), "guard") : null;
}

async function generateShields(ctx) {
  const { starship } = ctx;
  // 1d4, plus 1d4 at starship level 3 and every 2 levels after.
  const dice = 1 + Math.floor((Math.max(1, starship.system.details.level.value) - 1) / 2);
  const roll = await new foundry.dice.Roll(`${dice}d4`).evaluate();
  const max = Number(starshipData(starship).shieldMax) || 0;
  const before = starship.system.attributes.hp.temp ?? 0;
  const after = Math.max(before, Math.min(before + roll.total, max));
  if (after !== before) await starship.update({ "system.attributes.hp.temp": after });
  return {
    fx: fx("shields", ctx),
    rolls: [roll],
    text: loc("Chat.Shields", { starship: starship.name, max }),
    rows: [changeRow(loc("Chat.ShieldPoints"), before, after, { max })],
  };
}

/** Tech Core p.183: the critical failure makes the station immune, to anyone's repair and not only to a retry. */
function repairLockout({ station }) {
  if (!station.repairLockedBy) return null;
  return block(loc("Reasons.RepairLocked", { who: game.actors.get(station.repairLockedBy)?.name ?? "" }), "advisory");
}

/**
 * The starship's last Jump Start attempt within the past hour of game time, as { minutes, outcome }
 * (minutes ago, the outcome localized), or null. Every attempt counts, whatever its outcome.
 */
export function recentJumpStart(starship) {
  const last = starshipData(starship).jumpStart;
  if (!Number.isFinite(last?.at) || game.time.worldTime >= last.at + HOUR) return null;
  return { minutes: Math.max(0, Math.floor((game.time.worldTime - last.at) / 60)), outcome: loc(`Outcomes.${last.outcome}`) };
}

/**
 * The book's "once per hour" warns, never refuses: whether a failed attempt uses up the hour, and
 * how much time passes between battles, are the table's calls.
 */
function jumpStartReady({ starship }) {
  const recent = recentJumpStart(starship);
  return recent ? block(loc("Reasons.JumpStartRecent", recent), "advisory") : null;
}

function repairOwned({ station }) {
  return { malfunctioning: !!station.malfunctioning, repairLockedBy: station.repairLockedBy ?? null, immuneBy: station.immuneBy ?? null };
}

function repairRestore({ starship, station }, owned) {
  return patchStation(starship, station.id, owned);
}

async function repairStation(ctx) {
  const { starship, station, combat, token, data: { roll } } = ctx;
  const outcome = roll.outcome;
  const patch = {};
  if (outcome === "success" || outcome === "criticalSuccess") Object.assign(patch, { malfunctioning: false, repairLockedBy: null });
  // "For 1 round" and "until the start of your next turn" both end when this character's next turn
  // starts, which damage.js watches; outside a combat there is no turn to end them.
  if (outcome === "criticalSuccess" && combat) patch.immuneBy = token.actor.id;
  if (outcome === "criticalFailure" && combat) patch.repairLockedBy = token.actor.id;
  if (Object.keys(patch).length) await starship.update(patchStation(starship, station.id, patch));
  const key = {
    criticalSuccess: "RepairCritical", success: "RepairSuccess", failure: "RepairFailure",
    criticalFailure: combat ? "RepairCriticalFailureCombat" : "RepairCriticalFailure",
  }[outcome];
  return { fx: fx("repair", ctx, { outcome }), state: outcomeChip(outcome),
    text: loc(`Chat.${key}`, { station: stationLabel(station.type), who: token.name }) };
}

/** Regained Hull Points also end compromised, raise wrecked and take the hull's turn out of initiative (damage.js). */
function jumpStartOwned({ starship }) {
  const ship = starshipData(starship);
  const hp = starship.system.attributes.hp;
  return {
    stations: ship.stations.map(s => ({ id: s.id, malfunctioning: !!s.malfunctioning, repairLockedBy: s.repairLockedBy ?? null })),
    jumpStart: ship.jumpStart ?? null, conditions: { ...ship.conditions }, hp: hp.value, sp: hp.temp ?? 0,
    hull: hullCombatants(starship).map(c => [c.parent.id, c.toObject()]),
  };
}

function jumpStartRestore({ starship }, { stations, jumpStart, conditions, hp, sp }) {
  return {
    [stationsPath]: starshipData(starship).stations.map(s => ({ ...s, ...stations.find(o => o.id === s.id) })),
    [`flags.${MODULE_ID}.starship.jumpStart`]: jumpStart,
    [`flags.${MODULE_ID}.starship.conditions`]: conditions,
    "system.attributes.hp.value": hp, "system.attributes.hp.temp": sp,
  };
}

async function jumpStart(ctx) {
  const { starship, data: { roll } } = ctx;
  const outcome = roll.outcome;
  // Every attempt is recorded, so the next one within the hour is warned about.
  const attempt = { [`flags.${MODULE_ID}.starship.jumpStart`]: { at: game.time.worldTime, outcome } };
  // No critical failure entry in the book: nothing happens.
  if (outcome === "criticalFailure") {
    await starship.update(attempt);
    return { fx: fx("repair", ctx, { outcome }), state: outcomeChip(outcome), text: loc("Chat.NothingHappens") };
  }
  const ship = starshipData(starship);
  const update = { ...attempt, [stationsPath]: ship.stations.map(s => ({ ...s, malfunctioning: false, repairLockedBy: null })) };
  const rows = [];
  const rolls = [];
  if (outcome === "success" || outcome === "criticalSuccess") {
    const formula = `${outcome === "criticalSuccess" ? 4 : 2}d6${roll.dc.bonus ? ` + ${roll.dc.bonus}` : ""}`;
    rolls.push(await new foundry.dice.Roll(formula).evaluate(), await new foundry.dice.Roll(formula).evaluate());
    const hp = starship.system.attributes.hp;
    const temp = hp.temp ?? 0;
    const hpTo = Math.min(hp.max, hp.value + rolls[0].total);
    const spTo = Math.max(temp, Math.min(Number(ship.shieldMax) || 0, temp + rolls[1].total));
    Object.assign(update, {
      "system.attributes.hp.value": hpTo, "system.attributes.hp.temp": spTo,
    });
    rows.push(changeRow(loc("Chat.HullPoints"), hp.value, hpTo, { max: hp.max }),
      changeRow(loc("Chat.ShieldPoints"), temp, spTo, { max: Number(ship.shieldMax) || 0 }));
  }
  // Hull Points above 0 end compromised through damage.js, which raises wrecked: as the book has it.
  await starship.update(update);
  return { fx: fx("repair", ctx, { outcome }), state: outcomeChip(outcome), text: loc("Chat.JumpStart"), rows, rolls };
}

function onSensorMap({ shipToken }) {
  return shipToken ? null : block(loc("Reasons.NotOnSensorMap"), "strict");
}

/**
 * A target on the sensor map within the starship's sensor range, other than the starship itself.
 * starshipOnly stays strict: Target Lock rolls the target's Will save and Scan Target reads its
 * battle stations, and a hazard has neither. Fire and Lock On take a hazard as it is.
 */
function targetBlock(ctx, { starshipOnly = false } = {}) {
  const { shipToken, target, scene, starship } = ctx;
  const missing = onSensorMap(ctx);
  if (missing) return missing;
  if (!target || target.parent !== scene || shipZone(target) === null) return block(loc("Reasons.TargetOne"), "strict", true);
  if (starshipOnly && !isStarship(target.actor)) return block(loc("Reasons.TargetStarship"), "strict", true);
  const blocks = [];
  if (target === shipToken || target.actorId === starship.id) blocks.push(block(loc("Reasons.TargetOther"), "guard", true));
  const distance = zoneDistance(shipZone(shipToken), shipZone(target));
  const range = sensorRange(starship);
  // Sensor buoys, an ally's data or a GM's ruling can extend it.
  if (distance > range) blocks.push(block(loc("Reasons.OutOfSensorRange", { distance: zones(distance), range }), "guard", true));
  return blocks;
}

async function lockOn(ctx) {
  const { token, target, data } = ctx;
  const gunner = token.actor;
  const until = loc(data.opening ? "Effects.UntilFirstTurnEnd" : "Effects.UntilTurnEnd");
  // The target is told apart by its actor signature (unique per token for an unlinked one), which
  // every Strike's roll options carry as target:signature. The effect copies itself onto the target
  // for the length of a Strike, where its penalty matches the target's own self:signature and
  // nothing else. A borrowed condition such as frightened would have added its own roll options.
  const signature = target.actor.signature;
  const old = gunner.itemTypes.effect.filter(e => e.slug === LOCK_ON_SLUG).map(e => e.id);
  if (old.length) await gunner.deleteEmbeddedDocuments("Item", old);
  await gunner.createEmbeddedDocuments("Item", [{
    name: loc("Effects.LockOnName", { target: target.name }),
    type: "effect",
    img: "icons/skills/targeting/crosshair-hex-red.webp",
    system: {
      slug: LOCK_ON_SLUG,
      description: { value: `<p>${loc("Effects.LockOnDescription", { target: escapeHTML(target.name), until })}</p>` },
      // 0 rounds to the end of the turn: the system removes it when this turn ends (measured). One
      // taken before the combat began it may keep until round 2 begins (measured, with the gunner's
      // initiative not rolled yet), so expireOpeningLocks ends that one with the gunner's first turn.
      duration: { unit: "rounds", value: 0, expiry: "turn-end", sustained: false },
      tokenIcon: { show: true },
      rules: [
        { key: "EphemeralEffect", affects: "target", selectors: ["strike-attack-roll"],
          predicate: [`target:signature:${signature}`], uuid: "{item|uuid}", adjustName: false },
        { key: "FlatModifier", selector: "ac", type: "status", value: -1, label: loc("Effects.LockOn"),
          predicate: [`self:signature:${signature}`] },
      ],
    },
    flags: { [MODULE_ID]: { lockOn: target.uuid,
      ...(data.opening ? { opening: { combat: ctx.opening.id, gunner: gunner.id } } : {}) } },
  }]);
  return {
    fx: fx("lock", ctx, { to: target.uuid }),
    text: loc("Chat.LockOn", { gunner: token.name, target: target.name, until }),
  };
}

async function targetLock(ctx) {
  const { token, target, starship } = ctx;
  const dc = token.actor.skills.computers.dc.value;
  let message = null;
  await target.actor.saves.will.roll({
    dc: { value: dc }, skipDialog: true, extraRollOptions: ["action:target-lock"],
    callback: (_roll, _outcome, created) => { message = created; },
  });
  const outcome = message?.flags?.[game.system.id]?.context?.outcome ?? null;
  if (!outcome) return { fx: fx("lock", ctx, { to: target.uuid }), text: loc("Chat.WillNotRolled", { target: target.name }) };
  // "1 round" ends when the crew member's next turn starts: the effect's origin, whose turn the
  // system counts the expiry on and removes it at (measured on an enemy combatant).
  const count = { success: 1, failure: 1, criticalFailure: 2 }[outcome] ?? 0;
  const old = target.actor.itemTypes.effect.filter(e => e.slug === TARGET_LOCK_SLUG).map(e => e.id);
  if (count && old.length) await target.actor.deleteEmbeddedDocuments("Item", old);
  if (count) await target.actor.createEmbeddedDocuments("Item", [{
    name: loc("Effects.TargetLock"),
    type: "effect",
    img: "icons/skills/targeting/crosshair-pointed-orange.webp",
    system: {
      slug: TARGET_LOCK_SLUG,
      description: { value: `<p>${outcome === "success"
        ? loc("Effects.TargetLockNext", { starship: escapeHTML(starship.name) })
        : loc("Effects.TargetLockRounds", { starship: escapeHTML(starship.name), rounds: rounds(count) })}</p>` },
      duration: { unit: "rounds", value: count, expiry: "turn-start", sustained: false },
      tokenIcon: { show: true },
      context: {
        origin: { actor: token.actor.uuid, token: token.uuid, item: null, spellcasting: null, rollOptions: [] },
        target: null, roll: null,
      },
      rules: [{ key: "GrantItem", uuid: OFF_GUARD }],
    },
    // gunnery.js ends a success's lock on the starship's next Strike at this target.
    flags: { [MODULE_ID]: { targetLock: { by: token.actor.id, untilStrike: outcome === "success" } } },
  }]);
  const result = loc(`Chat.TargetLock${outcome.charAt(0).toUpperCase()}${outcome.slice(1)}`, { target: target.name, starship: starship.name });
  return {
    fx: fx("lock", ctx, { to: target.uuid, outcome }),
    // The target's save, not the crew member's check: the chip says so, or it would read the wrong way round.
    state: outcomeChip(outcome, loc("Chat.WillSave", { outcome: loc(`Outcomes.${outcome}`) })),
    text: loc("Chat.TargetLock", { gunner: token.name, dc, result }),
  };
}

/** A model is the starship's prototype token name: two ships of one model share what Scan Target recorded. */
export const modelName = tokenDoc => game.actors.get(tokenDoc.actorId)?.prototypeToken.name || tokenDoc.name;

/** What the starship has recorded about a model: the station types identified, or null if never scanned. */
export const identifiedTypes = (starship, model) =>
  (starshipData(starship).identified ?? []).find(e => e.model === model)?.types ?? null;

function scanOwned({ starship, target }) {
  return { identified: (starshipData(starship).identified ?? []).find(e => e.model === modelName(target)) ?? null };
}

function scanRestore({ starship, target }, { identified }) {
  const records = (starshipData(starship).identified ?? []).filter(e => e.model !== modelName(target));
  return { [`flags.${MODULE_ID}.starship.identified`]: identified ? [...records, identified] : records };
}

const succeeded = outcome => outcome === "success" || outcome === "criticalSuccess";

async function scanTarget(ctx) {
  const { starship, target, data: { roll } } = ctx;
  // No critical entries: a critical success counts as a success, a critical failure as a failure.
  const success = succeeded(roll.outcome);
  const model = modelName(target);
  const theirs = starshipData(target.actor)?.stations ?? [];
  const types = [...new Set(theirs.map(s => s.type))];
  const known = identifiedTypes(starship, model) ?? [];
  let learned = types;
  if (!success) {
    const open = types.filter(t => !known.includes(t));
    learned = open.length ? [open[Math.floor(Math.random() * open.length)]] : [];
  }
  const identified = [...new Set([...known, ...learned])];
  // Kept as a list of { model, types }: a model name is free text, and a dot in an object key
  // would be read as a path by the update.
  const records = (starshipData(starship).identified ?? []).filter(e => e.model !== model);
  await starship.update({ [`flags.${MODULE_ID}.starship.identified`]: [...records, { model, types: identified }] });

  const names = theirs.length ? theirs.map(s => stationLabel(s.type)).join(", ") : loc("Chat.NoneRecorded");
  const labels = list => list.map(stationLabel).join(", ");
  const range = loc("Chat.SensorRange", { range: zones(sensorRange(target.actor)) });
  let text = loc("Chat.ScanModel", { model });
  if (!success) text += ` ${loc("Chat.ScanStations", { names })} `
    + (learned.length ? loc("Chat.ScanIdentified", { names: labels(learned) }) : loc("Chat.ScanNoNew"));
  else if (theirs.length) text += ` ${loc("Chat.ScanAll", { names, range })}`;
  else text += ` ${loc("Chat.ScanNoStations", { range })}`;
  return { fx: fx("scan", ctx, { to: target.uuid, outcome: roll.outcome }), state: outcomeChip(roll.outcome), text };
}

/**
 * The GM's client rolls the check secretly for the crew member, and compares it with the Stealth DC
 * of every hidden starship, and the detection DC of every hidden hazard, within sensor range. The
 * module knows only hidden or visible: any success reveals the token.
 */
async function seekStarships(ctx) {
  const { token, scene, starship, shipToken, station, data: { skill } } = ctx;
  let roll = null;
  await statisticOf(token.actor, skill).roll({
    messageMode: "blind", skipDialog: true, extraRollOptions: ["action:seek-starships"],
    traits: ["concentrate", "manipulate"], callback: rolled => { roll = rolled; },
  });
  if (!roll) return { fx: fx("scan", ctx), text: loc("Chat.CheckNotRolled") };
  const die = roll.dice[0]?.total;
  const range = sensorRange(starship);
  const checked = sensorTokens(scene)
    .filter(t => t.hidden && t !== shipToken && zoneDistance(shipZone(t), shipZone(shipToken)) <= range)
    .map(t => {
      const dc = t.actor?.type === "hazard" ? t.actor.system.attributes.stealth?.dc : t.actor?.skills?.stealth?.dc.value;
      // A hazard with no Stealth DC is not hidden by nature: the GM hid it, any check finds it.
      const known = Number.isFinite(dc);
      return { token: t, dc: known ? dc : null, found: !known || degreeOfSuccess(roll.total, die, dc) >= 2 };
    });
  const found = checked.filter(c => c.found).map(c => c.token);
  if (found.length) await scene.updateEmbeddedDocuments("Token", found.map(t => ({ _id: t.id, hidden: false })));
  // A message of its own, whispered: the action's card is public, and anything in its content reaches
  // the players' clients, where it would give a hidden ship away.
  const lines = checked.map(c => loc(c.dc === null ? "Chat.SeekCheckedNoDC" : "Chat.SeekChecked", {
    name: escapeHTML(c.token.name), dc: c.dc, result: loc(c.found ? "Chat.SeekFound" : "Chat.SeekMissed") }));
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ token }),
    whisper: game.users.filter(u => u.isGM).map(u => u.id),
    content: await chatCard({
      kind: stationLabel(station.type), icon: STATION_ICONS[station.type], title: loc("Actions.seekStarships"),
      text: `${loc("Chat.SeekTotal", { total: roll.total })} ${loc(lines.length ? "Chat.SeekHidden" : "Chat.SeekNoneHidden")}`,
    }) + (lines.length ? `<ul>${lines.map(l => `<li>${l}</li>`).join("")}</ul>` : ""),
  });
  const label = statisticOf(token.actor, skill)?.label ?? skill;
  return {
    fx: fx("scan", ctx),
    text: `${loc("Chat.Seek", { who: token.name, skill: label })} `
      + (found.length ? loc("Chat.SeekRevealed", { names: found.map(t => t.name).join(", ") }) : loc("Chat.SeekNothing")),
  };
}

/**
 * Remove Evade once the round after it reaches the turn it was taken on (or starts, when that
 * combatant has left), or when its combat ends.
 * The opening Evade lasts until the pilot's first turn starts, or the first round ends without one.
 * Runs on the active GM only, since updateCombat fires on every client.
 */
function expireEvades(combat, ended = false) {
  if (!game.users.activeGM?.isSelf) return;
  for (const actor of game.actors.filter(isStarship)) {
    const ids = actor.itemTypes.effect.filter(e => {
      const since = e.slug === EVADE_SLUG && e.getFlag(MODULE_ID, "evade");
      if (since?.combat !== combat.id) return false;
      if (since.opening) return ended || (combat.started && (combat.combatant?.actorId === since.pilot
        || combat.round > 1 || !combat.combatants.some(c => c.actorId === since.pilot)));
      if (ended || combat.round > since.round + 1) return true;
      // By the combatant, not its place in the order: one that joined ahead of it moved every place.
      const turn = combat.turns.findIndex(c => c.id === since.combatant);
      return combat.round === since.round + 1 && (turn === -1 || combat.turn >= turn);
    }).map(e => e.id);
    if (ids.length) actor.deleteEmbeddedDocuments("Item", ids);
  }
}

/**
 * Remove a Lock On taken before the combat began once the gunner's first turn has ended (a gunner
 * with no turn has none to wait for), or when its combat ends. From round 2 the system removes it
 * itself, and already in round 1 when the gunner's initiative was rolled before the Lock On. Deleting
 * what it is removing would race that deletion. Active GM only, as expireEvades.
 */
function expireOpeningLocks(combat, ended = false) {
  if (!game.users.activeGM?.isSelf) return;
  const systemRemoves = game.pf2e.settings.automation.removeEffects;
  for (const actor of game.actors) {
    const ids = actor.itemTypes.effect.filter(e => {
      const since = e.slug === LOCK_ON_SLUG && e.getFlag(MODULE_ID, "opening");
      if (since?.combat !== combat.id || (systemRemoves && e.isExpired)) return false;
      return ended || (combat.round === 1 && combat.turns.findIndex(c => c.actorId === since.gunner) < combat.turn);
    }).map(e => e.id);
    if (ids.length) actor.deleteEmbeddedDocuments("Item", ids);
  }
}

export function registerStationActionHooks() {
  Hooks.on("updateCombat", (combat, changes) => {
    if (!("round" in changes || "turn" in changes)) return;
    expireEvades(combat);
    expireOpeningLocks(combat);
  });
  Hooks.on("deleteCombat", combat => {
    expireEvades(combat, true);
    expireOpeningLocks(combat, true);
  });
  // A reroll (a Hero Point, or any effect that rerolls a check) replaces the roll's message with a
  // new one, made by the crew member's client or the GM's: this hook sees both.
  Hooks.on("createChatMessage", message => {
    if (!game.users.activeGM?.isSelf) return;
    const check = message.flags?.[game.system.id]?.context;
    if (check?.type !== "skill-check" || !check.isReroll || !rollIdOf(check)) return;
    // In the station actions' own queue, so a reroll never lands in the middle of one.
    enqueue(() => reResolve(message, check), "reroll");
  });
  Hooks.on("renderChatMessageHTML", renderSuperseded);
}

/* -------------------------------------------- */
/*  What blocks an action                       */
/* -------------------------------------------- */

/** The combat whose rounds limit the stations of a scene; none means no limit. */
export const sceneCombat = scene =>
  game.combats.find(c => c.started && (!c.scene || c.scene.id === scene.id)) ?? null;

/**
 * The scene's combat created but not yet begun, while no combat counts the scene's rounds: the
 * moment initiative is rolled, when the exploration activities give their free actions (Tech Core,
 * "Exploration Starship"). None otherwise.
 */
export const openingCombat = scene => sceneCombat(scene) ? null
  : game.combats.find(c => !c.started && c.scene?.id === scene.id) ?? null;

/** The starship's token on the sensor map of the crew's scene. */
export const starshipToken = (scene, starship) =>
  sensorTokens(scene).find(t => t.actorId === starship.id) ?? null;

/** Whether it is the turn of this crew token: its own combatant, or its actor's when the combatant has no token. */
export const turnOf = (combat, token) => combat.combatant?.tokenId === token.id
  || (!combat.combatant?.tokenId && !!combat.combatant?.actorId && combat.combatant.actorId === token.actor?.id);

// Not stunned: with a value it costs actions, which the module does not count.
const INCAPACITATED = ["unconscious", "paralyzed", "petrified"];
/** Tech Core p.170: an unconscious or otherwise incapacitated crew member can't helm a station. */
export const incapacitated = actor => !!actor && (actor.isDead || actor.hasCondition(...INCAPACITATED));

/**
 * Every reason an action cannot be used now, as blocks (see `block`); empty when it can. Shared by
 * the bar (to disable or outline a button) and the GM handler (to refuse), so the two never
 * disagree. All of them, not the first: the GM reads every rule they are setting aside, and a guard
 * never hides another guard they could also wave through.
 */
export function blocksFor(actionId, ctx) {
  const def = STATION_ACTIONS[actionId];
  const { station, starship, combat, opening } = ctx;
  const blocks = [];
  // A warning and no more: a paralyzed character may still use actions of the mind if the GM says so,
  // and a feat may let somebody act.
  if (incapacitated(ctx.token.actor)) blocks.push(block(loc("Reasons.Incapacitated", { who: ctx.token.name }), "advisory"));
  // A feat may grant a second opening action.
  if (opening && def.opening && opening.getFlag(MODULE_ID, "opening")?.[station.id]?.[actionId]?.[ctx.token.actor.id]) {
    blocks.push(block(loc("Reasons.OpeningTaken"), "guard"));
  }
  // While initiative is rolled only the exploration activities' free actions exist: no round has
  // begun for any other action to be taken in. A GM may still allow one (a surprise round).
  if (opening && !def.opening) blocks.push(block(loc("Reasons.OnceCombatBegins"), "guard"));
  // Tech Core, Starship Combat Structure: each crew member gets three actions to use on their turn.
  // GMs grant reactions, delays and readied actions.
  if (combat && !turnOf(combat, ctx.token)) blocks.push(block(loc("Reasons.NotYourTurn"), "guard"));
  // A jury-rigged use, at a penalty the GM applies by hand.
  if (station.malfunctioning && def.stationTrait !== false) blocks.push(block(loc("Reasons.Malfunctioning"), "guard", true));
  // A homebrew upgrade or a ruling: a GM runs the action above the station's grade. The bar offers
  // it to no player, and a player's query stops at this guard.
  if (!gradeReached(def, station, starship)) {
    blocks.push(block(loc("Reasons.NeedsGrade", { action: actionLabel(def), grade: gradeLabel(def.minGrade), station: stationLabel(station.type) }), "guard"));
  }
  if (def.frequency === "round" && combat && combat.getFlag(MODULE_ID, "used")?.[station.id]?.[actionId] === combat.round) {
    blocks.push(block(loc("Reasons.OncePerRound"), "guard"));
  }
  return [...blocks, ...[def.check?.(ctx) ?? []].flat()];
}

/** The blocks of each level: strict ones stop everyone, guards stop players. */
export const splitBlocks = blocks => ({
  strict: blocks.filter(b => b.level === "strict"),
  guard: blocks.filter(b => b.level === "guard"),
});

/** The reasons of several blocks as one text; each reason is a sentence. */
export const reasonsText = blocks => [...new Set(blocks.map(b => b.reason))].join(" ");

/* -------------------------------------------- */
/*  The GM query                                */
/* -------------------------------------------- */

/** The id the station bar gave a check it rolled for an action. */
const rollIdOf = check => check.options?.find(o => o.startsWith(ROLL_OPTION))?.slice(ROLL_OPTION.length);

/**
 * The roll a crew member made for an action: theirs, by the helming character, with an allowed
 * skill against an allowed DC, and not used before. Returns { message, skill, dc, outcome,
 * rollId } or why not.
 */
function checkRollMessage(def, ctx, messageId) {
  const message = typeof messageId === "string" ? game.messages.get(messageId) : null;
  if (!message) return loc("Refuse.RollMissing");
  if (message.author?.id !== ctx.user.id) return loc("Refuse.RollNotYours");
  if (message.speaker?.actor !== ctx.token.actor.id) return loc("Refuse.RollNotHelm");
  if (message.getFlag(MODULE_ID, "spent")) return loc("Refuse.RollSpent");
  const check = message.flags?.[game.system.id]?.context;
  if (check?.type !== "skill-check" || check.isReroll || !check.outcome) return loc("Refuse.NotSkillCheck");
  const skills = def.roll.skills(ctx);
  const skill = skills.find(s => check.options?.includes(`check:statistic:${s}`));
  if (!skill) return rolledWith(def, skills);
  const dc = def.roll.dcs(ctx, skill).find(d => d.value === check.dc?.value);
  if (!dc) return loc("Refuse.WrongDC");
  const rollId = rollIdOf(check);
  if (!rollId) return loc("Refuse.NotSkillCheck");
  return { message, skill, dc, outcome: check.outcome, rollId };
}

const refuse = reason => ({ ok: false, reason });
const rolledWith = (def, skills) => loc("Refuse.RolledWith",
  { action: actionLabel(def), skills: list(skills, "disjunction") });

// Queries are handled one at a time, so two quick clicks cannot both pass the once-per-round check
// before either has recorded it.
let queue = Promise.resolve();

/** Run a job of the GM's client in that same queue. Never awaited from inside another job: it would wait for itself. */
export function enqueue(job, label) {
  queue = queue.then(job).catch(err => console.error(`${MODULE_ID} | ${label}`, err));
  return queue;
}

/** CONFIG.queries handler. Only the GM's copy is ever called. */
export function handleStationAction(queryData, context) {
  const result = queue.then(() => runStationAction(queryData, context));
  queue = result.catch(() => {});
  return result;
}

/**
 * Trusts nothing in the payload but its ids: the sender is the server-supplied `user`, and the
 * starship is derived from the Region the token stands in, never named by the payload.
 */
async function runStationAction(queryData, { user }) {
  if (!game.user.isGM) return refuse(loc("Refuse.GMOnly"));
  const { action, tokenUuid, stationId, data = {} } = queryData ?? {};
  if (typeof action !== "string" || typeof tokenUuid !== "string" || typeof stationId !== "string") {
    return refuse(loc("Refuse.Malformed"));
  }
  const def = Object.hasOwn(STATION_ACTIONS, action) ? STATION_ACTIONS[action] : null;
  if (!def) return refuse(loc("Refuse.Unknown"));

  const token = fromUuidSync(tokenUuid);
  if (token?.documentName !== "Token") return refuse(loc("Refuse.NoToken"));
  if (!token.actor?.testUserPermission(user, "OWNER")) return refuse(loc("Refuse.NotOwner"));

  const helmed = helmedStations(token).find(h => h.station.id === stationId);
  if (!helmed) return refuse(loc("Refuse.NotHelming"));
  const { starship, station } = helmed;
  if (!actsOn(def, station.type)) return refuse(loc("Refuse.NotThisStation", { action: actionLabel(def) }));

  const scene = token.parent;
  const target = def.target && typeof data.targetUuid === "string" ? fromUuidSync(data.targetUuid) : null;
  const ctx = {
    user, token, scene, starship, station,
    shipToken: starshipToken(scene, starship),
    combat: sceneCombat(scene),
    opening: openingCombat(scene),
    target: target?.documentName === "Token" ? target : null,
    data: {},
  };

  // An opening action is free during the opening, and only then; as the bar offers it, never paid then.
  const opening = !!(ctx.opening && def.opening);
  if ((data.opening === true) !== opening) {
    return refuse(loc(opening ? "Refuse.OpeningFree" : "Refuse.NotFree", { action: actionLabel(def) }));
  }
  ctx.data.opening = opening;
  // The payload only asks for an override; the server-supplied user decides whether it counts.
  const override = data.override === true && user.isGM;

  // Validate what the payload chooses, per action.
  if (Array.isArray(def.cost) && !opening) {
    if (!def.cost.includes(data.actions)) return refuse(loc("Refuse.Costs", { action: actionLabel(def), costs: list(def.cost.map(String), "disjunction") }));
    ctx.data.actions = data.actions;
  }
  if (def.stepper === "zones") {
    // A GM waving Speed 0 through moves the ship 1 zone, as the bar's stepper offers.
    const speed = Number(starshipData(starship).speed) || 0;
    const most = override ? Math.max(speed, 1) : speed;
    if (!Number.isInteger(data.zones) || data.zones < 1 || data.zones > most) {
      return refuse(loc("Refuse.ChooseZones", { speed: most }));
    }
    ctx.data.zones = data.zones;
  }
  if (def.skills) {
    const skills = def.skills(ctx);
    if (!skills.includes(data.skill)) return refuse(rolledWith(def, skills));
    ctx.data.skill = data.skill;
  }
  const unreadable = def.read?.(ctx, data);
  if (unreadable) return refuse(unreadable);

  const missing = def.requires?.(ctx);
  if (missing) return refuse(missing);
  const blocks = blocksFor(action, ctx);
  const { strict, guard } = splitBlocks(blocks);
  if (strict.length) return refuse(strict[0].reason);
  // A player's query never passes a guard, whatever it asks; a modified client cannot skip one.
  if (guard.length && !override) return refuse(guard[0].reason);
  if (def.roll) {
    const checked = checkRollMessage(def, ctx, data.messageId);
    if (typeof checked === "string") return refuse(checked);
    ctx.data.roll = checked;
    // One roll answers one action.
    await checked.message.setFlag(MODULE_ID, "spent", true);
  }

  const { result, resolution } = await resolveAction(action, ctx);
  if (def.frequency === "round" && ctx.combat) {
    await ctx.combat.update({ [`flags.${MODULE_ID}.used.${station.id}.${action}`]: ctx.combat.round });
  }
  // Who took it: Fly the Ship's +1 to an Evade in the first turn is that pilot's.
  if (opening) await ctx.opening.update({ [`flags.${MODULE_ID}.opening.${station.id}.${action}.${token.actor.id}`]: true });
  // What was set aside, so the table sees what was ruled: a GM's override, or an advisory warning.
  await postAction(action, ctx, { result, resolution, note: blocks.length
    ? loc(guard.length ? "Chat.GMOverride" : "Chat.TakenAnyway", { reasons: reasonsText(blocks) }) : "" });
  return { ok: true };
}

/**
 * Run an action. One with a crew member's roll also returns the record its card keeps: the roll it
 * answered, and what the action changed, before and after, for a reroll to resolve it again.
 */
async function resolveAction(action, ctx) {
  const def = STATION_ACTIONS[action];
  if (!def.roll) return { result: await def.run(ctx), resolution: null };
  const { user, token, starship, station, target, data: { opening, roll } } = ctx;
  // Cloned: an update merges into the very flag objects this reads.
  const before = foundry.utils.deepClone(def.roll.owned(ctx));
  const result = await def.run(ctx);
  // What damage.js does about regained Hull Points is part of what the action changed; its hook has
  // queued it by now, since updateActor fires before the update resolves.
  await damageSettled();
  ctx.station = starshipData(starship).stations.find(s => s.id === station.id) ?? station;
  return { result, resolution: {
    roll: roll.rollId, action, user: user.id, actor: token.actor.id, tokenUuid: token.uuid, stationId: station.id,
    starship: starship.uuid, targetUuid: target?.uuid ?? null, opening,
    skill: roll.skill, dc: roll.dc, outcome: roll.outcome, before, after: def.roll.owned(ctx), rerolled: false,
  } };
}

/** The action's card; `note` is a line of localized text under it. */
async function postAction(action, { token, station, data }, { result, resolution, note = "" }) {
  const def = STATION_ACTIONS[action];
  const actions = data.actions ?? def.cost;
  const cost = data.opening ? loc("Chat.FreeOpening") : "◆".repeat(actions);
  // For a module that counts the actions of a turn, as SF2e Combater does. A reroll is not another action.
  const actionCost = data.opening || resolution?.rerolled ? null : { cost: actions, slug: action, label: actionLabel(def) };
  const rolls = result.rolls ?? [];
  let content = await chatCard({ kind: stationLabel(station.type), icon: STATION_ICONS[station.type], title: actionLabel(def),
    subtitle: cost, state: result.state, rows: result.rows, text: result.text }) + (note && `<p><em>${note}</em></p>`);
  // Core shows a message's own content instead of its rolls when the content is HTML.
  for (const roll of rolls) content += await roll.render();
  const card = await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ token }),
    content,
    rolls,
    flags: { [MODULE_ID]: { fx: result.fx, ...result.flags, ...(resolution ? { resolution } : {}), ...(actionCost ? { actionCost } : {}) } },
  });
  await result.posted?.(card);
}

/* -------------------------------------------- */
/*  Rerolls                                     */
/* -------------------------------------------- */

const OUTCOMES = ["criticalFailure", "failure", "success", "criticalSuccess"];

/** Whether two records of an action's owned fields agree; one of them has been through the database. */
const sameOwned = (a, b) => foundry.utils.equals(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

/**
 * A reroll of a check an action already answered: put back what the action changed and run it again
 * with the outcome that counts, as if it had been the first. The system has decided which roll that
 * is (the new one, the higher, the lower) by writing it as the new message's outcome. The dice an
 * outcome rolls (Jump Start's) are rolled again with it. There is no time limit, since the book has
 * none: what stops it is anything else having changed the same fields since, which putting the old
 * values back would erase. Then nothing is applied and the GM settles it.
 *
 * Applying only the difference between two outcomes would need a table per action, and Jump Start's
 * end of compromised is no difference at all. Waiting to apply until the player waives a reroll
 * would cost every check a click.
 */
async function reResolve(message, check) {
  // Any player can post a message with any flags: only a card a GM's client wrote names what to put back.
  const card = game.messages.contents.findLast(m =>
    m.author?.isGM && m.getFlag(MODULE_ID, "resolution")?.roll === rollIdOf(check));
  const record = card?.getFlag(MODULE_ID, "resolution");
  // One roll answers one action, and the system rerolls a check once.
  if (!record || record.rerolled) return;
  const def = STATION_ACTIONS[record.action];
  const { outcome } = check;
  if (message.speaker?.actor !== record.actor || !(message.author?.id === record.user || message.author?.isGM)
    || check.dc?.value !== record.dc.value || !OUTCOMES.includes(outcome)) return;
  await card.setFlag(MODULE_ID, "resolution.rerolled", true);

  const change = { old: loc(`Outcomes.${record.outcome}`), new: loc(`Outcomes.${outcome}`) };
  const reroll = { kind: loc("Chat.Reroll"), icon: "fa-solid fa-dice-d20", title: actionLabel(def), state: outcomeChip(outcome) };
  const token = fromUuidSync(record.tokenUuid);
  // Scan Target has no critical entries.
  if (outcome === record.outcome || (record.action === "scanTarget" && succeeded(outcome) === succeeded(record.outcome))) {
    return ChatMessage.implementation.create({
      speaker: message.speaker,
      content: await chatCard({ ...reroll, text: loc("Chat.RerolledSame") }),
    });
  }

  // A hit still being resolved has changed the starship as much as one already on record.
  await damageSettled();
  const starship = fromUuidSync(record.starship);
  const station = isStarship(starship) ? starshipData(starship).stations.find(s => s.id === record.stationId) : null;
  const target = record.targetUuid ? fromUuidSync(record.targetUuid) : null;
  const ctx = token?.actor && station && (target || !record.targetUuid) ? {
    user: game.users.get(record.user) ?? message.author, token, scene: token.parent, starship, station, target,
    shipToken: starshipToken(token.parent, starship), combat: sceneCombat(token.parent), opening: openingCombat(token.parent),
    data: { opening: record.opening, roll: { rollId: record.roll, skill: record.skill, dc: record.dc, outcome } },
  } : null;
  if (!ctx || !sameOwned(def.roll.owned(ctx), record.after)) {
    return ChatMessage.implementation.create({
      speaker: message.speaker,
      whisper: game.users.filter(u => u.isGM).map(u => u.id),
      content: await chatCard({ ...reroll, text: loc("Chat.RerolledByHand", { old: change.old,
        who: token?.name ?? message.speaker.alias ?? "" }) }),
    });
  }

  await restoreStarship(starship, def.roll.restore(ctx, record.before), record.before.hull);
  ctx.station = starshipData(starship).stations.find(s => s.id === record.stationId);
  const { result, resolution } = await resolveAction(record.action, ctx);
  await postAction(record.action, ctx, { result, resolution: { ...resolution, rerolled: true }, note: loc("Chat.Rerolled", change) });
  await card.setFlag(MODULE_ID, "resolution.superseded", true);
}

/** A card whose action a reroll resolved again is struck through on every client. */
function renderSuperseded(message, html) {
  const content = message.getFlag(MODULE_ID, "resolution")?.superseded && html.querySelector(".message-content");
  if (!content) return;
  content.classList.add("sbattle-superseded");
  const p = document.createElement("p");
  p.className = "sbattle-superseded-note";
  p.textContent = loc("Chat.Superseded");
  content.append(p);
}
