/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import { MODULE_ID, TOOLKIT_ID, STATION_LABELS } from "./constants.js";

/** A module string by its key under SF2E-SBATTLE, with its {placeholders} filled from data. */
export const loc = (key, data) => game.i18n.localize(`SF2E-SBATTLE.${key}`, data);

/** A station type's name in the client's language; an unknown type shows as itself. */
export const stationLabel = type => STATION_LABELS[type] ? game.i18n.localize(STATION_LABELS[type]) : type;

/**
 * A station's name among its starship's stations: its type, numbered only when the starship has
 * several of that type ("Gunnery 1", "Gunnery 2", but "Scanners").
 */
export function stationName(station, stations) {
  const same = stations.filter(s => s.type === station.type);
  return same.length > 1 ? `${stationLabel(station.type)} ${same.indexOf(station) + 1}` : stationLabel(station.type);
}

// The module's text is English only (lang/en.json), so what is formatted into it is too: a pt-BR
// client otherwise reads "0 zone" and "Obozaya e Zemir". A second language file changes this line.
const LOCALE = "en";

// game.i18n.localize has no plural handling: the form is picked with Intl.PluralRules and two keys.
const pluralKey = n => new Intl.PluralRules(LOCALE).select(n) === "one" ? "one" : "other";
/** "1 zone", "3 zones". */
export const zones = n => loc(`Zones.${pluralKey(n)}`, { n });
/** "1 round", "2 rounds". */
export const rounds = n => loc(`Rounds.${pluralKey(n)}`, { n });

/**
 * A modifier with its sign, zero included: "+0", "+9", "-3". Core's Number#signedString leaves zero
 * unsigned ("0"), which reads as a missing value beside "+9".
 */
export const signed = n => new Intl.NumberFormat(LOCALE, { signDisplay: "always", useGrouping: false }).format(n);

/** "a and b", "a, b, and c"; with "disjunction", "a, b, or c". */
export const list = (items, type = "conjunction") => new Intl.ListFormat(LOCALE, { style: "long", type }).format(items);

/** value as a whole percentage of max, 0–100; 0 when there is no max. */
export const percent = (value, max) => max > 0 ? Math.clamp(Math.round(value / max * 100), 0, 100) : 0;

/**
 * A chat message's content: the card the SF2e modules share (its parts are listed in the template's
 * README). The template escapes every string, so names go in as they are. Rolls, lists and enriched
 * text have no part in it and follow it in the message.
 */
export const chatCard = data => foundry.applications.handlebars.renderTemplate(
  `modules/${TOOLKIT_ID}/templates/sf2e-design/chat-card.hbs`, { module: MODULE_ID, source: loc("Chat.Source"), ...data });

/** A row of that card for a number that changed; with its maximum it also draws a meter. */
export const changeRow = (label, from, to, { max = 0, harm = to < from } = {}) => ({
  label, value: to, delta: to === from ? "" : signed(to - from), harm, meter: percent(to, max),
});

const OUTCOME_CHIPS = {
  criticalSuccess: { classes: "is-good is-filled", icon: "fa-solid fa-check-double" },
  success: { classes: "is-good", icon: "fa-solid fa-check" },
  failure: { classes: "is-bad", icon: "fa-solid fa-xmark" },
  criticalFailure: { classes: "is-bad is-filled", icon: "fa-solid fa-skull" },
};
/** The state chip of that card for a check's degree of success. */
export const outcomeChip = (outcome, label = loc(`OutcomeChips.${outcome}`)) => ({ ...OUTCOME_CHIPS[outcome], label });

export const gmIds = () => game.users.filter(u => u.isGM).map(u => u.id);

/**
 * Apply the damage of a roll's message to `token`, whichever tokens are selected, through the system:
 * its resistances, its record, and damage.js from there. `share` multiplies the damage and `options`
 * join the roll's own. With `secret`, only the GMs get the system's record, which names the target:
 * the system whispers it only under its own secret damage setting.
 */
