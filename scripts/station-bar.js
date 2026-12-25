/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import { MODULE_ID, TOOLKIT_ID, BATTLE_STATION, STATION_ICONS, STRIKE_RANGE, SETTING_BAR_POSITION, SETTING_SENSOR_POSITION } from "./constants.js";
import {
  stationLabel, stationName, loc, zones, signed, dragToMove, clearStaleTooltip, selectField, switchField, bindSwitches, formValues,
  chatCard,
} from "./helpers.js";
import { isStarship, starshipData, stationGrade } from "./starship.js";
import { helmedStations, stationCrew } from "./helming.js";
import {
  STATION_ACTIONS, ROLL_OPTION, actsOn, blocksFor, splitBlocks, reasonsText, gradeReached, sceneCombat, openingCombat, starshipToken,
  statisticOf, modelName, identifiedTypes, actionLabel, gradeLabel, turnOf,
} from "./station-actions.js";
import { gunneryStrike, fireWeapon, fireBlocks, rollStrike, weaponStats, NOT_READY } from "./gunnery.js";
import { areaAction, areaLabel, enemyArea, enemyAreaFire, weaponArea } from "./area-fire.js";
import { boostSpent, spendBoost, postEnemyAction, enemyActions, takeEnemyAction } from "./enemy-actions.js";
import { sensorZones, shipZone, shipHeading, zoneDistance, playerShipToken, legalAreas } from "./sensor.js";
import { addCrew, isEnemy, isStarshipHazard } from "./battle-scene.js";
import { crewCandidates } from "./battle-dialog.js";
import { postRoutine } from "./hazards.js";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;
const { escapeHTML } = foundry.utils;

const GAP = 8;  // px between the bar and the interface around it
// A Shift released in another window never sends its keyup, hence the blur.
const SHIFT_EVENTS = ["keydown", "keyup", "blur"];

/** The sensor panel's layout: a place beside the tall panel would cover the wide one. */
const barLayout = () => game.modules.get(MODULE_ID).sensorPanel?.vertical ? "vertical" : "horizontal";

/** Crew tokens on a scene that helm a station. */
const helmingTokens = scene => scene.tokens.filter(t => !isStarship(t.actor) && helmedStations(t).length);

/**
 * Tokens whose helmed stations this user sees: a player's owned ones; for a GM, their controlled
 * tokens plus the one chosen in "View as" ("turn": the current combatant). A GM owns every token,
 * and showing every station would bury the ones they act for. Controlling a crew token to see its
 * bar would black out the rest of the deck (the token's vision), hence the choice without control.
 */
function crewTokens(scene, viewAs = "turn") {
  if (!game.user.isGM) return scene.tokens.filter(t => t.isOwner);
  const controlled = canvas.tokens.controlled.map(t => t.document).filter(t => t.parent === scene);
  const helming = helmingTokens(scene);
  const chosen = viewAs === "turn"
    ? helming.find(t => t.id === game.combat?.combatant?.tokenId)
    : helming.find(t => t.uuid === viewAs);
  return [...new Set([...controlled, chosen].filter(Boolean))];
}

/** The user's one target, which station actions aim at; none when they have several. */
function userTarget() {
  return game.user.targets.size === 1 ? game.user.targets.first().document : null;
}

/**
 * The gunnery's weapon and one Strike button per MAP variant, as on a character sheet. The buttons
 * carry fireBlocks' reasons before the click (range, heading, target); the bar re-renders on every
 * input it reads. Firing checks them again, as the fallback. A GM's buttons stay live over guards
 * alone, as a station action's. An area weapon has its Area Fire there instead, which is a station
 * action: the bar puts that button in this row.
 */
function weaponView(token, starship, station) {
  const weapon = station.weapon;
  if (!weapon) return { missing: loc("Bar.NoWeapon") };
  const strike = gunneryStrike(token.actor, station);
  const { dice } = weaponStats(starship, station);
  const type = CONFIG.PF2E.damageTypes[weapon.damageType];
  // A cone or a line is as long as the range, so only a burst says both.
  const reach = !weapon.area ? zones(weapon.range)
    : [weapon.area.type === "burst" ? zones(weapon.range) : "", areaLabel(weaponArea(weapon))].filter(Boolean).join(" · ");
  const named = {
    name: weapon.name,
    stats: `${dice}${weapon.die} ${type ? game.i18n.localize(type).toLowerCase() : weapon.damageType}`
      + ` · ${reach}${weapon.ordnance ? ` · ${loc("Bar.Ordnance")}` : ""}`,
  };
  if (weapon.area) return named;
  const blocks = fireBlocks({ token, starship, station });
  const { strict, guard } = splitBlocks(blocks);
  const notReady = loc(NOT_READY);
  return {
    ...named,
    variants: strike?.variants.map((v, index) => ({ index, label: index ? v.label : loc("Bar.StrikeVariant", { variant: v.label }) })) ?? [],
    // Said on its own line only when no other block hides it, and never twice.
    notReady: blocks.length === 1 && blocks[0].reason === notReady ? notReady : "",
    disabled: strict.length > 0 || (guard.length > 0 && !game.user.isGM),
    overridable: game.user.isGM && !strict.length && guard.length > 0,
    advised: blocks.length > 0 && !strict.length && !guard.length,
    fixable: stoppedByFault(blocks),
    tooltip: reasonsText(blocks), blocks,
  };
}

/**
 * The blocks a group's line under its buttons says, from every action's: at most two reasons, the ones
 * that stop the most actions first. It names no action, because each button's tooltip answers "why
 * this one", and leaves out the malfunction, which the header's chip says.
 */
function lineBlocks(entries) {
  const byReason = new Map();  // reason → { block, the number of actions it stops }, in first-seen order
  for (const blocks of entries) {
    for (const [reason, block] of new Map(blocks.map(b => [b.reason, b]))) {
      const seen = byReason.get(reason);
      if (seen) seen.stops++;
      else byReason.set(reason, { block, stops: 1 });
    }
  }
  byReason.delete(loc("Reasons.Malfunctioning"));
  return [...byReason.values()].sort((a, b) => b.stops - a.stops).slice(0, 2).map(r => r.block);
}

/** Whether repairing the station is all it takes: its malfunction stops the action, and nothing the crew cannot clear does. */
const stoppedByFault = blocks => blocks.some(b => b.reason === loc("Reasons.Malfunctioning")) && blocks.every(b => b.fixable);

