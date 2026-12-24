/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import { MODULE_ID, TOOLKIT_ID, FLAG_STARSHIP, STARSHIP_TRAIT } from "./constants.js";
import { stationName, loc, list } from "./helpers.js";
import { isStarship, starshipData } from "./starship.js";
import { homeScene, isEnemy, isStarshipHazard, startBattle } from "./battle-scene.js";
import { playerShipToken } from "./sensor.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const isPlayerStarship = actor => isStarship(actor) && starshipData(actor).kind === "player";

/** "Hazard 5", "Starship 3": what a picker row is, beside its name. */
const kindLine = (hazard, level) => loc(hazard ? "Dialog.KindHazard" : "Dialog.KindStarship", { level: level ?? "—" });

/**
 * What the enemy picker lists: the world's enemy starships and starship hazards, then the same from
 * every Actor compendium, read from the index with the trait and the module's flag so the list
 * holds exactly what a drop would accept. Each row says what it is and where it lives (a world
 * actor's folder too), so two actors of one name can be told apart.
 */
async function enemyCandidates() {
  const flag = `flags.${MODULE_ID}.${FLAG_STARSHIP}`;
  const list = game.actors.filter(isEnemy).map(a => ({
    uuid: a.uuid, name: a.name, img: a.img,
    meta: [kindLine(isStarshipHazard(a), a.system.details?.level?.value), loc("Dialog.World"), a.folder?.name].filter(Boolean).join(" · "),
  }));
  for (const pack of game.packs.filter(p => p.documentName === "Actor")) {
    const index = await pack.getIndex({ fields: ["system.traits.value", "system.details.level.value", flag] });
    for (const entry of index) {
      if (!entry.system?.traits?.value?.includes(STARSHIP_TRAIT)) continue;
      const ship = foundry.utils.getProperty(entry, flag);
      if (entry.type !== "hazard" && !(entry.type === "npc" && ship && ship.kind !== "player")) continue;
      list.push({ uuid: entry.uuid, name: entry.name, img: entry.img,
        meta: `${kindLine(entry.type === "hazard", entry.system.details?.level?.value)} · ${pack.metadata.label}` });
    }
  }
  return list;
}

/**
 * The "Add enemy" picker, the way in without drag and drop (a touch screen, a sidebar left on Chat):
 * the world's and the compendiums' enemy starships and starship hazards, its rows filtered by name.
 * It stays open so several can be added; `onPick(actor)` runs for every row clicked.
 * @returns {Promise<DialogV2>} the rendered picker
 */
export async function openEnemyPicker(onPick) {
  const candidates = await enemyCandidates();
  const content = document.createElement("div");
  const search = document.createElement("input");
  search.type = "search";
  search.className = "sf-input";
  search.placeholder = loc("Dialog.Search");
  const list = document.createElement("div");
  list.className = "enemy-list";
  for (const c of candidates) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "enemy-option";
    row.dataset.action = "addEnemy";
    row.dataset.uuid = c.uuid;
    const img = document.createElement("img");
    img.src = c.img;
    img.alt = "";
    const text = document.createElement("span");
    text.className = "text";
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = c.name;
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = c.meta;
    text.append(name, meta);
    const added = document.createElement("span");
    added.className = "added";
    added.innerHTML = '<i class="fa-solid fa-check" inert></i> <span class="added-count"></span>';
    row.append(img, text, added);
    list.append(row);
  }
  if (!candidates.length) {
    const empty = document.createElement("p");
    empty.className = "hint sf-hint";
    empty.textContent = loc("Dialog.NoCandidates");
    list.append(empty);
  }
  const searchBox = document.createElement("label");
  searchBox.className = "sf-search";
  searchBox.innerHTML = '<i class="fa-solid fa-magnifying-glass" inert></i>';
  searchBox.append(search);
  content.append(searchBox, list);
  const dialog = new foundry.applications.api.DialogV2({
    classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark", "enemy-picker"],
    window: { title: "SF2E-SBATTLE.Dialog.AddEnemyTitle", icon: "fa-solid fa-crosshairs" },
    position: { width: 400 },
    content,
    buttons: [{ action: "done", label: "SF2E-SBATTLE.Dialog.Done", icon: "fa-solid fa-check", class: "sf-btn" }],
    actions: { addEnemy: async (_event, target) => onPick(await fromUuid(target.dataset.uuid)) },
  });
  await dialog.render({ force: true });
  const input = dialog.element.querySelector("input[type=search]");
  input.addEventListener("input", () => {
    const term = input.value.trim().toLocaleLowerCase();
    for (const row of dialog.element.querySelectorAll(".enemy-option")) {
      row.hidden = !!term && !row.querySelector(".name").textContent.toLocaleLowerCase().includes(term);
    }
  });
  input.focus();
  return dialog;
}

