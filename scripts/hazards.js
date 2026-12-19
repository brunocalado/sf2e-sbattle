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
import { loc } from "./helpers.js";

const { escapeHTML } = foundry.utils;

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
  const buttons = items.map(i => `<button type="button" data-sbattle-hazard-item="${escapeHTML(i.uuid)}">${escapeHTML(i.name)}</button>`).join("");
  const ChatMessage = foundry.documents.ChatMessage.implementation;
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ token: hazard }),
    whisper: game.users.filter(u => u.isGM).map(u => u.id),
    content: `<p>${loc(through ? "Hazard.PassedThrough" : "Hazard.Entered", { ship: escapeHTML(ship.name), hazard: escapeHTML(hazard.name) })}</p>`
      + (buttons ? `<div class="sbattle-hazard-actions">${buttons}</div>` : "") + disable,
    flags: { [MODULE_ID]: { hazard: hazard.uuid } },
  });
}

/** A button on the card posts that reaction or free action to chat, as the hazard's own card. */
function onRenderHazardCard(message, html) {
  const actions = html.querySelector(".sbattle-hazard-actions");
  if (!actions || !message.getFlag(MODULE_ID, "hazard")) return;
  if (!game.user.isGM) return actions.remove();
  actions.addEventListener("click", async event => {
    const button = event.target.closest("[data-sbattle-hazard-item]");
    if (!button) return;
    const item = await fromUuid(button.dataset.sbattleHazardItem);
    if (item) await item.toMessage(event);
    else ui.notifications.warn(loc("Hazard.ActionGone"));
  });
}
