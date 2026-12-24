/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

export const MODULE_ID = "sf2e-sbattle";
// The module that holds the shared SF2e look. Its class goes beside MODULE_ID on every root element.
export const TOOLKIT_ID = "sf2e-toolkit";
export const STARSHIP_TRAIT = "starship";
/** Tech Core, Starship Immunities. Not mental and not nonlethal: starships are not immune to those. */
export const STARSHIP_IMMUNITIES = ["bleed", "death-effects", "disease", "doomed", "drained", "fatigued",
  "paralyzed", "poison", "sickened", "spirit", "unconscious", "vitality", "void"];
export const FLAG_STARSHIP = "starship";          // actor.flags[MODULE_ID].starship
export const STRIKE_RANGE = "range";              // an enemy Strike item's flags[MODULE_ID].range, in zones
export const STATION_TYPES = ["pilot", "gunnery", "generator", "scanners", "magicConduit", "droneConsole"];

// The three player frames (Tech Core "Starship Frames"): sensor range, and one row per level 1–20
// from the frame's "Statistics by Level" table, as [HP, SP, AC, Fortitude, Reflex, Will, Speed].
// "Advancing Starships" has the crew record the new row on level-up; sensor range has no column.
export const FRAMES = {
  bulwark: { sensorRange: 5, levels: [
    [ 27,  10,  17,   9,   6,   8,   2],  // 1
    [ 42,  14,  18,  10,   7,   9,   2],  // 2
    [ 57,  18,  19,  11,  10,  10,   2],  // 3
    [ 72,  22,  20,  12,  11,  11,   2],  // 4
    [ 92,  31,  21,  14,  13,  13,   2],  // 5
    [108,  36,  22,  15,  14,  14,   2],  // 6
    [124,  41,  25,  18,  15,  15,   2],  // 7
    [140,  46,  26,  19,  16,  16,   2],  // 8
    [156,  51,  27,  20,  17,  17,   2],  // 9
    [172,  66,  28,  21,  18,  19,   3],  // 10
    [188,  72,  29,  22,  19,  22,   3],  // 11
    [204,  78,  30,  23,  20,  23,   3],  // 12
    [220,  84,  33,  24,  21,  24,   3],  // 13
    [236,  90,  34,  25,  22,  25,   3],  // 14
    [267,  96,  35,  29,  24,  26,   3],  // 15
    [284, 102,  36,  30,  25,  27,   3],  // 16
    [301, 108,  39,  31,  26,  28,   3],  // 17
    [318, 114,  40,  32,  27,  29,   3],  // 18
    [335, 120,  41,  33,  28,  30,   4],  // 19
    [372, 146,  42,  35,  29,  32,   4],  // 20
  ] },
  explorer: { sensorRange: 6, levels: [
    [ 24,  11,  15,   8,   6,   9,   3],  // 1
    [ 36,  16,  16,   9,   7,  10,   3],  // 2
    [ 48,  21,  17,  10,  10,  11,   3],  // 3
    [ 60,  26,  18,  11,  11,  12,   3],  // 4
    [ 77,  36,  20,  13,  13,  14,   3],  // 5
    [ 90,  42,  21,  14,  14,  15,   3],  // 6
    [103,  48,  24,  15,  15,  18,   4],  // 7
    [116,  54,  25,  16,  16,  19,   4],  // 8
    [129,  60,  26,  17,  17,  20,   4],  // 9
    [142,  66,  28,  18,  19,  21,   4],  // 10
    [155,  72,  29,  21,  20,  22,   4],  // 11
    [168,  78,  30,  22,  21,  23,   4],  // 12
    [181,  84,  33,  23,  22,  24,   4],  // 13
    [194,  90,  34,  24,  23,  25,   4],  // 14
    [222, 111,  35,  26,  24,  29,   5],  // 15
    [236, 118,  36,  27,  25,  30,   5],  // 16
    [250, 125,  39,  28,  26,  31,   5],  // 17
    [264, 132,  40,  29,  27,  32,   5],  // 18
    [278, 139,  41,  30,  28,  33,   5],  // 19
    [292, 166,  43,  31,  30,  35,   5],  // 20
  ] },
  skirmisher: { sensorRange: 4, levels: [
    [ 22,   8,  16,   6,   9,   8,   5],  // 1
    [ 32,  12,  17,   7,  10,   9,   5],  // 2
    [ 42,  16,  18,  10,  11,  10,   5],  // 3
    [ 52,  20,  19,  11,  12,  11,   5],  // 4
    [ 67,  29,  21,  13,  14,  13,   5],  // 5
    [ 78,  34,  22,  14,  15,  14,   5],  // 6
    [ 89,  39,  25,  15,  18,  15,   6],  // 7
    [100,  44,  26,  16,  19,  16,   6],  // 8
    [111,  49,  27,  17,  20,  17,   6],  // 9
    [122,  64,  28,  18,  21,  19,   6],  // 10
    [133,  70,  29,  19,  22,  22,   6],  // 11
    [144,  76,  30,  20,  23,  23,   6],  // 12
    [155,  82,  33,  21,  24,  24,   6],  // 13
    [166,  88,  34,  22,  25,  25,   6],  // 14
    [192,  94,  36,  24,  29,  26,   7],  // 15
    [204, 100,  37,  25,  30,  27,   7],  // 16
    [216, 106,  40,  26,  31,  28,   7],  // 17
    [228, 112,  41,  27,  32,  29,   7],  // 18
    [240, 118,  42,  28,  33,  30,   7],  // 19
    [252, 144,  44,  29,  35,  32,   7],  // 20
  ] },
};

