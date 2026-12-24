/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

import {
  MODULE_ID, TOOLKIT_ID, BATTLE_STATION, STATION_COLORS, SETTING_REDUCE_EFFECTS, SETTING_SOUND_EFFECTS,
  SETTING_STATION_LABELS, SAVE_CRITICAL_FAILURE,
} from "./constants.js";
import { isStarship, starshipData, sensorRange } from "./starship.js";
import { sensorZones, shipZone, shipHeading, playerShipToken } from "./sensor.js";
import { starshipToken } from "./station-actions.js";
import { stationCrew } from "./helming.js";
import { stationName, loc } from "./helpers.js";

// One-shot effects play from chat messages: createChatMessage fires on every client connected when
// the message is created, and never for a message that already exists, so a reload or a late join
// replays nothing and no socket is needed. Lasting visuals (red alert, sparks on a malfunctioning
// station, the station labels) are drawn from the documents instead, so a client that arrives later shows them too.
// GSAP is the global the system loads; the module ships no copy of its own.

// The files of sounds/ for each kind; one of them is picked at random when there are several.
const SOUNDS = {
  beam: ["beam-1.mp3", "beam-2.mp3"], missile: ["missile.mp3"],
  shieldHit: ["shield-1.ogg", "shield-2.ogg"], shieldsDown: ["shields-down.mp3"], hullHit: ["hull.ogg"],
  boost: ["thrusters.ogg"], evade: ["thrusters.ogg"], heading: ["thrusters.ogg"],
  shields: ["shields-up.ogg"], repair: ["power-up.ogg"], scan: ["scan.ogg"], lock: ["scan.ogg"],
  compromised: ["alarm.mp3"], destroyed: ["explosion.ogg"],
};

// Under this width on screen a station's label is wider than the gap to the next one, and they overlap:
// on the default interior with six consoles, Scanners and Magic Conduit meet at 57 px. Scaling the
// labels with the zoom instead would leave their text unreadable by then.
const MIN_LABELLED_WIDTH = 60;

// The ship triangle of templates/sensor-panel.hbs, pointing right, in its 40×40 box.
const TRIANGLE = "M6 8 L34 20 L6 32 L12 20 Z";
const FRAGMENTS = ["M6 8 L34 20 L20 20 Z", "M6 32 L34 20 L20 20 Z", "M6 8 L20 20 L6 32 L12 20 Z"];

const reduced = () => game.settings.get(MODULE_ID, SETTING_REDUCE_EFFECTS);
const panel = () => {
  const app = game.modules.get(MODULE_ID).sensorPanel;
  return app?.rendered ? app : null;
};

export function registerSpectacleHooks() {
  Hooks.once("init", () => {
    game.settings.register(MODULE_ID, SETTING_REDUCE_EFFECTS, {
      name: "SF2E-SBATTLE.Settings.ReduceEffects.Name",
      hint: "SF2E-SBATTLE.Settings.ReduceEffects.Hint",
      scope: "client", config: true, type: Boolean, default: false,
      onChange: () => {
        syncLasting();
        panel()?.render(); // its starfield drifts, or holds still
      },
    });
    game.settings.register(MODULE_ID, SETTING_SOUND_EFFECTS, {
      name: "SF2E-SBATTLE.Settings.SoundEffects.Name",
      hint: "SF2E-SBATTLE.Settings.SoundEffects.Hint",
      scope: "client", config: true, type: Boolean, default: true,
    });
    game.settings.register(MODULE_ID, SETTING_STATION_LABELS, {
      name: "SF2E-SBATTLE.Settings.StationLabels.Name",
      hint: "SF2E-SBATTLE.Settings.StationLabels.Hint",
      scope: "client", config: true, type: Boolean, default: true,
      onChange: () => syncLasting(),
    });
  });
  Hooks.on("createChatMessage", message => {
    const fx = message.flags?.[MODULE_ID]?.fx ?? strikeFx(message) ?? damageFx(message);
    if (fx) playFx(fx);
  });
  Hooks.once("ready", syncLasting);
  Hooks.on("canvasReady", syncLasting);
  Hooks.on("updateActor", actor => { if (isStarship(actor)) debouncedSync(); });
  // A station label names the token inside its Region, so it follows tokens and Regions too.
  const onViewedScene = doc => !!canvas.scene && doc.parent?.id === canvas.scene.id;
  for (const hook of ["createToken", "deleteToken", "createRegion", "updateRegion", "deleteRegion"]) {
    Hooks.on(hook, doc => { if (onViewedScene(doc)) debouncedSync(); });
  }
  Hooks.on("updateToken", (doc, changes) => {
    if (onViewedScene(doc) && ["x", "y", "elevation", "width", "height", "level", "name"].some(k => k in changes)) debouncedSync();
  });
  for (const hook of ["createRegionBehavior", "updateRegionBehavior", "deleteRegionBehavior"]) {
    Hooks.on(hook, doc => { if (doc.type === BATTLE_STATION && onViewedScene(doc.parent)) debouncedSync(); });
  }
}

