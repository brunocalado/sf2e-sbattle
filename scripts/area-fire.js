/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import { MODULE_ID, SAVE_CRITICAL_FAILURE, STATION_ICONS, STRIKE_RANGE } from "./constants.js";
import { isStarship, starshipData } from "./starship.js";
import { sensorZones, sensorTokens, shipZone, shipHeading, areaZones, legalAreas, hasReflex } from "./sensor.js";
import { gunneryStrike, inBattle, NOT_READY } from "./gunnery.js";
import { block, enqueue, LOCK_ON_SLUG } from "./station-actions.js";
import { chatCard, loc } from "./helpers.js";

// The system prepares an area weapon's Area Fire on the gunner: its DC (class DC plus tracking), its
// damage and every save are the system's own rolls. What the system cannot know is added here: the
// zones, who stands in them, and which damage goes with which save. The system's own Area Fire card
// has no zones or heading, rolls for whatever tokens the clicking user controls, and leaves every
// target's damage to be applied by hand.
//
// The card's flag, flags[MODULE_ID].areaFire, is the whole state; every client draws it:
//   { volley, gunner, action, dc, damage, targets: [{ id, uuid, name, lockedOn, save, total?, applied }] }
// volley: shared with the GM-only card that lists the hidden targets of the same shot.
// action: the slug of the firer's Area Fire action; damage: the damage roll's message id.
//
// A target that no crew rolls for is settled at once. One a crew member rolls for waits for the GM's
// Apply: until then its save can still be rerolled, so no result is ever applied and then changed.

const FLAG = "areaFire";
// On a save: this, the card's id, ":" and the token's id. On a damage roll: this and the card's id.
// The system keeps a roll's options on its message, and on the message of any reroll of it.
const AREA_OPTION = "sbattle:area:";
// A basic save's share of the damage.
const SHARES = { criticalSuccess: 0, success: 0.5, failure: 1, criticalFailure: 2 };

/** A weapon's area in zones: a cone or a line is as long as the weapon's range, a burst has its own size. */
export const weaponArea = ({ area, range }) =>
  ({ type: area.type, value: Math.max(1, Number(area.type === "burst" ? area.value : range) || 1) });

// Tech Core: 10 feet of an area are one zone. The system keeps an enemy attack's area in feet.
const FEET_PER_ZONE = 10;

/**
 * An enemy's Area Fire attack in zones: { area, range }. A burst's range is the one the enemy's sheet
 * keeps for its Strikes, and like theirs it is not checked while it is empty.
 */
export function enemyArea({ item }) {
  const { type, value } = item.system.area;
  return { area: { type, value: Math.max(1, Math.round(value / FEET_PER_ZONE)) },
    range: Number(item.getFlag(MODULE_ID, STRIKE_RANGE)) || Infinity };
}

export const areaLabel = ({ type, value }) => loc(`Areas.${type}`, { value });

/** The gunner's Area Fire with a gunnery, once the active GM has given them its effect. */
export function areaAction(actor, station) {
  const action = gunneryStrike(actor, station);
  return action?.type === "area-fire" ? action : null;
}

/* -------------------------------------------- */
/*  The station action                          */
/* -------------------------------------------- */

/**
 * Take the area and a line's targets from a payload into ctx.data; returns why not, or null. Range
 * and heading are areaBlocks' to judge, since a GM may fire past them.
 */
export function readArea(ctx, data) {
  const { station, shipToken, scene, user } = ctx;
  if (!station.weapon?.area || !shipToken) return null;  // refused by the action's own checks
  const area = weaponArea(station.weapon);
  const count = sensorZones(scene);
  if (area.type === "burst") {
    if (!Number.isInteger(data.border) || data.border < 0 || data.border > count - 2) return loc("Refuse.ChooseArea");
    ctx.data.border = data.border;
  } else {
    if (data.direction !== 1 && data.direction !== -1) return loc("Refuse.ChooseArea");
    ctx.data.direction = data.direction;
  }
  if (area.type !== "line") return null;
  const covered = areaZones(area, { origin: shipZone(shipToken), ...ctx.data }, count);
  ctx.data.picks = [];
  for (const [zone, id] of Object.entries(data.picks ?? {})) {
    const target = scene.tokens.get(id);
    // Compared as text: "5" and "5.0" would be two targets in one zone.
    if (!target || target === shipToken || String(shipZone(target)) !== zone || !covered.includes(shipZone(target))
      || (target.hidden && !user.isGM)) return loc("Refuse.NotInArea");
    ctx.data.picks.push(target);
  }
  return null;
}

