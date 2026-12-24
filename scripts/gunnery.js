/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import { MODULE_ID, TOOLKIT_ID, BATTLE_STATION, OFF_GUARD } from "./constants.js";
import { isStarship, starshipData, stationGrade } from "./starship.js";
import { shipZone, shipHeading, zoneDistance, zoneDirection, fromBehind } from "./sensor.js";
import { helmedStations } from "./helming.js";
import { isStarshipHazard } from "./battle-scene.js";
import { starshipToken, openingCombat, sceneCombat, turnOf, incapacitated, TARGET_LOCK_SLUG, block, splitBlocks, reasonsText } from "./station-actions.js";
import { applyDamageTo, loc, zones } from "./helpers.js";

// Starship weapons are not items in the system, and Tech Core fires them "using that crew member's
// modifiers and proficiencies". A Strike rule element on an effect on the gunner makes the system
// build a real Strike from the character's own statistics: proficiency in the weapon's category,
// attribute, MAP variants, the attack card and its damage buttons, Hero Point rerolls. The effect
// must stay while the gunner helms: once it is deleted, the old attack cards no longer resolve
// their item. A weapon item copied onto the character, or kept there, would show in their
// inventory and change hands by hand; the system's Strike builder for another actor's item is private.
// The effect exists only while a combat is on the scene: after the battle the character's sheet
// would otherwise list the starship's weapon among their own Strikes. An attack card from the ended
// battle then can no longer roll its damage; damage is applied before a battle ends.

const FLAG = "gunnery";             // effect.flags[MODULE_ID].gunnery = { starship, stationId, hash }
const REAR = "sbattle:target-off-guard";
// The system's own switch for its range penalty. A ship's range is its zones, checked before the
// roll; token distance in the sensor dock, or from a console to the dock, means nothing.
const NO_RANGE_PENALTY = "ignore-range-penalty";

export const strikeSlug = station => `sbattle-${station.id}`;

/** The gunner's Strike, or Area Fire, for a gunnery, once the active GM has given them its effect. */
export const gunneryStrike = (actor, station) =>
  actor?.system.actions?.find(a => a.slug === strikeSlug(station)) ?? null;

/** Dice and tracking come from the gunnery's grade, which the system's weapon improvement table matches. */
export function weaponStats(starship, station) {
  const grade = stationGrade("gunnery", starship.system.details.level.value);
  const { dice, tracking } = CONFIG.PF2E.weaponImprovements[grade];
  return { grade, dice, tracking };
}

function gunneryEffect(starship, station) {
  const weapon = station.weapon;
  const { grade, dice, tracking } = weaponStats(starship, station);
  const slug = strikeSlug(station);
  const traits = weapon.traits.filter(t => !t.startsWith("tracking-"));
  if (tracking) traits.push(`tracking-${tracking}`);
  // The trait is what makes the system prepare an Area Fire instead of a Strike. Its burst sizes are
  // in feet: ten to a zone.
  if (weapon.area) traits.push(weapon.area.type === "burst" ? `area-burst-${weapon.area.value * 10}` : `area-${weapon.area.type}`);
  return {
    name: loc("Gunnery.EffectName", { weapon: weapon.name }),
    type: "effect",
    img: "icons/weapons/artillery/cannon-energy-plasma.webp",
    system: {
      slug,
      description: { value: loc("Gunnery.EffectDescription", { starship: foundry.utils.escapeHTML(starship.name) }) },
      duration: { unit: "unlimited", value: -1, expiry: null, sustained: false },
      tokenIcon: { show: false },
      rules: [
        // The range is the module's hard limit in zones, checked before the roll: an increment no
        // token distance on the interior map reaches keeps the system from adding a range penalty.
        // renderRangeTag finds the card's tag by this number.
        { key: "Strike", slug, label: weapon.name, category: weapon.category, group: weapon.group, traits,
          range: { increment: 1000 }, damage: { base: { damageType: weapon.damageType, dice, die: weapon.die } } },
        // The system leaves razing to the player. It counts against objects, structures and vehicles
        // (Player Core p.258): a built starship is an object and a living one is not. Hazards carry the
        // starship trait too, and the book doesn't say which of them are objects: the GM adds it there.
        // Doubled on a critical, as anything not gained from the critical itself (Player Core p.399).
        ...(weapon.traits.includes("razing") ? [{
          key: "FlatModifier", selector: `${slug}-damage`, slug: "razing", label: loc("Gunnery.Razing"), value: 2 * dice,
          // An Area Fire rolls its damage once, before anyone is a target.
          ...(weapon.area ? {} : { predicate: ["target:trait:starship", { not: "target:type:hazard" }, { not: "target:living-starship" }] }),
        }] : []),
        // Off-guard to this Strike alone when it comes from behind the target; the station bar passes the option.
        { key: "EphemeralEffect", affects: "target", selectors: [`${slug}-attack`], predicate: [REAR], uuid: OFF_GUARD },
      ],
    },
    flags: { [MODULE_ID]: { [FLAG]: {
      // rules: raise the number when the rules built here change, or a running battle keeps the old ones.
      starship: starship.uuid, stationId: station.id, hash: JSON.stringify({ weapon, grade, rules: 2 }),
    } } },
  };
}

