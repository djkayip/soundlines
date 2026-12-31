import { CatmullRomCurve3, Vector3 } from 'three';
import { Noise2D } from '../core/noise.js';
import { RNG, hashSeed } from '../core/prng.js';
import { clamp, smoothstep, lerp } from '../core/math.js';
import { lonLatToWorld } from '../data/projection.js';
import { VERTICAL, DATUM_M, CELL, FACET_LINE, SUMMIT } from '../config.js';
import { regionAt, regions } from '../open/Region.js';
import { HEM, blur, buildFacets, extreme, floorOf, metresAt } from './shape.js';
import { Patch } from './Patch.js';

const FACET_CELL = 20;                 // size of a hill facet
const HILL_LIFT = 1.4;                 // near hills rise a little more above FACET_LINE than the land does
const KNOLLS = { count: 112, home: 12, radius: [38, 105], steep: [0.24, 0.42] }; // invented outcrops on the valley floor; `home` of them within 700 m of the start
const CUTTING = [16, 62];              // hills give way to a track: gone at the first distance, whole at the second
const USUAL_WIDTH = { road: [30, 16, 8], rail: [9, 9, 9], water: [18, 12, 8] }; // metres by rank, where the data does not say
const VERGE = 6;                       // half-width of a track that the clearances of plants and ruins already allow for
const BARE_CELL = 25, BARE_REACH = 3;  // grid on which buildings are taken off the elevation data
const APRON = 10;                      // cells of 10 m by which the floor is worked out beyond the region, so that it meets the floor next door
const MARGIN = 20;                     // cells of the raster by which tracks and streams next door count too, so that hills and floor meet
const SEAM = 16;                       // metres a track goes on across the border into the region planned before this one

/**
 * Works out the ground of one region from a GeoDataset, as two surfaces:
 *  - `ground`: smooth raster, the luminous valley floor. Saturates near FACET_LINE.
 *  - `facets`: coarse jittered triangles that rise out of it as mountains.
 * `far` is the coarse land beyond (FarLand). What the rest of the world asks of it is in Patch.
 */
