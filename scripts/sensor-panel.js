/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import { MODULE_ID, TOOLKIT_ID, SETTING_REDUCE_EFFECTS, SETTING_SENSOR_POSITION } from "./constants.js";
import { isStarship, starshipData, sensorRange } from "./starship.js";
import { identifiedTypes, modelName } from "./station-actions.js";
import {
  percent, loc, zones as zoneCount, dragToMove, clearStaleTooltip, selectField, switchField, bindSwitches, formValues,
} from "./helpers.js";
import {
  sensorZones, sensorTokens, shipZone, shipHeading, playerShipToken, zoneDistance, fromBehind, headingToPlayer, legalAreas,
  hasReflex,
} from "./sensor.js";
import { addCombatant, addToBattle, isEnemy, isStarshipHazard } from "./battle-scene.js";
import { openEnemyPicker } from "./battle-dialog.js";
import { starLayers, dropStarLayers } from "./starfield.js";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;
const { escapeHTML } = foundry.utils;

const GAP = 8;          // px between the panel and the interface around it
const TOP_MARGIN = 16;  // the interface's own top margin
const DRAG_THRESHOLD = 4;

/**
 * The sensor map, docked on screen as the book's sensor sheet sits beside the ship map. It is
 * never attached to the canvas, so panning or zooming the starship interior never moves it.
 */