/* -------------------------------------------- */
/*  Effect records from the system's messages   */
/* -------------------------------------------- */

/**
 * A gunner's or a starship's Strike is the system's own attack card. A gunner's Strike has the
 * slug of the gunnery effect it comes from, and that effect names the starship.
 */
function strikeFx(message) {
  const context = message.flags?.[game.system.id]?.context;
  if (context?.type !== "attack-roll") return null;
  const options = context.options ?? [];
  const origin = context.origin?.token ? fromUuidSync(context.origin.token) : null;
  const slug = options.find(o => o.startsWith("item:slug:sbattle-"))?.slice("item:slug:".length);
  let from = null;
  if (slug) {
    const effect = origin?.actor?.itemTypes.effect.find(e => e.slug === slug);
    const uuid = effect?.getFlag(MODULE_ID, "gunnery")?.starship;
    const starship = uuid ? fromUuidSync(uuid) : null;
    from = starship && origin.parent ? starshipToken(origin.parent, starship) : null;
  } else if (isStarship(origin?.actor)) from = origin;
  const to = context.target?.token;
  if (!from || !to) return null;
  return {
    kind: options.includes("item:group:projectile") ? "missile" : "beam",
    from: from.uuid, to, outcome: context.outcome ?? null,
  };
}

/** The system's damage-taken record: Hull Points named → a hull hit, only temporary HP → a shield hit. */
function damageFx(message) {
  const sys = message.flags?.[game.system.id];
  const applied = sys?.appliedDamage;
  if (sys?.context?.type !== "damage-taken" || !applied || applied.isHealing) return null;
  const actor = fromUuidSync(applied.uuid);
  if (!isStarship(actor)) return null;
  const paths = applied.updates.map(u => u.path);
  const kind = paths.includes("system.attributes.hp.value") ? "hullHit"
    : paths.includes("system.attributes.hp.temp") ? "shieldHit" : null;
  if (!kind) return null;
  const { scene, token } = message.speaker ?? {};
  const to = scene && token ? game.scenes.get(scene)?.tokens.get(token)
    : actor.token ?? (canvas.scene ? starshipToken(canvas.scene, actor) : null);
  if (!to) return null;
  const critical = sys.context.options?.some(o => o === "check:outcome:critical-success" || o === SAVE_CRITICAL_FAILURE);
  // The update reaches a client before the message that reports it, so the actor already reads 0. An
  // enemy's last hit is known only here: its defeat posts no message of the module's own.
  const defeated = kind === "hullHit" && actor.system.attributes.hp.value === 0;
  // The hit spent the last Shield Points. Not for bypassing damage: damage.js gives them back.
  const shieldsDown = paths.includes("system.attributes.hp.temp") && !actor.system.attributes.hp.temp
    && !sys.context.options?.includes("item:trait:bypassing");
  return { kind, from: null, to: to.uuid, outcome: critical ? "criticalSuccess" : null, defeated, shieldsDown };
}

