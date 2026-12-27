import { CatmullRomCurve3, Vector3 } from 'three';
import { Noise2D } from '../core/noise.js';
import { RNG } from '../core/prng.js';
import { beyond, clamp, smoothstep, lerp } from '../core/math.js';
import { lonLatToWorld, worldToLonLat } from '../data/projection.js';
import { VERTICAL, DATUM_M, FAR_LIFT, CORE, WORLD, FAR_HALF, CELL, FACET_LINE, START, SUMMIT } from '../config.js';

const FACET_CELL = 20, FAR_CELL = 92;  // size of a hill facet, near and far
const HEM = 14;                        // facets go on this far below FACET_LINE, so that they end under the floor
const HILL_LIFT = 1.4;                 // near hills rise a little more above FACET_LINE than the land does
const KNOLLS = { count: 112, home: 12, radius: [38, 105], steep: [0.24, 0.42] }; // invented outcrops on the valley floor; `home` of them within 700 m of Wonheung
const AROUND = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
const CUTTING = [16, 62];              // hills give way to a track: gone at the first distance, whole at the second
const USUAL_WIDTH = { road: [30, 16, 8], rail: [9, 9, 9], water: [18, 12, 8] }; // metres by rank, where the data does not say
const VERGE = 6;                       // half-width of a track that the clearances of plants and ruins already allow for
const BARE_CELL = 25, BARE_REACH = 3;  // grid on which buildings are taken off the elevation data

/**
 * Turns a GeoDataset into the two surfaces the world is made of:
 *  - `ground`: smooth raster, the luminous valley floor. Saturates near FACET_LINE.
 *  - `facets`: coarse jittered triangles that rise out of it as mountains.
 *  - `far`: the same two, coarser, for the land between here and Bukhansan.
 * Also answers placement queries: height, slope, distance to tracks/water.
 */
