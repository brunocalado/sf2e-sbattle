/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import { MODULE_ID } from "./constants.js";
import { sensorTokens, shipZone } from "./sensor.js";
import { isStarshipHazard } from "./battle-scene.js";
import { chatCard, gmIds, loc } from "./helpers.js";

// The zone each of this client's own zone changes leaves from, read before the change lands: by
// updateToken the old zone is gone from the document.
const leaving = new Map();   // token uuid → zone

/** Starship hazards in a zone of the ship's sensor map, other than the ship itself. */
const hazardsIn = (ship, zone) =>
  sensorTokens(ship.parent).filter(t => t !== ship && isStarshipHazard(t.actor) && shipZone(t) === zone);

/**
 * A ship whose move touches a starship hazard's zone whispers the GMs a card with the hazard's
 * reactions and free actions, and its disable text with live checks: one card per hazard in every
 * zone it passed through or ended in, never the one it left. Tech Core's triggers differ (moving
 * through without starting or ending there, entering, ending a turn there), so the reaction is
 * never rolled for them: the card says which, and the GM judges. Posted by the client that made
 * the move, always a GM's (the panel drag, the enemy bar, the station-action handler), so a move
 * posts once whatever number of GMs is connected.
 */
export function registerHazardHooks() {
  Hooks.on("preUpdateToken", (doc, changes) => {
    if (changes.flags?.[MODULE_ID]?.zone !== undefined) leaving.set(doc.uuid, shipZone(doc));
  });
  Hooks.on("updateToken", (doc, changes, _options, userId) => {
    const to = changes.flags?.[MODULE_ID]?.zone;
    if (to === undefined) return;
    const from = leaving.get(doc.uuid);
    leaving.delete(doc.uuid);
    if (userId !== game.user.id || to === null || isStarshipHazard(doc.actor)) return;
    const step = Number.isInteger(from) ? Math.sign(to - from) : 0;
    const touched = step ? Array.from({ length: Math.abs(to - from) }, (_, i) => from + step * (i + 1)) : [to];
    for (const zone of touched) {
      for (const hazard of hazardsIn(doc, zone)) postHazardCard(doc, hazard, zone !== to);
    }
  });
  Hooks.on("renderChatMessageHTML", onRenderHazardCard);
}

async function postHazardCard(ship, hazard, through) {
  const actor = hazard.actor;
  const items = actor.itemTypes.action.filter(i => ["reaction", "free"].includes(i.system.actionType.value));
  const disable = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
    actor.system.details.disable ?? "", { rollData: actor.getRollData() });
  const ChatMessage = foundry.documents.ChatMessage.implementation;
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ token: hazard }),
    whisper: game.users.filter(u => u.isGM).map(u => u.id),
    content: await chatCard({
      kind: loc("Hazard.Kind"), icon: "fa-solid fa-meteor", title: hazard.name,
      text: loc(through ? "Hazard.PassedThrough" : "Hazard.Entered", { ship: ship.name, hazard: hazard.name }),
      actions: items.map(i => ({ action: "hazardItem", label: i.name })),
    }) + disable,
    // In the order of the card's buttons, which cannot carry a uuid of their own.
    flags: { [MODULE_ID]: { hazard: hazard.uuid, hazardItems: items.map(i => i.uuid) } },
  });
}

/**
 * Whisper the GMs a hazard's routine, with its checks and damage as links. Never public, and never
 * posted by itself when the turn starts: it says what a hazard the players have not noticed does. A GM
 * who wants them to read it reveals the message with core's own menu.
 */
export async function postRoutine(hazard) {
  const actor = hazard.actor;
  const routine = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
    actor.system.details.routine, { rollData: actor.getRollData(), relativeTo: actor });
  const ChatMessage = foundry.documents.ChatMessage.implementation;
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ token: hazard }),
    whisper: gmIds(),
    content: await chatCard({
      kind: loc("Hazard.Kind"), icon: "fa-solid fa-meteor", title: hazard.name, subtitle: loc("Hazard.Routine"),
    }) + routine,
  });
}

/** A button on the card posts that reaction or free action to chat, as the hazard's own card. */
function onRenderHazardCard(message, html) {
  const uuids = message.getFlag(MODULE_ID, "hazardItems");
  const actions = uuids && html.querySelector(".sf-card-actions");
  if (!actions) return;
  if (!game.user.isGM) return actions.remove();
  actions.querySelectorAll('[data-action="hazardItem"]').forEach((button, index) => button.addEventListener("click", async event => {
    const item = await fromUuid(uuids[index]);
    if (item) await item.toMessage(event);
    else ui.notifications.warn(loc("Hazard.ActionGone"));
  }));
}
