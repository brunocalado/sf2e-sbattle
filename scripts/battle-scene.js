/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import {
  MODULE_ID, FLAG_STARSHIP, BATTLE_STATION, SENSOR_DOCK, STATION_COLORS, STARSHIP_TRAIT, FIXED_STATIONS,
} from "./constants.js";
import { isStarship, starshipData } from "./starship.js";
import { stationLabel, loc, keepingTurn } from "./helpers.js";
import { headingToPlayer, playerShipToken, sensorTokens, sensorZones } from "./sensor.js";
import { stationCrew } from "./helming.js";

// A player starship's interior is any scene the GM links to it: art, grid, walls and lights are the
// GM's own, and the module adds only the sensor dock and one Region per battle station. Every
// battle is a copy of it with tokens and a combat added, so the GM never re-places the stations
// and leftovers of a battle never touch the interior.

const FLAG_PATH = `flags.${MODULE_ID}.${FLAG_STARSHIP}`;
const DOCK_SQUARES = { width: 6, height: 4 };  // room for about six Medium starship tokens
const STATION_SQUARES = 2;                     // the book's station is one square; two leave room to drop a token

export const isStarshipHazard = actor => actor?.type === "hazard" && actor.system.traits.value.includes(STARSHIP_TRAIT);

/** What can be fought: an enemy starship or a starship hazard. */
export const isEnemy = actor => isStarshipHazard(actor) || (isStarship(actor) && starshipData(actor).kind !== "player");

/** The starship's interior scene, or null when none was linked or it has been deleted. */
export function homeScene(starship) {
  const uuid = starshipData(starship)?.homeScene;
  return uuid ? fromUuidSync(uuid) : null;
}

const findDock = regions => regions.find(r => r.behaviors.some(b => b.type === SENSOR_DOCK));

const rectangle = (x, y, width, height) => ({ type: "rectangle", x, y, width, height });

// Every Region the module makes is seen by everyone, on every layer: the crew needs to see where
// the consoles are, and the dock tells the GM where the ship tokens wait. Left at the default,
// they show only while the Regions layer is active.
const VISIBLE = { visibility: CONST.REGION_VISIBILITY.ALWAYS };

function dockRegion({ x, y }, grid) {
  return {
    name: loc("Scene.SensorDock"),
    ...VISIBLE,
    shapes: [rectangle(x, y, DOCK_SQUARES.width * grid, DOCK_SQUARES.height * grid)],
    behaviors: [{ name: loc("Scene.SensorDock"), type: SENSOR_DOCK }],
  };
}

function stationRegion(starship, station, { x, y }, grid) {
  const label = `${stationLabel(station.type)} (${station.id})`;
  const size = STATION_SQUARES * grid;
  return {
    name: label,
    color: STATION_COLORS[station.type],
    ...VISIBLE,
    shapes: [rectangle(x, y, size, size)],
    behaviors: [{ name: label, type: BATTLE_STATION, system: { starship: starship.uuid, stationId: station.id } }],
  };
}

/**
 * Where the dock and the station Regions start, inside the interior so they never fall in the
 * scene's padding: the dock in the top-right corner, the stations in rows from the bottom-left,
 * each `index` one slot further, for the GM to drag onto each console.
 */
function layout(map, grid) {
  const step = (STATION_SQUARES + 1) * grid;
  const perRow = Math.max(1, Math.floor((map.width + grid) / step));
  return {
    dock: { x: Math.max(map.x, map.x + map.width - DOCK_SQUARES.width * grid), y: map.y },
    slot: index => ({
      x: map.x + (index % perRow) * step,
      y: Math.max(map.y, map.y + map.height - STATION_SQUARES * grid - Math.floor(index / perRow) * step),
    }),
  };
}

/** The interior map's bounds: its flagged Tile (scenes made by earlier versions), or the scene's own rectangle. */
function mapBounds(scene) {
  const tile = scene.tiles.find(t => t.getFlag(MODULE_ID, "interior"));
  if (tile) return { x: tile.x, y: tile.y, width: tile.width, height: tile.height };
  const d = scene.dimensions;
  return { x: d.sceneX, y: d.sceneY, width: d.sceneWidth, height: d.sceneHeight };
}

/**
 * Make `scene` the starship's interior: link it, and add the sensor dock and a Region for every
 * battle station that has none. Nothing already on the scene is moved or removed.
 */
