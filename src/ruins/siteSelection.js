import { RNG, hashSeed } from '../core/prng.js';
import { clamp } from '../core/math.js';
import { lonLatToWorld } from '../data/projection.js';
import { FACET_LINE, METERS_PER_UNIT, RUINS } from '../config.js';

/**
 * @typedef {Object} RuinSite
 * @property {string} id
 * @property {string} name
 * @property {number} x
 * @property {number} z
 * @property {number} yaw       heading of the building's long side
 * @property {number} length    world units, along the long side
 * @property {number} width
 * @property {number} height
 * @property {{length:number, width:number, rise:number}|null} [full]  true size of a landmark, for a form that can be as long; `rise` = how much higher it then stands. See RuinPlan.stretch
 * @property {number} tower     0 = broad and low, 1 = tall for its footprint
 * @property {[number, number][]} outline   real footprint in the local frame, -0.5..0.5 on both axes
 */

const INSET = 130; // metres that sites keep from the rim of the planted land

/**
 * Candidate sites, most monumental first. Ruins.js walks this list and keeps each
 * site that fits until `limit` ruins stand.
 */
export function selectSites(buildings, field, { threshold, seed }) {
  const { region } = field, limit = region.portion(Math.min(RUINS.maxCount, Math.max(4, Math.round(threshold * 100 * RUINS.perPercent))));
  const places = field.hubs.filter((h) => h.place);
  const local = buildings.filter((b) => !RUINS.ignore.includes(b.type)).map((b) => {
    const [x, z] = lonLatToWorld(b.lon, b.lat);
    return { b, x, z };
  }).filter((c) => region.core(c.x, c.z) < -INSET);
  if (!local.length) return fallbackSites(field, { limit, seed });

  const { major, minArea, minHeight } = filterMajor(local.map((c) => c.b), threshold);
  const keep = new Set(major), majors = local.filter((c) => keep.has(c.b));
  // An estate of towers collapses into one ruin: count the major buildings close by.
  const cell = 200, grid = new Map(), key = (i, j) => i * 4096 + j;
  for (const c of majors) { const k = key(Math.floor(c.x / cell), Math.floor(c.z / cell)); grid.has(k) ? grid.get(k).push(c) : grid.set(k, [c]); }
  const estate = ({ x, z }) => {
    let n = 0; const i = Math.floor(x / cell), j = Math.floor(z / cell);
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const o of grid.get(key(a, b)) ?? []) if (Math.hypot(o.x - x, o.z - z) < cell) n++;
    return n - 1;
  };
  const sites = majors.filter((c) => inValley(field, c.x, c.z)).map((c) => {
    // Broad and tall both count; the valley around the stations gets first choice.
    const { b, x, z } = c, near = estate(c), merit = Math.hypot(Math.sqrt(b.area) / 42, b.height / 62) + Math.min(near, 14) * 0.05;
    const hub = Math.max(...field.hubs.map((h) => h.weight * Math.exp(-(((x - h.x) ** 2 + (z - h.z) ** 2) / 900 ** 2))));
    const named = places.some((h) => Math.hypot(x - h.x, z - h.z) < 110) ? 1.6 : 1; // what a region is named after stands first
    return { merit: merit * named * (0.55 + 0.75 * hub), site: fromBuilding(b, x, z, near) };
  }).sort((a, b) => b.merit - a.merit).map((s) => s.site);
  const landmarks = local.filter((c) => c.b.id in RUINS.landmarks).map((c) => fromBuilding(...campus(c, local), 0));
  return { sites, limit, landmarks, stats: { source: 'footprints', footprints: local.length, major: major.length, minArea, minHeight } };
}

/** The top `threshold` share by area, plus the top `threshold` share of known heights. */
export function filterMajor(buildings, threshold) {
  const cutoff = (values) => (values.length ? values.sort((a, b) => b - a)[Math.min(values.length - 1, Math.floor(values.length * threshold))] : Infinity);
  const minArea = cutoff(buildings.map((b) => b.area)), minHeight = cutoff(buildings.map((b) => b.height).filter((h) => h > 0));
  return { minArea, minHeight, major: buildings.filter((b) => b.area > minArea || b.height > minHeight) };
}

/** Valley floor or the very foot of a ridge, never the open mountainside. */
function inValley(field, x, z) {
  const [gx, gz] = field.slopeAt(x, z, 20);
  return field.heightAt(x, z) < FACET_LINE + 31 && Math.hypot(gx, gz) < 0.34;
}

