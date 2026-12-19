/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

/**
 * Marks the Region where a battle scene keeps the tokens of every starship and starship hazard.
 * The system needs those tokens (combat tracker, targeting, damage); their place on the sensor
 * map is in their flags, so the Region only tells the battle setup where to put them.
 */
export class SensorDockBehavior extends foundry.data.regionBehaviors.RegionBehaviorType {
  static defineSchema() {
    return {};
  }
}
