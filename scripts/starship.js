/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import { MODULE_ID, STARSHIP_TRAIT, STARSHIP_IMMUNITIES, FLAG_STARSHIP, STARSHIP_ICON, FRAMES, frameStats, DESTROYED_AT, GRADES, GRADE_LEVELS, LEVEL_DCS, SCANNER_RANGE } from "./constants.js";
import { loc } from "./helpers.js";

// The system refuses module actor subtypes (ActorProxyPF2e throws on unknown types), so a starship
// is an npc carrying the starship trait plus this module's flag. Hull Points are the npc's HP and
// Shield Points its temporary HP, which the system's damage application already spends first.

export function isStarship(actor) {
  return actor?.type === "npc" && actor.system.traits.value.includes(STARSHIP_TRAIT)
    && !!actor.getFlag(MODULE_ID, FLAG_STARSHIP);
}

export const starshipData = actor => actor.getFlag(MODULE_ID, FLAG_STARSHIP);

/**
 * Starships neither flank nor are flanked. The system finds flanking from where tokens stand, and
 * starship tokens stand side by side in the sensor dock, which says nothing about their zones: a
 * melee Strike at a starship with an enemy on each side of its token took -2 AC. Off-guard still
 * reaches a starship through conditions and effects (inoperable, Target Lock, a Strike from behind).
 * Set in code after the system's own preparation, so it holds for every actor with the trait,
 * unlinked tokens and the clone the system makes for a roll included, and stores nothing. By the
 * trait alone, not this module's flag: a starship built by hand is one all the same.
 */
export function registerNoFlanking() {
  const proto = CONFIG.PF2E.Actor?.documentClasses?.npc?.prototype;
  // A system build that moved its classes loses this rule, not the whole module.
  if (!proto) return console.warn(`${MODULE_ID} | The system's NPC class was not found: starships can be flanked.`);
  const prepareDerivedData = proto.prepareDerivedData;
  proto.prepareDerivedData = function () {
    prepareDerivedData.call(this);
    if (!this.system.traits.value.includes(STARSHIP_TRAIT)) return;
    const flanking = this.system.attributes.flanking;
    flanking.flankable = false;
    flanking.canFlank = false;
  };
}

/**
 * A player starship at 0 Hull Points is compromised, not dead: further damage spends its Shield Points
 * and raises the value (Tech Core p.173), and only compromised 10 destroys it. The system applies no
 * damage at all to a creature it considers dead, so nothing would reach the module's rules.
 * Not solved by the unconscious condition, which also makes isDead false: a starship can't have it
 * (Tech Core p.172) and it brings its own penalties. Nor by keeping 1 Hull Point: the hit that
 * compromises the starship would no longer reach 0.
 */
export function registerNotDead() {
  const proto = CONFIG.PF2E.Actor?.documentClasses?.npc?.prototype;
  let owner = proto;
  while (owner && !Object.getOwnPropertyDescriptor(owner, "isDead")) owner = Object.getPrototypeOf(owner);
  if (!owner) return console.warn(`${MODULE_ID} | The system's isDead was not found: a compromised starship takes no further damage.`);
  const { get } = Object.getOwnPropertyDescriptor(owner, "isDead");
  Object.defineProperty(proto, "isDead", { configurable: true, get() {
    const ship = this.flags?.[MODULE_ID]?.[FLAG_STARSHIP];
    if (ship?.kind === "player" && (ship.conditions?.compromised ?? 0) < DESTROYED_AT) return false;
    return get.call(this);
  } });
}

/** A battle station's grade is derived from the starship's level alone, never stored. */
export function stationGrade(type, level) {
  const steps = GRADE_LEVELS[type] ?? GRADE_LEVELS.default;
  return GRADES[steps.findLastIndex(l => level >= l)] ?? GRADES[0];
}

/**
 * Sensor range in zones: the stored value plus what a player starship's scanners add. An enemy
 * starship's stat block already prints its full sensor range.
 */
export function sensorRange(actor) {
  const ship = starshipData(actor);
  const base = Number(ship?.sensorRange) || 0;
  if (ship?.kind !== "player" || !ship.stations?.some(s => s.type === "scanners")) return base;
  const grade = stationGrade("scanners", actor.system.details.level.value);
  return base + SCANNER_RANGE[GRADES.indexOf(grade)];
}