/* -------------------------------------------- */
/*  One-shot effects on the sensor panel        */
/* -------------------------------------------- */

/** A token this client's panel draws: on the viewed scene, on the sensor map, and not hidden from a player. */
function onPanel(uuid) {
  const doc = fromUuidSync(uuid);
  return doc?.parent === canvas.scene && shipZone(doc) !== null && (!doc.hidden || game.user.isGM) ? doc : null;
}

function playSound(kind) {
  if (!game.settings.get(MODULE_ID, SETTING_SOUND_EFFECTS)) return;
  const files = SOUNDS[kind];
  const file = files[Math.floor(Math.random() * files.length)];
  foundry.audio.AudioHelper.play({ src: `modules/${MODULE_ID}/sounds/${file}`, volume: 0.8, loop: false });
}

function playFx(fx) {
  const app = panel();
  const from = fx.from ? onPanel(fx.from) : null;
  const to = fx.to ? onPanel(fx.to) : null;
  if (!app || (fx.from && !from) || (fx.to && !to)) return;
  // An Area Fire sounds as a Strike with the same weapon would.
  const sound = fx.kind === "area" ? fx.weapon : fx.kind;
  if (!SOUNDS[sound]) return;
  playSound(sound);
  if (fx.shieldsDown) playSound("shieldsDown");
  const subject = to ?? from;
  screenFx(fx, subject);
  if (!globalThis.gsap) return;
  const stage = new Stage(app);
  const critical = fx.outcome === "criticalSuccess";
  switch (fx.kind) {
    case "beam": case "missile": return stage.bolt(from, to, fx.kind, fx.outcome);
    case "area": return stage.area(fx, (fx.targets ?? []).map(onPanel).filter(t => t));
    case "shieldHit": return stage.ring(to, "shield");
    case "hullHit": return stage.hullHit(to, critical);
    case "boost": return stage.trail(from);
    case "evade": return stage.blur(from);
    case "heading": return stage.flip(from);
    case "shields": return stage.ring(subject, "shield", 2);
    case "repair": return stage.ring(subject, "neutral", 2);
    case "scan": return stage.sweep(from);
    case "lock": return stage.brackets(subject);
    case "compromised": return stage.alarm(subject, false);
    case "destroyed": return stage.alarm(subject, true);
  }
}

let dangerColor = null;

/**
 * The --danger token as a colour Canvas FX can take. The tokens live on .sf2e-toolkit and not on
 * :root, and no element with it is sure to exist, so a probe reads it once.
 */
function danger() {
  if (dangerColor) return dangerColor;
  const probe = document.createElement("div");
  probe.className = TOOLKIT_ID;
  document.body.append(probe);
  dangerColor = getComputedStyle(probe).getPropertyValue("--danger").trim();
  probe.remove();
  return dangerColor;
}

/**
 * The moments that go past the sensor panel. Canvas FX sends every call to every client; `users`
 * makes it run only here, where this client's own message hook already decided to play it.
 */
function screenFx(fx, subject) {
  if (reduced()) return;
  // A message may name no token at all (the starship has none on its scene).
  const player = !!subject?.actor && starshipData(subject.actor)?.kind === "player";
  const users = [game.user.name];
  // Canvas FX starts a flash at full opacity over the whole interface; a translucent colour caps it.
  const flash = duration => CanvasFX.Flash({ color: `color-mix(in srgb, ${danger()} 45%, transparent)`, duration, users });
  if (fx.kind === "hullHit" && (player ? fx.outcome === "criticalSuccess" : fx.defeated)) {
    CanvasFX.ScreenShake({ intensity: "mild", duration: 300, users });
  } else if (fx.kind === "compromised") {
    CanvasFX.ScreenShake({ intensity: "heavy", duration: 600, users });
    flash(500);
  } else if (fx.kind === "destroyed") {
    CanvasFX.ScreenShake({ intensity: "extreme", duration: 1200, users });
    flash(900);
  }
}