export async function useAsInterior(starship, scene) {
  if (!game.user.isGM) throw new Error(`${MODULE_ID} | Only a GM can choose a starship's interior.`);
  if (starshipData(starship)?.kind !== "player") throw new Error(`${MODULE_ID} | Only a player starship has an interior.`);
  await addMissingRegions(scene, starship);
  if (homeScene(starship) !== scene) await starship.update({ [`${FLAG_PATH}.homeScene`]: scene.uuid });
  return scene;
}

/**
 * Build a scene from the module's default deck and make it the starship's interior. The map and
 * its layout (walls, doors, console points, dock) come from the same geometry, so the walls and
 * stations land on what the art shows. The pilot takes console 1, the generator console 2, and the
 * other stations consoles 3 to 6 in their order; a console with no station stays bare.
 */
export async function createDefaultInterior(starship) {
  if (!game.user.isGM) throw new Error(`${MODULE_ID} | Only a GM can create a starship's interior.`);
  const ship = starshipData(starship);
  if (ship?.kind !== "player") throw new Error(`${MODULE_ID} | Only a player starship has an interior.`);
  const folder = `modules/${MODULE_ID}/assets/interiors`;
  const deck = await foundry.utils.fetchJsonWithTimeout(`${folder}/default-deck.json`);
  const { width, height, gridSize: grid } = deck;

  const walls = deck.walls.map(({ c, door }) => ({
    c,
    door: door ? CONST.WALL_DOOR_TYPES.DOOR : CONST.WALL_DOOR_TYPES.NONE,
  }));

  const stations = ship.stations ?? [];
  const order = [...FIXED_STATIONS.map(id => stations.find(s => s.id === id)),
    ...stations.filter(s => !FIXED_STATIONS.includes(s.id))];
  // stationRegion takes a top-left corner; each console point is the centre of its station's squares.
  const half = STATION_SQUARES * grid / 2;
  const regions = [dockRegion(deck.dock, grid)];
  for (const { n, x, y } of deck.consoles) {
    const station = order[n - 1];
    if (station) regions.push(stationRegion(starship, station, { x: x - half, y: y - half }, grid));
  }

  // v14 keeps a scene's background on its levels: a scene created with one level starts on it.
  const scene = await Scene.implementation.create({
    name: loc("Scene.Interior", { starship: starship.name }), width, height, grid: { size: grid },
    // The layout is in image pixels: with no padding they are the scene's own coordinates.
    padding: 0,
    // The crew knows its own ship. With token vision on, each player saw only the rooms of their own
    // crew behind the closed doors. A battle copies this scene, so it inherits the setting.
    tokenVision: false,
    levels: [{ name: loc("Scene.Deck"), background: { src: `${folder}/${deck.image}`, color: "#000000" } }],
    walls, regions,
  });
  // Links it; a station beyond the six consoles gets its Region in the default row.
  return useAsInterior(starship, scene);
}

async function addMissingRegions(scene, starship) {
  const placed = new Set();
  for (const region of scene.regions) {
    for (const b of region.behaviors) {
      if (b.type === BATTLE_STATION && b.system.starship === starship.uuid) placed.add(b.system.stationId);
    }
  }
  const grid = scene.grid.size;
  const { dock, slot } = layout(mapBounds(scene), grid);
  const regions = (starshipData(starship).stations ?? [])
    .map((s, i) => placed.has(s.id) ? null : stationRegion(starship, s, slot(i), grid))
    .filter(Boolean);
  if (!findDock(scene.regions)) regions.push(dockRegion(dock, grid));
  if (regions.length) await scene.createEmbeddedDocuments("Region", regions);
  return regions.length;
}

/* -------------------------------------------- */
/*  Starting a battle                           */
/* -------------------------------------------- */

/**
 * Fill a rectangle left to right, top to bottom, with tokens of any size; never overlapping.
 * Returns each token's top-left corner and how tall the rows ended up.
 */
function packTokens(sizes, area) {
  let x = 0, y = 0, rowHeight = 0;
  const positions = sizes.map(({ width, height }) => {
    if (x > 0 && x + width > area.width) { x = 0; y += rowHeight; rowHeight = 0; }
    const at = { x: area.x + x, y: area.y + y };
    x += width;
    rowHeight = Math.max(rowHeight, height);
    return at;
  });
  return { positions, height: y + rowHeight };
}

/** A Region's rectangle; the dock and stations are made as rectangles and the GM only moves or resizes them. */
function regionRect(region) {
  const shape = region.shapes?.[0];
  return shape?.type === "rectangle" ? { x: shape.x, y: shape.y, width: shape.width, height: shape.height } : null;
}

