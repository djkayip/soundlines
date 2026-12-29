import { Vector3 } from 'three';
import { RNG, hashSeed } from '../core/prng.js';

/*
 * The strands of roads and metro and the surfaces of streams as plain arrays, worked out away from the screen
 * (src/open/Surveyor.js) and drawn by Soundlines.js.
 */

const STYLE = {
  road: { width: [0.62, 0.5, 0.4], weave: 0.5, lift: 0.45 },
  rail: { strands: [6, 5, 4], spread: [2.6, 2.2, 2], width: [0.34, 0.3, 0.3], weave: 0.05, lift: 1.1 },
  water: { strands: [0, 0, 0], spread: [10, 7, 5], bank: 0, lift: 0.3 }, // no strands: a surface with ripples running down it
};

const HALO = 7, COLUMNS = 6; // metres of light beyond each edge, and the strips it is drawn in
const TILE = 650;             // metres to a stretch of track that is drawn or left out as one

/** @returns {{road:object[], rail:object[], water:object[]}} */
export const lineParts = (field) => Object.fromEntries(Object.keys(STYLE).map((kind) => [kind, buildBundles(field, field.paths.filter((p) => p.kind === kind), STYLE[kind])]));

const ONE = 32767; // 1 in a normalised 16-bit attribute

/** A road has a strand every two metres or so, up to 18. */
function strandsOf({ kind, rank, points }, style) {
  return kind === 'road' ? Math.min(18, Math.max(4, Math.round(points.reduce((s, p) => s + p.half, 0) / points.length) + 2)) : style.strands[rank - 1];
}

/** One geometry per tile of land that a line of this kind crosses. */
function buildBundles(field, paths, style) {
  const tiles = new Map();
  for (const path of paths) {
    const { points: P } = path, tileOf = (i) => `${Math.floor(P[i].x / TILE)},${Math.floor(P[i].z / TILE)}`;
    for (let from = 0; from < P.length - 1;) {
      const key = tileOf(from); let to = from + 1;
      while (to < P.length - 1 && tileOf(to) === key) to++;
      if (!tiles.has(key)) tiles.set(key, []);
      tiles.get(key).push({ path, from, to }); from = to; // neighbours share the point where they meet
    }
  }
  return [...tiles.values()].map((runs) => buildBundle(field, runs, style));
}

