import { clamp, lerp, smoothstep } from '../core/math.js';
import { DATUM_M, FAR_HALF, FAR_LIFT, VERTICAL } from '../config.js';
import { outside, regionAt } from '../open/Region.js';
import { blur, buildFacets, floorOf, metresAt } from './shape.js';

const FAR_CELL = 92, NEAR_CELL = 20; // size of a hill facet here, and in a region
const AROUND = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];

/** The whole land out to Bukhansan, coarse: what one sees beyond the regions, and in place of those that are not open. */
export class FarLand {
  /** Computes it from a dataset. What comes back is plain data; `new FarLand(data)` answers questions about it, and `tris` are only for drawing. */
  static survey(dataset) {
    const around = [[0, 0], [55, 0], [-55, 0], [0, 55], [0, -55]], corner = { x0: -FAR_HALF, z0: -FAR_HALF };
    const heightAt = (x, z) => {
      const near = around.map(([dx, dz]) => metresAt(dataset, x + dx, z + dz)), low = Math.min(...near), high = Math.max(...near);
      const lift = lerp(1, FAR_LIFT, smoothstep(0, 3000, outside(x, z)));
      return (lerp(low, high, smoothstep(90, 190, low)) - DATUM_M) * VERTICAL * lift; // towns lose their towers, summits keep their height
    };
    const { positions, m, peak, tris } = buildFacets({ ...corner, w: FAR_HALF * 2, d: FAR_HALF * 2 }, FAR_CELL, corner, heightAt);
    // Sorted by the regions they lie in: once all of those are open, their own hills stand there instead. Those on the outer rim stay.
    const sorted = new Map(), side = [[NEAR_CELL, 0], [-NEAR_CELL, 0], [0, NEAR_CELL], [0, -NEAR_CELL]];
    for (let t = 0; t < tris.length; t += 3) {
      const v = tris.slice(t, t + 3), ids = new Set();
      let rim = false;
      for (const k of v) { const x = positions[k * 3], z = positions[k * 3 + 2]; if (side.some(([dx, dz]) => !regionAt(x + dx, z + dz))) rim = true; else ids.add(regionAt(x, z)?.id ?? ''); }
      const key = rim || ids.has('') ? '' : [...ids].join('+');
      sorted.has(key) ? sorted.get(key).push(...v) : sorted.set(key, v);
    }
    // The floor is sampled on a plain grid twice as coarse.
    const n = Math.ceil(m / 2), step = (FAR_HALF * 2) / (n - 1), y = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) y[j * n + i] = floorOf((Math.min(...around.map(([dx, dz]) => metresAt(dataset, i * step - FAR_HALF + dx, j * step - FAR_HALF + dz))) - DATUM_M) * VERTICAL);
    return { positions, m, peak, tris: [...sorted].map(([under, list]) => ({ under, list })), floor: { n, step, y: blur(y, n, n, 1) } };
  }

  constructor(data) { Object.assign(this, data); }

  /** Height of the summit that the hills here belong to: it sets their colours, and regions take it over at their rims. */
  peakAt(x, z) {
    const { peak, m } = this, u = clamp((x + FAR_HALF) / FAR_CELL, 0, m - 1.001), v = clamp((z + FAR_HALF) / FAR_CELL, 0, m - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * m + i;
    return (peak[k] * (1 - a) + peak[k + 1] * a) * (1 - b) + (peak[k + m] * (1 - a) + peak[k + m + 1] * a) * b;
  }

  /** Height of the coarse land beyond the regions, exactly as its triangles are drawn. */
  at(x, z) {
    const { positions: P, m, floor: { n, step, y } } = this, u = clamp((x + FAR_HALF) / step, 0, n - 1.001), v = clamp((z + FAR_HALF) / step, 0, n - 1.001);
    const i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * n + i;
    let top = a + b < 1 ? y[k] + (y[k + 1] - y[k]) * a + (y[k + n] - y[k]) * b : y[k + n + 1] + (y[k + n] - y[k + n + 1]) * (1 - a) + (y[k + 1] - y[k + n + 1]) * (1 - b);
    const over = (p, q, r) => {
      p *= 3; q *= 3; r *= 3;
      const det = (P[q + 2] - P[r + 2]) * (P[p] - P[r]) + (P[r] - P[q]) * (P[p + 2] - P[r + 2]);
      const s = ((P[q + 2] - P[r + 2]) * (x - P[r]) + (P[r] - P[q]) * (z - P[r + 2])) / det, t = ((P[r + 2] - P[p + 2]) * (x - P[r]) + (P[p] - P[r]) * (z - P[r + 2])) / det;
      if (s < 0 || t < 0 || s + t > 1) return false;
      top = Math.max(top, s * P[p + 1] + t * P[q + 1] + (1 - s - t) * P[r + 1]);
      return true;
    };
    const ci = Math.floor((x + FAR_HALF) / FAR_CELL), cj = Math.floor((z + FAR_HALF) / FAR_CELL);
    for (const [di, dj] of AROUND) { // the corners are jittered, so the triangle may belong to a cell next door
      const I = ci + di, J = cj + dj;
      if (I < 0 || J < 0 || I > m - 2 || J > m - 2) continue;
      const c = J * m + I, d = c + 1, e = c + m, f = e + 1;
      if ((I + J) & 1 ? over(c, e, d) || over(d, e, f) : over(c, e, f) || over(c, f, d)) break;
    }
    return top;
  }
}