/** The Region of one of the starship's stations, in a scene or in a scene's data. */
const stationRegionOf = (regions, starship, stationId) => stationId ? regions.find(r => r.behaviors.some(b =>
  b.type === BATTLE_STATION && b.system?.starship === starship.uuid && b.system?.stationId === stationId)) : undefined;

/** How many tokens of this size, in pixels, fit in a station side by side. */
function stationGrid(rect, { width, height }) {
  const columns = Math.max(1, Math.floor(rect.width / width));
  return { columns, count: columns * Math.max(1, Math.floor(rect.height / height)) };
}

/** In the middle of a station: a crew member who has it to themself. */
const stationMiddle = (rect, { width, height }) =>
  ({ x: rect.x + (rect.width - width) / 2, y: rect.y + (rect.height - height) / 2 });

/**
 * The nth place of a shared station: its crew side by side from its top-left square, row by row,
 * instead of stacked in the middle. Past the last square they start over from the first.
 */
function stationSquare(rect, size, n) {
  const { columns, count } = stationGrid(rect, size);
  const at = n % count;
  return { x: rect.x + (at % columns) * size.width, y: rect.y + Math.floor(at / columns) * size.height };
}

/** Where crew with no station wait: rows just below the sensor dock. */
const underDock = (dock, grid) => ({ x: dock.x, y: dock.y + dock.height + grid, width: dock.width });

/** The first grid cell of an area, row by row and without a last row, where a token of this size overlaps none. */
function firstFreeCell(scene, area, { width, height }) {
  const grid = scene.grid.size;
  const taken = scene.tokens.map(t => ({ x: t.x, y: t.y, width: t.width * grid, height: t.height * grid }));
  const columns = Math.max(1, Math.floor((area.width - width) / grid) + 1);
  // Ends: below the lowest token every cell is free.
  for (let row = 0; ; row++) {
    for (let column = 0; column < columns; column++) {
      const x = area.x + column * grid, y = area.y + row * grid;
      if (!taken.some(t => overlaps(t, { x, y, width, height }))) return { x, y };
    }
  }
}

const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * A token's data for a scene that is not on the canvas. Core stamps `level` with the level of the
 * scene the GM is viewing; on another scene that id does not exist and the token is never drawn.
 * Without the key, core gives the token the new scene's own level.
 */
function tokenData(doc) {
  const data = doc.toObject();
  delete data.level;
  return data;
}

/**
 * The lowest number no ship of that name on the scene has: "Raider 2" beside "Raider". A ship alone
 * keeps its plain name. Core's "append number" token option is not used: it counts the tokens already
 * on the scene, so a battle's enemies, all built before any is placed, would share one number.
 */
function numberedName(name, taken) {
  const numbered = t => t.startsWith(`${name} `) && /^\d+$/.test(t.slice(name.length + 1));
  if (!taken.some(t => t === name || numbered(t))) return name;
  let n = 2;
  while (taken.includes(`${name} ${n}`)) n++;
  return `${name} ${n}`;
}

function nextBattleName(starship) {
  const prefix = loc("Scene.BattlePrefix", { starship: starship.name });
  const used = game.scenes
    .filter(s => s.name.startsWith(prefix))
    .map(s => Number(s.name.slice(prefix.length)))
    .filter(Number.isInteger);
  return `${prefix}${Math.max(0, ...used) + 1}`;
}

/**
 * A compendium actor dropped as an enemy becomes a world actor, once per distinct actor: an earlier
 * import of the same compendium entry is reused, matched by its source rather than its name (two
 * hazards may share a name and differ). New imports go into one folder, out of the GM's way.
 */
async function worldActor(uuid, imported) {
  const actor = await fromUuid(uuid);
  if (!actor?.pack) return actor;
  if (!imported.has(uuid)) imported.set(uuid, (async () => {
    const existing = game.actors.find(a => a._stats.compendiumSource === uuid);
    if (existing) return existing;
    const name = loc("Scene.ImportedFolder");
    const folder = game.folders.find(f => f.type === "Actor" && f.name === name)
      ?? await foundry.documents.Folder.implementation.create({ type: "Actor", name });
    // Not importFromCompendium: it ends by switching the GM's sidebar to the Actors tab, away from the
    // combat tracker they need next.
    return Actor.implementation.create({ ...game.actors.fromCompendium(actor), folder: folder.id });
  })());
  return imported.get(uuid);
}

