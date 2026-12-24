/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import { MODULE_ID, TOOLKIT_ID, STATION_ICONS } from "./constants.js";
import { loc, chatCard, changeRow, gmIds, selectField, stationName } from "./helpers.js";
import { starshipData, fortifyValue } from "./starship.js";
import { EVADE_SLUG, sceneCombat } from "./station-actions.js";

const { DialogV2 } = foundry.applications.api;
const { escapeHTML } = foundry.utils;

// An enemy has no crew at stations, so its actions are not the crew's (STATION_ACTIONS): the GM's own
// client takes them, on the token's actor, and nothing goes through the station query.

/**
 * What a stat block need not list, or the GM would work out by hand: Evade and Fortify Shield Points
 * (common), Repair Self and Seek Starships (every enemy's; Tech Core p.208). `shown` reads the starship's
 * data, `block` its Hull and Shield Points: a reason the GM's Shift+click goes past. `title` is the card's
 * when the bar's label is shorter. `run` returns its card's own parts, or null when the GM closed its dialog.
 */
const ENEMY_ACTIONS = {
  evade:      { label: "Actions.evade", icon: STATION_ICONS.pilot, cost: [1, 2], shown: ship => ship.speed >= 1, run: evade },
  fortify:    { label: "Bar.Fortify", title: "Actions.fortify", icon: STATION_ICONS.generator, cost: [1], shown: ship => ship.shieldMax > 0,
                block: (hp, ship) => hp.temp >= ship.shieldMax ? loc("Reasons.ShieldsFull") : "", run: fortify },
  // The stat block's three actions; the text on malfunctioning stations says two.
  repairSelf: { label: "Actions.repairSelf", icon: "fa-solid fa-wrench", cost: [3],
                block: hp => hp.value <= 0 ? loc("Reasons.EnemyDestroyed") : "", run: repairSelf },
  seek:       { label: "Bar.Seek", title: "Actions.seekStarships", icon: STATION_ICONS.scanners, cost: [1], run: seek },
};

/** Those actions as the bar's buttons, one per cost. */
export function enemyActions({ actor }) {
  const ship = starshipData(actor);
  return Object.entries(ENEMY_ACTIONS).filter(([, a]) => !a.shown || a.shown(ship)).flatMap(([id, a]) => a.cost.map(cost => ({
    id, cost, diamonds: "◆".repeat(cost), label: loc(a.label), block: a.block?.(actor.system.attributes.hp, ship) ?? "" })));
}

export async function takeEnemyAction(token, id, { cost, reasons }) {
  const { label, title = label, icon, run } = ENEMY_ACTIONS[id];
  const card = await run(token, cost);
  if (card) return postEnemyAction(token, { title: loc(title), icon, cost, reasons, ...card });
}

/** +1, or +2 for two actions. A second Evade replaces the first instead of stacking with it. */
async function evade(token, bonus) {
  const { actor } = token;
  const old = actor.itemTypes.effect.filter(e => e.slug === EVADE_SLUG).map(e => e.id);
  if (old.length) await actor.deleteEmbeddedDocuments("Item", old);
  // Pressed late, with its turn of this round still to come, it ends on that one: a whole round would
  // carry the bonus past it, to the turn after.
  const combat = sceneCombat(token.parent);
  const ahead = !!combat && combat.turns.findIndex(c => c.tokenId === token.id) > combat.turn;
  await actor.createEmbeddedDocuments("Item", [{
    name: loc(bonus === 2 ? "Effects.EvadeTwo" : "Effects.Evade"),
    type: "effect",
    img: "icons/magic/movement/trail-streak-zigzag-teal.webp",
    system: {
      slug: EVADE_SLUG,
      description: { value: `<p>${loc("Effects.EvadeOwnTurn", { bonus })}</p>` },
      // Unlike the crew's starship, this one is a combatant and the effect's own origin: the system
      // counts the round and removes it as its next turn starts.
      duration: { unit: "rounds", value: ahead ? 0 : 1, expiry: "turn-start", sustained: false },
      context: {
        origin: { actor: actor.uuid, token: token.uuid, item: null, spellcasting: null, rollOptions: [] },
        target: null, roll: null,
      },
      rules: [{ key: "FlatModifier", selector: "ac", type: "circumstance", value: bonus, label: loc("Effects.Evade") }],
    },
  }]);
  return { text: loc("Chat.EvadeRound", { starship: token.name, bonus }) };
}