/** A frame's statistics at a level, or null for no frame. */
export function frameStats(frame, level) {
  const row = FRAMES[frame]?.levels[Math.clamp(Math.trunc(Number(level) || 1), 1, 20) - 1];
  if (!row) return null;
  const [hp, shieldMax, ac, fortitude, reflex, will, speed] = row;
  return { hp, shieldMax, ac, saves: { fortitude, reflex, will }, speed };
}

// GM Core "Building Creatures", moderate column, one row per level −1 to 24, as [Perception and
// saves, AC, HP]: the moderate Perception and saving throw tables hold the same numbers, and HP is
// the top of the moderate range. GM's Arsenal builds NPC starships as creatures ("Balancing NPC Starships").
const NPC_MODERATE = [
  [  5, 14,   8],  // -1
  [  6, 15,  16],  // 0
  [  7, 15,  21],  // 1
  [  8, 17,  32],  // 2
  [  9, 18,  48],  // 3
  [ 11, 20,  63],  // 4
  [ 12, 21,  78],  // 5
  [ 14, 23,  99],  // 6
  [ 15, 24, 119],  // 7
  [ 16, 26, 139],  // 8
  [ 18, 27, 159],  // 9
  [ 19, 29, 179],  // 10
  [ 21, 30, 199],  // 11
  [ 22, 32, 219],  // 12
  [ 23, 33, 239],  // 13
  [ 25, 35, 259],  // 14
  [ 26, 36, 279],  // 15
  [ 28, 38, 299],  // 16
  [ 29, 39, 319],  // 17
  [ 30, 41, 339],  // 18
  [ 32, 42, 359],  // 19
  [ 33, 44, 379],  // 20
  [ 35, 45, 405],  // 21
  [ 36, 47, 436],  // 22
  [ 37, 48, 466],  // 23
  [ 38, 50, 508],  // 24
];

/** The moderate statistics of a creature, so of an NPC starship, at a level. */
export function npcModerate(level) {
  const [mod, ac, hp] = NPC_MODERATE[Math.clamp(Math.trunc(Number(level) || 0), -1, 24) + 1];
  return { perception: mod, save: mod, ac, hp };
}

// An average NPC starship's Speed and sensor range in zones by size (GM's Arsenal "Speed and Sensors").
export const NPC_SIZE_MOVES = {
  tiny: { speed: 5, sensors: 3 }, sm: { speed: 4, sensors: 4 }, med: { speed: 4, sensors: 4 },
  lg: { speed: 3, sensors: 5 }, huge: { speed: 2, sensors: 6 }, grg: { speed: 2, sensors: 7 },
};

// No sensor map has more zones than this: a Speed or sensor range above it means nothing.
export const MAX_ZONES = 15;

// A new starship's portrait and token until the GM picks art: a core icon (a spacecraft engine).
export const STARSHIP_ICON = "icons/commodities/tech/engine-tech-thrust-jet-teal.webp";

