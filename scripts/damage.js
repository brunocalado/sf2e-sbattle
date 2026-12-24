/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import { MODULE_ID, FLAG_STARSHIP, DESTROYED_AT, OFF_GUARD, SAVE_CRITICAL_FAILURE } from "./constants.js";
import { isStarship, starshipData, levelDC } from "./starship.js";
import { sceneCombat, starshipToken } from "./station-actions.js";
import { chatCard, changeRow, degreeOfSuccess, gmIds, keepingTurn, loc, outcomeChip } from "./helpers.js";

// Shield Points are the npc's temporary HP, which the system's damage application already spends
// first. What the module adds runs from the record the system writes for every application of
// damage on every client, the "damage-taken" chat message, and only on the active GM: the
// clicking client is often a player's, preUpdateActor never sees a critical hit, and damage on a
// starship already at 0 HP and 0 SP updates nothing at all. Nothing here patches a system method.
// starship.js overrides one public getter, isDead: the system applies no damage to a dead creature,
// and its message then carries nothing for these rules to read (see registerNotDead).

const FLAG_PATH = `flags.${MODULE_ID}.${FLAG_STARSHIP}`;
const INOPERABLE_SLUG = "sbattle-inoperable";

// Rules run one at a time, so two quick hits never read the same starship state.
let queue = Promise.resolve();
function serial(fn) {
  const result = queue.then(fn);
  queue = result.catch(err => console.error(`${MODULE_ID} | starship damage`, err));
  return result;
}

/** Resolves once every rule queued so far has run, and whatever those queued in turn. */
export async function damageSettled() {
  let seen;
  do await (seen = queue); while (seen !== queue);
}

// The last damage update's options.damageTaken per starship. The damage-taken message keeps only
// the values that changed, so at 0 Hull Points it cannot tell "the Shield Points absorbed all of
// it" from "some of it went past them"; the update just before it can.
const lastTaken = new Map();

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

export function registerDamageHooks() {
  Hooks.on("updateActor", onUpdateActor);
  Hooks.on("createChatMessage", onCreateChatMessage);
  Hooks.on("combatTurnChange", onTurnChange);
  Hooks.on("deleteCombat", () => {
    if (game.users.activeGM?.isSelf) serial(() => clearTurnLocks(null));
  });
  Hooks.on("renderChatMessageHTML", onRenderChatMessage);
  Hooks.on("renderChatMessageHTML", renderSplit);
}

function onUpdateActor(actor, changes, options) {
  if (!game.users.activeGM?.isSelf || !isStarship(actor)) return;
  if (options.damageTaken > 0) {
    lastTaken.set(actor.uuid, options.damageTaken);
    return;
  }
  // The system's own "revert damage" restores Hull Points without ending anything: the Undo on the
  // module's message is what puts the conditions back.
  const hp = changes.system?.attributes?.hp?.value;
  if (hp === undefined || options.damageUndo) return;
  // Nor is a reroll's restore a repair: it brings the conditions of that moment with it.
  if (options[MODULE_ID]?.restored) return;
  // An enemy's Hull Points edited by hand to 0 (an unlinked token's sheet fires this too): the system
  // marks defeat only inside its own applyDamage, which sets damageTaken. Its Actor#_onUpdate clears
  // a defeat on every rise above 0, healing and hand edits alike, on the updating user's client:
  // clearing it here too deleted the same "dead" effect twice. resolveHit marks the defeat of its own
  // update on the client that made it, which keeps the Undo's record; with a second GM connected,
  // marking it here as well gave the enemy two "dead" effects, each client having seen none.
  if (starshipData(actor).kind !== "player") {
    if (hp > 0 || options.damageTaken !== undefined || options[MODULE_ID]?.resolvedHit) return;
    return serial(() => defeatEnemy(actor));
  }
  if (hp >= 1) serial(() => regainHull(actor));
}