/* -------------------------------------------- */
/*  Keeping the effects equal to who helms      */
/* -------------------------------------------- */

const effectKey = f => `${f.starship}|${f.stationId}`;
const gunneryEffects = actor => actor?.itemTypes?.effect.filter(e => e.getFlag(MODULE_ID, FLAG)) ?? [];

/** Whether a combat, created or begun, is on the scene: Start battle creates the battle's. */
export const inBattle = scene => !!scene && game.combats.some(c => c.scene?.id === scene.id);

/**
 * Give every crew member on the active scene exactly the gunnery effects of the gunneries they helm
 * while a combat is on it, and take them from everyone else. Nothing else on a character is touched.
 */
async function reconcileGunnery() {
  const scene = game.scenes.active;
  const wanted = new Map();   // actor → Map<key, effect data>
  for (const token of inBattle(scene) ? scene.tokens : []) {
    const actor = token.actor;
    if (!actor || isStarship(actor)) continue;
    for (const { starship, station } of helmedStations(token)) {
      if (station.type !== "gunnery" || !station.weapon) continue;
      if (!wanted.has(actor)) wanted.set(actor, new Map());
      const data = gunneryEffect(starship, station);
      wanted.get(actor).set(effectKey(data.flags[MODULE_ID][FLAG]), data);
    }
  }
  const unlinked = scene?.tokens.filter(t => !t.actorLink).map(t => t.actor) ?? [];
  const actors = new Set([...wanted.keys(), ...[...game.actors, ...unlinked].filter(a => gunneryEffects(a).length)]);
  for (const actor of actors) {
    const want = wanted.get(actor) ?? new Map();
    const remove = [];
    const have = new Set();
    for (const effect of gunneryEffects(actor)) {
      const flag = effect.getFlag(MODULE_ID, FLAG);
      const key = effectKey(flag);
      if (want.get(key)?.flags[MODULE_ID][FLAG].hash === flag.hash && !have.has(key)) have.add(key);
      else remove.push(effect.id);
    }
    const create = [...want].filter(([key]) => !have.has(key)).map(([, data]) => data);
    if (remove.length) await actor.deleteEmbeddedDocuments("Item", remove);
    if (create.length) await actor.createEmbeddedDocuments("Item", create);
  }
}

// One pass at a time on the active GM: two quick moves must not both see an effect missing.
let queue = Promise.resolve();
const scheduleReconcile = foundry.utils.debounce(() => {
  if (!game.users.activeGM?.isSelf) return;
  queue = queue.then(reconcileGunnery).catch(err => console.error(`${MODULE_ID} | gunnery`, err));
}, 100);

/* -------------------------------------------- */
/*  Firing                                      */
/* -------------------------------------------- */

// The key of fireBlocks' not-ready reason: the station bar tells it apart to show it on its own line.
export const NOT_READY = "Reasons.NotReady";

