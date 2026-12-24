/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import { MODULE_ID } from "./constants.js";
import { loc, chatCard, gmIds } from "./helpers.js";
import { sceneCombat } from "./station-actions.js";

// An enemy has no crew at stations, so its actions are not the crew's (STATION_ACTIONS): the GM's own
// client takes them, on the token's actor, and nothing goes through the station query.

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