function onCreateChatMessage(message) {
  if (!game.users.activeGM?.isSelf) return;
  const sys = message.flags?.[game.system.id];
  // A hit that immunity, resistance or hardness reduced to nothing carries no appliedDamage.
  const applied = sys?.appliedDamage;
  if (sys?.context?.type !== "damage-taken" || !applied || applied.isHealing) return;
  const actor = fromUuidSync(applied.uuid);
  if (!isStarship(actor)) return;

  // Each entry is how much that value went down, not its value before the hit.
  const lost = Object.fromEntries(applied.updates.map(u => [u.path, u.value]));
  const options = new Set(sys.context.options ?? []);
  const spLost = lost["system.attributes.hp.temp"] ?? 0;
  const taken = lastTaken.get(actor.uuid);
  lastTaken.delete(actor.uuid);
  const bypassing = options.has("item:trait:bypassing") ? spLost : 0;
  // Where the damage went, on the system's own card. Not for bypassing damage: resolveHit gives the
  // Shield Points back and takes Hull Points instead, and its own card states that. Kept on the
  // message as numbers, since the actor's state at render time is wrong for any older card.
  if (!bypassing) {
    const sp = actor.system.attributes.hp.temp ?? 0;
    const hp = actor.system.attributes.hp.value;
    message.setFlag(MODULE_ID, "split", {
      sp: [sp + spLost, sp], hp: [hp + (lost["system.attributes.hp.value"] ?? 0), hp],
    });
  }
  // Read now: by the time the queue reaches this hit, a later one may have changed the actor.
  const hit = {
    scene: game.scenes.get(message.speaker?.scene) ?? null,
    hpAfter: actor.system.attributes.hp.value,
    hpLost: lost["system.attributes.hp.value"] ?? 0,
    // Nothing changed means nothing was left to absorb it (0 HP and 0 SP).
    pastShields: !applied.updates.length || !(taken <= spLost) || bypassing > 0,
    critical: options.has("check:outcome:critical-success") || options.has(SAVE_CRITICAL_FAILURE),
    nonlethal: options.has("item:trait:nonlethal"),
    bypass: bypassing,
    refund: bypassing,
  };
  serial(() => resolveHit(actor, hit));
}

function onTurnChange(combat, _previous, current) {
  if (!game.users.activeGM?.isSelf) return;
  const combatant = combat.combatants.get(current?.combatantId);
  if (!combatant) return;
  // A repair lockout and a repair's immunity both last until the start of that character's next turn.
  serial(() => clearTurnLocks(combatant.actorId));
  if (combatant.getFlag(MODULE_ID, "hull")) serial(() => hullIntegrityCheck(combat, combatant));
}

/* -------------------------------------------- */
/*  Taking damage                               */
/* -------------------------------------------- */

/**
 * Bypassing damage from the starship sheet: taken straight from Hull Points. Enemy abilities state
 * bypassing in prose, so the GM needs it without a trait on any item.
 */
export function bypassDamage(actor, amount) {
  return serial(() => resolveHit(actor, {
    scene: canvas.scene ?? null, hpAfter: actor.system.attributes.hp.value, hpLost: 0,
    pastShields: true, critical: false, nonlethal: false, bypass: amount, refund: 0,
  }));
}

/**
 * Apply the starship rules to one hit the system has already applied.
 * hit: { scene, hpAfter, hpLost, pastShields, critical, nonlethal, bypass, refund } — `bypass` is
 * damage still to take from Hull Points, `refund` the Shield Points to give back.
 */