/**
 * Draws on a layer of its own inside the panel's element. The panel re-renders its part on every
 * token and starship change, which would wipe anything drawn into the zones; the layer sits beside
 * that part and survives it. Positions are read when the effect starts.
 */
class Stage {
  constructor(app) {
    this.app = app;
    const root = app.element;
    this.layer = root.querySelector(":scope > .sbattle-fx");
    if (!this.layer) {
      this.layer = document.createElement("div");
      this.layer.className = "sbattle-fx";
      root.append(this.layer);
    }
    this.origin = this.layer.getBoundingClientRect();
  }

  /** Centre and radius of a ship, from its own element when the panel already drew it in its zone. */
  point(tokenDoc) {
    if (!tokenDoc) return this.centre();
    const root = this.app.element;
    const zone = root.querySelector(`.zone[data-zone="${shipZone(tokenDoc)}"]`);
    const ship = zone?.querySelector(`.ship[data-token-id="${tokenDoc.id}"]`);
    const r = (ship ?? zone)?.getBoundingClientRect();
    if (!r) return this.centre();
    const size = ship ? r.width : Math.min(r.width, r.height) * 0.6;
    return { x: r.left + r.width / 2 - this.origin.left, y: r.top + r.height / 2 - this.origin.top, r: size / 2 };
  }

  centre() {
    return { x: this.origin.width / 2, y: this.origin.height / 2, r: 16 };
  }

  /** The direction of a heading on screen: higher zones lie down the vertical panel, right of the horizontal one. */
  direction(heading) {
    return this.app.vertical ? { x: 0, y: heading } : { x: heading, y: 0 };
  }

  add(className, p = null) {
    const el = document.createElement("div");
    el.className = className;
    this.layer.append(el);
    if (p) gsap.set(el, { x: p.x, y: p.y, xPercent: -50, yPercent: -50 });
    return el;
  }

  timeline(...els) {
    return gsap.timeline({ onComplete: () => els.forEach(el => el.remove()) });
  }