/** What only Area Fire requires. On the bar no area is chosen yet: then it is whether there is any to choose. */
export function areaBlocks({ token, scene, station, shipToken, data }) {
  if (!shipToken) return block(loc("Reasons.NotOnSensorMap"), "strict");
  const blocks = [];
  const { weapon } = station;
  const from = { origin: shipZone(shipToken), heading: shipHeading(shipToken), range: Number(weapon.range) || 0 };
  const chosen = data?.direction ?? data?.border;
  const allowed = ordnance => {
    const areas = legalAreas(weaponArea(weapon), { ...from, ordnance }, sensorZones(scene));
    return chosen === undefined ? areas.length > 0 : areas.some(a => (a.direction ?? a.border) === chosen);
  };
  if (!allowed(weapon.ordnance)) {
    blocks.push(block(loc(allowed(false) ? "Reasons.OrdnanceHeading" : "Reasons.AreaOutOfRange"), "guard"));
  }
  if (!inBattle(scene)) blocks.push(block(loc("Reasons.NoBattle"), "strict"));
  else if (!areaAction(token.actor, station)) blocks.push(block(loc(NOT_READY), "strict"));
  return blocks;
}

export function areaFire({ token, scene, station, shipToken, data }) {
  const area = weaponArea(station.weapon);
  return fireArea({ token, shipToken, action: areaAction(token.actor, station), area, choice: data, picks: data.picks });
}

/**
 * An enemy starship's Area Fire, on the client of the GM who clicked it: like its Strikes, it needs no
 * other client's word. `choice` is what the sensor panel's pickArea gave; `note` a line under its card.
 */
export async function enemyAreaFire({ token, action, choice, note = "" }) {
  const picks = Object.values(choice.picks ?? {}).map(id => token.parent.tokens.get(id)).filter(t => t);
  const result = fireArea({ token, shipToken: token, action, area: enemyArea(action).area, choice, picks });
  const card = await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ token }),
    content: await areaCard({ subtitle: "◆◆", text: result.text }) + (note && `<p><em>${note}</em></p>`),
    flags: { [MODULE_ID]: { fx: result.fx, ...result.flags } },
  });
  return result.posted(card);
}

const areaCard = data => chatCard({ icon: STATION_ICONS.gunnery, title: loc("Actions.areaFire"), ...data });

/**
 * One shot, as a station action's result: `token` is the firer, `shipToken` the starship it fires from
 * (an enemy is both), `action` its Area Fire in the system, `picks` a line's targets.
 */
function fireArea({ token, shipToken, action, area, choice, picks }) {
  const scene = shipToken.parent;
  const zones = areaZones(area, { origin: shipZone(shipToken), ...choice }, sensorZones(scene));
  // A cone leaves out the starship it comes from; a burst does not.
  const targets = area.type === "line" ? picks
    : sensorTokens(scene).filter(t => zones.includes(shipZone(t)) && !(area.type === "cone" && t === shipToken));
  const locks = token.actor.itemTypes.effect.filter(e => e.slug === LOCK_ON_SLUG).map(e => e.getFlag(MODULE_ID, "lockOn"));
  const rows = list => list.filter(hasReflex).map(t => (
    { id: t.id, uuid: t.uuid, name: t.name, lockedOn: locks.includes(t.uuid), save: null, applied: false }));
  const state = { volley: foundry.utils.randomID(), gunner: token.actor.uuid, action: action.slug,
    dc: action.statistic.dc.value, damage: null };
  const hidden = rows(targets.filter(t => t.hidden));
  const shown = rows(targets.filter(t => !t.hidden));
  const [from, to] = [zones[0], zones.at(-1)].sort((a, b) => a - b);
  return {
    // Every client gets this, so it names no hidden target.
    fx: { kind: "area", from: shipToken.uuid, to: null, outcome: null, shape: area.type, zones,
      targets: shown.map(row => row.uuid), weapon: action.item.group === "projectile" ? "missile" : "beam" },
    text: loc(from === to ? "Chat.AreaFireZone" : "Chat.AreaFireZones",
      { who: token.name, weapon: action.label, area: areaLabel(area), from: from + 1, to: to + 1 }),
    flags: { [FLAG]: { ...state, targets: shown } },
    // Once the action's own card exists. The saves come after the query has been answered, in the queue.
    async posted(card) {
      const cards = [card];
      // A card of its own: anything in the public one reaches the players' clients.
      if (hidden.length) {
        cards.push(await ChatMessage.implementation.create({
          speaker: ChatMessage.implementation.getSpeaker({ token }),
          whisper: gmIds(),
          content: await areaCard({ text: loc("Chat.AreaFireHidden") }),
          flags: { [MODULE_ID]: { [FLAG]: { ...state, targets: hidden } } },
        }));
      }
      enqueue(() => rollSaves(cards), FLAG);
    },
  };
}