export async function applyDamageTo(token, message, { share = 1, options = [], outcome = null, secret = false } = {}) {
  // As the system's own damage buttons rebuild them: the firer's options become the origin's.
  const rolled = (message.flags[game.system.id].context?.options ?? []).filter(o => !/^target(?::|$)/.test(o));
  const rollOptions = new Set([
    ...rolled.map(o => o.replace(/^self\b/, "origin")), ...token.actor.getSelfRollOptions(), ...options,
  ]);
  const hook = secret ? Hooks.on("preCreateChatMessage", created => {
    if (created.speaker?.token === token.id) created.updateSource({ whisper: gmIds() });
  }) : null;
  try {
    await token.actor.applyDamage({ damage: message.rolls[0].alter(share, 0), token, item: message.item ?? null,
      rollOptions, outcome });
  } finally {
    if (hook) Hooks.off("preCreateChatMessage", hook);
  }
}

/** 0 critical failure … 3 critical success, with the natural 1 and 20 steps. */
export function degreeOfSuccess(total, die, dc) {
  let degree = total >= dc + 10 ? 3 : total >= dc ? 2 : total <= dc - 10 ? 0 : 1;
  if (die === 20) degree = Math.min(3, degree + 1);
  else if (die === 1) degree = Math.max(0, degree - 1);
  return degree;
}

/** A select in the shared frame, for a dialog whose form is built as a string. */
export const selectField = (name, options, attributes = "") =>
  `<span class="sf-select"><select name="${name}"${attributes}>${options}</select><i class="fa-solid fa-chevron-down" inert></i></span>`;

/** A row of a DialogV2 form whose value is the module's on/off switch instead of the system's checkbox. */
export const switchField = (name, label, on) => `<div class="form-group"><label>${label}</label>
  <button type="button" class="sf-switch switch${on ? " on" : ""}" role="switch" aria-checked="${on}" aria-label="${label}" data-switch="${name}">
    <span class="track" aria-hidden="true"><span class="knob"></span></span></button></div>`;

/** Make the switches of a rendered dialog flip on a click (and so on Space and Enter). */
export function bindSwitches(root) {
  for (const el of root.querySelectorAll("[data-switch]")) {
    el.addEventListener("click", () => el.setAttribute("aria-checked", el.classList.toggle("on")));
  }
}

/** A dialog form's fields with its switches, which are buttons and so no part of the form's data. */
export const formValues = form => Object.assign(new foundry.applications.ux.FormDataExtended(form).object,
  Object.fromEntries([...form.querySelectorAll("[data-switch]")].map(el => [el.dataset.switch, el.getAttribute("aria-checked") === "true"])));

/**
 * Change a combat's combatants without moving the turn off the one acting now: core keeps the turn
 * index, so a combatant added or removed before it would otherwise take or lose the turn.
 * turnEvents: false (as core's own rollInitiative passes) keeps the correction from starting a turn.
 */
export async function keepingTurn(combat, change) {
  const current = combat.combatant?.id;
  const result = await change();
  const turn = combat.turns.findIndex(c => c.id === current);
  if (current && turn !== -1 && turn !== combat.turn) await combat.update({ turn }, { turnEvents: false });
  return result;
}

/**
 * Drag `el` by a pointerdown on its handle: nothing moves until the pointer has gone `threshold`
 * px, so a click or a double-click on the handle stays a click; then `place(dx, dy, origin)` runs
 * on every move, and `done()` once on release if it moved. `origin` is el's rect when the drag began.
 */
export function dragToMove(event, el, { place, done, threshold = 4 }) {
  if (event.button !== 0) return;
  const start = { x: event.clientX, y: event.clientY };
  const origin = el.getBoundingClientRect();
  let moving = false;
  const move = ev => {
    if (!moving && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < threshold) return;
    moving = true;
    el.classList.add("moving");
    place(ev.clientX - start.x, ev.clientY - start.y, origin);
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    el.classList.remove("moving");
    if (moving) done();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

/**
 * Drop core's tooltip when the element it describes has left the page: core clears one only on a
 * pointer event, which a removed element never sends. `closing` is the element of an application
 * being closed, which may still be on the page. A tooltip of anything else is left alone.
 */
export function clearStaleTooltip(closing = null) {
  const el = game.tooltip.element;
  if (el && (!el.isConnected || closing?.contains(el))) game.tooltip.deactivate();
}
