/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import { MODULE_ID } from "./constants.js";
import { isStarship, starshipData } from "./starship.js";

// The sensor map is one row of zones. A ship's place on it is a pair of flags on its token in the
// sensor dock; where that token stands on the canvas means nothing.

/** Zone count of a scene's sensor map: the two Tech Core samples, 15 (vertical) or 12 (horizontal). */
export const sensorZones = scene => scene?.getFlag(MODULE_ID, "sensor")?.zones === 12 ? 12 : 15;

export const shipZone    = tokenDoc => tokenDoc.getFlag(MODULE_ID, "zone") ?? null;
export const shipHeading = tokenDoc => tokenDoc.getFlag(MODULE_ID, "heading") ?? 0;
export const zoneDistance = (a, b) => Math.abs(a - b);

/** Every token the sensor panel draws. */
export function sensorTokens(scene) {
  return scene.tokens.filter(t => shipZone(t) !== null);
}

/** The player starship's sensor token on a scene: distances and sensor range are measured from it. */
export const playerShipToken = scene =>
  sensorTokens(scene).find(t => isStarship(t.actor) && starshipData(t.actor).kind === "player") ?? null;

/** +1 / -1 / 0: where `to` lies from `from` along the row. Same zone is 0: "in the direction of the heading" for every rule. */
export const zoneDirection = (from, to) => Math.sign(to - from);

/** The heading that faces the player starship from a zone: -1 in its own zone, or with none on the map. */
export function headingToPlayer(scene, zone) {
  const player = playerShipToken(scene);
  return (player && zoneDirection(zone, shipZone(player))) || -1;
}

/**
 * Whether an attack from `fromZone` comes from behind `target`: a starship is off-guard to attacks from
 * the opposite direction of its heading. Ships in the same zone face each other, and a hazard has no heading.
 */
export function fromBehind(fromZone, target) {
  const heading = shipHeading(target);
  const zone = shipZone(target);
  return heading !== 0 && fromZone !== zone && zoneDirection(zone, fromZone) === -heading;
}