// Battle station grades and the starship level each is reached at (Tech Core "Battle Station Grades").
export const GRADES = ["commercial", "tactical", "advanced", "superior", "elite", "ultimate", "paragon"];
export const GRADE_LEVELS = {
  gunnery:      [1, 2, 4, 10, 12, 16, 19],
  droneConsole: [1, 2, 4, 10, 12, 16, 19],
  default:      [1, 2, 5, 8, 11, 14, 18],   // generator, magic conduit, pilot's console, scanners
};

// A player starship has six battle stations; the frame's pilot's console and generator can't be changed.
export const MAX_PLAYER_STATIONS = 6;
export const FIXED_STATIONS = ["pilot-1", "generator-1"];

// Translation keys of each station type's name; stationLabel() in helpers.js localizes them.
export const STATION_LABELS = Object.fromEntries(STATION_TYPES.map(t => [t, `SF2E-SBATTLE.Stations.${t}`]));

// A station Region's colour on the map, by station type. A Region's colour is a document field, not
// CSS, so it can't read a token: these are the shared palette's values (tradition colours and text
// greys), clear of --accent, --danger and --shield, which mean selection, harm and Shield Points.
export const STATION_COLORS = {
  pilot: "#8FB4E8", gunnery: "#ECEFF4", generator: "#E3C98F",
  scanners: "#8CCBA5", magicConduit: "#E58FB8", droneConsole: "#8A92A3",
};

// The icon of a station on the chat cards of its actions, by station type.
export const STATION_ICONS = {
  pilot: "fa-solid fa-compass", gunnery: "fa-solid fa-crosshairs", generator: "fa-solid fa-bolt",
  scanners: "fa-solid fa-satellite-dish", magicConduit: "fa-solid fa-wand-sparkles", droneConsole: "fa-solid fa-robot",
};

// The RegionBehavior subtype that makes a Region a battle station (declared in module.json).
export const BATTLE_STATION = `${MODULE_ID}.battleStation`;

// The RegionBehavior subtype that marks where a battle scene keeps its sensor tokens (declared in module.json).
export const SENSOR_DOCK = `${MODULE_ID}.sensorDock`;

// The system's level-based DC table (module/dc.ts, dcByLevel; not exposed on game.pf2e). A
// station that malfunctions from damage is repaired against the DC of the starship's level.
export const LEVEL_DCS = [14, 15, 16, 18, 19, 20, 22, 23, 24, 26, 27, 28, 30, 31, 32, 34, 35, 36, 38, 39, 40,
  42, 44, 46, 48, 50];  // levels 0–25

// A player starship is destroyed when its compromised value reaches this.
export const DESTROYED_AT = 10;

// A roll option on damage taken from a critically failed save, which compromises a starship as a
// critical hit does. The system says nothing about the save on the damage it applies.
export const SAVE_CRITICAL_FAILURE = "sbattle:save:critical-failure";

// The system's off-guard condition. Granted by an effect, it leaves with the effect.
export const OFF_GUARD = "Compendium.sf2e.conditions.Item.AJh5ex99aV6VTggg";

// Zones of sensor range a starship's scanners add, by scanners grade (Tech Core "Scanners Advancement").
// A passive benefit: it holds while nobody helms the scanners, and while they malfunction.
export const SCANNER_RANGE = [1, 1, 2, 2, 3, 3, 4];