async function resolveHit(actor, hit) {
  const hp = actor.system.attributes.hp;
  const ship = foundry.utils.deepClone(starshipData(actor));
  const { name } = actor;
  const update = {};
  const lines = [];
  const rows = [];
  let hpNow = hit.hpAfter;
  let hpLost = hit.hpLost;

  // Bypassing ignores Shield Points: what the hit took from them is given back and taken from
  // Hull Points instead, which never go below 0.
  if (hit.bypass > 0) {
    const take = Math.min(hit.bypass, hp.value);
    update["system.attributes.hp.value"] = hp.value - take;
    if (hit.refund) update["system.attributes.hp.temp"] = hp.temp + hit.refund;
    hpNow = Math.max(0, hpNow - take);
    hpLost += take;
    lines.push(loc("Damage.Bypass", { name, amount: hit.bypass }));
    // An enemy's maximum stays the GM's: a meter would show the players how much of it is left.
    rows.push(changeRow(loc("Chat.HullPoints"), hp.value, hp.value - take, { max: ship.kind === "player" ? hp.max : 0 }));
    if (hit.refund) rows.push({ label: loc("Chat.ShieldPoints"), value: hp.temp + hit.refund });
  }
  const undo = { starship: ship, hp: lines.length ? { value: hp.value, temp: hp.temp } : null, created: null, defeated: [] };
  const hpBefore = hpNow + hpLost;

  if (ship.kind !== "player") {
    if (!lines.length) return;
    // The option reaches every client's updateActor: onUpdateActor leaves this defeat to the lines below.
    await actor.update(update, { [MODULE_ID]: { resolvedHit: true } });
    // The system marks an npc defeated only inside its own applyDamage.
    if (hit.hpAfter > 0 && hpNow === 0) {
      const defeated = await defeatEnemy(actor);
      if (defeated) undo.defeated.push(defeated);
    }
    return post(actor, { scene: hit.scene, lines, rows, undo });
  }

  const c = { ...ship.conditions };
  const combat = hit.scene ? sceneCombat(hit.scene) : null;
  let event = null;
  if (c.compromised >= DESTROYED_AT) {
    // Already destroyed: nothing left to worsen.
  } else if (hpBefore > 0 && hpNow === 0) {
    c.inoperable = true;
    if (hit.nonlethal) {
      event = "inoperable";
      lines.push(loc("Damage.ZeroNonlethal", { name }));
    } else {
      event = "compromised";
      c.compromised = Math.min(DESTROYED_AT, (hit.critical ? 2 : 1) + (c.wrecked ?? 0));
      lines.push(loc(hit.critical ? "Damage.ZeroHullCritical" : "Damage.ZeroHull", { name }));
      rows.push(conditionRow("Compromised", ship.conditions.compromised, c.compromised));
    }
  } else if (hpNow === 0 && c.compromised > 0 && (hit.pastShields || hpLost > 0)) {
    event = "worse";
    const from = c.compromised;
    c.compromised = Math.min(DESTROYED_AT, from + (hit.critical ? 2 : 1));
    lines.push(loc(hit.critical ? "Damage.WorseCritical" : "Damage.Worse", { name }));
    rows.push(conditionRow("Compromised", from, c.compromised));
  }

  if (!event) {
    if (!lines.length) return;
    await actor.update(update);
    return post(actor, { scene: hit.scene, lines, rows, undo });
  }

  const dc = levelDC(actor.system.details.level.value);
  update[`${FLAG_PATH}.conditions`] = c;
  // A station a critical repair made immune stays as it is.
  update[`${FLAG_PATH}.stations`] = ship.stations.map(s => s.immuneBy ? s : {
    ...s, malfunctioning: true, malfunctionDC: dc, repairLockedBy: s.malfunctioning ? (s.repairLockedBy ?? null) : null,
  });
  await actor.update(update);
  await syncInoperable(actor);

  if (event === "compromised" && combat) {
    const hull = await enterInitiative(actor, combat);
    if (hull) {
      undo.created = [combat.id, hull.id];
      lines.push(loc("Damage.EntersInitiative"));
    }
  }
  let fx = event === "inoperable" ? null : { kind: "compromised" };
  if (c.compromised >= DESTROYED_AT) {
    fx = { kind: "destroyed" };
    lines.push(loc("Damage.Destroyed", { name }));
    undo.defeated.push(...await defeatHull(actor));
  }
  undo.canPlusOne = event !== "inoperable" && c.compromised < DESTROYED_AT;
  return post(actor, { scene: hit.scene, lines, rows, fx, undo });
}

