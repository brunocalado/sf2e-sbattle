/*!
 * SF2e Starship Battle
 * 2026 https://github.com/brunocalado
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3.
 */

// The sensor panel's sky: three layers of stars drawn once from a seed, then moved by CSS alone.
// The seed is the battle scene's id, so every client draws the same sky and each battle has its own.

// Longer than the panel's zones along the sensor axis in either layout, so no repeat is ever on
// screen at once. The keyframes in sensor-panel.css travel exactly LENGTH.
const LENGTH = 1024;
const BREADTH = 256;

// A grid with random gaps, each star anywhere in its cell: enough to break the lattice at this
// density without sampling distances. Nothing is brighter than --text-2, so no star outshines a marker.
const LAYERS = {
  far:  { cell: 22,  empty: 0.35, radius: [0.4, 0.8], alpha: [0.35, 0.7] },
  mid:  { cell: 44,  empty: 0.45, radius: [0.8, 1.2], alpha: [0.5, 0.85] },
  near: { cell: 110, empty: 0.5,  radius: [1.2, 1.8], alpha: [0.7, 1] },
};

/** Object URLs by scene and layout, as promises, so two renders in a row draw one sky. */
const drawn = new Map();

/** A 32-bit FNV-1a hash of the text, stepped by mulberry32: the same numbers on every client. */
function random(text) {
  let state = 0x811c9dc5;
  for (const char of text) state = Math.imul(state ^ char.codePointAt(0), 0x01000193);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/**
 * The stars of one layer.
 * @param {string} seed
 * @param {"far"|"mid"|"near"} layer
 * @param {number} width
 * @param {number} height
 * @returns {{x: number, y: number, r: number, a: number}[]}
 */
export function starList(seed, layer, width, height) {
  const { cell, empty, radius, alpha } = LAYERS[layer];
  const next = random(`${seed}|${layer}`);
  const between = ([low, high]) => low + next() * (high - low);
  const stars = [];
  for (let top = 0; top < height; top += cell) {
    for (let left = 0; left < width; left += cell) {
      if (next() < empty) continue;
      // The last cells are cut by the edge: a star past it would land in the first ones after the wrap.
      stars.push({
        x: left + next() * Math.min(cell, width - left), y: top + next() * Math.min(cell, height - top),
        r: between(radius), a: between(alpha),
      });
    }
  }
  return stars;
}

async function drawLayer(sceneId, layer, width, height, tone) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = tone;
  for (const { x, y, r, a } of starList(sceneId, layer, width, height)) {
    ctx.globalAlpha = a;
    // Drawn again past each edge it touches, so the tile repeats without a seam.
    for (const dx of [-width, 0, width]) {
      for (const dy of [-height, 0, height]) {
        if (x + dx + r < 0 || x + dx - r > width || y + dy + r < 0 || y + dy - r > height) continue;
        ctx.beginPath();
        ctx.arc(x + dx, y + dy, r, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
  }
  return URL.createObjectURL(await canvas.convertToBlob());
}

/**
 * The three layers as image URLs for one battle scene and layout, drawn once and kept.
 * @param {string} sceneId
 * @param {boolean} vertical  The panel's layout: the tile is long along the sensor axis.
 * @param {{far: string, mid: string, near: string}} tones  CSS colours, read from the panel's tokens.
 * @returns {Promise<{far: string, mid: string, near: string}>}
 */
export function starLayers(sceneId, vertical, tones) {
  const key = `${sceneId}|${vertical ? "vertical" : "horizontal"}`;
  if (!drawn.has(key)) {
    const [width, height] = vertical ? [BREADTH, LENGTH] : [LENGTH, BREADTH];
    drawn.set(key, Promise.all(Object.keys(LAYERS).map(async layer =>
      [layer, await drawLayer(sceneId, layer, width, height, tones[layer])])).then(Object.fromEntries));
  }
  return drawn.get(key);
}

/** Release every image made so far. */
export function dropStarLayers() {
  for (const layers of drawn.values()) {
    layers.then(urls => { for (const url of Object.values(urls)) URL.revokeObjectURL(url); });
  }
  drawn.clear();
}