/** A landmark of several buildings as one: a box round them all, in its middle. */
function campus({ b, x, z }, local) {
  const { wings } = RUINS.landmarks[b.id];
  if (!wings) return [b, x, z];
  const box = orientedBox([{ b, x, z }, ...local.filter((c) => wings.includes(c.b.id))].flatMap((c) => c.b.outline.map(([u, v]) => [c.x - x + u / METERS_PER_UNIT, z - c.z + v / METERS_PER_UNIT]))), { yaw, long, short, middle: [u, v] } = box, c = Math.cos(yaw), s = Math.sin(yaw);
  const corner = (p, q) => [(p * long * c - q * short * s) * METERS_PER_UNIT, (p * long * s + q * short * c) * METERS_PER_UNIT];
  return [{ ...b, outline: [corner(-0.5, -0.5), corner(0.5, -0.5), corner(0.5, 0.5), corner(-0.5, 0.5)] }, x + u, z - v];
}

function fromBuilding(b, x, z, near) {
  const box = orientedBox(b.outline), long = box.long / METERS_PER_UNIT, short = box.short / METERS_PER_UNIT;
  // Close to life size: a lone building keeps its bulk, an estate that fell in on itself makes a larger one.
  const length = clamp(30 + long * 0.85 + Math.min(near, 14) * 3, 66, 178), width = clamp(18 + short * 0.9 + Math.min(near, 14) * 1.7, 36, length * 0.8);
  // A ruin of common size would be lost in the middle of a large building's place.
  const full = b.id in RUINS.landmarks ? { length: long * 0.95, width: Math.max(short, long * 0.2), rise: 1.18 } : null;
  const tall = b.height || 9 + Math.sqrt(b.area) * 0.16;
  return {
    id: b.id, name: b.name, x, z, yaw: box.yaw, length, width, full,
    height: clamp(20 + tall * 0.72 + Math.sqrt(b.area) * 0.18, 34, 84),
    tower: clamp(tall / (Math.sqrt(b.area) + 25)), outline: box.outline,
  };
}

/** Minimum-area bounding box, trying each edge direction of the footprint. */
function orientedBox(outline) {
  let best = null;
  outline.forEach(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length], l = Math.hypot(bx - ax, by - ay);
    if (l < 0.5) return;
    const c = (bx - ax) / l, s = (by - ay) / l;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of outline) { const u = x * c + y * s, v = -x * s + y * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const size = (u1 - u0) * (v1 - v0);
    if (!best || size < best.size) best = { size, c, s, u0, u1, v0, v1 };
  });
  let { c, s, u0, u1, v0, v1 } = best;
  if (v1 - v0 > u1 - u0) [c, s, u0, u1, v0, v1] = [-s, c, v0, v1, -u1, -u0]; // turn 90 degrees
  // North is -z, so the local z axis is minus the box's v axis; yaw is a rotation about +y.
  return {
    yaw: Math.atan2(s, c), long: u1 - u0, short: v1 - v0, middle: [((u0 + u1) * c - (v0 + v1) * s) / 2, ((u0 + u1) * s + (v0 + v1) * c) / 2],
    outline: outline.map(([x, y]) => [((x * c + y * s) - u0) / (u1 - u0) - 0.5, 0.5 - ((-x * s + y * c) - v0) / (v1 - v0)]),
  };
}

/** No footprints: as many sites again, around the station hubs and along the ridge foothills. */
function fallbackSites(field, { limit, seed }) {
  const { region } = field, rng = new RNG(hashSeed(seed, 'fallback', ...region.salt)), sites = [], hubs = field.hubs.filter((h) => region.core(h.x, h.z) < 1500).sort((a, b) => b.weight - a.weight).slice(0, 5);
  for (let i = 0, tries = 0; i < 800 && tries < 45000; tries++) {
    const foothill = i % 3 === 2; let x, z;
    if (foothill) {
      [x, z] = region.anywhere(rng, INSET);
      const y = field.groundAt(x, z);
      if (y < FACET_LINE - 24 || y > FACET_LINE + 1) continue;
    } else {
      const h = hubs[Math.floor(rng.next() ** 1.6 * hubs.length)], a = rng.next() * 6.283, r = rng.range(90, 1300);
      x = h.x + Math.cos(a) * r; z = h.z + Math.sin(a) * r;
    }
    if (region.core(x, z) > -INSET || !inValley(field, x, z)) continue;
    // Plain bar, L and stepped plans stand in for surveyed footprints.
    const a = rng.range(-0.2, 0.25), b = rng.range(-0.2, 0.25);
    const outline = rng.pick([
      [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]],
      [[-0.5, -0.5], [0.5, -0.5], [0.5, b], [a, b], [a, 0.5], [-0.5, 0.5]],
      [[-0.5, -0.5], [a, -0.5], [a, -0.25], [0.5, -0.25], [0.5, 0.5], [b, 0.5], [b, 0.3], [-0.5, 0.3]],
    ]);
    const length = rng.range(70, 165);
    sites.push({ id: ['site', ...region.salt, i].join('-'), name: '', x, z, yaw: rng.range(0, 6.283), length, width: length * rng.range(0.4, 0.7), height: rng.range(36, 86), tower: rng.next(), outline });
    i++;
  }
  return { sites, limit, stats: { source: 'procedural', footprints: 0, major: sites.length, minArea: null, minHeight: null } };
}