/** What the starship recorded about the targeted starship's model with Scan Target, shown before any roll. */
function recordedLine(starship, target) {
  if (!target || !isStarship(target.actor)) return "";
  const model = modelName(target);
  const types = identifiedTypes(starship, model);
  if (!types) return "";
  return loc("Bar.Recorded", { model, types: types.length ? types.map(stationLabel).join(", ") : loc("Bar.RecordedNone") });
}

/**
 * GM only: the enemy starship or starship hazard whose turn it is, else the first controlled one (a
 * starship before a hazard), as its sensor token. What it does goes on the bar, so its turn needs
 * neither its sheet nor a drag. One token for both kinds: a starship still selected from its own turn
 * would otherwise hide the hazard acting now.
 */
function enemyToken(scene) {
  if (!game.user.isGM || !scene) return null;
  const onMap = t => !!t && shipZone(t) !== null && isEnemy(t.actor);
  const current = game.combat?.scene?.id === scene.id ? scene.tokens.get(game.combat.combatant?.tokenId) : null;
  if (onMap(current)) return current;
  const controlled = canvas.tokens.controlled.map(t => t.document).filter(t => t.parent === scene && onMap(t));
  return controlled.find(t => isStarship(t.actor)) ?? controlled[0] ?? null;
}

/**
 * The hazard's group: its routine, Strikes and abilities. The routine's text decides, not isComplex:
 * a simple hazard can have one too (Drift Beacon Malfunction), and one without says that it only reacts.
 */
function hazardGroup() {
  const hazard = enemyToken(canvas.scene);
  if (!isStarshipHazard(hazard?.actor)) return null;
  const { actor } = hazard;
  return {
    tokenUuid: hazard.uuid, title: hazard.name,
    current: hazard.id === game.combat?.combatant?.tokenId,
    routine: !!actor.system.details.routine?.trim(),
    // The index is the one in the actor's list, which #onEnemyStrike reads. No range: only a
    // starship's sheet has a field to set one.
    strikes: actor.system.actions.flatMap((a, index) => a.type === "strike"
      ? [{ index, label: a.label, variants: a.variants.map((v, n) => ({ n, label: v.label })) }] : []),
    abilities: actor.itemTypes.action.map(i => ({ id: i.id, name: i.name })),
  };
}

/**
 * Why the enemy cannot Strike the GM's target with a weapon of this range, in zones, or null: the
 * gunnery's checks (fireBlocks) for target and range. Ordnance and heading are not checked: the
 * enemy's Strikes are the system's own, with no ordnance field.
 */
function enemyStrikeBlock(enemy, range) {
  const targets = [...game.user.targets];
  if (targets.length !== 1) return loc("Reasons.TargetOne");
  const target = targets[0].document;
  if (target.parent !== enemy.parent || shipZone(target) === null) return loc("Reasons.TargetOffMap");
  if (target === enemy) return loc("Reasons.TargetOther");
  const distance = zoneDistance(shipZone(enemy), shipZone(target));
  return distance > range ? loc("Reasons.OutOfRange", { distance: zones(distance), range }) : null;
}

/**
 * Centre the view on a crew token, lifted by half the bar's height so the token sits above the bar
 * rather than under it: stations are often at the bottom of the interior.
 */
function focusToken(token) {
  if (!token || token.parent !== canvas.scene) return;
  const { x, y } = token.getCenterPoint();
  const bar = game.modules.get(MODULE_ID).stationBar?.element;
  const scale = canvas.stage.scale.x;
  // Docked, the bar sits at the bottom centre: lift the token by half the bar's height.
  if (!bar?.classList.contains("floating")) return canvas.animatePan({ x, y: y + (bar?.offsetHeight ?? 0) / 2 / scale });
  // Floating, the token goes to the viewport's centre, moved off the bar when the bar covers it:
  // vertically, because the bar is wider than it is tall, past the nearer edge by the token's
  // half-height on screen (its placeable's, or a grid square before it is drawn) and a gap.
  const r = bar.getBoundingClientRect();
  const cx = window.innerWidth / 2, cy = window.innerHeight / 2;
  const covers = cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom;
  const margin = (token.object?.h ?? canvas.grid.size) * scale / 2 + GAP;
  const shift = !covers ? 0 : cy - r.top < r.bottom - cy ? -(cy - r.top + margin) : r.bottom - cy + margin;
  return canvas.animatePan({ x, y: y - shift / scale });
}

/** Asks, then docks this client's sensor panel and station bar again: a way back for a bar or a panel lost off screen. */
class ResetHudDialog extends DialogV2 {
  constructor(options = {}) {
    super(foundry.utils.mergeObject({
      window: { title: "SF2E-SBATTLE.Settings.ResetHud.Name" },
      classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark"],
      content: `<p>${loc("Settings.ResetHud.Confirm")}</p>`,
      buttons: [
        { action: "reset", label: "SF2E-SBATTLE.Settings.ResetHud.Label", icon: "fa-solid fa-arrows-to-dot", class: "sf-btn is-primary", default: true, callback: resetHud },
        { action: "cancel", label: "Cancel", class: "sf-btn" },
      ],
    }, options));
  }
}

async function resetHud() {
  await game.settings.set(MODULE_ID, SETTING_SENSOR_POSITION, {});
  await game.settings.set(MODULE_ID, SETTING_BAR_POSITION, {});
  const module = game.modules.get(MODULE_ID);
  // The panel docks on render; the bar docks above a docked horizontal panel, so it goes second.
  await module.sensorPanel?.render();
  module.stationBar?.dock();
}

/** Station groups this player's client has already been brought to, this session. */
const focused = new Set();

/** Every [token, helmed station] pair this user gets a group for on the viewed scene. */
function helmGroups(viewAs) {
  const scene = canvas.scene;
  if (!scene) return [];
  return crewTokens(scene, viewAs).flatMap(token => helmedStations(token).map(h => ({ token, ...h })));
}

/**
 * The station action bar: one group per station the user's tokens helm, one button per action.
 * Docked bottom-centre above the hotbar (or above the horizontal sensor panel), never on the canvas.
 */
