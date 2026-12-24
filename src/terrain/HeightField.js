import { CatmullRomCurve3, Vector3 } from 'three';
import { Noise2D } from '../core/noise.js';
import { clamp, smoothstep, lerp } from '../core/math.js';
import { lonLatToWorld, worldToLonLat } from '../data/projection.js';
import { VERTICAL, DATUM_M, WORLD_HALF, CORE_HALF, CELL, FACET_LINE } from '../config.js';

const FACET_CELL = 40;

/**
 * Turns a GeoDataset into the two surfaces the world is made of:
 *  - `ground`: smooth raster, the luminous valley floor. Saturates near FACET_LINE.
 *  - `facets`: coarse jittered triangles that rise out of it as mountains.
 * Also answers placement queries: height, slope, distance to tracks/water.
 */
export class HeightField {
  constructor(dataset) {
    this.dataset = dataset;
    this.n = Math.round((WORLD_HALF * 2) / CELL) + 1;
    this.paths = this.#buildPaths(dataset.lines);
    this.hubs = dataset.hubs.map((h) => { const [x, z] = lonLatToWorld(h.lon, h.lat); return { ...h, x, z }; });
    this.trackDist = this.#distanceRaster(this.paths.filter((p) => p.kind !== 'water'));
    this.waterDist = this.#distanceRaster(this.paths.filter((p) => p.kind === 'water'));
    this.ground = this.#buildGround();
    this.facets = this.#buildFacets();
    this.surface = this.#rasterizeSurface();
  }

  /** Raw terrain height in world units, from file data where present. */
  rawHeight(x, z) {
    const { elevation, procedural } = this.dataset;
    let m = null;
    if (elevation) {
      const [lon, lat] = worldToLonLat(x, z);
      m = elevation.sample(lon, lat);
      if (m !== null) {
        // Cross-fade into the procedural horizon just past the planted region.
        const edge = smoothstep(CORE_HALF * 0.86, CORE_HALF * 1.05, Math.max(Math.abs(x), Math.abs(z)));
        if (edge > 0) m = lerp(m, procedural.elevationAt(x, z), edge);
      }
    }
    m ??= procedural.elevationAt(x, z);
    return (m - DATUM_M) * VERTICAL;
  }