  bolt(fromDoc, toDoc, kind, outcome) {
    const a = this.point(fromDoc);
    const b = this.point(toDoc);
    const hit = outcome === "success" || outcome === "criticalSuccess";
    // A miss stops short of the target and fades.
    const reach = hit ? 1 : 0.6;
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy) || 1;
    const rotation = Math.atan2(dy, dx) * 180 / Math.PI;
    const critical = outcome === "criticalSuccess" ? " critical" : "";
    if (kind === "beam") {
      const beam = this.add(`fx-beam${critical}`);
      gsap.set(beam, { x: a.x, y: a.y, yPercent: -50, rotation, transformOrigin: "0% 50%", width: length * reach });
      this.timeline(beam)
        .fromTo(beam, { scaleX: 0, opacity: 1 }, { scaleX: 1, duration: 0.16, ease: "power2.out" })
        .to(beam, { opacity: 0, duration: hit ? 0.35 : 0.5, ease: "power1.in" }, hit ? "+=0.08" : "+=0");
      return;
    }
    const missile = this.add(`fx-missile${critical}`, a);
    const end = { x: a.x + dx * reach, y: a.y + dy * reach };
    const tl = this.timeline(missile).to(missile, { x: end.x, y: end.y, duration: 0.55, ease: "power1.in" });
    if (!hit) tl.to(missile, { opacity: 0, scale: 0.4, duration: 0.3 }, "-=0.15");
    else tl.to(missile, { scale: 3, opacity: 0, duration: 0.2, ease: "power2.out" });
  }

  /**
   * An Area Fire: its zones light one after the other from the firing ship outward, or a burst's from
   * its centre, then a ring on each target. One element for each zone, cut to the area's shape: a cone
   * widens to its last zone, a line stays narrow, a burst fills its zones.
   */
  area({ zones, shape, weapon }, targets) {
    const length = zones.length;
    const step = 0.09;
    // Which way the zones run on screen: a cone or line fired toward zone 1 opens the other way.
    const back = length > 1 ? zones[1] < zones[0] : false;
    // A cone or line starts at the ship, in the middle of its first zone.
    const width = at => shape === "burst" ? 1 : shape === "line" ? 0.22 : 0.06 + 0.94 * Math.max(0, at - 0.5) / Math.max(0.5, length - 0.5);
    zones.forEach((zone, i) => {
      const r = this.app.element.querySelector(`.zone[data-zone="${zone}"]`)?.getBoundingClientRect();
      if (!r) return;
      const start = shape !== "burst" && i === 0 ? 0.5 : 0;
      // The corners along the shot (0 to 1) and across it, mapped to the panel's layout.
      const corner = (along, across) => {
        const [x, y] = [100 * (back ? 1 - along : along), 100 * across];
        return this.app.vertical ? `${y}% ${x}%` : `${x}% ${y}%`;
      };
      const [near, far] = [width(i + start) / 2, width(i + 1) / 2];
      const cell = this.add(`fx-area ${weapon === "missile" ? "missile" : "beam"}`);
      cell.dataset.zone = zone;
      cell.style.clipPath = `polygon(${[[start, 0.5 - near], [1, 0.5 - far], [1, 0.5 + far], [start, 0.5 + near]].map(c => corner(...c)).join(", ")})`;
      gsap.set(cell, { x: r.left - this.origin.left, y: r.top - this.origin.top, width: r.width, height: r.height, opacity: 0 });
      const delay = step * (shape === "burst" ? Math.abs(i - (length - 1) / 2) : i);
      this.timeline(cell).to(cell, { opacity: 1, duration: 0.12, delay, ease: "power2.out" })
        .to(cell, { opacity: 0, duration: 0.5, ease: "power1.in" }, "+=0.12");
    });
    for (const target of targets) {
      const i = zones.indexOf(shipZone(target));
      this.ring(target, "neutral", 1, 0.12 + step * (shape === "burst" ? Math.abs(i - (length - 1) / 2) : Math.max(0, i)));
    }
  }

  ring(tokenDoc, tone, count = 1, delay = 0) {
    const p = this.point(tokenDoc);
    for (let i = 0; i < count; i++) {
      const ring = this.add(`fx-ring ${tone}`, p);
      gsap.set(ring, { width: p.r * 2 + 6, height: p.r * 2 + 6 });
      this.timeline(ring).fromTo(ring, { scale: 0.6, opacity: 1 },
        { scale: 1.9, opacity: 0, duration: 0.7, ease: "power2.out", delay: delay + i * 0.22 });
    }
  }

  sparks(p, count) {
    for (let i = 0; i < count; i++) {
      const spark = this.add("fx-spark", p);
      const angle = Math.random() * Math.PI * 2;
      const distance = p.r * (0.8 + Math.random() * 1.2);
      this.timeline(spark).to(spark, {
        x: p.x + Math.cos(angle) * distance, y: p.y + Math.sin(angle) * distance,
        opacity: 0, duration: 0.45 + Math.random() * 0.3, ease: "power2.out",
      });
    }
  }

  /** Shakes the whole panel; the class marks it while it runs. Off under "Reduce effects". */
  shake(strength, duration) {
    if (reduced()) return;
    const el = this.app.element;
    el.classList.add("fx-shaking");
    const steps = Math.max(2, Math.round(duration / 0.05));
    const tl = gsap.timeline({ onComplete: () => el.classList.remove("fx-shaking") });
    for (let i = 0; i < steps; i++) {
      const fade = 1 - i / steps;
      tl.to(el, { x: (Math.random() * 2 - 1) * strength * fade, y: (Math.random() * 2 - 1) * strength * fade, duration: 0.05 });
    }
    tl.to(el, { x: 0, y: 0, duration: 0.05 });
  }

  flash(peak, duration) {
    if (reduced()) return;
    const flash = this.add("fx-flash");
    this.timeline(flash).fromTo(flash, { opacity: peak }, { opacity: 0, duration, ease: "power2.out" });
  }

  hullHit(tokenDoc, critical) {
    const p = this.point(tokenDoc);
    this.sparks(p, critical ? 14 : 8);
    this.shake(critical ? 7 : 3, critical ? 0.5 : 0.25);
    if (critical) this.flash(0.35, 0.5);
  }

  trail(tokenDoc) {
    const p = this.point(tokenDoc);
    const heading = shipHeading(tokenDoc) || 1;
    const d = this.direction(-heading);
    const trail = this.add("fx-trail");
    gsap.set(trail, { x: p.x, y: p.y, yPercent: -50, width: p.r * 5, transformOrigin: "0% 50%",
      rotation: Math.atan2(d.y, d.x) * 180 / Math.PI });
    this.timeline(trail)
      .fromTo(trail, { scaleX: 0, opacity: 1 }, { scaleX: 1, duration: 0.25, ease: "power2.out" })
      .to(trail, { opacity: 0, duration: 0.6 });
  }

  /** A ship shape drawn on the layer, pointing along `heading` (0: pointing right, as a hazard has none). */
  ghost(p, heading, paths = [TRIANGLE]) {
    const rotation = !heading ? 0 : this.app.vertical ? (heading > 0 ? 90 : 270) : (heading > 0 ? 0 : 180);
    const ghost = this.add("fx-ghost", p);
    gsap.set(ghost, { width: p.r * 2, height: p.r * 2, rotation });
    ghost.innerHTML = `<svg viewBox="0 0 40 40" aria-hidden="true">${paths.map(d => `<path d="${d}"/>`).join("")}</svg>`;
    return ghost;
  }

  blur(tokenDoc) {
    const p = this.point(tokenDoc);
    const side = this.app.vertical ? { x: 1, y: 0 } : { x: 0, y: 1 };
    for (const sign of [-1, 1]) {
      const ghost = this.ghost(p, shipHeading(tokenDoc));
      this.timeline(ghost).fromTo(ghost, { opacity: 0.9, filter: "blur(0px)" }, {
        x: p.x + side.x * sign * p.r * 1.5, y: p.y + side.y * sign * p.r * 1.5,
        opacity: 0, filter: "blur(3px)", duration: 0.6, ease: "power2.out",
      });
    }
  }

  /** The heading already changed: a ghost turns from the old heading to the new one. */
  flip(tokenDoc) {
    const p = this.point(tokenDoc);
    const heading = shipHeading(tokenDoc);
    const ghost = this.ghost(p, -heading);
    this.timeline(ghost).to(ghost, { rotation: `+=180`, duration: 0.45, ease: "power2.inOut" })
      .to(ghost, { opacity: 0, duration: 0.25 });
  }

  /** A line sweeping across the zones within the ship's sensor range (the whole map without a ship). */
  sweep(tokenDoc) {
    const root = this.app.element;
    const count = sensorZones(canvas.scene);
    const zone = tokenDoc ? shipZone(tokenDoc) : null;
    const range = tokenDoc?.actor && isStarship(tokenDoc.actor) ? sensorRange(tokenDoc.actor) : count;
    const lo = zone === null ? 0 : Math.max(0, zone - range);
    const hi = zone === null ? count - 1 : Math.min(count - 1, zone + range);
    const first = root.querySelector(`.zone[data-zone="${lo}"]`)?.getBoundingClientRect();
    const last = root.querySelector(`.zone[data-zone="${hi}"]`)?.getBoundingClientRect();
    if (!first || !last) return;
    const o = this.origin;
    const line = this.add("fx-sweep");
    if (this.app.vertical) {
      gsap.set(line, { x: first.left - o.left, width: first.width, height: 2 });
      this.timeline(line).fromTo(line, { y: first.top - o.top, opacity: 1 },
        { y: last.bottom - o.top, duration: 0.9, ease: "none" }).to(line, { opacity: 0, duration: 0.2 });
    } else {
      gsap.set(line, { y: first.top - o.top, height: first.height, width: 2 });
      this.timeline(line).fromTo(line, { x: first.left - o.left, opacity: 1 },
        { x: last.right - o.left, duration: 0.9, ease: "none" }).to(line, { opacity: 0, duration: 0.2 });
    }
  }

  /** Four corner brackets closing on the ship. */
  brackets(tokenDoc) {
    const p = this.point(tokenDoc);
    const lock = this.add("fx-lock", p);
    lock.innerHTML = "<i></i><i></i><i></i><i></i>";
    this.timeline(lock)
      .fromTo(lock, { width: p.r * 6, height: p.r * 6, opacity: 0 },
        { width: p.r * 2 + 8, height: p.r * 2 + 8, opacity: 1, duration: 0.35, ease: "power3.out" })
      .to(lock, { opacity: 0, duration: 0.4 }, "+=0.5");
  }

  /** Compromised and destroyed: a long shake and flash; a destroyed ship's triangle breaks apart. */
  alarm(tokenDoc, destroyed) {
    this.shake(6, 1.1);
    this.flash(0.45, 1.1);
    if (!destroyed) return;
    const p = this.point(tokenDoc);
    const heading = tokenDoc ? shipHeading(tokenDoc) : 0;
    this.sparks(p, 16);
    FRAGMENTS.forEach((d, i) => {
      const piece = this.ghost(p, heading, [d]);
      piece.classList.add("fragment");
      const angle = (i / FRAGMENTS.length) * Math.PI * 2 + Math.random();
      this.timeline(piece).to(piece, {
        x: p.x + Math.cos(angle) * p.r * 2.5, y: p.y + Math.sin(angle) * p.r * 2.5,
        rotation: `+=${(Math.random() * 2 - 1) * 200}`, opacity: 0, duration: 1.2, ease: "power2.out",
      });
    });
  }
}