// The cards of these two give no maximum, so no meter: it would show the players how much is left.

async function fortify(token) {
  const { actor } = token;
  const ship = starshipData(actor);
  const before = actor.system.attributes.hp.temp ?? 0;
  const after = Math.max(before, Math.min(before + fortifyValue(ship), ship.shieldMax));
  if (after !== before) await actor.update({ "system.attributes.hp.temp": after });
  return { text: loc("Chat.Fortify", { starship: token.name }), rows: [changeRow(loc("Chat.ShieldPoints"), before, after)] };
}

/** One malfunctioning station, the GM's choice among several, and its level in Hull Points. */
async function repairSelf(token) {
  const { actor } = token;
  const broken = (starshipData(actor).stations ?? []).filter(s => s.malfunctioning);
  const id = broken.length > 1 ? await chooseStation(actor, broken) : broken[0]?.id;
  if (broken.length && !id) return null;
  // Read after the dialog, which may have stood open while the battle went on.
  const stations = starshipData(actor).stations ?? [];
  const { value: before, max } = actor.system.attributes.hp;
  const after = Math.max(before, Math.min(before + actor.system.details.level.value, max));
  const name = id && stationName(stations.find(s => s.id === id), stations);
  await actor.update({
    "system.attributes.hp.value": after,
    ...(id ? { [`flags.${MODULE_ID}.starship.stations`]: stations.map(s => s.id === id ? { ...s, malfunctioning: false, repairLockedBy: null } : s) } : {}),
  });
  return {
    text: [loc("Chat.RepairSelf", { starship: token.name }), id && loc("Chat.RepairSuccess", { station: name })].filter(Boolean).join(" "),
    rows: [changeRow(loc("Chat.HullPoints"), before, after)],
  };
}

/** Ask which malfunctioning station works again; its id, or nothing when the dialog is closed. */
async function chooseStation(actor, broken) {
  const { stations } = starshipData(actor);
  const options = broken.map(s => `<option value="${s.id}">${escapeHTML(stationName(s, stations))}</option>`).join("");
  const data = await DialogV2.input({
    window: { title: loc("Actions.repairSelf") },
    classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark", "create-starship"],
    position: { width: 400 },
    content: `<div class="form-group"><label>${loc("Bar.RepairWhich")}</label>${selectField("stationId", options, " autofocus")}</div>`,
    ok: { label: "SF2E-SBATTLE.Actions.repairSelf", icon: "fa-solid fa-wrench", class: "sf-btn is-primary" },
  });
  return data?.stationId;
}

/**
 * The player starship has no Stealth DC in the module to compare with, so the card gives the total and
 * the GM decides. The roll posts no message of its own: core shows every player that someone "privately
 * rolled some dice" for a whispered roll.
 */
async function seek(token) {
  const roll = await token.actor.perception.roll({
    token, createMessage: false, skipDialog: true, extraRollOptions: ["action:seek-starships"] });
  return { text: loc(roll ? "Chat.EnemySeek" : "Chat.CheckNotRolled", { total: roll?.total }), secret: true };
}

/**
 * Boost Thrusters is once per turn (Tech Core p.208). It is kept in the crew's combat flag, with the
 * token's id where a station's stands: two ships of one actor count apart, and never meet the pilot's.
 */
export function boostSpent(token) {
  const combat = sceneCombat(token.parent);
  return !!combat && combat.getFlag(MODULE_ID, "used")?.[token.id]?.boostThrusters === combat.round;
}

export async function spendBoost(token) {
  const combat = sceneCombat(token.parent);
  if (combat) await combat.setFlag(MODULE_ID, `used.${token.id}.boostThrusters`, combat.round);
}

/**
 * Post what an enemy starship did. The card of a ship the crew hasn't detected goes to the GMs alone,
 * and so does a `secret` one. `reasons` is what the GM's Shift+click set aside.
 */
export async function postEnemyAction(token, { title, icon, cost, text, rows = [], reasons = "", secret = false }) {
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ token }),
    whisper: secret || token.hidden ? gmIds() : [],
    content: await chatCard({ kind: token.name, icon, title, subtitle: "◆".repeat(cost), rows, text })
      + (reasons && `<p><em>${loc("Chat.GMOverride", { reasons })}</em></p>`),
  });
}