/** Mark an enemy starship's combatant defeated, as the system does at 0 HP when its setting says so. */
async function defeatEnemy(actor) {
  const setting = game.settings.get(game.system.id, "automation.actorsDeadAtZero");
  const combatant = actor.combatant;
  if (!["npcsOnly", "both"].includes(setting) || !combatant || combatant.isDefeated) return null;
  // Hull Points may have risen again before the queue got here.
  if (actor.system.attributes.hp.value > 0) return null;
  await combatant.toggleDefeated({ to: true });
  // A rise that reached this client while it was marking the defeat: the system clears a defeat only
  // when its "dead" status was already there, so this one is left to the module. Updates arrive in
  // the server's order, so the system and this check never both see it.
  if (actor.system.attributes.hp.value > 0) {
    await combatant.toggleDefeated({ to: false });
    return null;
  }
  return [combatant.parent.id, combatant.id];
}

/* -------------------------------------------- */
/*  Conditions                                  */
/* -------------------------------------------- */

const inoperableEffect = () => ({
  name: loc("Damage.InoperableName"),
  type: "effect",
  img: "icons/magic/symbols/cog-orange-red.webp",
  system: {
    slug: INOPERABLE_SLUG,
    description: { value: loc("Damage.InoperableDescription") },
    duration: { unit: "unlimited", value: -1, expiry: null, sustained: false },
    tokenIcon: { show: true },
    rules: [
      { key: "FlatModifier", selector: ["ac", "perception", "reflex"], type: "status", value: -4, label: loc("Damage.InoperableName") },
      { key: "GrantItem", uuid: OFF_GUARD },
    ],
  },
});

/** The card's row for a condition whose value changed: a rise is the harm, unlike points. */
const conditionRow = (name, from = 0, to) => changeRow(loc(`Damage.${name}`), from, to, { harm: to > from });

/** The inoperable effect exists exactly while the flag says the starship is inoperable. */
async function syncInoperable(actor) {
  const want = !!starshipData(actor).conditions?.inoperable;
  const have = actor.itemTypes.effect.filter(e => e.slug === INOPERABLE_SLUG).map(e => e.id);
  if (want && !have.length) await actor.createEmbeddedDocuments("Item", [inoperableEffect()]);
  else if (!want && have.length) await actor.deleteEmbeddedDocuments("Item", have);
}

/** Hull Points rose to 1 or more: compromised ends (wrecked rises), and so does a nonlethal inoperable. */
async function regainHull(actor) {
  const ship = starshipData(actor);
  if (ship.kind !== "player" || actor.system.attributes.hp.value < 1) return;
  const lead = loc("Damage.RegainHull", { name: actor.name });
  const card = { kind: loc("Damage.Recovery"), icon: "fa-solid fa-wrench" };
  if (ship.conditions.compromised > 0) return loseCompromised(actor, { lead, card });
  if (!ship.conditions.inoperable) return;
  await actor.update({ [`${FLAG_PATH}.conditions.inoperable`]: false });
  await syncInoperable(actor);
  return post(actor, { card, lines: [lead, loc("Damage.NoLongerInoperable")] });
}

