/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import {
  MODULE_ID, TOOLKIT_ID, FLAG_STARSHIP, STARSHIP_TRAIT, FRAMES, STATION_TYPES, STATION_LABELS,
  MAX_PLAYER_STATIONS, FIXED_STATIONS, DESTROYED_AT, DEFAULT_WEAPON, STARSHIP_WEAPONS, MAX_ZONES, STRIKE_RANGE, frameStats,
} from "./constants.js";
import { starshipData, stationGrade, sensorRange, fortifyValue } from "./starship.js";
import { homeScene, useAsInterior, createDefaultInterior } from "./battle-scene.js";
import { openBattleDialog } from "./battle-dialog.js";
import { bypassDamage } from "./damage.js";
import { rollStrike } from "./gunnery.js";
import { percent, stationLabel, loc, signed, clearStaleTooltip } from "./helpers.js";
import { gradeLabel, recentJumpStart } from "./station-actions.js";
import { sensorTokens } from "./sensor.js";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const FLAG_PATH = `flags.${MODULE_ID}.${FLAG_STARSHIP}`;
// The save tiles' short labels, as keys under SF2E-SBATTLE.Sheet.
const SAVES = { fortitude: "Fort", reflex: "Ref", will: "Will" };
const capitalize = s => s.charAt(0).toUpperCase() + s.slice(1);
const WEAPON_CATEGORIES = ["simple", "martial", "advanced"];
// A burst is 1 to 3 zones; a cone or a line takes its length from the weapon's range.
const weaponAreaOf = (type, value) => type === "burst" ? { type, value: Math.clamp(Math.round(value) || 1, 1, 3) } : { type };
const localized = (config, keys = Object.keys(config)) =>
  Object.fromEntries(keys.map(k => [k, game.i18n.localize(config[k])]));