const gmIds = () => game.users.filter(u => u.isGM).map(u => u.id);

/* -------------------------------------------- */
/*  Saves                                       */
/* -------------------------------------------- */

/**
 * Whether a crew rolls this target's save: a player's own token, or the player starship, whose save
 * any crew member rolls (Tech Core). Its actor is often the GM's alone, so ownership does not tell.
 */
const crewRolls = target => target.actor.hasPlayerOwner
  || (isStarship(target.actor) && starshipData(target.actor).kind === "player");

function mayRollSave(user, target) {
  if (target.actor.testUserPermission(user, "OWNER")) return true;
  return crewRolls(target) && target.parent.tokens.some(t =>
    shipZone(t) === null && t.actor?.isOfType("character") && t.actor.testUserPermission(user, "OWNER"));
}

async function rollSaves(cards) {
  const { volley } = cards[0].getFlag(MODULE_ID, FLAG);
  for (const card of cards) {
    for (const row of card.getFlag(MODULE_ID, FLAG).targets) {
      const target = fromUuidSync(row.uuid);
      if (target?.actor && !crewRolls(target)) await rollSave(card, row, { skipDialog: true });
    }
  }
  return settle(volley);
}

/**
 * Roll a target's save on this client; the active GM's hook writes it to the card. A hidden target's
 * goes straight to the GM's own card: core shows every player that someone "privately rolled some
 * dice" for a whispered roll, which here would give away that something hidden is in the area.
 */
async function rollSave(card, row, { skipDialog } = {}) {
  const { gunner, action, dc } = card.getFlag(MODULE_ID, FLAG);
  const target = fromUuidSync(row.uuid);
  const origin = fromUuidSync(gunner);
  // Lock On's other half is an effect on the gunner that matches Strikes; the save's half is given here.
  const modifiers = row.lockedOn ? [new game.pf2e.Modifier({
    slug: LOCK_ON_SLUG, label: loc("Effects.LockOn"), modifier: -1, type: "circumstance" })] : [];
  let hidden = null;
  await target?.actor?.saves?.reflex?.roll({
    token: target, dc: { value: dc }, origin, item: actionOf(origin, action)?.item ?? null, modifiers, skipDialog,
    extraRollOptions: ["area-damage", "area-effect", `${AREA_OPTION}${card.id}:${row.id}`],
    ...(card.whisper.length ? { createMessage: false, callback: (roll, outcome) => { hidden = { save: outcome, total: roll.total }; } } : {}),
  });
  if (hidden) await updateRow(card, row.id, hidden);
}

const actionOf = (actor, slug) => actor?.system.actions?.find(a => a.slug === slug && a.type === "area-fire") ?? null;

/* -------------------------------------------- */
/*  Keeping the card, on the active GM          */
/* -------------------------------------------- */

/** An Area Fire card's state, or null. Any player can post a message with any flags: only a GM's counts. */
const cardState = card => (card?.author?.isGM && card.getFlag(MODULE_ID, FLAG)) || null;

const volleyCards = volley => game.messages.filter(m => cardState(m)?.volley === volley);

const updateRow = (card, id, patch) => card.update({ [`flags.${MODULE_ID}.${FLAG}.targets`]:
  cardState(card).targets.map(row => row.id === id ? { ...row, ...patch } : row) });

function onCreateChatMessage(message) {
  if (!game.users.activeGM?.isSelf) return;
  const context = message.flags?.[game.system.id]?.context;
  const [cardId, tokenId] = context?.options?.find(o => o.startsWith(AREA_OPTION))?.slice(AREA_OPTION.length).split(":") ?? [];
  if (!cardId) return;
  if (context.type === "saving-throw" && tokenId) enqueue(() => recordSave(message, context, cardId, tokenId), FLAG);
  else if (context.type === "damage-roll") enqueue(() => recordDamage(message, cardId), FLAG);
}

/** A reroll's message carries the first roll's options, so it lands here too and replaces the outcome. */
async function recordSave(message, { dc, outcome }, cardId, tokenId) {
  const card = game.messages.get(cardId);
  const state = cardState(card);
  const row = state?.targets.find(r => r.id === tokenId);
  const target = row && fromUuidSync(row.uuid);
  if (!target?.actor || row.applied || !(outcome in SHARES) || dc?.value !== state.dc
    || message.speaker?.token !== tokenId || !mayRollSave(message.author, target)) return;
  await updateRow(card, tokenId, { save: outcome });
  return settle(state.volley);
}

async function recordDamage(message, cardId) {
  const state = cardState(game.messages.get(cardId));
  if (!state || state.damage || !fromUuidSync(state.gunner)?.testUserPermission(message.author, "OWNER")) return;
  for (const card of volleyCards(state.volley)) await card.setFlag(MODULE_ID, `${FLAG}.damage`, message.id);
  return settle(state.volley);
}

