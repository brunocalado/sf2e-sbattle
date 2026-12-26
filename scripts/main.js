/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import { MODULE_ID, TOOLKIT_ID, FRAMES, BATTLE_STATION, SENSOR_DOCK, NPC_SIZE_MOVES, MAX_ZONES, npcModerate, frameStats } from "./constants.js";
import { signed, loc, selectField, switchField, bindSwitches, formValues } from "./helpers.js";
import { isStarship, createStarship, registerNoFlanking, registerNotDead } from "./starship.js";
import { StarshipSheet } from "./starship-sheet.js";
import { shipZone } from "./sensor.js";
import { registerSensorHooks } from "./sensor-panel.js";
import { BattleStationBehavior } from "./battle-station-behavior.js";
import { SensorDockBehavior } from "./sensor-dock-behavior.js";
import { useAsInterior, createDefaultInterior, startBattle, addToBattle } from "./battle-scene.js";
import { openBattleDialog } from "./battle-dialog.js";
import { handleStationAction, registerStationActionHooks } from "./station-actions.js";
import { registerStationBarHooks } from "./station-bar.js";
import { registerDamageHooks } from "./damage.js";
import { registerGunneryHooks } from "./gunnery.js";
import { registerAreaFireHooks } from "./area-fire.js";
import { registerSpectacleHooks } from "./spectacle.js";
import { registerHazardHooks } from "./hazards.js";

// The module that draws the whole-screen effects.
const CANVAS_FX = "canvas-fx";

Hooks.once("init", () => {
  game.modules.get(MODULE_ID).api = { isStarship, createStarship, useAsInterior, createDefaultInterior, startBattle, addToBattle, openBattleDialog,
    // The dock is a drawing beside the deck: a module that measures between tokens leaves these out
    inSensorDock: tokenDoc => shipZone(tokenDoc) !== null };
  foundry.documents.collections.Actors.registerSheet(MODULE_ID, StarshipSheet,
    { types: ["npc"], makeDefault: false, label: "SF2E-SBATTLE.Sheet.Label" });

  CONFIG.RegionBehavior.dataModels[BATTLE_STATION] = BattleStationBehavior;
  // Labels come from TYPES.RegionBehavior.<type> in lang/en.json: core fills them in at i18nInit.
  CONFIG.RegionBehavior.typeIcons[BATTLE_STATION] = "fa-solid fa-chair";
  CONFIG.RegionBehavior.dataModels[SENSOR_DOCK] = SensorDockBehavior;
  CONFIG.RegionBehavior.typeIcons[SENSOR_DOCK] = "fa-solid fa-satellite-dish";

  // Registered on every client, since User#query refuses a name it doesn't know; only the GM's runs.
  CONFIG.queries[`${MODULE_ID}.stationAction`] = handleStationAction;

  // The system describes bypassing but lists it in no trait set, so an attack that has it would
  // lose it on save. Registered, it reaches the damage-taken message as item:trait:bypassing.
  // The module's own key: the system has no PF2E.TraitBypassing string.
  CONFIG.PF2E.npcAttackTraits.bypassing = "SF2E-SBATTLE.Traits.Bypassing";
  CONFIG.PF2E.weaponTraits.bypassing = "SF2E-SBATTLE.Traits.Bypassing";

  registerNoFlanking();
  registerNotDead();
});

/**
 * The manifest requires Canvas FX, but core checks that only when a module is being enabled: a world
 * that already had this one on loads without it, and every call to CanvasFX would throw. Ask the GM,
 * once per load, and reload every client the way core's own reload prompt does.
 */
Hooks.once("ready", async () => {
  if (game.modules.get(CANVAS_FX)?.active || !game.users.activeGM?.isSelf || !game.user.can("SETTINGS_MODIFY")) return;
  if (!game.modules.has(CANVAS_FX)) return ui.notifications.error(loc("Required.Missing"), { permanent: true });
  // Not the toolkit's window: a world that lacks one required module may lack that one too.
  const yes = await foundry.applications.api.DialogV2.confirm({
    window: { title: loc("Required.Title") },
    classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark", "create-starship"],
    content: `<p>${loc("Required.Enable")}</p>`,
    yes: { label: "SF2E-SBATTLE.Required.EnableButton", icon: "", class: "sf-btn is-primary" },
    no: { label: "SF2E-SBATTLE.Dialog.Keep", icon: "", class: "sf-btn" },
  });
  if (!yes) return;
  await game.settings.set("core", "moduleConfiguration", { ...game.settings.get("core", "moduleConfiguration"), [CANVAS_FX]: true });
  game.socket.emit("reload");
  foundry.utils.debouncedReload();
});