export class HeightField extends Patch {
  constructor(dataset, region, far) {
    super(region);
    this.dataset = dataset; this.far = far; this.first = region === regions[0];
    this.paths = joined(this.#buildPaths(dataset.lines));
    this.hubs = [...dataset.hubs.map((h) => { const [x, z] = lonLatToWorld(h.lon, h.lat); return { ...h, x, z, weight: !this.first && region.core(x, z) < 0 ? 1 : h.weight }; }),
      ...(region.places ?? []).map((h) => { const [x, z] = lonLatToWorld(h.lon, h.lat); return { ...h, x, z, weight: 1, place: true }; })];
    const wet = (paths, yes) => paths.filter((p) => (p.kind === 'water') === yes);
    this.trackDist = this.#cropped(this.#distanceRaster(wet(this.paths, false))); this.waterDist = this.#cropped(this.#distanceRaster(wet(this.paths, true)));
    const track = this.#distanceRaster(wet(this.strips, false)), water = this.#distanceRaster(wet(this.strips, true));
    this.bare = this.#bareEarth();
    this.ground = this.#buildGround(water);
    const crag = new Noise2D(412), knolls = this.#placeKnolls(), calm = (x, z) => (region.radius ? smoothstep(-700, -100, region.land(x, z)) : smoothstep(0, region.w / 2 - region.half.x - 100, region.core(x, z)));
    this.facets = buildFacets(region, FACET_CELL, regions[0], (x, z) => {
      const y = this.rawHeight(x, z), above = y - FACET_LINE;
      if (above < -HEM) return y;
      const open = smoothstep(...CUTTING, Math.min(this.#around(track, x, z), this.#around(water, x, z) + 8)), hill = above > 0 ? above * lerp(HILL_LIFT, 1, calm(x, z)) : above; // level with the land next door where they meet
      const rough = clamp((above + 5) / 20, 0, 1);
      return FACET_LINE - HEM + (hill + HEM + (crag.at(x / 47, z / 47) * 7 + crag.at(x / 19 + 40, z / 19) * 2.5) * rough) * open;
    }, (x, z) => {
      let rise = -40;
      for (const k of knolls) {
        if (Math.abs(x - k.x) > k.r * 1.5 || Math.abs(z - k.z) > k.r * 1.5) continue; // out of its reach, as most are
        const u = ((x - k.x) * k.c + (z - k.z) * k.s) / k.r, v = ((z - k.z) * k.c - (x - k.x) * k.s) / (k.r * 0.72), d = Math.hypot(u, v);
        if (d < 1.5) rise = Math.max(rise, k.h * (1 - d ** 1.3) + crag.at(x / 26, z / 26) * k.h * 0.22);
      }
      return this.groundAt(x, z) + rise;
    }, (x, z) => this.groundAt(x, z));
    const { positions: P, peak } = this.facets; // towards its rim the hills take the colours of the land around, or the border would show
    for (let k = 0; k < peak.length; k++) { const x = P[k * 3], z = P[k * 3 + 2], t = smoothstep(-700, -100, region.land(x, z)); if (t > 0) peak[k] = lerp(peak[k], far.peakAt(x, z), t); }
    this.surface = this.#rasterizeSurface();
    delete this.facets.brim;
  }

  /**
   * The elevation data is a surface model: at this scale its apartment blocks would stand
   * up as hills. Taking the lowest, then the highest value around each point removes
   * whatever is narrower than about 150 m and leaves the land.
   */
  #bareEarth() {
    const x0 = this.region.x0 - BARE_CELL * 8, z0 = this.region.z0 - BARE_CELL * 8, nx = Math.round(this.region.w / BARE_CELL) + 17, nz = Math.round(this.region.d / BARE_CELL) + 17, m = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) m[j * nx + i] = metresAt(this.dataset, x0 + i * BARE_CELL, z0 + j * BARE_CELL);
    return { nx, nz, x0, z0, data: blur(extreme(extreme(m, nx, nz, BARE_REACH, Math.min), nx, nz, BARE_REACH, Math.max), nx, nz, 1) };
  }

  /** Land height in world units here, buildings removed. */
  rawHeight(x, z) {
    const { nx: n, nz, x0, z0, data } = this.bare, fx = clamp((x - x0) / BARE_CELL, 0, n - 1.001), fz = clamp((z - z0) / BARE_CELL, 0, nz - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * n + i;
    return ((data[k] * (1 - u) + data[k + 1] * u) * (1 - v) + (data[k + n] * (1 - u) + data[k + n + 1] * u) * v - DATUM_M) * VERTICAL;
  }

  /** Points every 5 m along each line; `half` on a point is half the width of the track there. A line that leaves the region and comes back makes two paths. */
  #buildPaths(lines) {
    this.strips = []; const { region } = this, mine = ({ x, z }) => { const out = region.land(x, z); return out < -10 || (!this.first && out < SEAM && regions.indexOf(regionAt(x, z)) < regions.indexOf(region) && !!regionAt(x, z)); };
    return lines.flatMap((l) => {
      const pts = l.coords.map(([lon, lat, wide]) => { const [x, z] = lonLatToWorld(lon, lat); return Object.assign(new Vector3(x, 0, z), { half: (wide ?? USUAL_WIDTH[l.kind][l.rank - 1]) / 2 }); })
        .filter((p, i, a) => i === 0 || p.distanceToSquared(a[i - 1]) > 1);
      if (pts.length < 2) return [];
      const curve = new CatmullRomCurve3(pts, false, 'centripetal');
      const length = curve.getLength();
      curve.arcLengthDivisions = Math.min(4000, Math.ceil(length / 2));
      curve.updateArcLengths();
      // Resample evenly, then keep only what lies inside the region.
      const all = curve.getSpacedPoints(Math.max(2, Math.ceil(length / 5)));
      let k = 0;
      for (const p of all) { while (k < pts.length - 1 && p.distanceToSquared(pts[k + 1]) <= p.distanceToSquared(pts[k])) k++; p.half = pts[k].half; }
      const next = (p) => !!p && !!regionAt(p.x, p.z), runsOf = (test) => all.reduce((runs, p, i) => { if (!test(p)) return runs; const run = runs.at(-1); if (run?.to === i - 1) { run.points.push(p); run.to = i; } else runs.push({ from: i, to: i, points: [p] }); return runs; }, []);
      this.strips.push(...runsOf(({ x, z }) => region.land(x, z) < MARGIN * CELL).map(({ points }) => ({ kind: l.kind, points })));
      return runsOf(mine).filter((r) => r.points.length > 8).map(({ from, to, points }) => ({ ...l, points, goesOn: [next(all[from - 4]), next(all[to + 4])] })); // four points on it is well across the border
    });
  }

  /** Exact Euclidean distance transform (Felzenszwalb), in world units: 0 on the middle of a track, and on all of a wide one but its VERGE. */
  #distanceRaster(paths) {
    const nx = this.nx + MARGIN * 2, nz = this.nz + MARGIN * 2, x0 = this.region.x0 - MARGIN * CELL, z0 = this.region.z0 - MARGIN * CELL, most = Math.max(nx, nz), INF = 1e12, f = new Float64Array(nx * nz).fill(INF);
    for (const { kind, points: P } of paths) P.forEach((q, i) => {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], d = Math.hypot(b.x - a.x, b.z - a.z) || 1, reach = kind === 'road' ? Math.max(0, q.half - VERGE) : 0, n = Math.ceil(reach / CELL);
      for (let k = -n; k <= n; k++) {
        const o = n ? (k / n) * reach : 0, x = Math.round((q.x - ((b.z - a.z) / d) * o - x0) / CELL), z = Math.round((q.z + ((b.x - a.x) / d) * o - z0) / CELL);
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

  /** Such a raster without its margin, and a look into it, margin included. */
  #cropped(wide) { const n = this.nx + MARGIN * 2, out = new Float32Array(this.nx * this.nz); for (let j = 0; j < this.nz; j++) out.set(wide.subarray((j + MARGIN) * n + MARGIN, (j + MARGIN) * n + MARGIN + this.nx), j * this.nx); return out; }
  #around(wide, x, z) {
    const n = this.nx + MARGIN * 2, fx = clamp((x - this.region.x0) / CELL + MARGIN, 0, n - 1.001), fz = clamp((z - this.region.z0) / CELL + MARGIN, 0, this.nz + MARGIN * 2 - 1.001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * n + i;
    return (wide[k] * (1 - u) + wide[k + 1] * u) * (1 - v) + (wide[k + n] * (1 - u) + wide[k + n + 1] * u) * v;
  }

  #buildGround(water) {
    const { nx, nz, region: { x0, z0 } } = this, half = (nx - 1) / 2 + 1 + APRON * 2, rows = (nz - 1) / 2 + 1 + APRON * 2;
    // Evaluate at half resolution; the floor is smooth so bilinear upsampling is lossless enough.
    const coarse = new Float32Array(half * rows);
    for (let j = 0; j < rows; j++) for (let i = 0; i < half; i++) coarse[j * half + i] = floorOf(this.rawHeight(x0 + (i - APRON) * CELL * 2, z0 + (j - APRON) * CELL * 2));
    const soft = blur(blur(coarse, half, rows, 4), half, rows, 4);
    const out = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = i / 2 + APRON, y = j / 2 + APRON, a = Math.min(x | 0, half - 2), b = Math.min(y | 0, rows - 2), fx = x - a, fy = y - b, k = b * half + a;
      let h = (soft[k] * (1 - fx) + soft[k + 1] * fx) * (1 - fy) + (soft[k + half] * (1 - fx) + soft[k + half + 1] * fx) * fy;
      const w = water[(j + MARGIN) * (nx + MARGIN * 2) + i + MARGIN];
      h -= 3.4 * Math.exp(-((w / 17) ** 2)); // stream channels
      out[j * nx + i] = h;
    }
    return blur(out, nx, nz, 1);
  }

  /** Small outcrops in the open, clear of tracks and streams and of the view from the start to Bukhansan. */
  #placeKnolls() {
    const { region } = this, rng = new RNG(this.first ? 412 : hashSeed(412, region.id)), out = [], { x: ox, z: oz } = region.start, many = region.portion(KNOLLS.count), most = region.portion(KNOLLS.home), summit = lonLatToWorld(SUMMIT.lon, SUMMIT.lat), sx = summit[0] - ox, sz = summit[1] - oz, far = Math.hypot(sx, sz);
    for (let tries = 0; tries < 15000 && out.length < many; tries++) {
      const [x, z] = out.length < most ? [ox + rng.range(-700, 700), oz + rng.range(-700, 700)] : region.anywhere(rng), r = rng.range(...KNOLLS.radius) * (tries > 5000 ? 0.6 : 1);
      if (region.core(x, z) > (region.radius ? -r : 0) && !this.first) continue;
      if (this.distToTrack(x, z) < r + 18 || this.distToWater(x, z) < r) continue;
      const along = ((x - ox) * sx + (z - oz) * sz) / far, aside = Math.abs((x - ox) * sz - (z - oz) * sx) / far;
      if (along > -100 && aside < r + 60 + along * 0.06) continue;
      if (out.some((k) => Math.hypot(k.x - x, k.z - z) < k.r + r + 40)) continue;
      const a = rng.next() * Math.PI; out.push({ x, z, r, h: r * rng.range(...KNOLLS.steep), c: Math.cos(a), s: Math.sin(a) });
    }
    return out;
  }

  #rasterizeSurface() {
    const { nx: n, nz, region: { x0, z0 } } = this, out = this.ground.slice(), { positions: P, tris: own, brim } = this.facets;
    for (const tris of [own, brim]) for (let t = 0; t < tris.length; t += 3) {
      const [a, b, c] = [tris[t] * 3, tris[t + 1] * 3, tris[t + 2] * 3];
      const gx = (k) => (P[k] - x0) / CELL, gz = (k) => (P[k + 2] - z0) / CELL;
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

  heightAt(x, z) { return this.region.land(x, z) > (this.first ? 0 : SEAM + 4) ? this.far.at(x, z) : super.heightAt(x, z); }
}

/** Marks which ends of a path lead nowhere: `loose` = [first, last]. The others meet another path of their kind, or go on in the next region. */
function joined(paths) {
  for (const path of paths) {
    path.loose = [path.points[0], path.points.at(-1)].map((e, k) => !path.goesOn[k] && !paths.some((o) => o !== path && o.kind === path.kind && o.points.some((q) => Math.hypot(q.x - e.x, q.z - e.z) < e.half + q.half + 6)));
  }
  return paths;
}
