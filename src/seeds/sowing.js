import { RNG, hashSeed } from '../core/prng.js';
import { clamp, lerp, smoothstep } from '../core/math.js';

/*
 * What becomes of a seed that is sown: the rules, as numbers only (no scene, no DOM; runs in Node).
 * It always sprouts, at once, before the eyes of whoever sowed it. The ground decides only how tall it grows and how long it lives.
 */

/** Species whose seeds can be sown: all there are. */
export const SOWABLE = ['disc', 'helical', 'brush', 'frond', 'cap', 'spindle', 'lattice', 'drop', 'cell'];

export const DAY = 86400;
/** Seconds from landing: when the shoot comes out of the ground, and how long it takes to unfold; its later growth, quick at first (`quick`) and slow in the end (`grown`). */
export const GROWTH = { wakes: 0.7, unfolds: 8.5, on: 12, quick: 60, grown: 7 * DAY, fades: DAY };
/** Height of the shoot once it has unfolded: a seed sown on foot is small (see AFOOT in SeedSystem.js), one let fall from the air is five times as large. */
export const FIRST = { afoot: 1.1, aloft: 5.2 };
/** And at most so far from its middle to its rim: rings lie broad, and one hangs only 12 m before it. */
export const BROAD = { afoot: 0.9, aloft: 5 };

/** The DNA of a seed: of every gene one copy came from each parent. Counted ones and colours show one of the two, the others lie somewhere between. */
export function merge(a, b, seed) {
  const rng = new RNG(hashSeed(seed, 'merge')), out = {};
  for (const name of Object.keys(a)) { const t = rng.next(), whole = Number.isInteger(a[name]) && Number.isInteger(b[name]); out[name] = whole ? (t < 0.5 ? a : b)[name] : lerp(a[name], b[name], 0.5 + (t - 0.5) * 0.7); }
  return out;
}

/**
 * What a place gives a plant: its height in the end, in metres, and its days. For a disc tree level ground by water, or near a
 * station, is best; for the others `likes`, 0 to 1, tells how gladly their kind grows there (TreeSpecies.suitability).
 */
export function landAt({ slope, water, hub, mountain }, likes = null) {
  const good = likes !== null ? clamp(0.25 + 0.75 * likes) : clamp((0.3 + 0.4 * Math.exp(-water / 110) + 0.35 * hub) * lerp(1, 0.35, clamp(slope * 1.6)) * (mountain ? 0.6 : 1));
  return { most: lerp(6, 17, good), days: Math.round(lerp(14, 60, good)) };
}

/** Its height at an age in seconds. The shader has the same sum (`sownSize` in floraMaterial.js), but for the last day, in which it sinks back into the ground. */
export function tallAt({ first, most, days }, age) {
  const { on, quick, grown, fades } = GROWTH, on1 = clamp(Math.log1p(Math.max(0, age - on) / quick) / Math.log1p(grown / quick));
  return (first + (most - first) * on1) * fadeAt({ days }, age) * smoothstep(GROWTH.wakes, GROWTH.wakes + GROWTH.unfolds * 0.7, age);
}
export const fadeAt = ({ days }, age) => 1 - smoothstep(days * DAY - GROWTH.fades, days * DAY, age);
export const gone = ({ days }, age) => age >= days * DAY;

/**
 * Another grew up beside it: it will not grow beyond `limit` metres, nor shrink. From its present height it goes on smoothly
 * to its new one, as the sum in tallAt() (and in the shader) allows.
 */
export function restrain(plant, limit, age) {
  if (limit >= plant.most) return;
  const { on, quick, grown } = GROWTH, k = Math.min(0.98, clamp(Math.log1p(Math.max(0, age - on) / quick) / Math.log1p(grown / quick))), now = plant.first + (plant.most - plant.first) * k, most = Math.max(limit, now * 1.05);
  if (most >= plant.most) return;
  plant.first = (now - most * k) / (1 - k); plant.most = most;
}

/**
 * The nearest place to (x, z) where it can stand, and the room it has there: never on a track or in water, not in a trunk,
 * a ruin or another's foot. `ask` tells of a place how many metres it is free; `far`: how far off one may look; `step`: how closely.
 */
export function spotNear({ x, z }, ask, need, far, step = 1) {
  let best = { x, z, room: ask(x, z) }; if (best.room >= need) return best;
  for (let r = step; r < far; r += Math.max(step, r * 0.18)) {
    let here = null;
    for (let i = 0, n = Math.max(8, Math.round(r * 2)); i < n; i++) { const a = (i / n) * 6.28319, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, room = ask(px, pz); if (!here || room > here.room) here = { x: px, z: pz, room }; }
    if (here.room >= need) return here;
    if (here.room > best.room) best = here;
  }
  return best;
}

/** What is remembered of the plants on this device, as text and back. Anything that cannot be read is left out, never guessed. */
const KEYS = ['lon', 'lat', 'born', 'seed', 'first', 'most', 'days'];
export const write = (plants) => JSON.stringify({ v: 1, plants: plants.map((p) => ({ ...Object.fromEntries(KEYS.map((k) => [k, p[k]])), site: p.site, genes: p.genes, species: p.species })) });
export function read(text) {
  try {
    const { v, plants } = JSON.parse(text);
    return v !== 1 || !Array.isArray(plants) ? [] : plants.filter((p) => p && KEYS.every((k) => Number.isFinite(p[k])) && SOWABLE.includes(p.species) && p.genes && Object.values(p.genes).every(Number.isFinite) && p.site);
  } catch { return []; }
}
