/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

/**
 * Makes a Region a battle station: which starship it belongs to and which of its stations it is.
 * Data only. Nothing reacts to region events; who helms a station is recomputed from token
 * positions, because a token that arrives with a copied scene keeps stale region membership.
 */
export class BattleStationBehavior extends foundry.data.regionBehaviors.RegionBehaviorType {
  static LOCALIZATION_PREFIXES = ["SF2E-SBATTLE.BattleStation"];

  static defineSchema() {
    const f = foundry.data.fields;
    return {
      starship: new f.DocumentUUIDField({ type: "Actor" }),
      stationId: new f.StringField({ required: true }),
    };
  }
}