/**
 * Copy the starship's interior into a new battle scene and set it up: every ship token in the
 * sensor dock with its zone and heading, the crew on their stations, the generator at full
 * Shield Points, and a combat holding the crew, the enemy starships and the hazards.
 *
 * @param {object} options
 * @param {Actor} options.starship                     the player starship
 * @param {12|15} options.zones                        sensor map size
 * @param {{zone: number, heading: 1|-1}} options.ship the player starship's place (zone 0-based)
 * @param {{uuid: string, zone: number, heading: number}[]} options.enemies  npc starships and starship hazards
 * @param {Object<string, string|null>} options.crew   character id → station id (null: no station)
 */
export async function startBattle({ starship, zones, ship, enemies = [], crew = {} }) {
  if (!game.user.isGM) throw new Error(`${MODULE_ID} | Only a GM can start a starship battle.`);
  const home = homeScene(starship);
  if (!home) throw new Error(`${MODULE_ID} | ${starship.name} has no interior.`);
  const data = starshipData(starship);
  zones = zones === 12 ? 12 : 15;
  const lastZone = zones - 1;

  // 1. The scene: a copy of the interior, without the tokens left on it.
  const sceneData = home.toObject();
  delete sceneData._id;
  Object.assign(sceneData, { name: nextBattleName(starship), active: false, navigation: true, tokens: [] });
  foundry.utils.setProperty(sceneData, `flags.${MODULE_ID}.sensor`, { zones });
  const grid = sceneData.grid.size;
  let dock = findDock(sceneData.regions);
  if (!dock || !regionRect(dock)) {
    // The GM deleted the dock (or redrew it as another shape): the copy gets a new one; the interior is left alone.
    if (dock) sceneData.regions.splice(sceneData.regions.indexOf(dock), 1);
    dock = dockRegion(layout(mapBounds(home), grid).dock, grid);
    sceneData.regions.push(dock);
  }

  // 2. The tokens. Sizes come from each actor's prototype, so the dock is filled before any is placed.
  const imported = new Map();
  const sensorEntries = [{ actor: starship, zone: ship.zone, heading: ship.heading >= 0 ? 1 : -1, player: true }];
  for (const e of enemies) {
    const actor = await worldActor(e.uuid, imported);
    if (!isStarship(actor) && !isStarshipHazard(actor)) continue;
    const heading = isStarshipHazard(actor) ? 0 : (e.heading >= 0 ? 1 : -1);
    sensorEntries.push({ actor, zone: e.zone, heading });
  }
  const shipTokens = [];
  for (const e of sensorEntries) {
    const zone = Math.clamp(Math.trunc(Number(e.zone) || 0), 0, lastZone);
    const doc = await e.actor.getTokenDocument({
      flags: { [MODULE_ID]: { zone, heading: e.heading } },
      // The player starship's token is linked: station actions and the sheet change the actor itself.
      ...(e.player ? { actorLink: true } : {}),
    });
    shipTokens.push(tokenData(doc));
  }
  // Enemies of one name are numbered in the dialog's order, past any number another's own name has.
  // Only the tokens: what a scan records goes by the actor's prototype name, so it covers the whole model.
  const names = shipTokens.map(t => t.name);
  for (const t of shipTokens.slice(1)) {
    if (names.slice(1).filter(n => n === t.name).length < 2) continue;
    let n = 1;
    while (names.includes(`${t.name} ${n}`) || shipTokens.some(s => s.name === `${t.name} ${n}`)) n++;
    t.name = `${t.name} ${n}`;
  }
  const dockShape = dock.shapes[0];
  const packed = packTokens(shipTokens.map(t => ({ width: t.width * grid, height: t.height * grid })), dockShape);
  // The copy's dock grows to hold every ship rather than letting tokens spill out of it.
  dockShape.height = Math.max(dockShape.height, Math.ceil(packed.height / grid) * grid);
  shipTokens.forEach((t, i) => Object.assign(t, packed.positions[i]));

  const crewTokens = [];
  const loose = [];
  const sharing = new Map();  // stationId → how many crew take it
  for (const id of Object.values(crew)) if (id) sharing.set(id, (sharing.get(id) ?? 0) + 1);
  const placed = new Map();   // stationId → crew placed in it so far
  for (const [actorId, stationId] of Object.entries(crew)) {
    const actor = game.actors.get(actorId);
    if (!actor?.isOfType("character")) continue;
    const doc = tokenData(await actor.getTokenDocument());
    const region = stationRegionOf(sceneData.regions, starship, stationId);
    const rect = region && regionRect(region);
    const size = { width: doc.width * grid, height: doc.height * grid };
    if (rect && sharing.get(stationId) > 1) {
      const n = placed.get(stationId) ?? 0;
      placed.set(stationId, n + 1);
      Object.assign(doc, stationSquare(rect, size, n));
    } else if (rect) Object.assign(doc, stationMiddle(rect, size));
    else loose.push(doc);
    crewTokens.push(doc);
  }
  const loosePacked = packTokens(loose.map(t => ({ width: t.width * grid, height: t.height * grid })), underDock(dockShape, grid));
  loose.forEach((t, i) => Object.assign(t, loosePacked.positions[i]));

  const scene = await Scene.implementation.create(sceneData);
  const tokens = await scene.createEmbeddedDocuments("Token", [...shipTokens, ...crewTokens]);

  // 3. "A generator begins an encounter with full Shield Points" (Tech Core). The crew's stations
  // are kept as next battle's defaults.
  await starship.update({
    "system.attributes.hp.temp": Number(data.shieldMax) || 0,
    [`${FLAG_PATH}.crewStations`]: crew,
  });

  // 4. The combat. The player starship does not roll initiative, so it is not a combatant. It is
  // created, not begun: the book adds no initiative rules, so core's tracker rolls it, the crew with
  // the statistic each player picks and the enemies and hazards with the tracker's own button. Until
  // the GM begins it, the crew take their exploration activities' free actions at their stations.
  const combat = await Combat.implementation.create({ scene: scene.id, active: true });
  await combat.createEmbeddedDocuments("Combatant", tokens
    .filter(t => t.actorId !== starship.id)
    .map(t => ({ tokenId: t.id, sceneId: scene.id, actorId: t.actorId, hidden: t.hidden })));

  // 5. Everyone moves to the battle.
  await scene.activate();
  return scene;
}