/** The index holds every point first, then two coarser drawings of the same strips. */
function buildBundle(field, runs, style) {
  const T = new Vector3(), strands = (path) => strandsOf(path, style);
  const EVERY = [3, 6];
  let verts = 0, faces = 0; const far = EVERY.map(() => 0);
  for (const { path, from, to } of runs) { const n = to - from + 1, c = strands(path); verts += n * (c * 2 + COLUMNS + 1); faces += (n - 1) * (c + COLUMNS) * 2; EVERY.forEach((e, k) => { far[k] += Math.ceil((n - 1) / e) * (c + COLUMNS) * 2; }); }
  // Packed small: these are the longest things in the world.
  const pos = new Float32Array(verts * 3), side = new Int16Array(verts * 4), run = new Float32Array(verts), data = new Int16Array(verts * 2), idx = new Uint32Array((faces + far[0] + far[1]) * 3);
  let v = 0, t = 0; const ends = [faces * 3, (faces + far[0]) * 3], levels = [{ start: 0, count: faces * 3, stray: 0 }, { start: ends[0], count: far[0] * 3, stray: 0.55 }, { start: ends[1], count: far[1] * 3, stray: 1.7 }];
  const put = (x, y, z, sx, sz, width, across, along, seed, fade) => { pos.set([x, y, z], v * 3); side.set([sx * ONE, sz * ONE, width * ONE, across * ONE], v * 4); run[v] = along; data.set([seed * ONE, fade * ONE], v * 2); return v++; };
  const quad = (a, b, c, d) => { idx.set([a, b, c, c, b, d], t); t += 6; };
  /** The same strip between columns `a` and `b` from fewer of its `n` rows, `row` vertices apart. */
  const sparse = (first, n, row, a, b) => EVERY.forEach((e, k) => { for (let i = 0; i < n - 1; i += e) { const p = first + i * row, q = first + Math.min(i + e, n - 1) * row; idx.set([p + a, q + a, p + b, p + b, q + a, q + b], ends[k]); ends[k] += 6; } });
  for (const { path, from, to } of runs) {
    const rng = new RNG(hashSeed('line', path.name, path.points.length)), r = path.rank - 1, pts = path.points;
    const along = pts.map((_, i) => T.subVectors(pts[Math.min(i + 2, pts.length - 1)], pts[Math.max(i - 2, 0)]).setY(0).normalize().clone());
    const road = path.kind === 'road', edge = pts.map((p) => (road ? p.half : style.spread[r]));
    const count = strands(path), last = pts.length - 1, fade = (i) => Math.min(1, path.loose[0] ? i / 24 : 1, path.loose[1] ? (last - i) / 24 : 1); // where another track goes on, so does the light
    const wet = path.kind === 'water';
    // The light the bundle lies in, drawn first. Its negative seed marks it for the shader and holds the lit share.
    const halo = v, n = to - from + 1;
    for (let i = from; i <= to; i++) {
      const base = v, wide = edge[i] + (style.bank ?? HALO);
      for (let k = 0; k <= COLUMNS; k++) {
        const u = (k / COLUMNS) * 2 - 1, x = pts[i].x - along[i].z * u * wide, z = pts[i].z + along[i].x * u * wide;
        put(x, field.heightAt(x, z) + style.lift - 0.1, z, wet ? along[i].x : 0, wet ? along[i].z : 0, 0, u, i * 5, wet ? edge[i] / 40 : -edge[i] / wide, fade(i));
        if (k && i < to) { const a = base + k - 1, b = a + COLUMNS + 1; quad(a, b, a + 1, b + 1); }
      }
    }
    for (let k = 0; k < COLUMNS; k++) sparse(halo, n, COLUMNS + 1, k, k + 1);
    for (let s = 0; s < count; s++) {
      // Wide strands gather in the middle, hairlines stray to the outside.
      const u = count === 1 ? 0 : (s / (count - 1)) * 2 - 1;
      // The two edges of a road run true, so that its width can be read.
      const kerb = road && Math.abs(u) === 1, share = road ? u : Math.sign(u) * Math.pow(Math.abs(u), 1.25), stray = rng.range(-0.25, 0.25) * (kerb ? 0 : 1);
      const width = style.width[r] * (kerb ? 0.7 : Math.abs(u) > 0.72 ? rng.range(0.16, 0.3) : rng.range(0.55, 1.75));
      const phase = rng.range(0, 6.28), freq = rng.range(0.006, 0.014), seed = rng.next(), first = v;
      for (let i = from; i <= to; i++) {
        T.copy(along[i]);
        const d = i * 5, o = share * edge[i] + stray + Math.sin(d * freq + phase) * style.weave * (road ? 1 - Math.abs(u) : 0.4 + Math.abs(u));
        const x = pts[i].x - T.z * o, z = pts[i].z + T.x * o, y = field.heightAt(x, z) + style.lift;
        const base = v;
        for (const e of [-1, 1]) put(x, y, z, -T.z * e, T.x * e, width / 2, e, d, seed, fade(i));
        if (i < to) quad(base, base + 2, base + 1, base + 3);
      }
      sparse(first, n, 2, 0, 1);
    }
  }
  // Where the land rolls, leaving out points sinks a line into it: such stretches stay fine for longer.
  for (const { path, from, to } of runs) {
    const y = path.points.slice(from, to + 1).map((q) => field.heightAt(q.x, q.z));
    EVERY.forEach((e, k) => { for (let i = 0; i < y.length; i++) { const a = i - (i % e), b = Math.min(a + e, y.length - 1), miss = y[i] - (y[a] + ((y[b] - y[a]) * (i - a)) / Math.max(1, b - a)); levels[k + 1].stray = Math.max(levels[k + 1].stray, miss * 1.5); } });
  }
  return { pos, side, run, data, idx, levels };
}