/** The party's characters; with no party (or an empty one), every player-owned character. */
export function crewCandidates() {
  const party = game.actors.party?.members.filter(a => a.isOfType("character")) ?? [];
  return party.length ? party : game.actors.filter(a => a.isOfType("character") && a.hasPlayerOwner);
}

/**
 * Sets up a starship battle: the sensor map's layout, where every ship starts and which station
 * each crew member helms. GM only. The values live in the dialog until "Start battle".
 */
export class BattleDialog extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-battle-dialog`,
    tag: "form",
    classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark", "battle-dialog"],
    window: { title: "SF2E-SBATTLE.Dialog.Title", icon: "fa-solid fa-satellite-dish", resizable: true },
    position: { width: 560, height: "auto" },
    form: { handler: BattleDialog.#onChange, submitOnChange: true, closeOnSubmit: false },
    actions: {
      flipHeading: BattleDialog.#onFlipHeading,
      pickEnemy: BattleDialog.#onPickEnemy,
      removeEnemy: BattleDialog.#onRemoveEnemy,
      start: BattleDialog.#onStart,
    },
  };

  static PARTS = { form: { template: `modules/${MODULE_ID}/templates/battle-dialog.hbs` } };

  #zones = 15;
  #starshipId;
  #ship = { zone: 1, heading: 1 };
  #enemies = [];  // { key, uuid, name, img, hazard, zone, heading }
  #crew = {};     // actorId → stationId ("" for none)
  #starting = false;
  /** The open Add enemy picker, whose rows mark the enemies already added. */
  #picker = null;

  constructor({ starship, ...options } = {}) {
    super(options);
    const ships = game.actors.filter(isPlayerStarship);
    // The ship the GM came from wins: its sheet's New battle, then the viewed scene (its interior,
    // or one of its battle copies), then the first ship with an interior.
    const scene = canvas.scene;
    const viewed = scene && (ships.find(s => homeScene(s) === scene)
      ?? (scene.getFlag(MODULE_ID, "sensor") ? ships.find(s => s.id === playerShipToken(scene)?.actorId) : null));
    const pick = starship && isPlayerStarship(starship) ? starship : viewed ?? ships.find(homeScene) ?? ships[0];
    this.#starshipId = pick?.id;
    this.#resetCrew();
  }

  get starship() {
    return game.actors.get(this.#starshipId) ?? null;
  }

  /** Each character's last battle's station on this starship, if it still has it. */
  #resetCrew() {
    const ship = this.starship && starshipData(this.starship);
    const ids = new Set((ship?.stations ?? []).map(s => s.id));
    this.#crew = Object.fromEntries(crewCandidates().map(a => {
      const last = ship?.crewStations?.[a.id];
      return [a.id, ids.has(last) ? last : ""];
    }));
  }

  /** @override */
  async _prepareContext(options) {
    const starship = this.starship;
    const ship = starship ? starshipData(starship) : null;
    const vertical = this.#zones === 15;
    const arrow = h => vertical ? (h > 0 ? "▼" : "▲") : (h > 0 ? "▶" : "◀");
    const blocked = !starship ? loc("Dialog.NoPlayerStarship")
      : !homeScene(starship) ? loc("Dialog.NoInterior", { starship: starship.name })
      : null;
    const stations = (ship?.stations ?? []).map(s => ({ id: s.id, label: stationName(s, ship.stations) }));
    // Two crew on one station is allowed (some tables share one): their rows are marked, and a line
    // names every shared station.
    const candidates = crewCandidates();
    const takenBy = (stationId, except) => candidates.filter(a => a.id !== except && this.#crew[a.id] === stationId).map(a => a.name);
    const shared = stations.map(s => ({ station: s.label, names: takenBy(s.id) })).filter(s => s.names.length > 1)
      .map(s => loc("Dialog.SharedStation", { station: s.station, names: list(s.names) }));
    return {
      zones: this.#zones, vertical, horizontal: !vertical,
      starships: game.actors.filter(isPlayerStarship).map(a => ({ id: a.id, name: a.name, selected: a.id === this.#starshipId })),
      ship: { zone: this.#ship.zone + 1, heading: this.#ship.heading, arrow: arrow(this.#ship.heading) },
      enemies: this.#enemies.map(e => ({ ...e, zone: e.zone + 1, arrow: e.hazard ? "—" : arrow(e.heading) })),
      crew: candidates.map(a => {
        const station = this.#crew[a.id];
        const others = station ? takenBy(station, a.id) : [];
        return {
          id: a.id, name: a.name, img: a.img,
          stations: stations.map(s => ({ ...s, selected: s.id === station })),
          sharedWith: others.length ? loc("Dialog.SharedWith", { names: list(others) }) : "",
        };
      }),
      shared,
      hasStations: stations.length > 0,
      blocked,
    };
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    const drop = this.element.querySelector(".enemy-drop");
    drop.addEventListener("dragover", event => { event.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", event => {
      drop.classList.remove("over");
      this.#onDrop(event);
    });
  }

  async #onDrop(event) {
    event.preventDefault();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    this.#addEnemy(data?.type === "Actor" && data.uuid ? await fromUuid(data.uuid) : null);
  }

  /** A dropped or picked actor joins the enemies, if it is one. */
  #addEnemy(actor) {
    if (!isEnemy(actor)) {
      return ui.notifications.warn(loc("Dialog.OnlyEnemies"));
    }
    const hazard = isStarshipHazard(actor);
    this.#enemies.push({
      key: foundry.utils.randomID(), uuid: actor.uuid, name: actor.name, img: actor.img, hazard,
      zone: Math.min(5, this.#zones - 1), heading: hazard ? 0 : -1,
    });
    this.render();
    this.#markAdded();
  }

  /**
   * Mark the picker's rows already among the enemies, with how many times: the same actor may
   * fight twice, so a marked row still adds. Rows keep their place, so nothing moves under the click.
   */
  #markAdded() {
    if (!this.#picker?.rendered) return;
    const counts = new Map();
    for (const e of this.#enemies) counts.set(e.uuid, (counts.get(e.uuid) ?? 0) + 1);
    for (const row of this.#picker.element.querySelectorAll(".enemy-option")) {
      const n = counts.get(row.dataset.uuid) ?? 0;
      row.classList.toggle("added", n > 0);
      row.querySelector(".added-count").textContent = n ? loc("Dialog.Added", { count: n }) : "";
    }
  }

  /** Every input change lands here; only a change of layout, starship or crew needs a new render. */
  static #onChange(_event, _form, formData) {
    const data = foundry.utils.expandObject(formData.object);
    const zones = Number(data.zones) === 12 ? 12 : 15;
    const toZone = v => Math.clamp(Math.trunc(Number(v) || 1), 1, zones) - 1;
    let rerender = zones !== this.#zones;
    this.#zones = zones;
    if (data.starship !== this.#starshipId) {
      this.#starshipId = data.starship;
      this.#resetCrew();
      rerender = true;
    } else {
      for (const id of Object.keys(this.#crew)) {
        const station = data.crew?.[id] ?? "";
        // The rows that share a station are marked.
        if (station !== this.#crew[id]) rerender = true;
        this.#crew[id] = station;
      }
    }
    this.#ship.zone = toZone(data.ship?.zone);
    for (const e of this.#enemies) e.zone = toZone(data.enemies?.[e.key]?.zone);
    // A typed zone beyond the map is shown clamped; so is every zone when the map shrinks.
    if (rerender || Object.values(data.enemies ?? {}).some(e => Number(e.zone) !== toZone(e.zone) + 1)
      || Number(data.ship?.zone) !== this.#ship.zone + 1) this.render();
  }

  static #onFlipHeading(_event, target) {
    const key = target.closest("[data-key]")?.dataset.key;
    const row = key ? this.#enemies.find(e => e.key === key) : this.#ship;
    if (!row || row.hazard) return;
    row.heading = -row.heading;
    this.render();
  }

  static async #onPickEnemy() {
    this.#picker = await openEnemyPicker(actor => this.#addEnemy(actor));
    this.#markAdded();
  }

  static #onRemoveEnemy(_event, target) {
    const key = target.closest("[data-key]").dataset.key;
    this.#enemies = this.#enemies.filter(e => e.key !== key);
    this.render();
    this.#markAdded();
  }

  static async #onStart() {
    const starship = this.starship;
    if (this.#starting || !starship || !homeScene(starship)) return;
    this.#starting = true;
    try {
      await startBattle({
        starship, zones: this.#zones, ship: { ...this.#ship },
        enemies: this.#enemies.map(({ uuid, zone, heading }) => ({ uuid, zone, heading })),
        crew: Object.fromEntries(Object.entries(this.#crew).map(([id, s]) => [id, s || null])),
      });
      await this.close();
    } finally {
      this.#starting = false;
    }
  }
}

export function openBattleDialog(starship) {
  if (!game.user.isGM) throw new Error(`${MODULE_ID} | Only a GM can start a starship battle.`);
  // One setup at a time: the dialog has a fixed id.
  const open = foundry.applications.instances.get(BattleDialog.DEFAULT_OPTIONS.id);
  if (open) return open.bringToFront();
  return new BattleDialog({ starship }).render({ force: true });
}