/* -------------------------------------------- */
/*  Lasting visuals, drawn from state           */
/* -------------------------------------------- */

let alertState = "off"; // "off" | "pulse" | "steady"
let sparksEl = null;
let labelsEl = null;
let ticking = false;

/**
 * The red alert is Canvas FX's screen border. There is one border for the whole client, and every
 * call goes to every client, so it is called when this client's own answer changes and never on each
 * sync: a sync runs on every token move, and an "off" on each one would also switch off a border a
 * GM's macro turned on.
 */
function syncAlert(alert) {
  const next = !alert ? "off" : reduced() ? "steady" : "pulse";
  if (next === alertState) return;
  alertState = next;
  // `active` is always passed: without it Canvas FX toggles.
  CanvasFX.ScreenBorder({ active: alert, color: danger(), thickness: 12, pulse: next === "pulse", users: [game.user.name] });
}

/**
 * Above the canvas, below the interface. #board (z-index 0) comes after #interface in <body>, and
 * the interface's panels carry positive z-indices, so a z-index 0 layer right after #board paints
 * over the canvas and under every panel (measured on 14.371).
 */
function overlay(className) {
  const el = document.createElement("div");
  el.className = `${MODULE_ID} ${TOOLKIT_ID} ${className}`;
  const board = document.getElementById("board");
  if (board) board.after(el);
  else document.body.append(el);
  return el;
}