/**
 * An NPC starship's stat block from the book's guidelines: a creature of its level (moderate), with
 * Speed and sensors by size. Hull Points plus twice the Shield Points make the creature's HP, and
 * maximum SP is at most a quarter of maximum HP and at least 5 (GM's Arsenal "Shield Points for NPC
 * Starships"): floor(HP / 6) is the most that fits, and a starship too small for 5 has none.
 */
function enemyDefaults(level, size) {
  const m = npcModerate(level);
  const moves = NPC_SIZE_MOVES[size] ?? NPC_SIZE_MOVES.med;
  const sp = Math.floor(m.hp / 6);
  return {
    hp: sp < 5 ? m.hp : m.hp - 2 * sp, shieldMax: sp < 5 ? 0 : sp, ac: m.ac,
    fortitude: m.save, reflex: m.save, will: m.save, perception: m.perception,
    speed: moves.speed, sensorRange: moves.sensors,
  };
}

/** Ask for a new starship's statistics and create it. Player starships take a frame's numbers. */
async function openCreateDialog() {
  const frameOptions = Object.keys(FRAMES)
    .map(k => `<option value="${k}"${k === "explorer" ? " selected" : ""}>${game.i18n.localize(`SF2E-SBATTLE.Frames.${k}`)}</option>`).join("");
  const sizeOptions = Object.keys(NPC_SIZE_MOVES)
    .map(k => `<option value="${k}"${k === "med" ? " selected" : ""}>${game.i18n.localize(CONFIG.PF2E.actorSizes[k])}</option>`).join("");
  const number = (name, label, value, range = "") =>
    `<div class="form-group"><label>${label}</label><input type="number" class="sf-input" name="${name}" value="${value}" step="1"${range}></div>`;
  const zoneRange = ` min="0" max="${MAX_ZONES}"`;
  const t = key => game.i18n.localize(`SF2E-SBATTLE.Create.${key}`);
  const defaultName = foundry.utils.escapeHTML(t("DefaultName"));
  const content = `
    <div class="form-group"><label>${t("Name")}</label><input type="text" class="sf-input" name="name" value="${defaultName}" autofocus></div>
    <div class="form-group"><label>${t("Kind")}</label>
      ${selectField("kind", `<option value="player">${t("PlayerStarship")}</option><option value="enemy">${t("EnemyStarship")}</option>`)}</div>
    <div class="form-group" data-for="player"><label>${t("Frame")}</label>${selectField("frame", frameOptions)}</div>
    ${number("level", t("Level"), 1)}
    <p class="hint sf-hint" data-for="player" data-frame-stats></p>
    <fieldset data-for="enemy" hidden>
      <legend>${t("StatBlock")}</legend>
      <div class="form-group"><label>${t("Size")}</label>${selectField("size", sizeOptions)}</div>
      ${number("hp", t("HullPoints"), "", ' min="1"')}
      ${number("shieldMax", t("ShieldPoints"), "")}
      ${number("ac", t("AC"), "")}
      ${number("fortitude", t("Fortitude"), "")}
      ${number("reflex", t("Reflex"), "")}
      ${number("will", t("Will"), "")}
      ${number("perception", t("Perception"), "")}
      ${number("speed", t("Speed"), "", zoneRange)}
      ${number("sensorRange", t("SensorRange"), "", zoneRange)}
      ${switchField("living", t("Living"), false)}
    </fieldset>`;

  const data = await foundry.applications.api.DialogV2.input({
    window: { title: "SF2E-SBATTLE.Create.Title" },
    // Wide enough that the stat block's labels stay on one line inside the plated panel.
    position: { width: 460 },
    classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark", "create-starship"],
    content,
    ok: { label: "SF2E-SBATTLE.Create.Button", icon: "fa-solid fa-rocket", class: "sf-btn is-primary", callback: (_event, button) => formValues(button.form) },
    // Frame applies to player starships only; an enemy has no frame, so its numbers are asked for.
    render: (_event, dialog) => {
      bindSwitches(dialog.element);
      const form = dialog.element.querySelector("form") ?? dialog.element;
      const kind = form.querySelector("[name=kind]");
      // The window was centred for the form it first showed: re-measure it once the stat block
      // shows or hides, so the taller enemy form is pulled back on screen.
      const sync = () => {
        form.querySelectorAll("[data-for]").forEach(el => el.hidden = el.dataset.for !== kind.value);
        dialog.setPosition();
      };
      kind.addEventListener("change", sync);
      sync();
      // The stat block follows the level and size until the GM types in a field; a typed field is kept.
      const level = form.querySelector("[name=level]");
      const size = form.querySelector("[name=size]");
      const inputs = form.querySelectorAll("fieldset[data-for=enemy] input");
      for (const input of inputs) input.addEventListener("input", () => input.dataset.edited = "true");
      const fill = () => {
        const values = enemyDefaults(Number(level.value) || 1, size.value);
        for (const input of inputs) if (!input.dataset.edited) input.value = values[input.name];
      };
      level.addEventListener("input", fill);
      size.addEventListener("change", fill);
      fill();
      // What the frame gives at this level, before the starship exists.
      const frame = form.querySelector("[name=frame]");
      const preview = form.querySelector("[data-frame-stats]");
      const show = () => {
        // The level createStarship gets, so the numbers match what is created.
        const s = frameStats(frame.value, Math.max(1, Math.trunc(Number(level.value)) || 1));
        preview.textContent = game.i18n.format("SF2E-SBATTLE.Create.FrameStats", {
          hp: s.hp, sp: s.shieldMax, ac: s.ac, speed: s.speed, sensors: FRAMES[frame.value].sensorRange,
          fort: signed(s.saves.fortitude), ref: signed(s.saves.reflex), will: signed(s.saves.will),
        });
        // A preview that wraps to another line changes the dialog's height.
        dialog.setPosition();
      };
      frame.addEventListener("change", show);
      level.addEventListener("input", show);
      show();
    },
  });
  if (!data) return;

  const int = v => Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : undefined;
  const kind = data.kind === "player" ? "player" : "enemy";
  const options = { name: String(data.name ?? "").trim() || t("DefaultName"), kind, level: Math.max(1, int(data.level) ?? 1) };
  if (kind === "player") options.frame = FRAMES[data.frame] ? data.frame : "explorer";
  else {
    const zones = v => Math.clamp(int(v) ?? 0, 0, MAX_ZONES);
    Object.assign(options, {
      size: NPC_SIZE_MOVES[data.size] ? data.size : "med",
      hp: Math.max(1, int(data.hp) ?? 1), shieldMax: Math.max(0, int(data.shieldMax) ?? 0), ac: int(data.ac),
      saves: { fortitude: int(data.fortitude), reflex: int(data.reflex), will: int(data.will) },
      perception: int(data.perception) ?? 0, speed: zones(data.speed), sensorRange: zones(data.sensorRange),
      living: data.living === true,
    });
  }
  const actor = await createStarship(options);
  actor?.sheet.render({ force: true });
}

