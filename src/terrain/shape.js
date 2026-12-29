import { Noise2D } from '../core/noise.js';
import { clamp, lerp, smoothstep } from '../core/math.js';
import { worldToLonLat } from '../data/projection.js';
import { FACET_LINE } from '../config.js';

export const HEM = 14; // facets go on this far below FACET_LINE, so that they end under the floor

/** Elevation in metres: file data where present, fading into the procedural model at its edge. */
export function metresAt({ elevation, procedural }, x, z) {
  if (elevation) {
    const [lon, lat] = worldToLonLat(x, z), m = elevation.sample(lon, lat);
    if (m !== null) {
      const inside = Math.min(...[[360, 0], [-360, 0], [0, 360], [0, -360]].map(([dx, dz]) => { for (let k = 1; k <= 3; k++) if (elevation.sample(...worldToLonLat(x + (dx * k) / 3, z + (dz * k) / 3)) === null) return (k - 1) / 3; return 1; }));
      return inside < 1 ? lerp(procedural.elevationAt(x, z), m, smoothstep(0, 1, inside)) : m;
    }
  }
  return procedural.elevationAt(x, z);
}

/**
 * Jittered coarse grid; triangles survive down to where all of them is under the floor, or their hem would hang in the air.
 * `grid`: its corner (x0, z0) and size (w, d). Every region counts its cells from the same corner of the world, so that two that
 * lie side by side share the points along their border.
 */
export function buildFacets(grid, cell, from, heightAt, knollAt, groundAt) {
  const rim = knollAt ? 1 : 0, x0 = grid.x0 - rim * cell, z0 = grid.z0 - rim * cell; // one more row all round: `brim`, never drawn, tells how high the land next door stands along the border
  const m = Math.ceil(grid.w / cell) + 1 + rim * 2, rows = Math.ceil(grid.d / cell) + 1 + rim * 2, i0 = Math.round((x0 - from.x0) / cell), j0 = Math.round((z0 - from.z0) / cell);
  const jitter = new Noise2D(911);
  const P = new Float32Array(m * rows * 3), raw = new Float32Array(m * rows), shown = new Uint8Array(m * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < m; i++) {
    const k = j * m + i, I = i + i0, J = j + j0;
    const x = x0 + (i + jitter.at(I * 7.31, J * 5.17) * 0.42) * cell;
    const z = z0 + (j + jitter.at(I * 4.77 + 50, J * 8.23) * 0.42) * cell;
    const y = heightAt(x, z);
    raw[k] = y;
    P[k * 3] = x; P[k * 3 + 1] = y - 1.8 - 1.2 * Math.max(0, FACET_LINE - y); P[k * 3 + 2] = z;
    if (knollAt) { P[k * 3 + 1] = Math.max(P[k * 3 + 1], knollAt(x, z)); shown[k] = P[k * 3 + 1] > groundAt(x, z) - 1 ? 1 : 0; } else shown[k] = y > FACET_LINE - HEM ? 1 : 0;
  }
  // The summit of each massif, so low hills show the full plum-to-cream gradient too.
  let peak = extreme(raw, m, rows, Math.max(1, Math.round(800 / cell)), Math.max);
  peak = blur(peak, m, rows, Math.max(1, Math.round(180 / cell)));

  const tris = [], brim = [];
  let into = tris;
  const add = (a, b, c) => { if (shown[a] || shown[b] || shown[c]) into.push(a, b, c); };
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < m - 1; i++) {
    const a = j * m + i, b = a + 1, c = a + m, e = c + 1;
    into = i < rim || j < rim || i >= m - 1 - rim || j >= rows - 1 - rim ? brim : tris;
    if ((i + i0 + j + j0) & 1) { add(a, c, b); add(b, c, e); } else { add(a, c, e); add(a, e, b); }
  }
  return { positions: P, peak, tris, brim, m };
}

/** The valley floor follows the land up to the foot of the mountains and levels out under them. */
export function floorOf(y) {
  const knee = FACET_LINE - 26;
  return y < knee ? Math.max(y, -24) : knee + 30 * (1 - Math.exp(-(y - knee) / 30));
}

/** Lowest or highest value in the square around each point. */
export function extreme(src, n, rows, r, pick) {
  const run = (a, along) => {
    const out = new Float32Array(n * rows);
    for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) {
      let v = a[j * n + i];
      for (let k = -r; k <= r; k++) { const p = along ? clamp(i + k, 0, n - 1) : i, q = along ? j : clamp(j + k, 0, rows - 1); v = pick(v, a[q * n + p]); }
      out[j * n + i] = v;
    }
    return out;
  };
  return run(run(src, true), false);
}

/** Separable box blur. */
export function blur(src, nx, nz, r) {
  const tmp = new Float32Array(nx * nz), out = new Float32Array(nx * nz), w = 2 * r + 1;
  const run = (a, b, off, stride, n) => {
    let s = 0;
    const at = (i) => a[off + clamp(i, 0, n - 1) * stride];
    for (let i = -r; i <= r; i++) s += at(i);
    for (let i = 0; i < n; i++) { b[off + i * stride] = s / w; s += at(i + r + 1) - at(i - r); }
  };
  for (let j = 0; j < nz; j++) run(src, tmp, j * nx, 1, nx);
  for (let i = 0; i < nx; i++) run(tmp, out, i, nx, nz);
  return out;
}