  #buildPaths(lines) {
    return lines.map((l) => {
      const pts = l.coords.map(([lon, lat]) => { const [x, z] = lonLatToWorld(lon, lat); return new Vector3(x, 0, z); })
        .filter((p, i, a) => i === 0 || p.distanceToSquared(a[i - 1]) > 1);
      if (pts.length < 2) return null;
      const curve = new CatmullRomCurve3(pts, false, 'centripetal');
      const length = curve.getLength();
      curve.arcLengthDivisions = Math.min(4000, Math.ceil(length / 2));
      curve.updateArcLengths();
      // Resample evenly, then keep only what lies inside the terrain.
      const all = curve.getSpacedPoints(Math.max(2, Math.ceil(length / 5)));
      const inside = all.filter((p) => Math.abs(p.x) < WORLD_HALF - 10 && Math.abs(p.z) < WORLD_HALF - 10);
      return inside.length > 8 ? { ...l, points: inside } : null;
    }).filter(Boolean);
  }

  /** Exact Euclidean distance transform (Felzenszwalb), in world units. */
  #distanceRaster(paths) {
    const n = this.n, INF = 1e12, f = new Float64Array(n * n).fill(INF);
    for (const p of paths) for (const q of p.points) {
      f[Math.round((q.z + WORLD_HALF) / CELL) * n + Math.round((q.x + WORLD_HALF) / CELL)] = 0;
    }
    const v = new Int32Array(n), zz = new Float64Array(n + 1), g = new Float64Array(n);
    const pass = (off, stride) => {
      for (let i = 0; i < n; i++) g[i] = f[off + i * stride];
      let k = 0; v[0] = 0; zz[0] = -INF; zz[1] = INF;
      for (let q = 1; q < n; q++) {
        let s;
        do { const r = v[k]; s = (g[q] + q * q - g[r] - r * r) / (2 * (q - r)); } while (s <= zz[k] && --k > -1);
        v[++k] = q; zz[k] = s; zz[k + 1] = INF;
      }
      k = 0;
      for (let q = 0; q < n; q++) { while (zz[k + 1] < q) k++; f[off + q * stride] = (q - v[k]) ** 2 + g[v[k]]; }
    };
    for (let x = 0; x < n; x++) pass(x, n);
    for (let y = 0; y < n; y++) pass(y * n, 1);
    return Float32Array.from(f, (d) => Math.sqrt(d) * CELL);
  }

  #buildGround() {
    const n = this.n, half = (n - 1) / 2 + 1 | 0;
    // Evaluate at half resolution; the floor is smooth so bilinear upsampling is lossless enough.
    const coarse = new Float32Array(half * half);
    for (let j = 0; j < half; j++) for (let i = 0; i < half; i++) {
      const y = this.rawHeight(i * CELL * 2 - WORLD_HALF, j * CELL * 2 - WORLD_HALF);
      const knee = FACET_LINE - 7;
      coarse[j * half + i] = y < knee ? Math.max(y, -14) : knee + 9 * (1 - Math.exp(-(y - knee) / 9));
    }
    const soft = blur(blur(coarse, half, 2), half, 2);
    const out = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = i / 2, y = j / 2, x0 = Math.min(x | 0, half - 2), y0 = Math.min(y | 0, half - 2), fx = x - x0, fy = y - y0, k = y0 * half + x0;
      let h = (soft[k] * (1 - fx) + soft[k + 1] * fx) * (1 - fy) + (soft[k + half] * (1 - fx) + soft[k + half + 1] * fx) * fy;
      const w = this.waterDist[j * n + i];
      h -= 3.4 * Math.exp(-((w / 17) ** 2)); // stream channels
      out[j * n + i] = h;
    }
    return blur(out, n, 1);
  }

  /** Jittered coarse grid; only triangles that break the FACET_LINE survive. */
  #buildFacets() {
    const m = Math.ceil((WORLD_HALF * 2) / FACET_CELL) + 1;
    const jitter = new Noise2D(911);
    const P = new Float32Array(m * m * 3), raw = new Float32Array(m * m);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const k = j * m + i;
      const x = -WORLD_HALF + (i + jitter.at(i * 7.31, j * 5.17) * 0.42) * FACET_CELL;
      const z = -WORLD_HALF + (j + jitter.at(i * 4.77 + 50, j * 8.23) * 0.42) * FACET_CELL;
      const y = this.rawHeight(x, z);
      raw[k] = y;
      P[k * 3] = x; P[k * 3 + 1] = y - 1.8 - 1.2 * Math.max(0, FACET_LINE - y); P[k * 3 + 2] = z;
    }
    // Neighbourhood maximum lets low hills show the full plum-to-cream gradient too.
    let peak = raw.slice();
    for (let it = 0; it < 6; it++) {
      const next = peak.slice();
      for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const a = i + dx, b = j + dy;
          if (a >= 0 && b >= 0 && a < m && b < m) next[j * m + i] = Math.max(next[j * m + i], peak[b * m + a]);
        }
      }
      peak = next;
    }
    peak = blur(peak, m, 2);

    const tris = [];
    const add = (a, b, c) => { if (Math.max(raw[a], raw[b], raw[c]) > FACET_LINE) tris.push(a, b, c); };
    for (let j = 0; j < m - 1; j++) for (let i = 0; i < m - 1; i++) {
      const a = j * m + i, b = a + 1, c = a + m, d = c + 1;
      if ((i + j) & 1) { add(a, c, b); add(b, c, d); } else { add(a, c, d); add(a, d, b); }
    }
    return { positions: P, peak, tris };
  }

  #rasterizeSurface() {
    const n = this.n, out = this.ground.slice(), { positions: P, tris } = this.facets;
    for (let t = 0; t < tris.length; t += 3) {
      const [a, b, c] = [tris[t] * 3, tris[t + 1] * 3, tris[t + 2] * 3];
      const gx = (k) => (P[k] + WORLD_HALF) / CELL, gz = (k) => (P[k + 2] + WORLD_HALF) / CELL;
      const ax = gx(a), az = gz(a), bx = gx(b), bz = gz(b), cx = gx(c), cz = gz(c);
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(det) < 1e-9) continue;
      const x1 = Math.min(n - 1, Math.floor(Math.max(ax, bx, cx))), z1 = Math.min(n - 1, Math.floor(Math.max(az, bz, cz)));
      for (let j = Math.max(0, Math.ceil(Math.min(az, bz, cz))); j <= z1; j++) for (let i = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); i <= x1; i++) {
        const u = ((bz - cz) * (i - cx) + (cx - bx) * (j - cz)) / det, v = ((cz - az) * (i - cx) + (ax - cx) * (j - cz)) / det, w = 1 - u - v;
        if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
        const y = u * P[a + 1] + v * P[b + 1] + w * P[c + 1], k = j * n + i;
        if (y > out[k]) out[k] = y;
      }
    }
    return out;
  }

  #sample(raster, x, z) {
    const n = this.n, fx = clamp((x + WORLD_HALF) / CELL, 0, n - 1.001), fz = clamp((z + WORLD_HALF) / CELL, 0, n - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * n + i;
    return (raster[k] * (1 - u) + raster[k + 1] * u) * (1 - v) + (raster[k + n] * (1 - u) + raster[k + n + 1] * u) * v;
  }

  /** Visible surface height (ground or mountain, whichever is on top). */
  heightAt(x, z) { return this.#sample(this.surface, x, z); }
  groundAt(x, z) { return this.#sample(this.ground, x, z); }
  isMountain(x, z) { return this.heightAt(x, z) > this.groundAt(x, z) + 0.05; }
  distToTrack(x, z) { return this.#sample(this.trackDist, x, z); }
  distToWater(x, z) { return this.#sample(this.waterDist, x, z); }

  /** Gradient of the surface, as [dh/dx, dh/dz]. */
  slopeAt(x, z, e = 6) {
    return [(this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e), (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e)];
  }
}

/** Separable box blur of a square raster. */
function blur(src, n, r) {
  const tmp = new Float32Array(n * n), out = new Float32Array(n * n), w = 2 * r + 1;
  const run = (a, b, off, stride) => {
    let s = 0;
    const at = (i) => a[off + clamp(i, 0, n - 1) * stride];
    for (let i = -r; i <= r; i++) s += at(i);
    for (let i = 0; i < n; i++) { b[off + i * stride] = s / w; s += at(i + r + 1) - at(i - r); }
  };
  for (let j = 0; j < n; j++) run(src, tmp, j * n, 1);
  for (let i = 0; i < n; i++) run(tmp, out, i, n);
  return out;
}