/** Compromised ends: wrecked +1, inoperable ends, the hull integrity turn leaves initiative. Malfunctions stay. */
async function loseCompromised(actor, { scene = null, lead = "", card = {}, rolls = [] } = {}) {
  const c = starshipData(actor).conditions;
  const conditions = { ...c, compromised: 0, wrecked: (c.wrecked ?? 0) + 1, inoperable: false };
  await actor.update({ [`${FLAG_PATH}.conditions`]: conditions });
  await syncInoperable(actor);
  await removeHullCombatants(actor);
  // Read from the starship: a Jump Start, or the GM, may have switched its stations back on already.
  const broken = (starshipData(actor).stations ?? []).some(s => s.malfunctioning);
  return post(actor, { scene, rolls, card,
    lines: [lead, loc(broken ? "Damage.Recovered" : "Damage.RecoveredWorking", { name: actor.name })],
    rows: [conditionRow("Compromised", c.compromised, 0), conditionRow("Wrecked", c.wrecked, conditions.wrecked)] });
}

/**
 * Set the compromised value from a hull integrity check or the GM's +1: 0 ends it, 10 destroys the
 * starship. `card` replaces parts of the chat card (see post).
 */
async function setCompromised(actor, value, { scene = null, lead = "", card = {}, rolls = [] } = {}) {
  const from = starshipData(actor).conditions.compromised;
  const to = Math.clamp(value, 0, DESTROYED_AT);
  if (to === 0) return loseCompromised(actor, { scene, lead, card, rolls });
  await actor.update({ [`${FLAG_PATH}.conditions.compromised`]: to });
  const lines = [lead];
  let fx = null;
  if (to >= DESTROYED_AT) {
    fx = { kind: "destroyed" };
    lines.push(loc("Damage.Destroyed", { name: actor.name }));
    await defeatHull(actor);
  }
  return post(actor, { scene, lines, rows: [conditionRow("Compromised", from, to)], card, rolls, fx });
}

/* -------------------------------------------- */
/*  The hull integrity turn                     */
/* -------------------------------------------- */

/** The combatants a compromised starship takes its hull integrity turns as. */
export const hullCombatants = actor =>
  game.combats.contents.flatMap(c => c.combatants.filter(t => t.actorId === actor.id && t.getFlag(MODULE_ID, "hull")));

/**
 * The compromised starship enters initiative directly before the turn in which it reached 0 HP, and
 * first among those tied with it (Tech Core p.173).
 * Its combatant has no token, which keeps it out of the system's defeat-at-0-HP path (that marks
 * only token.combatant).
 */
async function enterInitiative(actor, combat) {
  if (!combat?.started || hullCombatants(actor).some(c => c.parent === combat)) return null;
  const here = combat.combatant?.initiative ?? 0;
  const before = combat.turns[combat.turn - 1]?.initiative;
  // Halfway to the previous initiative (turns are sorted highest first), or one above the first.
  const initiative = Number.isFinite(before) ? (here + before) / 2 : here + 1;
  const [created] = await keepingTurn(combat, () => combat.createEmbeddedDocuments("Combatant", [{
    actorId: actor.id, name: loc("Damage.HullCombatant", { name: actor.name }), img: actor.img, initiative,
    flags: { [MODULE_ID]: { hull: true } },
  }], { turnEvents: false }));
  // Two equal initiatives have no number between them, and the system would leave the hull turn's place
  // to chance: its own order of a tie is written out instead. Not an initiative slightly above, which
  // shows a number nobody rolled and fails beside a fraction, as other hull turns have. The turn
  // stays where it is without keepingTurn: core and this method both see to it.
  if (created && before === here) {
    const tied = [created, ...combat.turns.filter(c => c.initiative === here && c.id !== created.id)];
    await combat.setMultipleInitiatives(tied.map((c, i) => ({
      id: c.id, value: here, statistic: c.flags[game.system.id]?.initiativeStatistic ?? null, overridePriority: i,
    })));
  }
  return created ?? null;
}

async function removeHullCombatants(actor) {
  for (const combatant of hullCombatants(actor)) {
    const combat = combatant.parent;
    await keepingTurn(combat, () => combatant.delete({ turnEvents: false }));
  }
}

/**
 * Put back what a station action changed, before a reroll of its check resolves it again. `hull` is
 * the hull combatants of that moment, as [combat id, data]: one that left initiative since returns
 * as it was, with the initiative it had.
 */