// The Tech Core's ranged starship weapons (Ranged Starship Weapons tables), in the book's order,
// that "Install weapon" offers. One with an `area` fires with Area Fire and has no Strike: a cone or
// a line is as long as its range, a burst has its own size in zones. Groups, damage types and traits
// use the system's keys; ordnance is its own field, never a trait (the Starballista's "ordinance" is the
// book's misprint of it). The book's "boost d8" is the system's boost-1d8 and "critical (flame)" its
// critical-flame. The disruptor rifle's "volley 2 zones" is left out: the system's volley traits are
// in feet (volley-20 to volley-60), and no zone distance maps to one of them.
export const STARSHIP_WEAPONS = {
  "acid-capsule-launcher": { name: "Acid Capsule Launcher", category: "simple", group: "corrosive", die: "d8", damageType: "acid", range: 4, traits: ["analog"], ordnance: false },
  "asteroid-breacher": { name: "Asteroid Breacher", category: "simple", group: "projectile", die: "d6", damageType: "piercing", range: 3, traits: ["concussive", "razing", "tech", "unwieldy"], ordnance: false },
  "coilgun": { name: "Coilgun", category: "simple", group: "projectile", die: "d6", damageType: "piercing", range: 3, traits: ["agile", "analog"], ordnance: false },
  "fragment-launcher": { name: "Fragment Launcher", category: "simple", group: "projectile", die: "d8", damageType: "piercing", range: 2, traits: ["analog", "concussive"], ordnance: false, area: { type: "cone" } },
  "light-laser-cannon": { name: "Light Laser Cannon", category: "simple", group: "laser", die: "d8", damageType: "fire", range: 5, traits: ["tech"], ordnance: false },
  "pulsecaster-cannon": { name: "Pulsecaster Cannon", category: "simple", group: "shock", die: "d6", damageType: "electricity", range: 3, traits: ["agile", "tech"], ordnance: false },
  "starballista": { name: "Starballista", category: "simple", group: "projectile", die: "d10", damageType: "piercing", range: 6, traits: ["analog", "unwieldy"], ordnance: true },
  "chain-repeater": { name: "Chain Repeater", category: "martial", group: "projectile", die: "d8", damageType: "piercing", range: 2, traits: ["analog", "automatic"], ordnance: false },
  "disruptor-rifle": { name: "Disruptor Rifle", category: "martial", group: "shock", die: "d10", damageType: "electricity", range: 8, traits: ["tech"], ordnance: false },
  "farseeker-missiles": { name: "Farseeker Missiles", category: "martial", group: "projectile", die: "d8", damageType: "piercing", range: 6, traits: ["razing", "tech"], ordnance: false, area: { type: "burst", value: 1 } },
  "hypervelocity-macron-accelerator": { name: "Hypervelocity Macron Accelerator", category: "martial", group: "shock", die: "d10", damageType: "electricity", range: 2, traits: ["concussive", "tech"], ordnance: false, area: { type: "cone" } },
  "polarizing-beam": { name: "Polarizing Beam", category: "martial", group: "shock", die: "d8", damageType: "electricity", range: 2, traits: ["boost-1d8", "tech"], ordnance: true },
  "pulse-beam-cannon": { name: "Pulse Beam Cannon", category: "martial", group: "shock", die: "d8", damageType: "electricity", range: 3, traits: ["nonlethal", "tech"], ordnance: false, area: { type: "line" } },
  "aeon-cannon": { name: "Aeon Cannon", category: "advanced", group: "laser", die: "d6", damageType: "fire", range: 4, traits: ["aeon", "agile", "caster", "tech"], ordnance: false },
  "artillery-cannon": { name: "Artillery Cannon", category: "advanced", group: "laser", die: "d10", damageType: "fire", range: 6, traits: ["critical-flame", "forceful", "razing", "tech"], ordnance: false },
  "gravity-cannon": { name: "Gravity Cannon", category: "advanced", group: "shock", die: "d10", damageType: "bludgeoning", range: 5, traits: ["tech"], ordnance: true, area: { type: "line" } },
  "magnetar-rail": { name: "Magnetar Rail", category: "advanced", group: "projectile", die: "d12", damageType: "piercing", range: 6, traits: ["analog", "automatic"], ordnance: true },
};

// What "Install weapon" puts in an empty gunnery for "Custom": a coilgun to edit.
export const DEFAULT_WEAPON = STARSHIP_WEAPONS.coilgun;

// Client setting: turns off shakes, flashes and the red alert's pulse.
export const SETTING_REDUCE_EFFECTS = "reduceEffects";

// Client setting: plays the sounds of starship actions.
export const SETTING_SOUND_EFFECTS = "soundEffects";

// Client setting: labels each battle station on the map with its type and who helms it.
export const SETTING_STATION_LABELS = "stationLabels";

// Client setting: where this screen's user dragged the sensor panel, per layout
// ({ vertical?: { left, top }, horizontal?: { left, top } }). A missing layout is docked.
export const SETTING_SENSOR_POSITION = "sensorPanelPosition";

// Client setting: where this screen's user dragged the station bar, as { left, bottom } in px.
// Empty ({}) is docked. The bottom edge is kept, so a taller bar grows upward.
export const SETTING_BAR_POSITION = "stationBarPosition";