const debouncedSync = foundry.utils.debounce(() => syncLasting(), 50);

/**
 * Red alert while the viewed scene's player starship is compromised; sparks over every malfunctioning
 * station there; a label over every station that names its type and who helms it.
 */
function syncLasting() {
  const scene = canvas.ready ? canvas.scene : null;
  const player = scene ? playerShipToken(scene) : null;
  const alert = !!player?.actor && (starshipData(player.actor)?.conditions?.compromised ?? 0) > 0;
  syncAlert(alert);

  const wanted = new Set();
  const labels = [];
  const labelled = game.settings.get(MODULE_ID, SETTING_STATION_LABELS);
  for (const region of scene?.regions ?? []) {
    const behavior = region.behaviors.find(b => b.type === BATTLE_STATION && !b.disabled);
    const starship = behavior?.system.starship ? fromUuidSync(behavior.system.starship) : null;
    const station = isStarship(starship) && starshipData(starship).stations?.find(s => s.id === behavior.system.stationId);
    if (station?.malfunctioning) wanted.add(region.id);
    // A player sees the label of a Region they can see on the map, as a GM sees every one.
    const seen = game.user.isGM || region.visibility === CONST.REGION_VISIBILITY.ALWAYS;
    if (station && labelled && seen) labels.push({ region, station, name: stationName(station, starshipData(starship).stations) });
  }
  syncLabels(labels);
  if (wanted.size) sparksEl ??= overlay("sbattle-sparks");
  for (const el of [...(sparksEl?.children ?? [])]) {
    if (!wanted.has(el.dataset.regionId)) el.remove();
  }
  for (const id of wanted) {
    if (sparksEl.querySelector(`[data-region-id="${id}"]`)) continue;
    const el = document.createElement("div");
    el.className = "station-sparks";
    el.dataset.regionId = id;
    // Each spark flies its own way; the loop itself is CSS.
    for (let i = 0; i < 10; i++) {
      const spark = document.createElement("i");
      const angle = Math.random() * Math.PI * 2;
      const distance = 14 + Math.random() * 22;
      spark.style.setProperty("--dx", `${Math.cos(angle) * distance}px`);
      spark.style.setProperty("--dy", `${Math.sin(angle) * distance - 10}px`);
      spark.style.animationDelay = `${-Math.random()}s`;
      el.append(spark);
    }
    sparksEl.append(el);
  }
  if (!wanted.size) {
    sparksEl?.remove();
    sparksEl = null;
  }
  setTicking(!!sparksEl || !!labelsEl);
}