/* -------------------------------------------- */
/*  Changing a running battle                   */
/* -------------------------------------------- */

/** A battle's roster is the GM's to change, and only on a scene with a sensor map. */
function requireBattle(scene) {
  if (!game.user.isGM) throw new Error(`${MODULE_ID} | Only a GM can change a starship battle.`);
  if (!scene?.getFlag(MODULE_ID, "sensor")) throw new Error(`${MODULE_ID} | ${scene?.name ?? "No scene"} is not a battle scene.`);
}

/**
 * Put one more enemy starship or starship hazard into a battle that exists: its token in the sensor
 * dock with its zone and heading, and its combatant. GM only. A token dropped on the canvas is left
 * alone: crew and boarders are dropped there too, and nothing says which one is a ship.
 *
 * @param {Scene} scene                a battle scene (it has flags[MODULE_ID].sensor)
 * @param {object} options
 * @param {string} options.uuid        a world or compendium actor
 * @param {number} options.zone        0-based; clamped to the scene's map
 * @param {1|-1} [options.heading]     default: towards the player starship; a hazard has none
 * @param {boolean} [options.hidden=false]
 * @param {boolean} [options.combatant=true]
 * @param {boolean} [options.roll=true]  roll its initiative; only once the combat has begun
 * @returns {Promise<TokenDocument>}
 */
export async function addToBattle(scene, { uuid, zone, heading, hidden = false, combatant = true, roll = true } = {}) {
  requireBattle(scene);
  // Checked on the source, so a compendium actor that can't join is never imported.
  if (!isEnemy(await fromUuid(uuid))) {
    throw new Error(`${MODULE_ID} | Only an enemy starship or a starship hazard can join a battle.`);
  }
  const actor = await worldActor(uuid, new Map());
  zone = Math.clamp(Math.trunc(Number(zone) || 0), 0, sensorZones(scene) - 1);
  heading = isStarshipHazard(actor) ? 0 : Math.sign(heading ?? 0) || headingToPlayer(scene, zone);
  const data = tokenData(await actor.getTokenDocument({ hidden, flags: { [MODULE_ID]: { zone, heading } } }));
  // The ships already there keep their names: cards in chat use them.
  data.name = numberedName(data.name, sensorTokens(scene).map(t => t.name));
  const grid = scene.grid.size;
  Object.assign(data, await freeDockSlot(scene, { width: data.width * grid, height: data.height * grid }));
  const [token] = await scene.createEmbeddedDocuments("Token", [data]);
  if (combatant) await addCombatant(token, { roll });
  return token;
}