export class StarshipSheet extends HandlebarsApplicationMixin(foundry.applications.sheets.ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark", "starship-sheet"],
    position: { width: 720, height: 760 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      addStation: StarshipSheet.#onAddStation,
      removeStation: StarshipSheet.#onRemoveStation,
      rollSave: StarshipSheet.#onRollSave,
      rollStrike: StarshipSheet.#onRollStrike,
      openSystemSheet: StarshipSheet.#onOpenSystemSheet,
      useViewedScene: StarshipSheet.#onUseViewedScene,
      openInterior: StarshipSheet.#onOpenInterior,
      defaultInterior: StarshipSheet.#onDefaultInterior,
      newBattle: StarshipSheet.#onNewBattle,
      openLiveSheet: StarshipSheet.#onOpenLiveSheet,
      bypassDamage: StarshipSheet.#onBypassDamage,
      stepCondition: StarshipSheet.#onStepCondition,
      toggleMalfunction: StarshipSheet.#onToggleMalfunction,
      toggleOrdnance: StarshipSheet.#onToggleOrdnance,
      clearJumpStart: StarshipSheet.#onClearJumpStart,
      installWeapon: StarshipSheet.#onInstallWeapon,
      removeWeapon: StarshipSheet.#onRemoveWeapon,
    },
  };

  static PARTS = {
    header:   { template: `modules/${MODULE_ID}/templates/sheet/header.hbs` },
    defense:  { template: `modules/${MODULE_ID}/templates/sheet/defense.hbs` },
    stations: { template: `modules/${MODULE_ID}/templates/sheet/stations.hbs` },
    bays:     { template: `modules/${MODULE_ID}/templates/sheet/bays.hbs` },
    status:   { template: `modules/${MODULE_ID}/templates/sheet/status.hbs` },
  };

  /** "Starship: …" instead of the npc type label core prefixes. @override */
  get title() {
    return loc("Sheet.Title", { name: this.document.name });
  }

  // The station type last added, so the select keeps it across the re-render the update causes.
  #addType = STATION_TYPES[0];

  // Whether each part's folded Configuration is open, kept across the re-renders every edit causes.
  #configOpen = { header: false, stations: false };

  // A battle starting or ending folds or unfolds the setup controls.
  #combatHooks = [];

  get ship() {
    return starshipData(this.document);
  }

  get isPlayerShip() {
    return this.ship?.kind === "player";
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.document;
    const ship = this.ship;
    const player = this.isPlayerShip;
    const level = actor.system.details.level.value;
    const hp = actor.system.attributes.hp;
    const stations = ship.stations ?? [];
    // An enemy's battle token is unlinked: the battle changes the token's own copy, and this
    // directory sheet is only its template. The viewed and the active battle scene are searched.
    const liveToken = !actor.isToken && !player
      ? [canvas?.scene, game.scenes.active].filter(s => s?.getFlag(MODULE_ID, "sensor"))
        .flatMap(s => s.tokens.filter(t => t.actorId === actor.id && !t.actorLink))[0] ?? null
      : null;
    // What changes a statistic now, by name: everything on it but the stat block's own number.
    const reasons = statistic => (statistic?.modifiers ?? [])
      .filter(m => m.enabled && !m.ignored && m.slug !== "base").map(m => m.label).join(", ");
    return Object.assign(context, {
      ship, player, level,
      liveToken: liveToken?.uuid ?? null,
      // While a combat runs on a scene holding this ship's sensor token, setup is folded away.
      inBattle: game.combats.some(c => c.scene && sensorTokens(c.scene).some(t => t.actorId === actor.id)),
      configOpen: this.#configOpen,
      isGM: game.user.isGM,
      hasHomeScene: player && !!homeScene(actor),
      hasViewedScene: !!canvas?.scene,
      flagPath: FLAG_PATH,
      traitsText: actor.system.traits.value.join(", "),
      sizes: CONFIG.PF2E.actorSizes,
      frames: Object.fromEntries(Object.keys(FRAMES).map(k => [k, loc(`Frames.${k}`)])),
      hull: { value: hp.value, max: hp.max, percent: percent(hp.value, hp.max) },
      shield: { value: hp.temp, max: ship.shieldMax, percent: percent(hp.temp, ship.shieldMax), fortify: fortifyValue(ship) },
      // Inputs hold the stored values: the form submits every field, so showing a value an effect
      // changed (Evade, Inoperable) would write it back as the base. The current one is shown apart.
      ac: { value: context.source.system.attributes.ac.value, now: actor.system.attributes.ac.value, why: reasons(actor.armorClass) },
      saves: Object.entries(SAVES).map(([key, label]) => ({
        key, label: loc(`Sheet.${label}`), value: context.source.system.saves[key].value, now: actor.system.saves[key].value,
        // Saves are modifiers, read as "+8": a text field, since a number field cannot show the sign.
        signed: signed(Number(context.source.system.saves[key].value)), nowSigned: signed(Number(actor.system.saves[key].value)),
        why: reasons(actor.saves[key]),
      })),
      sensorNow: sensorRange(actor),
      stations: stations.map(s => ({
        ...s,
        label: stationLabel(s.type),
        grade: capitalize(gradeLabel(stationGrade(s.type, level))),
        upgradesText: (s.upgrades ?? []).join(", "),
        fixed: player && FIXED_STATIONS.includes(s.id),
        // Crew fire a player starship's gunneries; enemy starships Strike with their own attacks.
        weaponRow: player && s.type === "gunnery",
        weapon: s.weapon ? this.#weaponView(s.weapon, level) : null,
      })),
      weaponOptions: {
        categories: localized(CONFIG.PF2E.weaponCategories, WEAPON_CATEGORIES),
        groups: localized(CONFIG.PF2E.weaponGroups),
        damageTypes: localized(CONFIG.PF2E.damageTypes),
        dice: Object.fromEntries(Object.keys(CONFIG.PF2E.damageDie).map(d => [d, d])),
        areas: { "": loc("Sheet.AreaNone"), cone: loc("Sheet.AreaCone"), line: loc("Sheet.AreaLine"), burst: loc("Sheet.AreaBurst") },
        presets: {
          ...Object.fromEntries(Object.entries(STARSHIP_WEAPONS).map(([k, w]) => [k, `${w.name} (${game.i18n.localize(CONFIG.PF2E.weaponCategories[w.category])})`])),
          custom: loc("Sheet.Custom"),
        },
      },
      stationTypes: STATION_LABELS,
      addType: this.#addType,
      canAddStation: !player || stations.length < MAX_PLAYER_STATIONS,
      maxStations: MAX_PLAYER_STATIONS,
      bays: Array.from({ length: Math.max(0, ship.expansionBays ?? 0) }, (_, i) => ship.bays?.[i] ?? ""),
      conditions: ship.conditions ?? {},
      destroyed: (ship.conditions?.compromised ?? 0) >= DESTROYED_AT,
      jumpStart: recentJumpStart(actor),
      // An enemy Strike's range in zones lives on its item: the system's range is in feet, which
      // means nothing on the sensor map.
      strikes: player ? [] : actor.system.actions.map((a, index) => ({
        index, label: a.label, modifier: a.totalModifier, dc: a.type === "area-fire" ? a.statistic.dc.value : null,
        itemId: a.item?.id ?? null, range: a.item?.getFlag(MODULE_ID, STRIKE_RANGE) ?? "",
        // "2d6 fire + 1d4 persistent bleed", as the NPC sheet stores it.
        damage: Object.values(a.item?.system.damageRolls ?? {}).map(({ damage, damageType, category }) => {
          const type = CONFIG.PF2E.damageTypes[damageType];
          return [damage, category, type ? game.i18n.localize(type).toLowerCase() : damageType].filter(Boolean).join(" ");
        }).join(" + "),
      })),
      abilities: player ? [] : actor.itemTypes.action.map(i => i.name),
    });
  }

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    const rerender = () => this.render();
    this.#combatHooks = ["createCombat", "deleteCombat"].map(hook => [hook, Hooks.on(hook, rerender)]);
  }

  /** @override */
  _onClose(options) {
    super._onClose(options);
    for (const [hook, id] of this.#combatHooks) Hooks.off(hook, id);
    this.#combatHooks = [];
    clearStaleTooltip(this.element);
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    for (const details of this.element.querySelectorAll("details.configuration")) {
      details.addEventListener("toggle", () => { this.#configOpen[details.dataset.part] = details.open; });
    }
    // Station rows and bay names live in arrays inside the flag. A form submit cannot write an
    // array entry, so these inputs carry no name and write the whole array themselves; the
    // event stops here so the form does not submit for them as well.
    // A Strike's range is a flag on its own item, not a field of this actor's form.
    for (const input of this.element.querySelectorAll("input[data-strike-range]")) {
      input.addEventListener("change", event => {
        event.stopPropagation();
        const item = this.document.items.get(input.dataset.strikeRange);
        const range = Math.min(Math.trunc(Number(input.value)) || 0, MAX_ZONES);
        if (!item) return;
        if (range >= 1) item.setFlag(MODULE_ID, STRIKE_RANGE, range);
        else item.unsetFlag(MODULE_ID, STRIKE_RANGE);
      });
    }
    for (const input of this.element.querySelectorAll("[data-station-field], [data-weapon-field], [data-bay-index]")) {
      input.addEventListener("change", event => {
        event.stopPropagation();
        if (input.dataset.stationField) this.#updateStation(input);
        else if (input.dataset.weaponField) this.#updateWeapon(input);
        else this.#updateBay(input);
      });
    }
    clearStaleTooltip();
  }

  /** The weapon as the gunnery's grade fires it: dice and tracking come from the grade. */
  #weaponView(weapon, level) {
    const { dice, tracking } = CONFIG.PF2E.weaponImprovements[stationGrade("gunnery", level)];
    return { ...weapon, traitsText: weapon.traits.join(", "), burst: weapon.area?.type === "burst", damage: `${dice}${weapon.die}`, tracking,
      // Ordnance is the slow, heavy kind; agile would lower its multiple attack penalty. Said, not
      // stripped: a custom weapon may be meant that way.
      warning: weapon.ordnance && weapon.traits.includes("agile") ? loc("Sheet.OrdnanceAgile") : "" };
  }

  /**
   * Traits arrive as comma-separated text and must stay an array that always holds the starship
   * trait; Shield Points never exceed the maximum. Done before validation, which the default
   * _prepareSubmitData runs on what this returns.
   * @override
   */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    if (this.isPlayerShip) this.#advanceFrame(data);
    const traits = data.system?.traits;
    if (traits && typeof traits.value === "string") {
      const list = traits.value.split(",").map(t => t.trim().toLowerCase()).filter(Boolean);
      traits.value = Array.from(new Set([STARSHIP_TRAIT, ...list]));
    }
    // Zones beyond the largest sensor map mean nothing; points and AC are whole numbers, never negative.
    const ship = data.flags?.[MODULE_ID]?.[FLAG_STARSHIP];
    const whole = v => Math.max(0, Math.trunc(Number(v)) || 0);
    for (const key of ["speed", "sensorRange"]) if (ship?.[key] !== undefined) ship[key] = Math.min(whole(ship[key]), MAX_ZONES);
    if (ship?.shieldMax !== undefined) ship.shieldMax = whole(ship.shieldMax);
    // Left empty, it is worked out from the maximum: a stored 0 would mean a ship that regains nothing.
    if (ship?.fortify !== undefined) ship.fortify = Number.isFinite(ship.fortify) ? whole(ship.fortify) : null;
    // The save fields hold signed text ("+8", "−3"): a whole number is stored, anything else is left out.
    for (const save of Object.values(data.system?.saves ?? {})) {
      if (typeof save?.value !== "string") continue;
      const n = Number(save.value.replace("\u2212", "-").trim());
      if (Number.isFinite(n) && save.value.trim() !== "") save.value = Math.trunc(n);
      else delete save.value;
    }
    const attributes = data.system?.attributes;
    if (attributes?.ac?.value !== undefined) attributes.ac.value = whole(attributes.ac.value);
    // A starship with no Hull Points to lose would be destroyed by any damage, or by none at all.
    if (attributes?.hp?.max !== undefined) attributes.hp.max = Math.max(1, whole(attributes.hp.max));
    const hp = data.system?.attributes?.hp;
    if (hp && hp.temp !== undefined) {
      const submitted = Number(data.flags?.[MODULE_ID]?.[FLAG_STARSHIP]?.shieldMax);
      const max = Number.isFinite(submitted) ? submitted : this.ship.shieldMax;
      hp.temp = Math.clamp(Number(hp.temp) || 0, 0, Math.max(0, max));
    }
    return data;
  }

  /**
   * A player starship whose level or frame changes takes that frame's row for the level, as
   * "Advancing Starships" has the crew record it. Hull Points keep their damage: the value moves by
   * the change of maximum. Hand edits at the same level and frame are left as typed.
   */
  #advanceFrame(data) {
    const { getProperty, setProperty } = foundry.utils;
    const levelPath = "system.details.level.value";
    const framePath = `${FLAG_PATH}.frame`;
    const source = this.document.toObject();
    const oldLevel = source.system.details.level.value;
    const level = Number(getProperty(data, levelPath) ?? oldLevel);
    const frame = getProperty(data, framePath) ?? this.ship.frame;
    const frameChanged = frame !== this.ship.frame;
    if (level === oldLevel && !frameChanged) return;
    const row = frameStats(frame, level);
    if (!row) return;
    const oldMax = source.system.attributes.hp.max;
    const value = Number(getProperty(data, "system.attributes.hp.value") ?? source.system.attributes.hp.value);
    setProperty(data, "system.attributes.hp.max", row.hp);
    setProperty(data, "system.attributes.hp.value", Math.clamp(value + row.hp - oldMax, 0, row.hp));
    setProperty(data, "system.attributes.ac.value", row.ac);
    for (const [save, bonus] of Object.entries(row.saves)) setProperty(data, `system.saves.${save}.value`, bonus);
    // The Shield Points are clamped to this new maximum below.
    setProperty(data, `${FLAG_PATH}.shieldMax`, row.shieldMax);
    setProperty(data, `${FLAG_PATH}.speed`, row.speed);
    if (frameChanged) setProperty(data, `${FLAG_PATH}.sensorRange`, FRAMES[frame].sensorRange);
  }

  #updateStation(input) {
    const id = input.closest("[data-station-id]").dataset.stationId;
    const field = input.dataset.stationField;
    const value = input.value.split(",").map(u => u.trim()).filter(Boolean);
    const stations = this.ship.stations.map(s => s.id === id ? { ...s, [field]: value } : s);
    return this.document.update({ [`${FLAG_PATH}.stations`]: stations });
  }

  /**
   * The Strike rule element refuses a trait the system does not list for attacks, which would take
   * the whole Strike away: unknown traits are dropped here. Ordnance is the module's own rule, kept
   * as its own field; tracking comes from the grade.
   */
  #updateWeapon(input) {
    const id = input.closest("[data-station-id]").dataset.stationId;
    const field = input.dataset.weaponField;
    const stations = this.ship.stations.map(s => {
      if (s.id !== id || !s.weapon) return s;
      const weapon = { ...s.weapon };
      if (field === "traits") {
        const typed = input.value.split(",").map(t => t.trim().toLowerCase().replace(/\s+/g, "-")).filter(Boolean);
        weapon.traits = Array.from(new Set(typed.filter(t => t in CONFIG.PF2E.npcAttackTraits && !/^(tracking|area)-/.test(t))));
        if (typed.includes("ordnance")) weapon.ordnance = true;
        // The system's burst sizes are in feet, ten to a zone.
        const [, type, feet] = typed.map(t => t.match(/^area-(cone|line|burst)(?:-(\d+))?$/)).find(Boolean) ?? [];
        if (type) weapon.area = weaponAreaOf(type, feet / 10);
      } else if (field === "range") weapon.range = Math.max(1, Math.trunc(Number(input.value)) || 1);
      else if (field === "areaType") weapon.area = input.value ? weaponAreaOf(input.value, weapon.area?.value) : null;
      else if (field === "areaValue") weapon.area = weaponAreaOf("burst", Number(input.value));
      else if (field === "name") weapon.name = input.value.trim() || weapon.name;
      else weapon[field] = input.value;
      return { ...s, weapon };
    });
    return this.document.update({ [`${FLAG_PATH}.stations`]: stations });
  }

  static #onInstallWeapon(_event, target) {
    const row = target.closest("[data-station-id]");
    const id = row.dataset.stationId;
    const preset = STARSHIP_WEAPONS[row.querySelector("select[data-weapon-preset]")?.value] ?? DEFAULT_WEAPON;
    const stations = this.ship.stations.map(s => s.id === id ? { ...s, weapon: { ...preset, traits: [...preset.traits], area: preset.area ? { ...preset.area } : null } } : s);
    return this.document.update({ [`${FLAG_PATH}.stations`]: stations });
  }

  static #onRemoveWeapon(_event, target) {
    const id = target.closest("[data-station-id]").dataset.stationId;
    const stations = this.ship.stations.map(s => s.id === id ? { ...s, weapon: null } : s);
    return this.document.update({ [`${FLAG_PATH}.stations`]: stations });
  }

  static #onToggleMalfunction(_event, target) {
    if (!this.isEditable) return;
    const id = target.closest("[data-station-id]").dataset.stationId;
    const stations = this.ship.stations.map(s => s.id === id ? { ...s, malfunctioning: !s.malfunctioning } : s);
    return this.document.update({ [`${FLAG_PATH}.stations`]: stations });
  }

  static #onToggleOrdnance(_event, target) {
    if (!this.isEditable) return;
    const id = target.closest("[data-station-id]").dataset.stationId;
    const stations = this.ship.stations.map(s => s.id === id && s.weapon
      ? { ...s, weapon: { ...s.weapon, ordnance: !s.weapon.ordnance } } : s);
    return this.document.update({ [`${FLAG_PATH}.stations`]: stations });
  }

  #updateBay(input) {
    const bays = Array.from({ length: this.ship.expansionBays ?? 0 }, (_, i) => this.ship.bays?.[i] ?? "");
    bays[Number(input.dataset.bayIndex)] = input.value.trim();
    return this.document.update({ [`${FLAG_PATH}.bays`]: bays });
  }

  static async #onAddStation(_event, target) {
    const type = target.closest(".add-station").querySelector("select").value;
    if (!STATION_TYPES.includes(type)) return;
    const stations = this.ship.stations ?? [];
    if (this.isPlayerShip && stations.length >= MAX_PLAYER_STATIONS) {
      return ui.notifications.warn(loc("Sheet.MaxStations", { max: MAX_PLAYER_STATIONS }));
    }
    // Ids are <type>-<n>, the type in kebab-case (magic-conduit-1), with the lowest unused n, and
    // are never renumbered: Regions and crew defaults point at them. Older camelCase ids still work.
    const prefix = type.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`);
    let n = 1;
    while (stations.some(s => s.id === `${prefix}-${n}`)) n++;
    const station = { id: `${prefix}-${n}`, type, upgrades: [], malfunctioning: false };
    this.#addType = type;
    return this.document.update({ [`${FLAG_PATH}.stations`]: [...stations, station] });
  }

  static async #onRemoveStation(_event, target) {
    const id = target.closest("[data-station-id]").dataset.stationId;
    if (this.isPlayerShip && FIXED_STATIONS.includes(id)) return;
    const stations = this.ship.stations.filter(s => s.id !== id);
    return this.document.update({ [`${FLAG_PATH}.stations`]: stations });
  }

  static #onRollSave(event, target) {
    return this.document.saves[target.dataset.save]?.roll({ event });
  }

  static #onRollStrike(event, target) {
    return rollStrike(this.document.system.actions[Number(target.dataset.index)]?.variants[0],
      { token: this.document.token ?? null, event });
  }

  static async #onUseViewedScene() {
    const scene = canvas.scene;
    if (!scene) return;
    // A battle scene is a disposable copy: linking it would make the next battle copy a battle.
    if (scene.getFlag(MODULE_ID, "sensor")) {
      return ui.notifications.warn(loc("Sheet.BattleSceneNotInterior"));
    }
    await useAsInterior(this.document, scene);
    ui.notifications.info(loc("Sheet.InteriorSet", { scene: scene.name, starship: this.document.name }));
  }

  static #onOpenInterior() {
    return homeScene(this.document)?.view();
  }

  static async #onDefaultInterior() {
    const previous = homeScene(this.document);
    const { escapeHTML } = foundry.utils;
    // The previous scene is kept, but two scenes would share the name and only one is linked.
    if (previous && !await foundry.applications.api.DialogV2.confirm({
      window: { title: loc("Sheet.ReplaceInteriorTitle") },
      classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark", "create-starship"],
      content: `<p>${loc("Sheet.ReplaceInterior", { starship: escapeHTML(this.document.name), scene: escapeHTML(previous.name) })}</p>`,
      yes: { label: "SF2E-SBATTLE.Sheet.ReplaceInteriorButton", icon: "", class: "sf-btn is-primary" },
      no: { label: "SF2E-SBATTLE.Dialog.Keep", icon: "", class: "sf-btn" },
    })) return;
    const scene = await createDefaultInterior(this.document);
    // A notification renders its message as HTML.
    ui.notifications.info(loc("Sheet.InteriorSet", { scene: escapeHTML(scene.name), starship: escapeHTML(this.document.name) }));
    return scene.view();
  }

  static #onNewBattle() {
    return openBattleDialog(this.document);
  }

  static #onOpenLiveSheet(_event, target) {
    return fromUuidSync(target.dataset.uuid)?.actor?.sheet.render(true);
  }

  static async #onBypassDamage() {
    if (!game.user.isGM) return;
    // The button's tooltip would otherwise stay over the dialog it opens.
    game.tooltip.deactivate();
    const data = await foundry.applications.api.DialogV2.input({
      window: { title: loc("Sheet.BypassTitle", { starship: this.document.name }) },
      classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark", "create-starship"],
      content: `<div class="form-group"><label>${loc("Sheet.Damage")}</label>
        <input type="number" class="sf-input" name="amount" value="1" min="1" step="1" autofocus></div>
        <p class="hint sf-hint">${loc("Sheet.BypassHint")}</p>`,
      ok: { label: "SF2E-SBATTLE.Sheet.Apply", icon: "fa-solid fa-burst", class: "sf-btn is-primary" },
    });
    const amount = Math.trunc(Number(data?.amount));
    if (amount > 0) return bypassDamage(this.document, amount);
  }

  // The table's override when a rule was applied wrongly: the numbers only, no rule runs.
  static #onStepCondition(_event, target) {
    if (!game.user.isGM) return;
    const key = target.dataset.condition;
    const max = key === "compromised" ? DESTROYED_AT : Infinity;
    const value = Math.clamp((this.ship.conditions?.[key] ?? 0) + Number(target.dataset.delta), 0, max);
    return this.document.update({ [`${FLAG_PATH}.conditions.${key}`]: value });
  }

  static #onClearJumpStart() {
    if (!game.user.isGM) return;
    return this.document.update({ [`${FLAG_PATH}.jumpStart`]: null });
  }

  // The system's NPC sheet stays the editor for Strikes and abilities. It is an Application v1
  // class, constructed with the document itself. It opens down and right of this sheet, not on top of it.
  static #onOpenSystemSheet() {
    const SystemSheet = CONFIG.Actor.sheetClasses.npc["pf2e.NPCSheetPF2e"]?.cls;
    const { left, top } = this.position;
    if (SystemSheet) new SystemSheet(this.document, { left: left + 30, top: top + 30 }).render(true);
  }
}