/** Rebuilt on every sync: a label is a few nodes, and its text changes with the helm. */
function syncLabels(labels) {
  if (!labels.length) {
    labelsEl?.remove();
    labelsEl = null;
    return;
  }
  labelsEl ??= overlay("sbattle-station-labels");
  labelsEl.replaceChildren(...labels.map(({ region, station, name }) => {
    const el = document.createElement("div");
    el.className = "station-label";
    el.dataset.regionId = region.id;
    el.style.setProperty("--station-color", STATION_COLORS[station.type] ?? "transparent");
    const type = document.createElement("span");
    type.className = "type";
    type.textContent = name;
    const helm = document.createElement("span");
    const crew = stationCrew(region).map(t => t.name);
    helm.className = crew.length ? "helm" : "helm empty";
    helm.textContent = crew.length ? crew.join(", ") : loc("Scene.EmptyStation");
    el.append(type, " — ", helm);
    return el;
  }));
  placeOverlays();
}

function setTicking(on) {
  if (on === ticking || !canvas.app) return;
  ticking = on;
  if (on) canvas.app.ticker.add(placeOverlays);
  else canvas.app.ticker.remove(placeOverlays);
}

/**
 * Every frame, from world to screen coordinates: each station's sparks at its Region's centre, and
 * each label at the middle of its Region's top edge.
 */
function placeOverlays() {
  const transform = canvas.stage?.worldTransform;
  const place = (layer, anchor, minWidth = 0) => {
    for (const el of layer?.children ?? []) {
      const bounds = canvas.scene?.regions.get(el.dataset.regionId)?.object?.bounds;
      el.hidden = !bounds || !transform || bounds.width * transform.a < minWidth;
      if (el.hidden) continue;
      const p = transform.apply(anchor(bounds));
      el.style.transform = `translate(${p.x}px, ${p.y}px)`;
    }
  };
  place(sparksEl, b => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 }));
  place(labelsEl, b => ({ x: b.x + b.width / 2, y: b.y }), MIN_LABELLED_WIDTH);
}