export class StationActionBar extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-station-bar`,
    classes: [MODULE_ID, TOOLKIT_ID, "station-bar"],
    window: { frame: false, positioned: false },
    actions: {
      stationAction: StationActionBar.#onAction, step: StationActionBar.#onStep, fire: StationActionBar.#onFire,
      enemyStrike: StationActionBar.#onEnemyStrike, enemyArea: StationActionBar.#onEnemyArea, enemyStep: StationActionBar.#onEnemyStep,
      enemyMove: StationActionBar.#onEnemyMove, enemyTurn: StationActionBar.#onEnemyTurn,
      enemyAction: StationActionBar.#onEnemyAction,
      enemyAbility: StationActionBar.#onEnemyAbility, hazardRoutine: StationActionBar.#onHazardRoutine, focusStation: StationActionBar.#onFocus,
      toggleGroup: StationActionBar.#onToggleGroup,
      otherAction: StationActionBar.#onOtherAction,
      addCrew: StationActionBar.#onAddCrew, removeCrew: StationActionBar.#onRemoveCrew,
    },
  };

  static PARTS = { groups: { template: `modules/${MODULE_ID}/templates/station-bar.hbs` } };

  /** Boost Thrusters distance chosen per group, kept across re-renders. */
  #zones = new Map();
  /** Skill and DC chosen per group and action for actions the crew member rolls. */
  #choices = new Map();
  #observer;
  /** The GM's "View as": "turn" or a crew token's uuid, kept while the bar lives. */
  #viewAs = "turn";
  /** Groups this player opened out of turn, kept across re-renders. */
  #opened = new Set();
  /** Marks the bar while Shift is held; a blur carries no shiftKey, so it always clears the mark. */
  #armShift = event => this.element?.classList.toggle("shift-armed", !!event.shiftKey);

  /** @override */
  async _prepareContext(options) {
    const target = userTarget();
    let viewAs = null;
    if (game.user.isGM && canvas.scene) {
      const helming = helmingTokens(canvas.scene);
      // A chosen crew member who left their station falls back to the current turn.
      if (!helming.some(t => t.uuid === this.#viewAs)) this.#viewAs = "turn";
      viewAs = [{ value: "turn", label: loc("Bar.CurrentTurn"), selected: this.#viewAs === "turn" },
        ...helming.map(t => ({
          value: t.uuid, selected: t.uuid === this.#viewAs,
          label: `${t.name} — ${helmedStations(t).map(h => stationName(h.station, starshipData(h.starship).stations)).join(", ")}`,
        }))];
    }
    const groups = helmGroups(this.#viewAs).map(({ token, region, starship, station }) => {
      const scene = token.parent;
      const ctx = { token, scene, starship, station, target,
        shipToken: starshipToken(scene, starship), combat: sceneCombat(scene), opening: openingCombat(scene) };
      const key = `${token.uuid}|${station.id}`;
      const speed = Number(starshipData(starship).speed) || 0;
      const actions = [];
      // Every action's reasons, for the line under the buttons.
      const entries = [];
      for (const [id, def] of Object.entries(STATION_ACTIONS)) {
        if (!actsOn(def, station.type) || def.requires?.(ctx)) continue;
        // An action above the station's grade is absent for the crew, who cannot clear it; a GM sees
        // it as an override.
        const aboveGrade = !gradeReached(def, station, starship);
        if (aboveGrade && !game.user.isGM) continue;
        const blocks = blocksFor(id, ctx);
        // An action above grade stays off the group's line, which the crew reads too: on a low-level
        // starship its grade reason would sit there all battle. Its tooltip has it all.
        if (!aboveGrade) entries.push(blocks);
        const { strict, guard } = splitBlocks(blocks);
        // A GM's button stays live over guards alone: a plain click explains, Shift+click overrides.
        // A strict block stops it for everyone, and a guard stops a player.
        const overridable = game.user.isGM && !strict.length && guard.length > 0;
        const disabled = strict.length > 0 || (guard.length > 0 && !game.user.isGM);
        // Only advisory warnings: the button runs on a plain click and carries a warning mark.
        const advised = !!blocks.length && !strict.length && !guard.length;
        const zones = def.stepper === "zones" ? Math.clamp(this.#zones.get(key) ?? speed, 1, Math.max(speed, 1)) : null;
        // While initiative is rolled, an opening action is one free button instead of its ◆ ones.
        const opening = !!(ctx.opening && def.opening);
        const taken = opening && blocks.some(b => b.reason === loc("Reasons.OpeningTaken"));
        for (const cost of opening ? [null] : [def.cost].flat()) {
          actions.push({
            id, label: actionLabel(def), cost: opening ? loc(taken ? "Bar.Used" : "Bar.Free") : "◆".repeat(cost), opening,
            actions: !opening && Array.isArray(def.cost) ? cost : null,
            disabled, overridable, advised, fixable: stoppedByFault(blocks), tooltip: reasonsText(blocks),
            stepper: zones !== null ? { zones, fewer: !disabled && zones > 1, more: !disabled && zones < speed } : null,
            ...(def.roll || def.skills ? this.#choicesFor(key, id, def, ctx) : {}),
          });
        }
      }
      const crew = stationCrew(region).length;
      const weapon = station.type === "gunnery" ? weaponView(token, starship, station) : null;
      // The --pending edge only when the crew can clear all the line says.
      if (weapon?.name && station.weapon.area) {
        const [fire] = actions.splice(actions.findIndex(a => a.id === "areaFire"), 1);
        const dc = areaAction(token.actor, station)?.statistic.dc.value;
        weapon.areaFire = { ...fire, cost: dc ? `${fire.cost} (${loc("Bar.DC", { dc })})` : fire.cost };
      } else if (weapon?.name) entries.unshift(weapon.notReady ? [] : weapon.blocks);
      const said = lineBlocks(entries);
      return {
        tokenUuid: token.uuid, stationId: station.id, key,
        title: stationName(station, starshipData(starship).stations),
        ship: starship.name,
        grade: gradeLabel(stationGrade(station.type, starship.system.details.level.value)),
        malfunctioning: !!station.malfunctioning,
        // What Generate Shields works on, beside the button that changes it.
        shields: station.type === "generator"
          ? { value: starship.system.attributes.hp.temp ?? 0, max: Number(starshipData(starship).shieldMax) || 0 } : null,
        who: token.name,
        actions,
        // A magic conduit or drone console has no action the module runs yet: say so rather than show nothing.
        empty: !actions.length && station.type !== "gunnery",
        weapon,
        // The scanners' record follows the target, so its line is reserved like the reason's.
        scanners: station.type === "scanners",
        recorded: station.type === "scanners" ? recordedLine(starship, target) : "",
        reason: reasonsText(said), fixable: said.length > 0 && said.every(b => b.fixable),
        crewWarning: crew > 1
          ? loc("Bar.CrewWarning", { count: crew }) : "",
        current: !!ctx.combat && turnOf(ctx.combat, token),
        started: !!ctx.combat,
      };
    });
    // A player's groups fold off turn once the combat has begun, so the bar shows the station whose
    // turn it is. Before then every group is open: the opening actions belong to no turn. A GM chooses
    // whose groups to see with "View as", so theirs never fold.
    for (const g of groups) {
      g.foldable = !game.user.isGM && groups.length > 1 && g.started && !g.current;
      g.folded = g.foldable && !this.#opened.has(g.key);
    }
    return {
      groups, viewAs, enemy: this.#enemyGroup(), hazard: hazardGroup(),
      // The roster is changed on a battle scene only; an interior has none.
      roster: viewAs && playerShipToken(canvas.scene) ? { remove: this.#viewAs !== "turn" } : null,
    };
  }

  /** GM only: put a late crew member on a station. The bar then follows them by itself. */
  static async #onAddCrew() {
    const scene = canvas.scene;
    const ship = playerShipToken(scene)?.actor;
    if (!game.user.isGM || !ship) return;
    const aboard = new Set(scene.tokens.map(t => t.actorId));
    // The party first, then every other player's character: a guest is one of those.
    const candidates = [...new Set([...crewCandidates(), ...game.actors.filter(a => a.isOfType("character") && a.hasPlayerOwner)])]
      .filter(a => !aboard.has(a.id));
    if (!candidates.length) return ui.notifications.info(loc("Bar.AllAboard"));
    const option = (value, label) => `<option value="${value}">${escapeHTML(label)}</option>`;
    const data = await DialogV2.input({
      window: { title: loc("Bar.AddCrewTitle") },
      classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark", "create-starship"],
      position: { width: 400 },
      content: `<div class="form-group"><label>${loc("Bar.Character")}</label>
          ${selectField("actorId", candidates.map(a => option(a.id, a.name)).join(""), " autofocus")}</div>
        <div class="form-group"><label>${loc("Bar.Station")}</label>
          ${selectField("stationId", option("", loc("Dialog.NoStation")) + starshipData(ship).stations
            .map((s, _i, all) => option(s.id, stationName(s, all))).join(""))}</div>`
        + (sceneCombat(scene) ? switchField("roll", loc("Panel.AddRoll"), false) : ""),
      ok: { label: "SF2E-SBATTLE.Panel.AddButton", icon: "fa-solid fa-user-plus", class: "sf-btn is-primary", callback: (_event, button) => formValues(button.form) },
      render: (_event, dialog) => bindSwitches(dialog.element),
    });
    if (data) return addCrew(scene, { actorId: data.actorId, stationId: data.stationId || null, roll: !!data.roll });
  }

  /** GM only: take the crew member "View as" names out of the battle; core removes their combatant with the token. */
  static async #onRemoveCrew() {
    const token = game.user.isGM ? canvas.scene?.tokens.find(t => t.uuid === this.#viewAs) : null;
    const yes = token && await DialogV2.confirm({
      window: { title: loc("Bar.RemoveCrewButton") },
      classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark", "create-starship"],
      content: `<p>${loc("Bar.RemoveCrewConfirm", { name: escapeHTML(token.name) })}</p>`,
      yes: { label: "SF2E-SBATTLE.Bar.RemoveCrewButton", icon: "", class: "sf-btn is-primary" },
      no: { label: "SF2E-SBATTLE.Dialog.Keep", icon: "", class: "sf-btn" },
    });
    if (yes) return token.delete();
  }

  static #onToggleGroup(event, button) {
    const { key } = button.closest("[data-key]").dataset;
    if (!this.#opened.delete(key)) this.#opened.add(key);
    this.render();
  }

  /** The enemy starship's group: Strikes by MAP step, Boost Thrusters, Change Heading, what every enemy can do, its abilities. */
  #enemyGroup() {
    const enemy = enemyToken(canvas.scene);
    if (!isStarship(enemy?.actor)) return null;
    const actor = enemy.actor;
    const speed = Number(starshipData(actor).speed) || 0;
    const heading = shipHeading(enemy);
    // A Strike with a range set (on the enemy's sheet) is checked before the click like a gunnery's;
    // the GM may still Shift+click through, as with a station action. One without fires unchecked.
    const strikes = actor.system.actions.map((a, index) => {
      if (a.type === "area-fire") {
        const { area, range } = enemyArea(a);
        return { index, label: a.label, stats: [areaLabel(area),
          area.type === "burst" && (Number.isFinite(range) ? zones(range) : loc("Bar.NoRange"))].filter(s => s).join(" · "),
          areaFire: loc("Bar.EnemyArea", { dc: a.statistic.dc.value }) };
      }
      const range = Number(a.item?.getFlag(MODULE_ID, STRIKE_RANGE)) || null;
      return { index, label: a.label, block: range ? enemyStrikeBlock(enemy, range) : null,
        stats: range ? zones(range) : loc("Bar.NoRange"),
        // Three variants only for an attack subject to the multiple attack penalty, otherwise one.
        variants: a.variants.map((v, n) => ({ n, label: v.label })) };
    });
    return {
      tokenUuid: enemy.uuid, title: enemy.name, strikes,
      current: enemy.id === game.combat?.combatant?.tokenId,
      // One reserved line, as a station's: a reason that came and went would move the buttons. It
      // names the Strike, since an enemy often has several with different ranges.
      reason: (s => s ? loc("Bar.StrikeReason", { strike: s.label, reason: s.block }) : "")(strikes.find(s => s.block)),
      move: speed >= 1 && heading
        ? (zones => ({ zones, fewer: zones > 1, more: zones < speed, block: boostSpent(enemy) ? loc("Reasons.BoostSpent") : "" }))(
          Math.clamp(this.#zones.get(enemy.uuid) ?? speed, 1, speed))
        : null,
      canTurn: !!heading,
      actions: enemyActions(enemy),
      abilities: actor.itemTypes.action.map(i => ({ id: i.id, name: i.name })),
    };
  }

  /** The skill (and, for a roll, the DC) an action will use, and the selects to change them when there is a choice. */
  #choicesFor(key, id, def, ctx) {
    const pick = (values, chosen) => values.includes(chosen) ? chosen : values[0];
    const skills = (def.roll?.skills ?? def.skills)(ctx);
    const stat = s => statisticOf(ctx.token.actor, s);
    // Until the crew member picks one, the skill they are best at.
    const best = [...skills].sort((a, b) => (stat(b)?.mod ?? 0) - (stat(a)?.mod ?? 0))[0];
    const skill = pick(skills, this.#choices.get(`${key}|${id}|skill`) ?? best);
    const choices = [];
    if (skills.length > 1) choices.push({ name: "skill", options: skills.map(s => ({
      value: s, label: `${stat(s)?.label ?? s} ${signed(stat(s)?.mod ?? 0)}`, selected: s === skill })) });
    if (!def.roll) return { skill, choices };
    const dcs = def.roll.dcs(ctx, skill);
    const dc = Number(pick(dcs.map(d => String(d.value)), this.#choices.get(`${key}|${id}|dc`)));
    if (dcs.length > 1) choices.push({ name: "dc", options: dcs.map(d => ({
      value: d.value, label: d.bonus ? loc("Bar.DCBonus", { dc: d.value, bonus: d.bonus }) : loc("Bar.DC", { dc: d.value }), selected: d.value === dc })) });
    return { skill, dc, choices };
  }

  /** @override */
  _onFirstRender(context, options) {
    super._onFirstRender(context, options);
    // Re-dock on the next frame, after the sensor panel has re-docked from the same resize.
    this.#observer = new ResizeObserver(() => requestAnimationFrame(() => this.dock()));
    for (const id of ["ui-middle", "sidebar"]) {
      const el = document.getElementById(id);
      if (el) this.#observer.observe(el);
    }
    // Only a GM may Shift+click past a guard.
    if (game.user.isGM) for (const type of SHIFT_EVENTS) window.addEventListener(type, this.#armShift);
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    this.element.querySelector("select[data-view-as]")?.addEventListener("change", event => {
      this.#viewAs = event.target.value;
      this.render();
    });
    for (const select of this.element.querySelectorAll("select[data-choice]")) {
      select.addEventListener("change", () => {
        const key = select.closest("[data-key]").dataset.key;
        this.#choices.set(`${key}|${select.dataset.actionId}|${select.dataset.choice}`, select.value);
        this.render();
      });
    }
    // Every user moves their own screen's bar, players included. A grip of its own, because the
    // bar's rows are buttons and selects where a drag would start on a control.
    const grip = this.element.querySelector(".bar-grip");
    grip.addEventListener("pointerdown", event => this.#onMoveStart(event));
    grip.addEventListener("dblclick", () => this.#storePosition(null));
    this.dock();
    // A player starts the battle, or takes a station, looking wherever they were: bring them to it
    // once. The GM watches every station and is never panned by the bar.
    if (!game.user.isGM) {
      const fresh = context.groups.filter(g => !focused.has(g.key));
      for (const g of fresh) focused.add(g.key);
      if (fresh.length) focusToken(fromUuidSync(fresh[0].tokenUuid));
    }
    clearStaleTooltip();
  }

  /** @override */
  _onClose(options) {
    super._onClose(options);
    this.#observer?.disconnect();
    this.#observer = null;
    for (const type of SHIFT_EVENTS) window.removeEventListener(type, this.#armShift);
    clearStaleTooltip(this.element);
  }

  /**
   * Centre the bar in the free middle area, directly above the hotbar, or above the horizontal
   * sensor panel when that layout is docked there. The docked vertical panel narrows the area instead.
   * A bar the user dragged sits at its stored point instead, re-clamped on every dock so a shrunk
   * window or a taller bar stays on screen; the point is kept, so a window grown back returns it.
   */
  dock() {
    const el = this.element;
    const rect = id => {
      const r = document.getElementById(id)?.getBoundingClientRect();
      return r?.width ? r : null;
    };
    const middle = rect("ui-middle");
    if (!el || !middle) return;
    const stored = game.settings.get(MODULE_ID, SETTING_BAR_POSITION)[barLayout()] ?? {};
    const floating = Number.isFinite(stored.left) && Number.isFinite(stored.bottom);
    el.classList.toggle("floating", floating);
    if (floating) {
      // The docked width limits do not apply; the viewport's do.
      el.style.maxWidth = `${window.innerWidth - 2 * GAP}px`;
      return this.#place(stored.left, stored.bottom);
    }
    // A panel the user dragged away no longer shares the free area: the bar ignores it.
    const panelEl = document.getElementById(`${MODULE_ID}-sensor-panel`);
    const panel = panelEl?.classList.contains("floating") ? null : rect(`${MODULE_ID}-sensor-panel`);
    const vertical = !!panel && panelEl.classList.contains("vertical");
    const left = Math.max(middle.left, rect("scene-navigation")?.right ?? 0, rect("scene-controls")?.right ?? 0,
      vertical ? panel.right : 0) + GAP;
    // Chat pop-ups are not measured: the bar sits above their column (station-bar.css), because
    // narrowing it around each pop-up re-wrapped and moved every button under the GM's cursor.
    const right = Math.min(middle.right, rect("sidebar")?.left ?? Infinity) - GAP;
    const floor = panel && !vertical ? panel.top : rect("hotbar")?.top ?? middle.bottom;
    el.style.maxWidth = `${Math.max(right - left, 0)}px`;
    Object.assign(el.style, {
      left: `${left + Math.max(0, (right - left - el.offsetWidth) / 2)}px`,
      bottom: `${window.innerHeight - floor + GAP}px`,
    });
  }

  /** Put the bar's bottom-left at (left, bottom from the viewport's bottom), wholly inside the viewport. */
  #place(left, bottom) {
    const el = this.element;
    // The rect, not offsetWidth: the bar's width is fractional, and a rounded-down width left it
    // a fraction of a pixel past the right edge.
    const { width, height } = el.getBoundingClientRect();
    Object.assign(el.style, {
      left: `${Math.clamp(left, 0, Math.max(0, window.innerWidth - width))}px`,
      bottom: `${Math.clamp(bottom, 0, Math.max(0, window.innerHeight - height))}px`,
    });
  }

  /** Drag by the grip to undock the bar; it keeps its bottom edge, as docked. */
  #onMoveStart(event) {
    const el = this.element;
    dragToMove(event, el, {
      place: (dx, dy, origin) => {
        // Undocked from the first move, so the bar takes its floating width under the pointer
        // rather than widening, and being pushed back on screen, when it is dropped.
        el.style.maxWidth = `${window.innerWidth - 2 * GAP}px`;
        this.#place(origin.left + dx, window.innerHeight - origin.bottom - dy);
      },
      done: () => this.#storePosition({ left: parseFloat(el.style.left), bottom: parseFloat(el.style.bottom) }),
    });
  }

  /** Remember where this client's bar sits beside the current panel layout; null docks it again. */
  async #storePosition(point) {
    const positions = { ...game.settings.get(MODULE_ID, SETTING_BAR_POSITION) };
    if (point) positions[barLayout()] = point;
    else delete positions[barLayout()];
    await game.settings.set(MODULE_ID, SETTING_BAR_POSITION, positions);
    this.dock();
  }

  /** Send one station action to the GM. The GM's handler validates it and answers. */
  static async #onAction(event, button) {
    const group = button.closest("[data-station-id]");
    const def = STATION_ACTIONS[button.dataset.id];
    const data = {};
    if (button.dataset.overridable) {
      if (!event.shiftKey) return ui.notifications.info(loc("Bar.ShiftOverride", { reason: button.dataset.reasons }));
      data.override = true;
    }
    if (button.dataset.opening) data.opening = true;
    if (button.dataset.actions) data.actions = Number(button.dataset.actions);
    if (def?.stepper === "zones") data.zones = Number(group.querySelector(".stepper-value")?.dataset.zones);
    if (def?.skills) data.skill = button.dataset.skill;
    if (def?.target) data.targetUuid = userTarget()?.uuid ?? null;
    if (def?.area) {
      // Unlike any other choice, an area can be out of reach while the button is not blocked.
      if (event.shiftKey && game.user.isGM) data.override = true;
      const area = await pickWeaponArea(group.dataset, !!data.override);
      if (!area) return;
      Object.assign(data, area);
    }
    button.disabled = true;
    if (def?.roll) {
      data.messageId = await rollForAction(fromUuidSync(group.dataset.tokenUuid), def, button.dataset.skill,
        Number(button.dataset.dc));
      // The roll dialog was closed: nothing to send.
      if (!data.messageId) return this.render();
    }
    await sendStationAction({ action: button.dataset.id, tokenUuid: group.dataset.tokenUuid,
      stationId: group.dataset.stationId, data });
    // A refusal changes no document, so nothing else would re-enable the button.
    this.render();
  }

  /** An action the module does not run, on record in chat. Never blocked: the GM rules on it at the table. */
  static async #onOtherAction(_event, button) {
    const { tokenUuid, stationId } = button.closest("[data-station-id]").dataset;
    const token = fromUuidSync(tokenUuid);
    const helmed = token && helmedStations(token).find(h => h.station.id === stationId);
    if (helmed) return postOtherAction(token, helmed.station);
  }

  /** Strike on the gunner's own client: the system's attack card takes it from there. */
  static async #onFire(event, button) {
    if (button.dataset.overridable && !event.shiftKey) {
      return ui.notifications.info(loc("Bar.ShiftOverride", { reason: button.dataset.reasons }));
    }
    const group = button.closest("[data-station-id]");
    const token = fromUuidSync(group.dataset.tokenUuid);
    const helmed = token && helmedStations(token).find(h => h.station.id === group.dataset.stationId);
    if (!helmed) return;
    await fireWeapon({ token, starship: helmed.starship, station: helmed.station, variant: Number(button.dataset.variant), event,
      override: !!button.dataset.overridable });
  }

  // The enemy's buttons are the GM's own: rolls on this client and flag writes on the token, as the
  // sensor panel's drag already is. Nothing goes through the station query.
  static #enemyOf(button) {
    const token = fromUuidSync(button.closest("[data-enemy-uuid]")?.dataset.enemyUuid);
    return game.user.isGM && token?.documentName === "Token" ? token : null;
  }

  static async #onEnemyStrike(event, button) {
    const token = StationActionBar.#enemyOf(button);
    if (!token) return;
    if (button.dataset.overridable && !event.shiftKey) {
      return ui.notifications.info(loc("Bar.ShiftOverride", { reason: button.dataset.reasons }));
    }
    const strike = token.actor?.system.actions[Number(button.dataset.index)];
    if (!strike) return;
    return rollStrike(strike.variants[Number(button.dataset.variant)],
      { token, event, reasons: button.dataset.overridable ? button.dataset.reasons : "" });
  }

  static async #onEnemyArea(event, button) {
    const token = StationActionBar.#enemyOf(button);
    const action = token?.actor?.system.actions[Number(button.dataset.index)];
    if (action?.type !== "area-fire") return;
    const { area, range } = enemyArea(action);
    const all = event.shiftKey;
    const choice = await game.modules.get(MODULE_ID).sensorPanel?.pickArea({ area, origin: token, title: action.label, range, all });
    if (!choice) return;
    // Shift offers every area: only one past the range is something the GM set aside.
    const legal = legalAreas(area, { origin: shipZone(token), range }, sensorZones(token.parent))
      .some(a => (a.direction ?? a.border) === (choice.direction ?? choice.border));
    return enemyAreaFire({ token, action, choice,
      note: legal ? "" : loc("Chat.GMOverride", { reasons: loc("Reasons.AreaOutOfRange") }) });
  }

  static #onEnemyStep(event, button) {
    const token = StationActionBar.#enemyOf(button);
    if (!token) return;
    const value = button.closest("[data-enemy-uuid]").querySelector(".stepper-value");
    this.#zones.set(token.uuid, Number(value.dataset.zones) + Number(button.dataset.delta));
    this.render();
  }

  static async #onEnemyMove(event, button) {
    const token = StationActionBar.#enemyOf(button);
    if (!token) return;
    if (button.dataset.overridable && !event.shiftKey) {
      return ui.notifications.info(loc("Bar.ShiftOverride", { reason: button.dataset.reasons }));
    }
    const chosen = Number(button.closest("[data-enemy-uuid]").querySelector(".stepper-value")?.dataset.zones) || 0;
    const from = shipZone(token);
    const to = Math.clamp(from + chosen * shipHeading(token), 0, sensorZones(token.parent) - 1);
    if (to === from) return;
    // Off until the bar renders again, and spent before the move: that render follows either write, and a
    // quick second click would otherwise find a live button.
    button.disabled = true;
    await spendBoost(token);
    await token.setFlag(MODULE_ID, "zone", to);
    return postEnemyAction(token, { title: loc("Actions.boostThrusters"), icon: STATION_ICONS.pilot, cost: 1,
      text: loc("Chat.Boost", { starship: token.name, distance: zones(Math.abs(to - from)) }), reasons: button.dataset.reasons });
  }

  static async #onEnemyTurn(event, button) {
    const token = StationActionBar.#enemyOf(button);
    const heading = token && shipHeading(token);
    if (!heading) return;
    button.disabled = true;
    await token.setFlag(MODULE_ID, "heading", -heading);
    return postEnemyAction(token, { title: loc("Actions.changeHeading"), icon: STATION_ICONS.pilot, cost: 1,
      text: loc("Chat.Heading", { starship: token.name }) });
  }

  static async #onEnemyAction(event, button) {
    const token = StationActionBar.#enemyOf(button);
    if (!token) return;
    if (button.dataset.overridable && !event.shiftKey) {
      return ui.notifications.info(loc("Bar.ShiftOverride", { reason: button.dataset.reasons }));
    }
    button.disabled = true;
    try {
      await takeEnemyAction(token, button.dataset.id, { cost: Number(button.dataset.cost), reasons: button.dataset.reasons });
    } finally {
      // A closed dialog or a Seek changes no document, so nothing else would turn the button on again.
      this.render();
    }
  }

  static #onEnemyAbility(event, button) {
    const token = StationActionBar.#enemyOf(button);
    return token?.actor?.items.get(button.dataset.itemId)?.toMessage(event);
  }

  static #onHazardRoutine(event, button) {
    const token = StationActionBar.#enemyOf(button);
    if (token?.actor) return postRoutine(token);
  }

  static #onFocus(event, button) {
    return focusToken(fromUuidSync(button.closest("[data-station-id]")?.dataset.tokenUuid));
  }

  static #onStep(event, button) {
    const group = button.closest("[data-station-id]");
    const value = group.querySelector(".stepper-value");
    this.#zones.set(group.dataset.key, Number(value.dataset.zones) + Number(button.dataset.delta));
    this.render();
  }
}

/* -------------------------------------------- */

/** Roll the crew member's own skill check, with the system's dialog, and return its chat message id. */
async function rollForAction(token, def, skill, dc) {
  const statistic = token?.actor?.skills?.[skill];
  if (!statistic) return null;
  let message = null;
  await statistic.roll({
    token, dc: { value: dc }, extraRollOptions: [def.roll.option, `${ROLL_OPTION}${foundry.utils.randomID()}`],
    traits: ["concentrate", "manipulate"],
    callback: (_roll, _outcome, created) => { message = created; },
  });
  return message?.id ?? null;
}

/**
 * Ask what a crew member did at their station, roll its check if it has one, and post it as the
 * automated actions are posted. All on this client: a roll and a chat message are the user's own, so
 * it needs no GM connected. The name is free text rather than a list of the book's other actions, so
 * it covers upgrades and homebrew too.
 */
async function postOtherAction(token, station) {
  const option = (value, label) => `<option value="${value}">${escapeHTML(label)}</option>`;
  const costs = { free: loc("Bar.CostFree"), 1: "◆", 2: "◆◆", 3: "◆◆◆", reaction: loc("Bar.CostReaction") };
  const statistics = [...Object.values(token.actor.skills ?? {}), token.actor.perception].filter(Boolean);
  const data = await DialogV2.input({
    window: { title: loc("Bar.OtherTitle", { station: stationLabel(station.type) }) },
    classes: [MODULE_ID, TOOLKIT_ID, "sf-window", "themed", "theme-dark", "create-starship", "other-action"],
    position: { width: 400 },
    content: `<div class="form-group"><label>${loc("Bar.OtherName")}</label>
        <input type="text" class="sf-input" name="name" required autofocus></div>
      <div class="form-group"><label>${loc("Bar.OtherCost")}</label>
        ${selectField("cost", ["1", "2", "3", "free", "reaction"].map(c => option(c, costs[c])).join(""))}</div>
      <div class="form-group"><label>${loc("Bar.OtherSkill")}</label>
        ${selectField("skill", option("", loc("Bar.OtherNoCheck")) + statistics
          .map(s => option(s.slug, `${s.label} ${signed(s.mod)}`)).join(""))}</div>
      <div class="form-group"><label>${loc("Bar.OtherDC")}</label>
        <input type="number" class="sf-input" name="dc" min="1" step="1"></div>`,
    ok: { label: "SF2E-SBATTLE.Bar.OtherPost", icon: "fa-solid fa-comment", class: "sf-btn is-primary" },
    render: (_event, dialog) => {
      const form = dialog.element.querySelector("form");
      // A blank is not a name. DialogV2 submits on the button's click without the form's own
      // validation, so an invalid form stops the click before it gets there.
      const name = form.elements.name;
      name.addEventListener("input", () => name.setCustomValidity(""));
      form.querySelector("[data-action=ok]").addEventListener("click", event => {
        if (!name.value.trim()) name.setCustomValidity(loc("Bar.OtherNameMissing"));
        if (form.reportValidity()) return;
        event.preventDefault();
        event.stopPropagation();
      });
    },
  });
  if (!data) return;
  if (data.skill) {
    let rolled = false;
    await statisticOf(token.actor, data.skill)?.roll({
      token, dc: data.dc ? { value: data.dc } : null, extraRollOptions: ["action:other-starship-action"],
      callback: () => { rolled = true; },
    });
    // The roll dialog was closed: the action was not taken.
    if (!rolled) return;
  }
  const label = stationLabel(station.type);
  const target = userTarget();
  const cost = Number(data.cost);
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ token }),
    // As on the automated actions' cards. A free action or a reaction takes none of the turn's actions.
    ...(cost > 0 ? { flags: { [MODULE_ID]: { actionCost: { cost, slug: "other-starship-action", label: data.name.trim() } } } } : {}),
    content: await chatCard({
      kind: label, icon: STATION_ICONS[station.type], title: data.name.trim(), subtitle: costs[data.cost],
      text: `${loc("Bar.OtherCard", { who: token.name, station: label })}${
        target ? ` ${loc("Bar.OtherTarget", { target: target.name })}` : ""}`,
    }),
  });
}

/** Have this client's user pick where a gunnery's area weapon fires; null when they cancel. */
function pickWeaponArea({ tokenUuid, stationId }, all) {
  const token = fromUuidSync(tokenUuid);
  const helmed = token && helmedStations(token).find(h => h.station.id === stationId);
  const weapon = helmed?.station.weapon;
  const origin = helmed && starshipToken(token.parent, helmed.starship);
  if (!weapon?.area || !origin) return null;
  return game.modules.get(MODULE_ID).sensorPanel?.pickArea({ area: weaponArea(weapon), origin, title: weapon.name,
    range: Number(weapon.range) || 0, ordnance: weapon.ordnance, all }) ?? null;
}

async function sendStationAction(payload) {
  const gm = game.users.activeGM;
  if (!gm) return ui.notifications.warn(loc("Bar.NeedGM"));
  try {
    const result = await gm.query(`${MODULE_ID}.stationAction`, payload, { timeout: 10 * 1000 });
    if (!result?.ok) ui.notifications.warn(result?.reason ?? loc("Bar.Refused"));
  } catch (err) {
    console.error(`${MODULE_ID} | station action failed`, err);
    ui.notifications.warn(loc("Bar.NoAnswer"));
  }
}

/**
 * Show the bar while one of the user's tokens helms a station on the viewed scene; for a GM, while
 * any crew token does, so "View as" is there even when the current turn helms nothing, and on every
 * battle scene, where a crew that is all late is added from it.
 */
function syncStationBar() {
  const module = game.modules.get(MODULE_ID);
  const open = game.user.isGM
    ? !!canvas.scene && (helmingTokens(canvas.scene).length > 0 || !!enemyToken(canvas.scene) || !!playerShipToken(canvas.scene))
    : helmGroups().length > 0;
  if (!open) return module.stationBar?.close();
  module.stationBar ??= new StationActionBar();
  return module.stationBar.render({ force: true });
}

const debouncedSync = foundry.utils.debounce(syncStationBar, 50);
const onViewedScene = doc => !!canvas.scene && doc.parent?.id === canvas.scene.id;

export function registerStationBarHooks() {
  // A per-screen preference, as the sensor panel's position.
  Hooks.once("init", () => {
    game.settings.register(MODULE_ID, SETTING_BAR_POSITION, {
      scope: "client", config: false, type: Object, default: {},
    });
    // Every user has their own positions, so the entry is not restricted to the GM.
    game.settings.registerMenu(MODULE_ID, "resetHud", {
      name: "SF2E-SBATTLE.Settings.ResetHud.Name",
      label: "SF2E-SBATTLE.Settings.ResetHud.Label",
      hint: "SF2E-SBATTLE.Settings.ResetHud.Hint",
      icon: "fa-solid fa-arrows-to-dot",
      type: ResetHudDialog,
      restricted: false,
    });
  });
  Hooks.on("canvasReady", debouncedSync);
  Hooks.on("controlToken", debouncedSync);
  Hooks.on("createToken", doc => { if (onViewedScene(doc)) debouncedSync(); });
  Hooks.on("deleteToken", doc => { if (onViewedScene(doc)) debouncedSync(); });
  Hooks.on("updateToken", (doc, changes) => {
    if (!onViewedScene(doc)) return;
    if (["x", "y", "elevation", "width", "height", "level"].some(k => k in changes)
        || "ownership" in changes || changes.flags?.[MODULE_ID] !== undefined) debouncedSync();
  });
  for (const hook of ["createRegion", "updateRegion", "deleteRegion"]) {
    Hooks.on(hook, doc => { if (onViewedScene(doc)) debouncedSync(); });
  }
  for (const hook of ["createRegionBehavior", "updateRegionBehavior", "deleteRegionBehavior"]) {
    Hooks.on(hook, doc => { if (doc.type === BATTLE_STATION && onViewedScene(doc.parent)) debouncedSync(); });
  }
  // Starship flags (stations, off-kilter), a crew actor's ownership, and Evade's effect on AC.
  Hooks.on("updateActor", debouncedSync);
  // An enemy's Strikes, their modifiers under a condition or an effect, and its abilities all come
  // from its items, and an embedded item's change fires no updateActor: follow the items of the
  // enemy or hazard the bar shows, and of no other actor, or any sheet edit would re-render the bar.
  const ofShownEnemy = item => !!item.parent && item.parent === enemyToken(canvas.scene)?.actor;
  // The bar warns of an incapacitated crew member. Conditions are items; "dead" is the one status the
  // system keeps as an Active Effect.
  const helms = actor => !!actor && !!canvas.scene && helmingTokens(canvas.scene).some(t => t.actor === actor);
  const ofHelmingCrew = item => item.type === "condition" && helms(item.parent);
  // A gunner's Strike arrives with the effect the active GM gives them; target-aimed actions follow the target.
  for (const hook of ["createItem", "deleteItem"]) {
    Hooks.on(hook, item => {
      if ((item.type === "effect" && item.flags?.[MODULE_ID]) || ofShownEnemy(item) || ofHelmingCrew(item)) debouncedSync();
    });
  }
  for (const hook of ["createActiveEffect", "deleteActiveEffect"]) {
    Hooks.on(hook, effect => { if (helms(effect.parent)) debouncedSync(); });
  }
  Hooks.on("targetToken", user => { if (user.isSelf) debouncedSync(); });
  // An enemy Strike's range, set on its item from the enemy's sheet.
  Hooks.on("updateItem", (item, changes) => { if (changes.flags?.[MODULE_ID] !== undefined || ofShownEnemy(item)) debouncedSync(); });
  // Jump Start is once per hour of game time.
  Hooks.on("updateWorldTime", debouncedSync);
  for (const hook of ["createCombat", "updateCombat", "deleteCombat"]) Hooks.on(hook, debouncedSync);
  // The bar sits above the horizontal sensor panel, so it follows the panel opening and closing.
  for (const hook of ["renderSensorPanel", "closeSensorPanel"]) {
    Hooks.on(hook, () => requestAnimationFrame(() => game.modules.get(MODULE_ID).stationBar?.dock()));
  }
}