/**
 * Give a token its combatant in its scene's combat, if there is one, and with `roll` its initiative
 * once that combat has begun. The combatant acting now keeps the turn, wherever the newcomer lands.
 */
export async function addCombatant(token, { roll = true } = {}) {
  const scene = token.parent;
  const combat = game.combats.find(c => c.scene?.id === scene.id);
  if (!combat) return null;
  return keepingTurn(combat, async () => {
    const [created] = await combat.createEmbeddedDocuments("Combatant",
      [{ tokenId: token.id, sceneId: scene.id, actorId: token.actorId, hidden: token.hidden }], { turnEvents: false });
    // No roll dialog: the GM has already said to roll, and the turn waits on this.
    if (roll && combat.started) await combat.rollInitiative([created.id], { skipDialog: true });
    return created;
  });
}

/**
 * Put a character's token on a station of the battle's player starship (or under the dock with no
 * station, or one whose Region is gone) and add its combatant. GM only.
 *
 * @param {Scene} scene                a battle scene
 * @param {object} options
 * @param {string} options.actorId     a world character with no token on the scene
 * @param {string|null} [options.stationId]
 * @param {boolean} [options.roll=false]  roll its initiative now; the player usually rolls their own
 * @returns {Promise<TokenDocument>}
 */
export async function addCrew(scene, { actorId, stationId = null, roll = false } = {}) {
  requireBattle(scene);
  const actor = game.actors.get(actorId);
  if (!actor?.isOfType("character")) throw new Error(`${MODULE_ID} | Only a character can join a battle's crew.`);
  if (scene.tokens.some(t => t.actorId === actorId)) throw new Error(`${MODULE_ID} | ${actor.name} is already in this battle.`);
  const data = tokenData(await actor.getTokenDocument());
  const grid = scene.grid.size;
  const size = { width: data.width * grid, height: data.height * grid };
  const starship = playerShipToken(scene)?.actor;
  const region = starship && stationRegionOf(scene.regions, starship, stationId);
  const rect = region && regionRect(region);
  if (rect) Object.assign(data, await joinStation(region, rect, size));
  else {
    const dock = findDock(scene.regions);
    // With the dock deleted or redrawn, below where a new one would go.
    const area = (dock && regionRect(dock)) ?? dockRegion(layout(mapBounds(scene), grid).dock, grid).shapes[0];
    Object.assign(data, firstFreeCell(scene, underDock(area, grid), size));
  }
  const [token] = await scene.createEmbeddedDocuments("Token", [data]);
  await addCombatant(token, { roll });
  return token;
}

/**
 * Where one more crew member stands in a station: in the middle of an empty one, else in its first
 * free square. Someone standing in the middle leaves no square free, so they step to the first one,
 * where the start of a battle puts the first of two who share a station.
 */
async function joinStation(region, rect, size) {
  const crew = stationCrew(region);
  if (!crew.length) return stationMiddle(rect, size);
  const grid = region.parent.grid.size;
  const { count } = stationGrid(rect, size);
  const boxes = crew.map(t => ({ x: t.x, y: t.y, width: t.width * grid, height: t.height * grid }));
  for (let n = 0; n < count; n++) {
    const at = stationSquare(rect, size, n);
    if (!boxes.some(b => overlaps(b, { ...at, ...size }))) return at;
  }
  if (crew.length === 1 && count > 1) await crew[0].update({ x: rect.x, y: rect.y });
  return stationSquare(rect, size, crew.length);
}

/**
 * Where a token of this size, in pixels, goes in the scene's sensor dock: the first grid cell, row by
 * row, where it overlaps no token; with none free, a row under the dock, which grows to hold it. Its
 * place there is only where the GM finds it: the sensor map reads the flags.
 */
async function freeDockSlot(scene, size) {
  const grid = scene.grid.size;
  let dock = findDock(scene.regions);
  if (!dock || !regionRect(dock)) {
    // Deleted, or redrawn as another shape: a new one, as startBattle gives its copy.
    await dock?.delete();
    [dock] = await scene.createEmbeddedDocuments("Region", [dockRegion(layout(mapBounds(scene), grid).dock, grid)]);
  }
  const area = regionRect(dock);
  const at = firstFreeCell(scene, area, size);
  const bottom = at.y + size.height - area.y;
  if (bottom > area.height) {
    const shapes = dock.toObject().shapes;
    shapes[0].height = Math.ceil(bottom / grid) * grid;
    await dock.update({ shapes });
  }
  return at;
}