registerSensorHooks();
registerStationBarHooks();
registerStationActionHooks();
registerDamageHooks();
registerGunneryHooks();
registerAreaFireHooks();
registerSpectacleHooks();
registerHazardHooks();

/** A GM-only button at the end of a sidebar directory's header actions. */
function addDirectoryButton(html, cls, icon, label, onClick) {
  if (!game.user.isGM) return;
  const actions = html.querySelector(".header-actions");
  // The directory re-renders, and may hand back an element that still holds the button.
  if (!actions || actions.querySelector(`.${cls}`)) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = cls;
  button.innerHTML = `<i class="${icon}" inert></i> <span>${foundry.utils.escapeHTML(game.i18n.localize(label))}</span>`;
  button.addEventListener("click", onClick);
  actions.append(button);
}

// Registered at load, not in ready: the directories first render before ready fires.
Hooks.on("renderActorDirectory", (app, html) =>
  addDirectoryButton(html, `${MODULE_ID}-create`, "fa-solid fa-rocket", "SF2E-SBATTLE.Create.Title", openCreateDialog));
Hooks.on("renderSceneDirectory", (app, html) =>
  addDirectoryButton(html, `${MODULE_ID}-battle`, "fa-solid fa-satellite-dish", "SF2E-SBATTLE.Directory.StarshipBattle", () => openBattleDialog()));