export class SensorPanel extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-sensor-panel`,
    classes: [MODULE_ID, TOOLKIT_ID, "sensor-panel"],
    window: { frame: false, positioned: false },
    actions: {
      target: SensorPanel.#onTarget, addShip: SensorPanel.#onAddShip,
      pickFire: SensorPanel.#onPickFire, pickCancel: SensorPanel.#onPickCancel,
    },
  };

  static PARTS = { zones: { template: `modules/${MODULE_ID}/templates/sensor-panel.hbs` } };

  #observer;
  #suppressClick = false;
  #menuOpen = false;
  /** The open enemy picker, brought forward rather than opened twice. */
  #picker = null;
  /**
   * The area this client's user is choosing, or null: what pickArea was given, its `resolve`, `hover`
   * (the choice under the pointer), and for a line, once its direction is chosen, `chosen` and `picks`.
   */
  #pick = null;

  get scene() {
    return canvas.scene;
  }

  get vertical() {
    return sensorZones(this.scene) === 15;
  }

  /** @override */
  async _prepareContext(options) {
    this.#refreshPick();
    const scene = this.scene;
    const count = sensorZones(scene);
    const vertical = count === 15;
    const isGM = game.user.isGM;
    const player = playerShipToken(scene);
    const playerZone = player ? shipZone(player) : null;
    const range = player ? sensorRange(player.actor) : null;
    const combat = game.combat?.scene?.id === scene.id ? game.combat : null;
    const currentTokenId = combat?.combatant?.tokenId ?? null;
    const current = currentTokenId ? scene.tokens.get(currentTokenId) : null;
    // Crew have a token but no place on the sensor map: their turn marks the player ship. shipZone()
    // tells them apart; the zone flag is 0 for a ship in the first zone, so it is never tested for truth.
    // The hull integrity combatant has no token, so its turn marks nothing.
    const crewTurn = !!current && shipZone(current) === null;
    const attacker = isGM && current && shipZone(current) !== null ? current : null;
    const targets = new Set([...game.user.targets].map(t => t.id));

    const zones = Array.from({ length: count }, (_, index) => ({
      index, number: index + 1, ships: [],
      inRange: playerZone !== null && zoneDistance(index, playerZone) <= range,
    }));
    const drawn = sensorTokens(scene).filter(t => isGM || !t.hidden);
    const pick = this.#pick;
    const offered = pick?.chosen ? this.#lineTargets() : null;
    for (const t of drawn) {
      const zone = Math.clamp(shipZone(t), 0, count - 1);
      const isPlayer = t.id === player?.id;
      const hazard = t.actor?.type === "hazard";
      const heading = hazard ? 0 : shipHeading(t);
      // Higher zones lie down the vertical panel and to the right of the horizontal one.
      const rotation = heading === 0 ? 0 : vertical ? (heading > 0 ? 90 : 270) : (heading > 0 ? 0 : 180);
      const isCurrent = t.id === currentTokenId || (isPlayer && crewTurn);
      if (isCurrent) zones[zone].current = true;
      const classes = [
        isPlayer ? "player" : hazard ? "hazard" : "npc",
        // While an area is picked, the only rings are the ones it hits.
        (pick ? pick.picks?.[zone] === t.id : targets.has(t.id)) ? "targeted" : "",
        offered?.[zone]?.includes(t.id) ? "offered" : "",
        isCurrent ? "current" : "",
        combat?.combatants.find(c => c.tokenId === t.id)?.isDefeated ? "defeated" : "",
        // Not "hidden": core's own .hidden rule removes the element from the page.
        t.hidden ? "undetected" : "",
      ].filter(Boolean).join(" ");
      // Players see an enemy's hull and shields once their ship has scanned its model (Scan Target).
      const hp = t.actor?.system.attributes.hp;
      const scanned = isGM || isPlayer || (!!player && identifiedTypes(player.actor, modelName(t)) !== null);
      zones[zone].ships.push({
        id: t.id, classes, hazard, rotation, heading,
        bar: !hazard && scanned && hp && isStarship(t.actor)
          ? { hull: percent(hp.value, hp.max), shields: percent(hp.temp ?? 0, Number(starshipData(t.actor).shieldMax) || 0) } : null,
        shielded: isPlayer && (t.actor?.system.attributes.hp.temp ?? 0) > 0,
        tooltip: this.#tooltip(t, zone, player, playerZone, range)
          + (attacker && attacker !== t && targets.has(t.id) ? this.#attackLine(attacker, t) : ""),
      });
    }
    // A zone never grows and never hides a ship: a crowded one draws smaller markers, the smallest of
    // which fit twenty to a zone. Three full-size markers fit across a vertical zone, one in a
    // horizontal zone under its number.
    const [crowdAt, packedAt] = vertical ? [4, 6] : [2, 5];
    for (const zone of zones) {
      const n = zone.ships.length;
      zone.crowd = n >= packedAt ? "packed" : n >= crowdAt ? "crowd" : "";
    }
    // Firing at nobody stays allowed: the strip says so, rather than stopping it.
    const none = !!offered && !Object.keys(pick.picks).length;
    const choice = !!offered && Object.values(offered).some(ids => ids.length > 1);
    const hint = none ? "PickLineNone" : choice ? "PickLine" : offered ? "PickLineReady"
      : pick?.area.type === "burst" ? "PickBorder" : "PickDirection";
    return { zones, count, vertical, isGM, strip: player?.actor ? this.#strip(player) : null,
      pick: pick && { line: !!offered, none, title: pick.title, hint: loc(`Panel.${hint}`) } };
  }

  /** The player starship's Hull and Shield Points and its conditions, under the panel's title. */
  #strip(player) {
    const hp = player.actor.system.attributes.hp;
    const ship = starshipData(player.actor);
    const c = ship.conditions ?? {};
    const shieldMax = Number(ship.shieldMax) || 0;
    return {
      name: player.name,
      hull: { value: hp.value, max: hp.max, percent: percent(hp.value, hp.max) },
      shields: { value: hp.temp ?? 0, max: shieldMax, percent: percent(hp.temp ?? 0, shieldMax) },
      chips: [c.compromised && loc("Panel.Compromised", { value: c.compromised }), c.wrecked && loc("Panel.Wrecked", { value: c.wrecked }),
        c.inoperable && loc("Panel.Inoperable"), c.offKilter && loc("Panel.OffKilter")].filter(Boolean),
    };
  }

  #tooltip(tokenDoc, zone, player, playerZone, range) {
    const data = { name: tokenDoc.name, zone: zone + 1 };
    if (playerZone === null || tokenDoc === player) return loc("Panel.ZoneOf", data);
    const d = zoneDistance(zone, playerZone);
    return loc(d <= range ? "Panel.Distance" : "Panel.DistanceOut", { ...data, distance: zoneCount(d), ship: player.name });
  }

  /**
   * For the GM, on a targeted ship: where it lies from the ship whose turn it is. Enemy Strikes are
   * the system's own, so the rear rule is shown here rather than applied.
   */
  #attackLine(attacker, target) {
    const d = zoneDistance(shipZone(attacker), shipZone(target));
    return loc("Panel.From", { attacker: attacker.name, distance: zoneCount(d) })
      + (fromBehind(shipZone(attacker), target) ? loc("Panel.FromBehind") : "");
  }

  /* -------------------------------------------- */
  /*  Picking an area                             */
  /* -------------------------------------------- */

  /**
   * Let this client's user choose an area on the map. Nothing about it reaches another client: the
   * hover lasts a second, and everyone sees the area once it is fired.
   * @param {object} options
   * @param {{ type: "cone" | "line" | "burst", value: number }} options.area
   * @param {TokenDocument} options.origin  the firing ship's sensor token
   * @param {string} [options.title]        what is being fired
   * @param {number} [options.range]        a burst's range
   * @param {boolean} [options.ordnance]
   * @param {boolean} [options.all]         a GM's override: every direction and every border
   * @returns {Promise<{ direction?: number, border?: number, picks?: Record<number, string> } | null>}
   *   `picks` is a line's one target per zone, { zone: token id }. Null when cancelled: Esc, Cancel,
   *   the firing ship leaving the map, another pick, or the panel closing.
   */
  pickArea({ area, origin, title = "", range = 0, ordnance = false, all = false }) {
    this.#endPick(null);
    return new Promise(resolve => {
      this.#pick = { area, origin, title, range, ordnance, all, resolve, hover: null, chosen: null, picks: null };
      // Before core's own Esc, which would release the user's tokens or open the menu.
      window.addEventListener("keydown", this.#onPickKey, { capture: true });
      this.render();
    });
  }

  #endPick(result) {
    const pick = this.#pick;
    if (!pick) return;
    this.#pick = null;
    window.removeEventListener("keydown", this.#onPickKey, { capture: true });
    pick.resolve(result);
    if (this.rendered) this.render();
  }

  #onPickKey = event => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    this.#endPick(null);
  };

  /** The areas on offer now: the firing ship may have moved or turned since the pick began. */
  #areas() {
    const { area, origin, range, ordnance, all } = this.#pick;
    return legalAreas(area, { origin: shipZone(origin), heading: shipHeading(origin),
      range: all ? Infinity : range, ordnance: ordnance && !all }, sensorZones(this.scene));
  }

  /** The area a point of the map stands for: the firing ship's side it is on, or the border it is nearer to. */
  #areaAt(event) {
    const el = event.target.closest(".zone");
    if (!el) return null;
    const { area, origin } = this.#pick;
    const areas = this.#areas();
    const zone = Number(el.dataset.zone);
    const box = el.getBoundingClientRect();
    const far = this.vertical ? event.clientY > box.top + box.height / 2 : event.clientX > box.left + box.width / 2;
    if (area.type !== "burst") {
      // In the firing ship's own zone the half decides, so a ship at the end of the map can still
      // fire off it at what shares its zone.
      const from = shipZone(origin);
      const direction = zone === from ? (far ? 1 : -1) : Math.sign(zone - from);
      return areas.find(a => a.direction === direction) ?? (zone === from ? areas[0] : null) ?? null;
    }
    if (!area.value) return areas.find(a => a.border === zone) ?? null;
    const [near, other] = far ? [zone, zone - 1] : [zone - 1, zone];
    return areas.find(a => a.border === near) ?? areas.find(a => a.border === other) ?? null;
  }

  /** The ships a line may hit, by zone: { zone: [token id] }. */
  #lineTargets() {
    const { origin, chosen } = this.#pick;
    const ships = sensorTokens(this.scene).filter(t => t !== origin && hasReflex(t) && (game.user.isGM || !t.hidden));
    return Object.fromEntries(chosen.zones.map(z => [z, ships.filter(t => shipZone(t) === z).map(t => t.id)]));
  }

  /** Bring the pick up to date with the map before a render draws it. */
  #refreshPick() {
    const pick = this.#pick;
    if (!pick) return;
    if (this.scene?.tokens.get(pick.origin.id) !== pick.origin || shipZone(pick.origin) === null) return this.#endPick(null);
    const areas = this.#areas();
    const same = a => a && (areas.find(b => b.direction === a.direction && b.border === a.border) ?? null);
    pick.hover = same(pick.hover);
    pick.chosen = same(pick.chosen);
    if (!pick.chosen) {
      pick.picks = null;
      return;
    }
    const targets = this.#lineTargets();
    for (const [zone, id] of Object.entries(pick.picks)) if (!targets[zone]?.includes(id)) delete pick.picks[zone];
  }

  #showArea() {
    const { zones = [] } = this.#pick.chosen ?? this.#pick.hover ?? {};
    for (const el of this.element.querySelectorAll(".zone")) el.classList.toggle("area-preview", zones.includes(Number(el.dataset.zone)));
  }

  #bindPick() {
    const map = this.element.querySelector(".sensor-zones");
    const hover = area => {
      if (!this.#pick || this.#pick.chosen) return;
      this.#pick.hover = area;
      this.#showArea();
    };
    map.addEventListener("pointermove", event => { if (this.#pick) hover(this.#areaAt(event)); });
    map.addEventListener("pointerleave", () => hover(null));
    map.addEventListener("click", event => this.#onPickClick(event));
    this.#showArea();
  }

  #onPickClick(event) {
    const pick = this.#pick;
    if (!pick) return;
    if (pick.chosen) {
      const id = event.target.closest(".ship")?.dataset.tokenId;
      const zone = Object.entries(this.#lineTargets()).find(([, ids]) => ids.includes(id))?.[0];
      if (zone === undefined) return;
      if (pick.picks[zone] === id) delete pick.picks[zone];
      else pick.picks[zone] = id;
      return this.render();
    }
    const area = this.#areaAt(event);
    if (!area) return;
    const { zones: _zones, ...choice } = area;
    if (pick.area.type !== "line") return this.#endPick(choice);
    pick.chosen = area;
    // Only a zone with several ships leaves anything to choose.
    pick.picks = Object.fromEntries(Object.entries(this.#lineTargets()).filter(([, ids]) => ids.length === 1).map(([z, [id]]) => [z, id]));
    this.render();
  }

  static #onPickFire() {
    if (this.#pick?.chosen) this.#endPick({ direction: this.#pick.chosen.direction, picks: this.#pick.picks });
  }

  static #onPickCancel() {
    this.#endPick(null);
  }

  /* -------------------------------------------- */

  /** @override */
  _onFirstRender(context, options) {
    super._onFirstRender(context, options);
    if (context.isGM) this.#createShipMenu();
    // #ui-middle changes size with the window. The expanded sidebar overlays it instead of
    // shrinking it, so the sidebar is observed too; both report after their transitions.
    this.#observer = new ResizeObserver(() => this.#dock());
    for (const id of ["ui-middle", "sidebar"]) {
      const el = document.getElementById(id);
      if (el) this.#observer.observe(el);
    }
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    this.element.classList.toggle("vertical", context.vertical);
    this.element.classList.toggle("horizontal", !context.vertical);
    // Red alert's border on the panel too.
    const player = playerShipToken(this.scene);
    this.element.classList.toggle("red-alert", !!player?.actor && (starshipData(player.actor)?.conditions?.compromised ?? 0) > 0);
    this.element.classList.toggle("still", game.settings.get(MODULE_ID, SETTING_REDUCE_EFFECTS));
    this.element.classList.toggle("picking", !!context.pick);
    this.#drawStars(context.vertical);
    this.#dock();
    // Every user moves their own screen's panel, players included.
    const head = this.element.querySelector(".sensor-head");
    head.addEventListener("pointerdown", event => this.#onMoveStart(event));
    head.addEventListener("dblclick", () => this.#storePosition(null));
    if (context.isGM) this.#bindGMControls();
    if (context.pick) this.#bindPick();
    // A render while the ship menu is open (a token moved) must not bring the tooltips back.
    if (this.#menuOpen) this.#holdTooltips();
    clearStaleTooltip();
  }

  /** @override */
  _onClose(options) {
    super._onClose(options);
    this.#endPick(null);
    this.#observer?.disconnect();
    this.#observer = null;
    dropStarLayers();
    clearStaleTooltip(this.element);
  }

  /**
   * Hang the scene's sky behind the zones. Every render replaces these layers, and a CSS animation
   * starts over with its element, so each one is told how long the page has been open and picks the
   * drift up where the last one left it.
   */
  async #drawStars(vertical) {
    const field = this.element.querySelector(".starfield");
    field.style.setProperty("--star-t", `${-performance.now() / 1000}s`);
    const style = getComputedStyle(this.element);
    const tone = token => style.getPropertyValue(token).trim();
    const layers = await starLayers(this.scene.id, vertical, { far: tone("--text-4"), mid: tone("--text-3"), near: tone("--text-2") });
    for (const [layer, url] of Object.entries(layers)) field.querySelector(`[data-layer="${layer}"]`).style.backgroundImage = `url("${url}")`;
  }

  /**
   * Place the panel against the live interface: vertical against the left edge of the free middle
   * area from the top margin to the hotbar, horizontal centred in it directly above the hotbar.
   * The free area is #ui-middle, narrowed by the scene navigation where it overflows #ui-left (it
   * does on small screens) and by the sidebar when it is expanded over it. A panel the user
   * dragged keeps the zone size the free area gives, but sits at its stored point instead.
   */
  #dock() {
    const el = this.element;
    const rect = id => {
      const r = document.getElementById(id)?.getBoundingClientRect();
      return r?.width ? r : null;
    };
    const middle = rect("ui-middle");
    if (!el || !middle) return;
    const left = Math.max(middle.left, rect("scene-navigation")?.right ?? 0, rect("scene-controls")?.right ?? 0) + GAP;
    const right = Math.min(middle.right, rect("sidebar")?.left ?? Infinity) - GAP;
    const hotbar = rect("hotbar");
    const bottom = (hotbar ? hotbar.top : middle.bottom) - GAP;
    const zones = el.querySelector(".sensor-zones");
    if (this.vertical) {
      const chrome = el.offsetHeight - (zones?.offsetHeight ?? 0);
      const size = Math.floor(Math.min(46, (bottom - TOP_MARGIN - chrome) / 15));
      el.style.setProperty("--zone-size", `${Math.max(size, 20)}px`);
    } else {
      const padding = el.offsetWidth - (zones?.offsetWidth ?? 0);
      const size = Math.floor(Math.min(80, (right - left - padding) / 12));
      el.style.setProperty("--zone-size", `${Math.max(size, 30)}px`);
    }
    // Re-clamped on every dock, so a shrunk window pulls the panel back on screen; the stored
    // point is kept, so growing the window back returns it to where the user left it.
    const stored = game.settings.get(MODULE_ID, SETTING_SENSOR_POSITION)[this.vertical ? "vertical" : "horizontal"];
    el.classList.toggle("floating", !!stored);
    if (stored) return this.#place(stored.left, stored.top);
    if (this.vertical) {
      Object.assign(el.style, { left: `${left}px`, top: `${TOP_MARGIN}px`, bottom: "" });
    } else {
      const width = el.offsetWidth;
      Object.assign(el.style, {
        left: `${left + (right - left - width) / 2}px`,
        top: "", bottom: `${window.innerHeight - bottom}px`,
      });
    }
  }

  /** Put the panel's top-left at (left, top), kept wholly inside the viewport. */
  #place(left, top) {
    const el = this.element;
    Object.assign(el.style, {
      left: `${Math.clamp(left, 0, Math.max(0, window.innerWidth - el.offsetWidth))}px`,
      top: `${Math.clamp(top, 0, Math.max(0, window.innerHeight - el.offsetHeight))}px`,
      bottom: "",
    });
  }

  /**
   * Drag by the header to undock the panel. It is not a framed window: core's window drag does
   * not clamp to the screen, and a frame would bring a close button and the window z-stack, where
   * the sensor map could be closed or lost behind a sheet.
   */
  #onMoveStart(event) {
    const el = this.element;
    dragToMove(event, el, {
      place: (dx, dy, origin) => this.#place(origin.left + dx, origin.top + dy),
      done: () => this.#storePosition({ left: parseFloat(el.style.left), top: parseFloat(el.style.top) }),
    });
  }

  /** Remember where this client's panel sits in the current layout; null docks it again. */
  async #storePosition(point) {
    const positions = { ...game.settings.get(MODULE_ID, SETTING_SENSOR_POSITION) };
    const layout = this.vertical ? "vertical" : "horizontal";
    if (point) positions[layout] = point;
    else delete positions[layout];
    await game.settings.set(MODULE_ID, SETTING_SENSOR_POSITION, positions);
    this.#dock();
    game.modules.get(MODULE_ID).stationBar?.dock();
  }

  /**
   * GM only: a menu per ship. Made once, since this.element outlives renders and a second menu on it
   * would open twice; its delegated selector finds the ship markers each render replaces. Fixed to
   * the page, because a marker sits in a zone that clips what overflows it.
   */
  #createShipMenu() {
    const doc = el => this.scene.tokens.get(el.dataset.tokenId);
    const combat = () => game.combats.find(c => c.scene?.id === this.scene.id);
    const combatant = el => combat()?.combatants.find(c => c.tokenId === el.dataset.tokenId);
    // The player starship rolls no initiative, and without its token no station works.
    const isPlayerShip = el => doc(el) === playerShipToken(this.scene);
    const toggleDefeated = (_event, el) => combatant(el)?.toggleDefeated();
    new foundry.applications.ux.ContextMenu.implementation(this.element, ".ship[data-token-id]", [
      // The token's actor: an unlinked enemy's own sheet, not the directory's template.
      { label: loc("Panel.OpenSheet"), icon: '<i class="fa-solid fa-id-card"></i>', onClick: (_event, el) => doc(el)?.actor?.sheet.render(true) },
      { label: loc("Panel.SelectToken"), icon: '<i class="fa-solid fa-hand-pointer"></i>', onClick: (_event, el) => controlShip(doc(el)?.object, true) },
      { label: loc("Panel.ToggleHidden"), icon: '<i class="fa-solid fa-eye-slash"></i>', onClick: (_event, el) => {
        const tokenDoc = doc(el);
        tokenDoc?.update({ hidden: !tokenDoc.hidden });
      } },
      { label: loc("Panel.ReverseHeading"), icon: '<i class="fa-solid fa-right-left"></i>', visible: el => !!(doc(el) && shipHeading(doc(el))),
        onClick: (_event, el) => {
          const tokenDoc = doc(el);
          if (tokenDoc) tokenDoc.setFlag(MODULE_ID, "heading", -shipHeading(tokenDoc));
        } },
      { label: loc("Panel.AddInitiative"), icon: '<i class="fa-solid fa-dice-d20"></i>', visible: el => !!combat() && !combatant(el) && !isPlayerShip(el),
        onClick: (_event, el) => addCombatant(doc(el)) },
      // Taken out on its own turn, core passes the turn to the next combatant, as the table expects.
      { label: loc("Panel.RemoveFromInitiative"), icon: '<i class="fa-solid fa-person-running"></i>', visible: el => !!combatant(el),
        onClick: (_event, el) => combatant(el)?.delete() },
      { label: loc("Panel.MarkDefeated"), icon: '<i class="fa-solid fa-skull"></i>', visible: el => combatant(el)?.isDefeated === false, onClick: toggleDefeated },
      { label: loc("Panel.ClearDefeated"), icon: '<i class="fa-solid fa-heart-pulse"></i>', visible: el => !!combatant(el)?.isDefeated, onClick: toggleDefeated },
      { label: loc("Panel.RemoveFromBattle"), icon: '<i class="fa-solid fa-trash"></i>', visible: el => !isPlayerShip(el), onClick: (_event, el) => removeShip(doc(el)) },
    ], { jQuery: false, fixed: true,
      onOpen: () => { this.#menuOpen = true; this.#holdTooltips(); },
      // A render puts the tooltips back.
      onClose: () => { this.#menuOpen = false; this.render(); } });
  }

  /**
   * No ship marker shows a tooltip while the ship menu is open. The menu opens under the pointer, so
   * the hand's next small move re-enters the marker and core starts a fresh tooltip over the menu;
   * deactivating it when the menu opens cannot stop one that starts afterwards.
   */
  #holdTooltips() {
    for (const ship of this.element.querySelectorAll(".ship[data-tooltip-text]")) ship.removeAttribute("data-tooltip-text");
    game.tooltip.deactivate();
  }

  /** GM only: drag a ship to another zone, double-click to reverse its heading, add one by button or drop. */
  #bindGMControls() {
    // The header is the panel's drag handle, and a double-click on it docks the panel.
    const add = this.element.querySelector(".sensor-add");
    for (const type of ["pointerdown", "dblclick"]) add.addEventListener(type, event => event.stopPropagation());
    this.#bindDrop(this.element.querySelector(".sensor-zones"));
    for (const ship of this.element.querySelectorAll(".ship[data-token-id]")) {
      ship.addEventListener("pointerdown", event => this.#onDragStart(event, ship));
      ship.addEventListener("dblclick", () => {
        const tokenDoc = this.scene.tokens.get(ship.dataset.tokenId);
        const heading = tokenDoc && shipHeading(tokenDoc);
        if (heading && !this.#pick) tokenDoc.setFlag(MODULE_ID, "heading", -heading);
      });
    }
  }

  #clearDrop() {
    for (const zone of this.element.querySelectorAll(".zone.drop")) zone.classList.remove("drop");
  }

  /** An actor dropped on a zone joins the battle there. The ships' own drag is pointer events, so the two never meet. */
  #bindDrop(zones) {
    zones.addEventListener("dragover", event => {
      event.preventDefault();
      this.#clearDrop();
      event.target.closest(".zone")?.classList.add("drop");
    });
    zones.addEventListener("dragleave", event => { if (!zones.contains(event.relatedTarget)) this.#clearDrop(); });
    zones.addEventListener("drop", async event => {
      event.preventDefault();
      this.#clearDrop();
      const zone = event.target.closest(".zone");
      const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
      if (!zone || data?.type !== "Actor" || !data.uuid) return;
      const scene = this.scene;
      return openPlacement(scene, await fromUuid(data.uuid), Number(zone.dataset.zone));
    });
  }

  static async #onAddShip() {
    if (!game.user.isGM) return;
    if (this.#picker?.rendered) return this.#picker.bringToFront();
    // The scene the GM is on when they pick, not when the picker opened: it stays open.
    this.#picker = await openEnemyPicker(actor => openPlacement(this.scene, actor));
  }

  #onDragStart(event, ship) {
    if (event.button !== 0 || this.#pick) return;
    const start = { x: event.clientX, y: event.clientY };
    let dragging = false;
    let over = null;
    const move = ev => {
      if (!dragging && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < DRAG_THRESHOLD) return;
      dragging = true;
      ship.classList.add("dragging");
      this.#clearDrop();
      over = document.elementsFromPoint(ev.clientX, ev.clientY).find(n => n.matches?.(".sensor-panel .zone")) ?? null;
      over?.classList.add("drop");
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      ship.classList.remove("dragging");
      this.#clearDrop();
      if (!dragging) return;
      // The click that may follow a drag must not also target the ship.
      this.#suppressClick = true;
      setTimeout(() => this.#suppressClick = false, 0);
      const tokenDoc = this.scene.tokens.get(ship.dataset.tokenId);
      const zone = over ? Number(over.dataset.zone) : null;
      if (tokenDoc && zone !== null && zone !== shipZone(tokenDoc)) tokenDoc.setFlag(MODULE_ID, "zone", zone);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  /**
   * Target the ship's token for this user, so the system's attacks apply to it. Ctrl (Cmd on macOS)
   * controls it instead, without panning to the dock: the system's Damage button applies to
   * controlled tokens. Ship tokens have no vision, so controlling one never narrows the GM's view.
   */
  static #onTarget(event, target) {
    // A click that chose an area has already ended the pick when it gets here.
    if (this.#suppressClick || this.element.classList.contains("picking")) return;
    const token = this.scene.tokens.get(target.dataset.tokenId)?.object;
    if (!token) return;
    if (event.ctrlKey || event.metaKey) return token.isOwner && controlShip(token, !event.shiftKey);
    // A defeated ship is out of the fight: a plain click passes it by, Shift+click still targets it.
    if (target.classList.contains("defeated") && !event.shiftKey) return;
    token.setTarget(true, { releaseOthers: !event.shiftKey });
  }
}

/**
 * Ask where and how an enemy starship or a hazard joins the running battle, then add it. Zone and
 * heading are the GM's ruling, so nothing is added without asking.
 * @param {Scene} scene
 * @param {Actor} actor
 * @param {number} [zone]  0-based; without one, the end of the sensor map farther from the player starship
 */
async function openPlacement(scene, actor, zone) {
  if (!scene?.getFlag(MODULE_ID, "sensor")) return;
  if (!isEnemy(actor)) return ui.notifications.warn(loc("Dialog.OnlyEnemies"));
  const player = playerShipToken(scene);
  const count = sensorZones(scene);
  // From the + button there is no zone: a reinforcement arrives at the end of the map farther from
  // the player starship (the end it is heading to when it sits exactly in the middle), never in its
  // own zone, where there is no ahead or behind and every weapon is in range at once.
  if (zone === undefined && player) {
    const last = count - 1, at = shipZone(player);
    zone = at > last - at || (at === last - at && shipHeading(player) < 0) ? 0 : last;
  }
  zone ??= 0;
  const hazard = isStarshipHazard(actor);
  const combat = game.combats.find(c => c.scene?.id === scene.id);
  const option = (value, label) => `<option value="${value}"${value === headingToPlayer(scene, zone) ? " selected" : ""}>${label}</option>`;
  const [ahead, back] = count === 15 ? ["▼", "▲"] : ["▶", "◀"];
  const data = await DialogV2.input({
    window: { title: loc("Panel.AddTitle", { name: actor.name }) },
    classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark", "create-starship", "add-ship"],
    position: { width: 360 },
    content: `<div class="form-group"><label>${loc("Panel.AddZone", { count })}</label>
        <input type="number" class="sf-input" name="zone" value="${zone + 1}" min="1" max="${count}" step="1" autofocus></div>`
      + (hazard ? "" : `<div class="form-group"><label>${loc("Panel.AddHeading")}</label>
        ${selectField("heading", option(1, ahead) + option(-1, back))}</div>`)
      + switchField("hidden", loc("Panel.AddHidden"), false)
      + (combat ? switchField("combatant", loc("Panel.AddInitiative"), true) : "")
      + (combat?.started ? switchField("roll", loc("Panel.AddRoll"), true) : ""),
    ok: { label: "SF2E-SBATTLE.Panel.AddButton", icon: "fa-solid fa-plus", class: "sf-btn is-primary", callback: (_event, button) => formValues(button.form) },
    render: (_event, dialog) => {
      bindSwitches(dialog.element);
      // The heading keeps facing the player starship as the zone changes, until the GM picks one.
      const select = dialog.element.querySelector("[name=heading]");
      select?.addEventListener("change", () => { select.dataset.edited = "true"; });
      dialog.element.querySelector("[name=zone]").addEventListener("input", event => {
        if (select && !select.dataset.edited) select.value = headingToPlayer(scene, Number(event.target.value) - 1);
      });
    },
  });
  if (!data) return;
  return addToBattle(scene, { uuid: actor.uuid, zone: Number(data.zone) - 1, heading: Number(data.heading) || undefined,
    hidden: data.hidden, combatant: !!data.combatant, roll: !!data.roll });
}

/** Delete a ship's token, and with it (core) its combatant, once the GM has confirmed what is lost. */
async function removeShip(tokenDoc) {
  const yes = tokenDoc && await DialogV2.confirm({
    window: { title: loc("Panel.RemoveTitle") },
    classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark", "create-starship"],
    content: `<p>${loc("Panel.RemoveConfirm", { name: escapeHTML(tokenDoc.name) })}</p>`,
    yes: { label: "SF2E-SBATTLE.Panel.RemoveButton", icon: "", class: "sf-btn is-primary" },
    no: { label: "SF2E-SBATTLE.Dialog.Keep", icon: "", class: "sf-btn" },
  });
  if (yes) return tokenDoc.delete();
}

/** Control a ship's token. Core controls only on the active layer, so the Tokens layer is activated first. */
function controlShip(token, releaseOthers) {
  if (!token) return false;
  if (!canvas.tokens.active) canvas.tokens.activate();
  return token.control({ releaseOthers });
}

/* -------------------------------------------- */

// Through syncSensorPanel, not a bare render: a render queued while the viewed scene is being
// deleted runs after the canvas has no scene, and then the panel closes instead.
const debouncedRender = foundry.utils.debounce(() => {
  if (game.modules.get(MODULE_ID).sensorPanel?.rendered) syncSensorPanel();
}, 50);

/** Show the panel when the viewed scene has a sensor map, close it otherwise. */
export function syncSensorPanel() {
  const module = game.modules.get(MODULE_ID);
  if (!canvas.scene?.getFlag(MODULE_ID, "sensor")) return module.sensorPanel?.close();
  module.sensorPanel ??= new SensorPanel();
  return module.sensorPanel.render({ force: true });
}

const onViewedScene = doc => doc.parent?.id === canvas.scene?.id;

export function registerSensorHooks() {
  // A per-screen preference: the GM's and each player's screens differ, so not the scene or the user.
  Hooks.once("init", () => game.settings.register(MODULE_ID, SETTING_SENSOR_POSITION, {
    scope: "client", config: false, type: Object, default: {},
  }));
  Hooks.on("canvasReady", syncSensorPanel);
  // Deleting the viewed scene tears the canvas down to blank and no canvasReady follows.
  Hooks.on("canvasTearDown", (_canvas, { nextScene }) => {
    if (!nextScene) game.modules.get(MODULE_ID).sensorPanel?.close();
  });

  Hooks.on("updateScene", (scene, changes) => {
    if (changes.flags?.[MODULE_ID] === undefined) return;
    if (changes.flags[MODULE_ID].sensor?.zones !== undefined) clampZones(scene);
    if (scene.id === canvas.scene?.id) syncSensorPanel();
  });

  Hooks.on("createToken", doc => { if (onViewedScene(doc)) debouncedRender(); });
  Hooks.on("deleteToken", doc => { if (onViewedScene(doc)) debouncedRender(); });
  Hooks.on("updateToken", (doc, changes) => {
    if (!onViewedScene(doc)) return;
    if (changes.flags?.[MODULE_ID] !== undefined || "hidden" in changes) debouncedRender();
  });
  Hooks.on("updateActor", actor => {
    if (!isStarship(actor) || !canvas.scene) return;
    if (sensorTokens(canvas.scene).some(t => t.actor === actor || t.actorId === actor.id)) debouncedRender();
  });
  Hooks.on("updateCombat", debouncedRender);
  Hooks.on("deleteCombat", debouncedRender);
  // Marking a combatant defeated updates the combatant, not the combat.
  for (const hook of ["createCombatant", "updateCombatant", "deleteCombatant"]) Hooks.on(hook, debouncedRender);
  Hooks.on("targetToken", user => { if (user.isSelf) debouncedRender(); });
}

/**
 * A smaller sensor map pulls every ship beyond its last zone back onto it. Runs once, on the
 * active GM, because updateScene fires on every client.
 */
function clampZones(scene) {
  if (!game.users.activeGM?.isSelf) return;
  const last = sensorZones(scene) - 1;
  const updates = sensorTokens(scene)
    .filter(t => shipZone(t) > last)
    .map(t => ({ _id: t.id, [`flags.${MODULE_ID}.zone`]: last }));
  if (updates.length) scene.updateEmbeddedDocuments("Token", updates);
}