/**
 * The Shield Points an enemy's Fortify Shield Points gives back: what its stat block says, when the
 * GM typed it. Tech Core p.207: usually half the maximum, and 5 when that is 10 or lower.
 */
export const fortifyValue = ship => Number.isFinite(ship.fortify) ? ship.fortify
  : !ship.shieldMax ? 0 : ship.shieldMax <= 10 ? 5 : Math.floor(ship.shieldMax / 2);

/** The system's level-based DC, less the level under Proficiency Without Level, as the system does. */
export function levelDC(level) {
  const lv = Math.clamp(Math.trunc(Number(level) || 0), 0, LEVEL_DCS.length - 1);
  return LEVEL_DCS[lv] - (game.pf2e.settings.variants.pwol.enabled ? lv : 0);
}

/**
 * kind "player": `frame` at `level` fills every number not passed. kind "enemy": numbers come from the stat block.
 * living: an enemy that is an organism, not an object, and so has no starship immunities (Tech Core p.208).
 */
export async function createStarship({ name, kind = "enemy", frame = null, level = 1, size = "med",
                                       hp, shieldMax, ac, saves, perception = 0, speed, sensorRange, living = false, folder } = {}) {
  const f = frameStats(frame, level) ?? {};
  hp ??= f.hp; shieldMax ??= f.shieldMax; ac ??= f.ac; saves ??= f.saves;
  speed ??= f.speed; sensorRange ??= FRAMES[frame]?.sensorRange;
  const player = kind === "player";
  return Actor.implementation.create({
    name, type: "npc", folder,
    // Otherwise the system's generic npc silhouette.
    img: STARSHIP_ICON, prototypeToken: { texture: { src: STARSHIP_ICON } },
    system: {
      // The system stamps its schema version only on an actor created without system data. An unstamped
      // one makes it migrate the whole world again on every GM load (sf2e 1.7.2).
      _migration: { version: game.settings.get(game.system.id, "worldSchemaVersion") },
      // The party's own ship on the npc default "opposition" side would count as a threat in the
      // combat tracker's XP; the alliance is what the system reads there.
      details: { level: { value: level }, ...(player ? { alliance: "party" } : {}) },
      // Player frames are Medium and tech (Tech Core "Starship Frames"); enemies follow their stat block.
      traits: { value: player ? [STARSHIP_TRAIT, "tech"] : [STARSHIP_TRAIT], size: { value: player ? "med" : size } },
      attributes: { hp: { value: hp, max: hp, temp: shieldMax }, ac: { value: ac },
        ...(living ? {} : { immunities: STARSHIP_IMMUNITIES.map(type => ({ type })) }) },
      // An npc's initiative is its Perception, which a player frame does not give.
      perception: { mod: perception },
      saves: { fortitude: { value: saves.fortitude }, reflex: { value: saves.reflex }, will: { value: saves.will } },
    },
    // The ability the book prints on such a stat block. Its rule is what an attacker's roll reads, as
    // target:living-starship; a GM can put the same ability on any starship.
    items: living ? [{
      name: loc("Create.LivingAbility"), type: "action",
      system: { actionType: { value: "passive" }, description: { value: `<p>${loc("Create.LivingText")}</p>` },
        rules: [{ key: "RollOption", option: "self:living-starship" }] },
    }] : [],
    flags: {
      // Selected per actor, so every other npc keeps the system's own sheet.
      core: { sheetClass: `${MODULE_ID}.StarshipSheet` },
      [MODULE_ID]: { [FLAG_STARSHIP]: {
        kind, frame: player ? frame : null, shieldMax, speed, sensorRange,
        expansionBays: player ? 4 : 0, bays: [],
        // The two default stations of every player frame; ids never change once given.
        stations: player ? [
          { id: "pilot-1", type: "pilot", upgrades: [], malfunctioning: false },
          { id: "generator-1", type: "generator", upgrades: [], malfunctioning: false },
        ] : [],
        conditions: { compromised: 0, wrecked: 0, offKilter: false, inoperable: false },
      } },
    },
  });
}