/**
 * Why this gunnery cannot fire at the user's target, as blocks (station-actions.js `block`), empty
 * when it can. Runs on the gunner's own client before the roll: firing changes no document the
 * player does not own, so no GM checks it. Range and heading are guards: long shots at a penalty,
 * turrets and homebrew arcs are common rulings, so a GM fires past them; any penalty is theirs.
 */
export function fireBlocks({ token, starship, station }) {
  const blocks = [];
  if (incapacitated(token.actor)) blocks.push(block(loc("Reasons.Incapacitated", { who: token.name }), "advisory"));
  if (station.malfunctioning) blocks.push(block(loc("Reasons.Malfunctioning"), "guard", true));
  const scene = token.parent;
  // A Strike is no exploration activity's free action: it waits for the combat to begin.
  if (openingCombat(scene)) blocks.push(block(loc("Reasons.OnceCombatBegins"), "guard"));
  // Three actions on the crew member's own turn, as a station action: a GM grants a reaction.
  const combat = sceneCombat(scene);
  if (combat && !turnOf(combat, token)) blocks.push(block(loc("Reasons.NotYourTurn"), "guard"));
  const ship = starshipToken(scene, starship);
  if (!ship) return [...blocks, block(loc("Reasons.NotOnSensorMap"), "strict")];
  const targets = [...game.user.targets];
  if (targets.length !== 1) return [...blocks, block(loc("Reasons.TargetOne"), "strict", true)];
  const target = targets[0].document;
  if (target.parent !== scene || shipZone(target) === null) return [...blocks, block(loc("Reasons.TargetOffMap"), "strict", true)];
  if (target === ship) blocks.push(block(loc("Reasons.TargetOther"), "guard", true));
  const distance = zoneDistance(shipZone(ship), shipZone(target));
  const range = Number(station.weapon?.range) || 0;
  if (distance > range) blocks.push(block(loc("Reasons.OutOfRange", { distance: zones(distance), range }), "guard", true));
  // Ships in the same zone are always in the direction of each other's heading.
  if (station.weapon?.ordnance && distance > 0 && zoneDirection(shipZone(ship), shipZone(target)) !== shipHeading(ship)) {
    blocks.push(block(loc("Reasons.OrdnanceHeading"), "guard"));
  }
  // Without a combat the gunner has no Strike to fire, so this comes before blaming a missing GM.
  if (!inBattle(scene)) blocks.push(block(loc("Reasons.NoBattle"), "strict"));
  else if (!gunneryStrike(token.actor, station)) blocks.push(block(loc(NOT_READY), "strict"));
  return blocks;
}

/**
 * Strike with the gunnery's weapon at the user's target, MAP variant `variant`. With `override`, a
 * GM fires past the guards; anyone fires past a warning. The attack card, which is the system's own,
 * records what was set aside.
 */
export async function fireWeapon({ token, starship, station, variant, event, override = false }) {
  const blocks = fireBlocks({ token, starship, station });
  const { strict, guard } = splitBlocks(blocks);
  if (strict.length) return ui.notifications.warn(strict[0].reason);
  if (guard.length && !(override && game.user.isGM)) return ui.notifications.warn(guard[0].reason);
  const ship = starshipToken(token.parent, starship);
  const target = game.user.targets.first().document;
  const options = fromBehind(shipZone(ship), target) ? [REAR] : [];
  return rollStrike(gunneryStrike(token.actor, station).variants[variant],
    { token, event, options, reasons: blocks.length ? reasonsText(blocks) : "", taken: !guard.length });
}

/**
 * Roll a Strike variant of `token`'s actor, free of the system's range penalty; with `reasons`, the
 * attack card it creates records the GM's override, or, with `taken`, the warning that was set aside.
 * On the card itself rather than a line before it: a roll dialog closed without rolling creates no
 * card. The card is marked while this client creates it, because the system's npc Strikes take no
 * `callback` to hand the created message over (sf2e 1.7.2).
 */