export const restoreStarship = (actor, update, hull = []) => serial(async () => {
  await actor.update(update, { [MODULE_ID]: { restored: true } });
  await syncInoperable(actor);
  for (const [combatId, data] of hull) {
    const combat = game.combats.get(combatId);
    if (!combat || combat.combatants.has(data._id)) continue;
    await keepingTurn(combat, () => combat.createEmbeddedDocuments("Combatant", [data], { keepId: true, turnEvents: false }));
  }
});

async function defeatHull(actor) {
  const defeated = [];
  for (const combatant of hullCombatants(actor)) {
    if (combatant.isDefeated) continue;
    await combatant.toggleDefeated({ to: true });
    defeated.push([combatant.parent.id, combatant.id]);
  }
  return defeated;
}

const DEGREES = ["criticalFailure", "failure", "success", "criticalSuccess"];

/** Each round on the starship's turn: a flat check against DC 10 + compromised, rolled by the module. */
async function hullIntegrityCheck(combat, combatant) {
  const actor = combatant.actor;
  if (!isStarship(actor) || combatant.getFlag(MODULE_ID, "checkedRound") === combat.round) return;
  const compromised = starshipData(actor).conditions.compromised;
  if (!(compromised > 0) || compromised >= DESTROYED_AT) return;
  await combatant.setFlag(MODULE_ID, "checkedRound", combat.round);
  const dc = 10 + compromised;
  const roll = await new foundry.dice.Roll("1d20").evaluate();
  const degree = degreeOfSuccess(roll.total, roll.dice[0].total, dc);
  const card = { kind: loc("Damage.Compromised"), icon: "fa-solid fa-dice-d20", title: loc("Damage.HullCheck"),
    state: outcomeChip(DEGREES[degree]), subtitle: loc("Damage.HullCheckDC", { name: actor.name, dc }) };
  return setCompromised(actor, compromised + [2, 1, -1, -2][degree], { scene: combat.scene, card, rolls: [roll] });
}

/** Clear repair lockouts and repair immunity that last until this actor's next turn (every one when null). */
async function clearTurnLocks(actorId) {
  for (const actor of game.actors.filter(isStarship)) {
    const stations = starshipData(actor).stations ?? [];
    const ends = id => id && (actorId === null || id === actorId);
    if (!stations.some(s => ends(s.repairLockedBy) || ends(s.immuneBy))) continue;
    await actor.update({ [`${FLAG_PATH}.stations`]: stations.map(s => ({
      ...s,
      repairLockedBy: ends(s.repairLockedBy) ? null : (s.repairLockedBy ?? null),
      immuneBy: ends(s.immuneBy) ? null : (s.immuneBy ?? null),
    })) });
  }
}

/* -------------------------------------------- */
/*  The chat record and its GM controls         */
/* -------------------------------------------- */

/**
 * One message per change, spoken by the starship: `lines` are the sentences of its card, `card` what
 * differs from a damage report. `undo` adds the GM-only controls: "+1
 * compromised" covers a critical failure on a save, which no damage record shows; "Undo" a hit the
 * rules got wrong.
 */
async function post(actor, { scene = null, lines, rows = [], card = {}, rolls = [], fx = null, undo = null }) {
  const token = scene ? starshipToken(scene, actor) : null;
  const actions = [];
  if (undo?.canPlusOne) actions.push({ action: "plusOne", label: loc("Damage.PlusOne") });
  if (undo) actions.push({ action: "undo", label: loc("Damage.Undo") });
  let content = await chatCard({ kind: loc("Damage.Kind"), icon: "fa-solid fa-burst", title: actor.name,
    rows, text: lines.filter(Boolean).join(" "), actions, ...card });
  // Core shows a message's own content instead of its rolls when the content is HTML.
  for (const roll of rolls) content += await roll.render();
  const flags = { fx: fx ? { kind: fx.kind, from: token?.uuid ?? null, to: null, outcome: null } : null };
  if (undo) flags.undo = { ...undo, actor: actor.uuid, scene: scene?.id ?? null, done: false };
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker(token ? { token } : { actor }),
    content, rolls,
    // An enemy the players have not found: the card names it. Its own token first, as two enemies of
    // one actor share the actor id that `token` was found by.
    whisper: (actor.token ?? token)?.hidden ? gmIds() : [],
    flags: { [MODULE_ID]: flags },
  });
}

