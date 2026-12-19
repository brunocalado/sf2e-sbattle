/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import { BATTLE_STATION } from "./constants.js";
import { starshipData } from "./starship.js";

// Helming is derived from where tokens stand, never stored. testInsideRegion is used rather than
// tokenDoc.regions: a token that arrived with a copied scene still lists the original scene's
// Regions there until it moves.

const stationBehavior = region => region.behaviors.find(b => b.type === BATTLE_STATION && !b.disabled);

/** Every station a token helms on its scene: [{ region, starship, station }]. */
export function helmedStations(tokenDoc) {
  const out = [];
  for (const region of tokenDoc.parent?.regions ?? []) {
    const behavior = stationBehavior(region);
    if (!behavior || !tokenDoc.testInsideRegion(region)) continue;
    const starship = behavior.system.starship ? fromUuidSync(behavior.system.starship) : null;
    const station = starship && starshipData(starship)?.stations.find(s => s.id === behavior.system.stationId);
    if (station) out.push({ region, starship, station });
  }
  return out;
}

/** Every token standing in a station's Region. The book allows one; the module only warns. */
export const stationCrew = region => region.parent.tokens.filter(t => t.testInsideRegion(region));