export async function rollStrike(variant, { token, event, options = [], reasons = "", taken = false }) {
  if (!variant) return null;
  options = [...options, NO_RANGE_PENALTY];
  if (!reasons) return variant.roll({ event, options });
  const hook = Hooks.on("preCreateChatMessage", message => {
    if (message.flags?.[game.system.id]?.context?.type === "attack-roll" && message.speaker?.token === token.id) {
      message.updateSource({ [`flags.${MODULE_ID}.override`]: reasons, ...(taken ? { [`flags.${MODULE_ID}.overrideTaken`]: true } : {}) });
    }
  });
  try {
    return await variant.roll({ event, options });
  } finally {
    Hooks.off("preCreateChatMessage", hook);
  }
}

/** The guards a GM fired past, or the warning anyone did, at the top of the system's attack card, on every client. */
function renderOverride(message, html) {
  const reasons = message.getFlag(MODULE_ID, "override");
  const content = reasons && html.querySelector(".message-content");
  if (!content) return;
  const p = document.createElement("p");
  p.className = "sbattle-override";
  const em = document.createElement("em");
  // textContent: the reasons hold token names.
  em.textContent = loc(message.getFlag(MODULE_ID, "overrideTaken") ? "Chat.TakenAnyway" : "Chat.GMOverride", { reasons });
  p.append(em);
  content.prepend(p);
}

/* -------------------------------------------- */
/*  Applying a Strike's damage to its target    */
/* -------------------------------------------- */

// On a damage message: its damage was applied with the button below.
const APPLIED = "appliedToTarget";

/**
 * The GM's button on the damage of a Strike at a starship. The system's own act on the selected
 * tokens, and a starship's token is off in the sensor dock: the damage went to whatever was selected.
 * It is a button because the GM may halve the damage or wait for a reaction first, and it leaves the
 * selection alone, which is the GM's. The system's buttons stay for half, double and healing. An Area
 * Fire's damage names no target, so its own card applies it (area-fire.js).
 */
function renderApplyToTarget(message, html) {
  const context = message.flags?.[game.system.id]?.context;
  if (!game.user.isGM || context?.type !== "damage-roll") return;
  const token = message.target?.token;
  if (!token || shipZone(token) === null || !(isStarship(token.actor) || isStarshipHazard(token.actor))) return;
  const content = html.querySelector(".message-content");
  if (!content) return;
  const applied = !!message.getFlag(MODULE_ID, APPLIED);
  const button = document.createElement("button");
  button.type = "button";
  // Not disabled once applied: a disabled button gets no click, and the GM may have undone the hit.
  button.className = `sf-btn is-small${applied ? " overridable" : ""}`;
  button.dataset.action = "applyToTarget";
  button.textContent = loc(applied ? "Chat.AppliedTo" : "Chat.ApplyTo", { name: token.name });
  if (applied) button.dataset.tooltipText = loc("Chat.AppliedToHint");
  button.addEventListener("click", async event => {
    // Read now: the copy of the card in the chat notifications may have been drawn before the first click.
    if (message.getFlag(MODULE_ID, APPLIED) && !event.shiftKey) return ui.notifications.info(loc("Chat.AppliedToHint"));
    button.disabled = true;
    try {
      await message.setFlag(MODULE_ID, APPLIED, true);
      await applyDamageTo(token, message, { outcome: context.outcome ?? null, secret: token.hidden });
    } finally {
      button.disabled = false;
    }
  });
  const box = document.createElement("div");
  // The card is the system's, so the button brings the scope its look needs.
  box.className = `${MODULE_ID} ${TOOLKIT_ID} sbattle-apply`;
  box.append(button);
  content.append(box);
}

/* -------------------------------------------- */
/*  Target Lock ends on the next Strike         */
/* -------------------------------------------- */

/**
 * A Target Lock success leaves the target off-guard to the next Strike from the starship only. The
 * attack card is created after its DC was read, so deleting the effect then is in time. Active GM only.
 */