export class HeightField {
  constructor(dataset) {
    this.dataset = dataset;
    this.nx = Math.round((WORLD.x * 2) / CELL) + 1; this.nz = Math.round((WORLD.z * 2) / CELL) + 1;
    this.paths = joined(this.#buildPaths(dataset.lines));
    this.hubs = dataset.hubs.map((h) => { const [x, z] = lonLatToWorld(h.lon, h.lat); return { ...h, x, z }; });
    this.trackDist = this.#distanceRaster(this.paths.filter((p) => p.kind !== 'water'));
    this.waterDist = this.#distanceRaster(this.paths.filter((p) => p.kind === 'water'));
    this.bare = this.#bareEarth();
    this.ground = this.#buildGround();
    const crag = new Noise2D(412), knolls = this.#placeKnolls();
    this.facets = this.#buildFacets(WORLD, FACET_CELL, (x, z) => {
      const y = this.rawHeight(x, z), above = y - FACET_LINE;
      if (above < -HEM) return y;
      const open = smoothstep(...CUTTING, Math.min(this.distToTrack(x, z), this.distToWater(x, z) + 8)), hill = above > 0 ? above * lerp(HILL_LIFT, 1, smoothstep(0, WORLD.x - CORE.x - 100, beyond(x, z, CORE))) : above; // level with the far land where they meet
      const rough = clamp((above + 5) / 20, 0, 1);
      return FACET_LINE - HEM + (hill + HEM + (crag.at(x / 47, z / 47) * 7 + crag.at(x / 19 + 40, z / 19) * 2.5) * rough) * open;
    }, (x, z) => {
      let rise = -40;
      for (const k of knolls) {
        const u = ((x - k.x) * k.c + (z - k.z) * k.s) / k.r, v = ((z - k.z) * k.c - (x - k.x) * k.s) / (k.r * 0.72), d = Math.hypot(u, v);
        if (d < 1.5) rise = Math.max(rise, k.h * (1 - d ** 1.3) + crag.at(x / 26, z / 26) * k.h * 0.22);
      }
      return this.groundAt(x, z) + rise;
    });
    this.far = this.#buildFar();
    this.surface = this.#rasterizeSurface();
  }

  /** Elevation in metres: file data where present, fading into the procedural model at its edge. */
  metresAt(x, z) {
    const { elevation, procedural } = this.dataset;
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
   * The elevation data is a surface model: at this scale its apartment blocks would stand
   * up as hills. Taking the lowest, then the highest value around each point removes
   * whatever is narrower than about 150 m and leaves the land.
   */
  #bareEarth() {
    const x0 = -WORLD.x - BARE_CELL * 8, z0 = -WORLD.z - BARE_CELL * 8, nx = Math.round((-2 * x0) / BARE_CELL) + 1, nz = Math.round((-2 * z0) / BARE_CELL) + 1, m = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) m[j * nx + i] = this.metresAt(x0 + i * BARE_CELL, z0 + j * BARE_CELL);
    return { nx, nz, x0, z0, data: blur(extreme(extreme(m, nx, nz, BARE_REACH, Math.min), nx, nz, BARE_REACH, Math.max), nx, nz, 1) };
  }

  /** Land height in world units near the origin, buildings removed. */
  rawHeight(x, z) {
    const { nx: n, nz, x0, z0, data } = this.bare, fx = clamp((x - x0) / BARE_CELL, 0, n - 1.001), fz = clamp((z - z0) / BARE_CELL, 0, nz - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * n + i;
    return ((data[k] * (1 - u) + data[k + 1] * u) * (1 - v) + (data[k + n] * (1 - u) + data[k + n + 1] * u) * v - DATUM_M) * VERTICAL;
  }

  /** Points every 5 m along each line; `half` on a point is half the width of the track there. */
  #buildPaths(lines) {
    return lines.map((l) => {
      const pts = l.coords.map(([lon, lat, wide]) => { const [x, z] = lonLatToWorld(lon, lat); return Object.assign(new Vector3(x, 0, z), { half: (wide ?? USUAL_WIDTH[l.kind][l.rank - 1]) / 2 }); })
        .filter((p, i, a) => i === 0 || p.distanceToSquared(a[i - 1]) > 1);
      if (pts.length < 2) return null;
      const curve = new CatmullRomCurve3(pts, false, 'centripetal');
      const length = curve.getLength();
      curve.arcLengthDivisions = Math.min(4000, Math.ceil(length / 2));
      curve.updateArcLengths();
      // Resample evenly, then keep only what lies inside the terrain.
      const all = curve.getSpacedPoints(Math.max(2, Math.ceil(length / 5)));
      let k = 0;
      for (const p of all) { while (k < pts.length - 1 && p.distanceToSquared(pts[k + 1]) <= p.distanceToSquared(pts[k])) k++; p.half = pts[k].half; }
      const inside = all.filter((p) => beyond(p.x, p.z, WORLD) < -10);
      return inside.length > 8 ? { ...l, points: inside } : null;
    }).filter(Boolean);
  }

  /** Exact Euclidean distance transform (Felzenszwalb), in world units: 0 on the middle of a track, and on all of a wide one but its VERGE. */
  #distanceRaster(paths) {
    const { nx, nz } = this, most = Math.max(nx, nz), INF = 1e12, f = new Float64Array(nx * nz).fill(INF);
    for (const { kind, points: P } of paths) P.forEach((q, i) => {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], d = Math.hypot(b.x - a.x, b.z - a.z) || 1, reach = kind === 'road' ? Math.max(0, q.half - VERGE) : 0, n = Math.ceil(reach / CELL);
      for (let k = -n; k <= n; k++) {
        const o = n ? (k / n) * reach : 0, x = Math.round((q.x - ((b.z - a.z) / d) * o + WORLD.x) / CELL), z = Math.round((q.z + ((b.x - a.x) / d) * o + WORLD.z) / CELL);
        if (x >= 0 && z >= 0 && x < nx && z < nz) f[z * nx + x] = 0;
      }
    });
    const v = new Int32Array(most), zz = new Float64Array(most + 1), g = new Float64Array(most);
    const pass = (off, stride, n) => {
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
    for (let x = 0; x < nx; x++) pass(x, nx, nz);
    for (let y = 0; y < nz; y++) pass(y * nx, 1, nx);
    return Float32Array.from(f, (d) => Math.sqrt(d) * CELL);
  }

  #buildGround() {
    const { nx, nz } = this, half = (nx - 1) / 2 + 1 | 0, rows = (nz - 1) / 2 + 1 | 0;
    // Evaluate at half resolution; the floor is smooth so bilinear upsampling is lossless enough.
    const coarse = new Float32Array(half * rows);
    for (let j = 0; j < rows; j++) for (let i = 0; i < half; i++) {
      const y = this.rawHeight(i * CELL * 2 - WORLD.x, j * CELL * 2 - WORLD.z);
      coarse[j * half + i] = floorOf(y);
    }
    const soft = blur(blur(coarse, half, rows, 4), half, rows, 4);
    const out = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = i / 2, y = j / 2, x0 = Math.min(x | 0, half - 2), y0 = Math.min(y | 0, rows - 2), fx = x - x0, fy = y - y0, k = y0 * half + x0;
      let h = (soft[k] * (1 - fx) + soft[k + 1] * fx) * (1 - fy) + (soft[k + half] * (1 - fx) + soft[k + half + 1] * fx) * fy;
      const w = this.waterDist[j * nx + i];
      h -= 3.4 * Math.exp(-((w / 17) ** 2)); // stream channels
      out[j * nx + i] = h;
    }
    return blur(out, nx, nz, 1);
  }

  /** Small outcrops in the open, clear of tracks and streams and of the view from Wonheung to Bukhansan. */
  #placeKnolls() {
    const rng = new RNG(412), out = [], [ox, oz] = lonLatToWorld(START.lon, START.lat), summit = lonLatToWorld(SUMMIT.lon, SUMMIT.lat), sx = summit[0] - ox, sz = summit[1] - oz, far = Math.hypot(sx, sz);
    for (let tries = 0; tries < 15000 && out.length < KNOLLS.count; tries++) {
      const home = out.length < KNOLLS.home, x = home ? ox + rng.range(-700, 700) : rng.range(-CORE.x, CORE.x), z = home ? oz + rng.range(-700, 700) : rng.range(-CORE.z, CORE.z), r = rng.range(...KNOLLS.radius) * (tries > 5000 ? 0.6 : 1);
      if (this.distToTrack(x, z) < r + 18 || this.distToWater(x, z) < r) continue;
      const along = ((x - ox) * sx + (z - oz) * sz) / far, aside = Math.abs((x - ox) * sz - (z - oz) * sx) / far;
      if (along > -100 && aside < r + 60 + along * 0.06) continue;
      if (out.some((k) => Math.hypot(k.x - x, k.z - z) < k.r + r + 40)) continue;
      const a = rng.next() * Math.PI; out.push({ x, z, r, h: r * rng.range(...KNOLLS.steep), c: Math.cos(a), s: Math.sin(a) });
    }
    return out;
  }

  /** Jittered coarse grid; triangles survive down to where all of them is under the floor, or their hem would hang in the air. */
  #buildFacets(half, cell, heightAt, knollAt) {
    const m = Math.ceil((half.x * 2) / cell) + 1, rows = Math.ceil((half.z * 2) / cell) + 1;
    const jitter = new Noise2D(911);
    const P = new Float32Array(m * rows * 3), raw = new Float32Array(m * rows), shown = new Uint8Array(m * rows);
    for (let j = 0; j < rows; j++) for (let i = 0; i < m; i++) {
      const k = j * m + i;
      const x = -half.x + (i + jitter.at(i * 7.31, j * 5.17) * 0.42) * cell;
      const z = -half.z + (j + jitter.at(i * 4.77 + 50, j * 8.23) * 0.42) * cell;
      const y = heightAt(x, z);
      raw[k] = y;
      P[k * 3] = x; P[k * 3 + 1] = y - 1.8 - 1.2 * Math.max(0, FACET_LINE - y); P[k * 3 + 2] = z;
      if (knollAt) { P[k * 3 + 1] = Math.max(P[k * 3 + 1], knollAt(x, z)); shown[k] = P[k * 3 + 1] > this.groundAt(x, z) - 1 ? 1 : 0; } else shown[k] = y > FACET_LINE - HEM ? 1 : 0;
    }
    // The summit of each massif, so low hills show the full plum-to-cream gradient too.
    let peak = extreme(raw, m, rows, Math.max(1, Math.round(800 / cell)), Math.max);
    peak = blur(peak, m, rows, Math.max(1, Math.round(180 / cell)));

    const tris = [];
    const add = (a, b, c) => { if (shown[a] || shown[b] || shown[c]) tris.push(a, b, c); };
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < m - 1; i++) {
      const a = j * m + i, b = a + 1, c = a + m, d = c + 1;
      if ((i + j) & 1) { add(a, c, b); add(b, c, d); } else { add(a, c, d); add(a, d, b); }
    }
    return { positions: P, peak, tris, m };
  }

  /** Everything beyond WORLD, for looking at only: a coarse floor and the mountains on it. */
  #buildFar() {
    const around = [[0, 0], [55, 0], [-55, 0], [0, 55], [0, -55]];
    const heightAt = (x, z) => {
      const near = around.map(([dx, dz]) => this.metresAt(x + dx, z + dz)), low = Math.min(...near), high = Math.max(...near);
      const lift = lerp(1, FAR_LIFT, smoothstep(0, 3000, beyond(x, z, WORLD)));
      return (lerp(low, high, smoothstep(90, 190, low)) - DATUM_M) * VERTICAL * lift; // towns lose their towers, summits keep their height
    };
    const land = this.#buildFacets({ x: FAR_HALF, z: FAR_HALF }, FAR_CELL, heightAt), { m, positions: P } = land;
    const outside = (k) => beyond(P[k * 3], P[k * 3 + 2], WORLD) > -FACET_CELL;
    const tris = [];
    for (let t = 0; t < land.tris.length; t += 3) { const v = land.tris.slice(t, t + 3); if (v.some(outside)) tris.push(...v); }
    // The floor is sampled on a plain grid twice as coarse.
    const n = Math.ceil(m / 2), step = (FAR_HALF * 2) / (n - 1), y = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) y[j * n + i] = floorOf((Math.min(...around.map(([dx, dz]) => this.metresAt(i * step - FAR_HALF + dx, j * step - FAR_HALF + dz))) - DATUM_M) * VERTICAL);
    return { positions: P, m, peak: land.peak, tris, floor: { n, step, y: blur(y, n, n, 1) } };
  }

  #rasterizeSurface() {
    const { nx: n, nz } = this, out = this.ground.slice(), { positions: P, tris } = this.facets;
    for (let t = 0; t < tris.length; t += 3) {
      const [a, b, c] = [tris[t] * 3, tris[t + 1] * 3, tris[t + 2] * 3];
      const gx = (k) => (P[k] + WORLD.x) / CELL, gz = (k) => (P[k + 2] + WORLD.z) / CELL;
      const ax = gx(a), az = gz(a), bx = gx(b), bz = gz(b), cx = gx(c), cz = gz(c);
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(det) < 1e-9) continue;
      const x1 = Math.min(n - 1, Math.floor(Math.max(ax, bx, cx))), z1 = Math.min(nz - 1, Math.floor(Math.max(az, bz, cz)));
      for (let j = Math.max(0, Math.ceil(Math.min(az, bz, cz))); j <= z1; j++) for (let i = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); i <= x1; i++) {
        const u = ((bz - cz) * (i - cx) + (cx - bx) * (j - cz)) / det, v = ((cz - az) * (i - cx) + (ax - cx) * (j - cz)) / det, w = 1 - u - v;
        if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
        const y = u * P[a + 1] + v * P[b + 1] + w * P[c + 1], k = j * n + i;
        if (y > out[k]) out[k] = y;
      }
    }
    return out;
  }

  /** Height of the coarse land beyond WORLD, exactly as its triangles are drawn. */
  #farAt(x, z) {
    const { positions: P, m, floor: { n, step, y } } = this.far, u = clamp((x + FAR_HALF) / step, 0, n - 1.001), v = clamp((z + FAR_HALF) / step, 0, n - 1.001);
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

  #sample(raster, x, z) {
    const n = this.nx, fx = clamp((x + WORLD.x) / CELL, 0, n - 1.001), fz = clamp((z + WORLD.z) / CELL, 0, this.nz - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * n + i;
    return (raster[k] * (1 - u) + raster[k + 1] * u) * (1 - v) + (raster[k + n] * (1 - u) + raster[k + n + 1] * u) * v;
  }

  /** Visible surface height (ground or mountain, whichever is on top). */
  heightAt(x, z) { return beyond(x, z, WORLD) > 0 ? this.#farAt(x, z) : this.#sample(this.surface, x, z); }
  groundAt(x, z) { return this.#sample(this.ground, x, z); }
  isMountain(x, z) { return this.heightAt(x, z) > this.groundAt(x, z) + 0.05; }
  distToTrack(x, z) { return this.#sample(this.trackDist, x, z); }
  distToWater(x, z) { return this.#sample(this.waterDist, x, z); }

  /** Gradient of the surface, as [dh/dx, dh/dz]. */
  slopeAt(x, z, e = 6) {
    return [(this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e), (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e)];
  }
}

/** The valley floor follows the land up to the foot of the mountains and levels out under them. */
function floorOf(y) {
  const knee = FACET_LINE - 26;
  return y < knee ? Math.max(y, -24) : knee + 30 * (1 - Math.exp(-(y - knee) / 30));
}

/** Lowest or highest value in the square around each point. */
function extreme(src, n, rows, r, pick) {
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
function blur(src, nx, nz, r) {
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

/** Marks which ends of a path lead nowhere: `loose` = [first, last]. The others meet another path of their kind. */
function joined(paths) {
  for (const path of paths) {
    path.loose = [path.points[0], path.points.at(-1)].map((e) => !paths.some((o) => o !== path && o.kind === path.kind && o.points.some((q) => Math.hypot(q.x - e.x, q.z - e.z) < e.half + q.half + 6)));
  }
  return paths;
}