/** Apply the damage to every target that no crew rolled for, once there is damage. */
async function settle(volley) {
  for (const card of volleyCards(volley)) {
    for (const row of cardState(card).targets) {
      const target = fromUuidSync(row.uuid);
      if (target?.actor && !crewRolls(target)) await applyRow(card, row.id);
    }
  }
}

/** One target's share of the damage, through the system: its resistances, its record, and damage.js from there. */
async function applyRow(card, id) {
  const state = cardState(card);
  const row = state?.targets.find(r => r.id === id);
  const message = state?.damage ? game.messages.get(state.damage) : null;
  const target = row && fromUuidSync(row.uuid);
  if (!message || !target?.actor || !row.save || row.applied) return;
  await updateRow(card, id, { applied: true });
  if (!SHARES[row.save]) return;
  // As the system's own damage buttons rebuild them: the firer's options become the origin's.
  const options = (message.flags[game.system.id].context?.options ?? []).filter(o => !/^target(?::|$)/.test(o));
  const rollOptions = new Set([
    ...options.map(o => o.replace(/^self\b/, "origin")), ...target.actor.getSelfRollOptions(),
    ...(row.save === "criticalFailure" ? [SAVE_CRITICAL_FAILURE] : []),
  ]);
  // The system whispers its record of the damage only under its own secret damage setting, and the
  // record names the target.
  const hook = card.whisper.length ? Hooks.on("preCreateChatMessage", created => {
    if (created.speaker?.token === id) created.updateSource({ whisper: gmIds() });
  }) : null;
  try {
    await target.actor.applyDamage({ damage: message.rolls[0].alter(SHARES[row.save], 0), token: target,
      item: message.item ?? null, rollOptions });
  } finally {
    if (hook) Hooks.off("preCreateChatMessage", hook);
  }
}

/* -------------------------------------------- */
/*  The card                                    */
/* -------------------------------------------- */

function renderAreaFire(message, html) {
  const state = cardState(message);
  const content = state && html.querySelector(".message-content");
  if (!content) return;
  const gunner = fromUuidSync(state.gunner);
  const el = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text });
  const button = (label, onClick) => {
    const b = el("button", "", loc(label));
    b.type = "button";
    b.addEventListener("click", async event => {
      b.disabled = true;
      // The card is drawn again when its state changes; a dialog closed without rolling changes nothing.
      try { await onClick(event); } finally { b.disabled = false; }
    });
    return b;
  };

  const box = el("div", "sbattle-area", "");
  const showDC = game.user.isGM || gunner?.hasPlayerOwner || game.pf2e.settings.metagame.dcs;
  box.append(el("p", "", loc(showDC ? "Chat.AreaFireSaveDC" : "Chat.AreaFireSave", { dc: state.dc })));
  if (!state.targets.length) box.append(el("p", "", loc("Chat.AreaFireNone")));
  for (const row of state.targets) {
    const target = fromUuidSync(row.uuid);
    const line = el("div", "sbattle-area-row", "");
    const result = !row.save ? loc("Chat.AreaFirePending")
      : loc(row.applied && SHARES[row.save] ? "Chat.AreaFireApplied" : "Chat.AreaFireResult",
        { outcome: loc(`Outcomes.${row.save}`), damage: loc(`AreaDamage.${row.save}`) });
    line.append(el("span", "sbattle-area-name", row.name),
      el("span", "sbattle-area-result", row.total === undefined ? result : loc("Chat.AreaFireTotal", { total: row.total, result })));
    if (!row.save && target?.actor && mayRollSave(game.user, target)) {
      line.append(button("Chat.AreaFireRollSave", () => rollSave(message, row)));
    } else if (row.save && !row.applied && state.damage && game.user.isGM) {
      line.append(button("Chat.AreaFireApply", () => enqueue(() => applyRow(message, row.id), FLAG)));
    }
    box.append(line);
  }
  // The GM-only card's targets take the same damage roll, made from the public one.
  if (!state.damage && gunner?.isOwner && !message.whisper.length) {
    box.append(button("Chat.AreaFireRollDamage", event => {
      const action = actionOf(gunner, state.action);
      if (!action) return ui.notifications.warn(loc("Reasons.AreaGunnerLeft"));
      // An empty target, or the system takes the user's: one ship's own traits would shape everyone's damage.
      return action.damage({ event, target: {}, options: [`${AREA_OPTION}${message.id}`] });
    }));
  }
  content.append(box);
}

export function registerAreaFireHooks() {
  Hooks.on("createChatMessage", onCreateChatMessage);
  Hooks.on("renderChatMessageHTML", renderAreaFire);
}