function onCreateChatMessage(message) {
  if (!game.users.activeGM?.isSelf) return;
  const context = message.flags?.[game.system.id]?.context;
  if (context?.type !== "attack-roll" || !context.options?.some(o => o.startsWith("item:slug:sbattle-"))) return;
  const target = context.target?.token ? fromUuidSync(context.target.token) : null;
  const ids = target?.actor?.itemTypes.effect
    .filter(e => e.slug === TARGET_LOCK_SLUG && e.getFlag(MODULE_ID, "targetLock")?.untilStrike).map(e => e.id);
  if (ids?.length) target.actor.deleteEmbeddedDocuments("Item", ids);
}

/* -------------------------------------------- */

const onActiveScene = doc => doc.parent?.id === game.scenes.active?.id;

export function registerGunneryHooks() {
  Hooks.once("ready", scheduleReconcile);
  Hooks.on("canvasReady", scheduleReconcile);
  Hooks.on("updateScene", (scene, changes) => { if ("active" in changes) scheduleReconcile(); });
  // The weapon Strikes come with a combat on the scene and go with it.
  for (const hook of ["createCombat", "deleteCombat"]) Hooks.on(hook, scheduleReconcile);
  Hooks.on("createToken", doc => { if (onActiveScene(doc)) scheduleReconcile(); });
  Hooks.on("deleteToken", doc => { if (onActiveScene(doc)) scheduleReconcile(); });
  Hooks.on("updateToken", (doc, changes) => {
    if (onActiveScene(doc) && ["x", "y", "elevation", "width", "height", "level", "actorId", "actorLink"].some(k => k in changes)) {
      scheduleReconcile();
    }
  });
  // A starship's stations, weapons or level.
  Hooks.on("updateActor", (actor, changes) => {
    if (isStarship(actor) && (changes.flags?.[MODULE_ID] !== undefined || changes.system?.details?.level !== undefined)) {
      scheduleReconcile();
    }
  });
  for (const hook of ["createRegion", "updateRegion", "deleteRegion"]) {
    Hooks.on(hook, doc => { if (onActiveScene(doc)) scheduleReconcile(); });
  }
  for (const hook of ["createRegionBehavior", "updateRegionBehavior", "deleteRegionBehavior"]) {
    Hooks.on(hook, doc => { if (doc.type === BATTLE_STATION && onActiveScene(doc.parent)) scheduleReconcile(); });
  }
  Hooks.on("createChatMessage", onCreateChatMessage);
  Hooks.on("renderChatMessageHTML", renderRangeTag);
  Hooks.on("renderChatMessageHTML", renderOverride);
  Hooks.on("renderChatMessageHTML", renderApplyToTarget);
}

/**
 * The Strike rule element gets a 1000 ft. range increment so the system adds no range penalty on
 * the interior map, and the system's attack card then reads "Range increment 1000 ft.". Every
 * client rewrites that tag to the weapon's range in zones. A card older than the gunner's stay at
 * the station has no effect left to read: the tag still loses its false 1000 ft., without a number.
 */
function renderRangeTag(message, html) {
  const slug = message.flags?.[game.system.id]?.context?.options?.find(o => o.startsWith("item:slug:sbattle-"));
  const tag = slug && html.querySelector('[data-slug="range-increment-1000"]');
  if (!tag) return;
  const { scene, token, actor: actorId } = message.speaker ?? {};
  const actor = token ? game.scenes.get(scene)?.tokens.get(token)?.actor : game.actors.get(actorId);
  const flag = actor?.itemTypes.effect.map(e => e.getFlag(MODULE_ID, "gunnery"))
    .find(f => f && slug === `item:slug:${strikeSlug({ id: f.stationId })}`);
  const starship = flag ? fromUuidSync(flag.starship) : null;
  const weapon = isStarship(starship) ? starshipData(starship).stations?.find(s => s.id === flag.stationId)?.weapon : null;
  tag.textContent = weapon
    ? loc("Gunnery.RangeTag", { range: zones(weapon.range) }) + (weapon.ordnance ? ` · ${loc("Bar.Ordnance")}` : "")
    : loc("Gunnery.RangeInZones");
  // The system's hint explains range increments in feet.
  tag.removeAttribute("data-tooltip");
}