function onRenderChatMessage(message, html) {
  const undo = message.getFlag(MODULE_ID, "undo");
  const controls = undo && html.querySelector(".sf-card-actions");
  if (!controls) return;
  if (!game.user.isGM || undo.done) return controls.remove();
  const plus = controls.querySelector('[data-action="plusOne"]');
  if (undo.canPlusOne) plus?.setAttribute("data-tooltip-text", loc("Damage.PlusOneHint"));
  else plus?.remove();
  controls.addEventListener("click", event => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    for (const b of controls.querySelectorAll("button")) b.disabled = true;
    serial(() => button.dataset.action === "undo" ? undoHit(message) : plusOne(message));
  });
}

/** The Shield and Hull Points before and after a hit, under the system's damage-taken card. */
function renderSplit(message, html) {
  const split = message.getFlag(MODULE_ID, "split");
  const content = split && html.querySelector(".message-content");
  if (!content) return;
  const line = (label, [from, to]) => from === to
    ? loc("Damage.SplitSame", { label, value: from }) : loc("Damage.SplitChanged", { label, from, to });
  const p = document.createElement("p");
  p.className = "sbattle-split";
  p.textContent = `${line(loc("Panel.Shields"), split.sp)}, ${line(loc("Panel.Hull"), split.hp)}`;
  content.append(p);
}

async function plusOne(message) {
  const undo = message.getFlag(MODULE_ID, "undo");
  const actor = undo?.canPlusOne && !undo.done ? fromUuidSync(undo.actor) : null;
  if (!isStarship(actor)) return;
  await message.setFlag(MODULE_ID, "undo.canPlusOne", false);
  const compromised = starshipData(actor).conditions.compromised;
  if (!(compromised > 0) || compromised >= DESTROYED_AT) return;
  return setCompromised(actor, compromised + 1, {
    scene: game.scenes.get(undo.scene) ?? null, lead: loc("Damage.PlusOneLead"),
  });
}

/** Put the starship back as it was before the hit; the system's own revert button handles its part. */
async function undoHit(message) {
  const undo = message.getFlag(MODULE_ID, "undo");
  const actor = undo && !undo.done ? fromUuidSync(undo.actor) : null;
  if (!isStarship(actor)) return;
  const update = { [FLAG_PATH]: undo.starship };
  if (undo.hp) Object.assign(update, { "system.attributes.hp.value": undo.hp.value, "system.attributes.hp.temp": undo.hp.temp });
  // Hull Points raised above 0 on a "dead" actor: the system's Actor#_onUpdate clears that defeat
  // itself on this client, without awaiting it; clearing it here as well deleted the same effect twice.
  const revivedBySystem = undo.hp?.value > 0 && undo.hp.value !== actor.system.attributes.hp.value
    && actor.statuses.has("dead") ? actor.combatant : null;
  await actor.update(update);
  await syncInoperable(actor);
  const combatant = ([combatId, id]) => game.combats.get(combatId)?.combatants.get(id);
  for (const ref of undo.defeated ?? []) {
    const c = combatant(ref);
    if (c && c !== revivedBySystem) await c.toggleDefeated({ to: false });
  }
  const created = undo.created && combatant(undo.created);
  if (created) await keepingTurn(created.parent, () => created.delete({ turnEvents: false }));
  await message.setFlag(MODULE_ID, "undo.done", true);
}
