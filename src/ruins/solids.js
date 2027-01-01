/*
 * The vocabulary of the ruins, as signed distances: negative inside, positive outside,
 * never changing faster than one unit per unit. No three.js here, so workers and tests
 * can load it on its own.
 */

/** Smooth value noise, 0..1. */
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const a = hash3(xi, yi, zi), b = hash3(xi + 1, yi, zi), c = hash3(xi, yi + 1, zi), d = hash3(xi + 1, yi + 1, zi);
  const e = hash3(xi, yi, zi + 1), f = hash3(xi + 1, yi, zi + 1), g = hash3(xi, yi + 1, zi + 1), h = hash3(xi + 1, yi + 1, zi + 1);
  const p = a + (b - a) * u, q = c + (d - c) * u, r = e + (f - e) * u, s = g + (h - g) * u, m = p + (q - p) * v, n = r + (s - r) * v;
  return m + (n - m) * w;
}
export function hash3(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0); return Math.min(a, b) - (h * h) / (4 * k); };
export const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0); return Math.max(a, b) + (h * h) / (4 * k); };

/** How far edges are worn round at the point being evaluated. Set by Field before it asks any solid. */
export const wear = { k: 0 };

/** Axes for drawing a block: a = outward along `yaw`, b = up, c = across. `pitch` tips a upward. */
export function frame(x = 0, y = 0, z = 0, yaw = 0, pitch = 0) {
  const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  return { o: [x, y, z], a: [c * cp, sp, s * cp], b: [-c * sp, cp, -s * sp], c: [-s, 0, c] };
}

/**
 * A six-sided block in a frame. Each face is a number, or [offset, slope, slope] to rake
 * it along the two other axes (in a, b, c order), which gives batters, hoods and flares.
 */
export function block(F, a0, a1, b0, b1, c0, c1) {
  const P = [];
  const face = (axis, side, spec) => {
    const [d, s1 = 0, s2 = 0] = Array.isArray(spec) ? spec : [spec], n = [0, 0, 0], others = [0, 1, 2].filter((i) => i !== axis);
    n[axis] = side; n[others[0]] = -side * s1; n[others[1]] = -side * s2;
    const l = Math.hypot(...n), w = [0, 1, 2].map((i) => (n[0] * F.a[i] + n[1] * F.b[i] + n[2] * F.c[i]) / l);
    P.push(w[0], w[1], w[2], (side * d) / l + w[0] * F.o[0] + w[1] * F.o[1] + w[2] * F.o[2]);
  };
  face(0, -1, a0); face(0, 1, a1); face(1, -1, b0); face(1, 1, b1); face(2, -1, c0); face(2, 1, c1);
  return Float64Array.from(P);
}

/**
 * Distance to the convex body bounded by planes [nx, ny, nz, d]. Edges follow the current
 * wear. Any solid may stop early once it is sure to be at `limit` or beyond.
 */
export const hull = (P) => (x, y, z, limit = Infinity) => {
  const k = wear.k, n = P.length; let d = P[0] * x + P[1] * y + P[2] * z - P[3];
  if (k < 0.05) { for (let i = 4; i < n && d < limit; i += 4) { const v = P[i] * x + P[i + 1] * y + P[i + 2] * z - P[i + 3]; if (v > d) d = v; } return d; }
  for (let i = 4; i < n && d < limit; i += 4) {
    const v = P[i] * x + P[i + 1] * y + P[i + 2] * z - P[i + 3], h = k - Math.abs(d - v);
    d = (v > d ? v : d) + (h > 0 ? (h * h) / (4 * k) : 0);
  }
  return d;
};

/** The same body cut into evenly spaced slabs across `axis` (0 = x, 2 = z): a rank of pilasters. */
export const ribs = (P, axis, pace, half, phase = 0) => {
  const body = hull(P);
  return (x, y, z) => { const s = (axis ? z : x) - phase, r = Math.abs(s - pace * Math.round(s / pace)) - half; return smax(body(x, y, z), r, Math.max(wear.k * 0.6, 1e-3)); };
};

/** Prism over a polygon, its walls leaning in by `batter` per unit of height. */
export const plinth = (ring, y0, y1, batter) => {
  const n = ring.length, l = Math.hypot(1, batter);
  return (x, y, z) => {
    let best = Infinity, inside = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ax = ring[i][0], az = ring[i][1], bx = ring[j][0], bz = ring[j][1], ex = bx - ax, ez = bz - az, px = x - ax, pz = z - az;
      const t = Math.min(1, Math.max(0, (px * ex + pz * ez) / (ex * ex + ez * ez))), dx = px - ex * t, dz = pz - ez * t;
      best = Math.min(best, dx * dx + dz * dz);
      if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * ex) inside = !inside;
    }
    const wall = ((inside ? -1 : 1) * Math.sqrt(best) + (y - y0) * batter) / l;
    return smax(Math.max(wall, y0 - 60 - y), y - y1, Math.max(wear.k, 1e-3));
  };
};

/** Corners of a convex body, for bounds. */
export function corners(P) {
  const out = [], n = P.length / 4, at = (i) => [P[i * 4], P[i * 4 + 1], P[i * 4 + 2], P[i * 4 + 3]];
  const X = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const a = at(i), b = at(j), c = at(k), bc = X(b, c), det = a[0] * bc[0] + a[1] * bc[1] + a[2] * bc[2];
    if (Math.abs(det) < 1e-6) continue;
    const ca = X(c, a), ab = X(a, b), p = [0, 1, 2].map((m) => (a[3] * bc[m] + b[3] * ca[m] + c[3] * ab[m]) / det);
    let ok = true;
    for (let m = 0; m < n && ok; m++) ok = P[m * 4] * p[0] + P[m * 4 + 1] * p[1] + P[m * 4 + 2] * p[2] < P[m * 4 + 3] + 1e-3;
    if (ok) out.push(p);
  }
  return out;
}

/** Kinds of surface, told to the shader per triangle. */
export const KIND = { brick: 0, panel: 1, tile: 2, stair: 3, earth: 4, rubble: 5, rib: 6, deck: 7 };

const BIG = 1e6;

/**
 * An ordered list of operations that makes one mass: solids are added, voids taken away,
 * later ones acting on what stands so far. `probe` drops whatever cannot matter within a
 * radius, so deep in the octree only one or two solids are ever evaluated.
 */
export class Field {
  constructor(kind = KIND.brick) {
    this.ops = []; this.kind = kind;
    this.erosion = 0;      // 0..1, how far edges are worn round and facing stone has dropped off
    this.skin = 0;         // the most that weather can take off a surface
    this.box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  }
  grow(points) { for (const p of points) for (let i = 0; i < 3; i++) { this.box.min[i] = Math.min(this.box.min[i], p[i]); this.box.max[i] = Math.max(this.box.max[i], p[i]); } return this; }
  /** `tone` 0 = pale, 1 = deep. `core` = the rough inside of the mass rather than its facing. */
  add(dist, { tone = 0, core = 0, kind = this.kind } = {}) { this.ops.push({ add: true, dist, tone, core, kind }); return this; }
  /** Take away. A `broken` cut leaves raw core; any other leaves finished stone of the given kind. */
  cut(dist, { broken = false, tone = 0.55, kind = this.kind } = {}) { this.ops.push({ add: false, dist, tone, core: broken ? 1 : 0, kind }); return this; }
  solid(planes, o) { this.grow(corners(planes)); return this.add(hull(planes), o); }
  void(planes, o) { return this.cut(hull(planes), o); }
  /** From here on, whatever stands is weathered; what is added later is not. */
  weather(erosion, melt = 1) {
    this.erosion = erosion;
    this.depth = 0.5 + 0.9 * erosion;            // of a scar
    this.melt = erosion * erosion * melt * 5;    // of the hollows that rain has washed out of the walls
    this.skin = erosion > 0.02 ? this.depth + this.melt : 0;
    if (this.skin) this.ops.push({ skin: true });
    return this;
  }

  get root() { return { base: BIG, ops: this.ops }; }

  #wear(x, y, z) {
    if (!this.erosion) { wear.k = 0; return; }
    const n = noise3(x * 0.14, y * 0.14, z * 0.14);
    wear.k = this.erosion * (0.3 + 5.4 * n * n * n);
  }
  /** Facing stone that has dropped off in patches, leaving a shallow, crisp-edged scar. */
  #scar(x, y, z) {
    const n = noise3(x * 0.07 + 7.7, y * 0.1 + 3.1, z * 0.07 + 1.3) * 0.74 + noise3(x * 0.29, y * 0.36 + 9, z * 0.29) * 0.26;
    const t = (n - (0.92 - 0.44 * this.erosion)) / 0.035;
    return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
  }

  /** Slow slumping: hollows that run down the walls, deeper than they are crisp. */
  #slump(x, y, z) { const v = noise3(x * 0.075 + 3, y * 0.028 + 9, z * 0.075) * 1.7 - 0.62; return v <= 0 ? 0 : this.melt * Math.min(1, v); }
  #loss(x, y, z) { return this.depth * this.#scar(x, y, z) + (this.melt > 0.05 ? this.#slump(x, y, z) : 0); }

  at(x, y, z, list) {
    this.#wear(x, y, z);
    let d = list.base;
    const { ops } = list;
    for (let i = 0; i < ops.length; i++) {
      const o = ops[i];
      if (o.skin) { if (d > -this.skin - 1.5 && d < 0.5) d += this.#loss(x, y, z); continue; }
      if (o.add) { const v = o.dist(x, y, z, d); if (v < d) d = v; } else { const v = o.dist(x, y, z, -d); if (-v > d) d = -v; }
    }
    return d;
  }

  /**
   * Bounds of the field within `r` of a point, and the operations that can still matter
   * there. Scars change faster than one per unit, so they widen the bounds instead.
   */
  probe(x, y, z, r, list) {
    this.#wear(x, y, z);
    let lo = list.base, hi = list.base, { base } = list, kept = [], real = 0;
    for (const o of list.ops) {
      if (o.skin) { if (lo < 0.5 + r) hi += this.skin; if (real) kept.push(o); continue; }
      const v = o.dist(x, y, z);
      if (o.add) {
        if (v < lo) lo = v; if (v < hi) hi = v;
        if (v < -r - this.skin) { base = -BIG; kept = []; real = 0; } else if (v < r) { kept.push(o); real++; }
      } else {
        if (-v > lo) lo = -v; if (-v > hi) hi = -v;
        if (v < -r) { base = BIG; kept = []; real = 0; } else if (v < r) { kept.push(o); real++; }
      }
    }
    if (!real) return { lo: base, hi: base, list: { base, ops: [] } };
    return { lo, hi, list: { base, ops: kept } };
  }

  /**
   * What the surface is made of here: the operation that decides the field, not merely one
   * that passes close by. Drifted earth is kept apart: `earth` is 0.5 where it meets the
   * stone, 1 where it lies deep over it, and `kind` tells what is underneath.
   */
  paint(x, y, z, list, out = {}) {
    this.#wear(x, y, z);
    let d = list.base, op = null, scar = 0, earth = 0;
    for (const o of list.ops) {
      if (o.skin) { scar = this.#scar(x, y, z); continue; }
      if (o.kind === KIND.earth) { earth = Math.min(1, Math.max(0, 0.5 + (d - o.dist(x, y, z)) / 12)); continue; }
      if (o.add) { const v = o.dist(x, y, z, d); if (v < d) { d = v; op = o; scar = 0; } } else { const v = o.dist(x, y, z, -d); if (-v > d) { d = -v; op = o; } }
    }
    out.earth = earth; out.by = typeof op?.tone === 'function' ? op : null; out.kind = op?.kind ?? this.kind; out.tone = op ? (typeof op.tone === 'function' ? op.tone(x, y, z) : op.tone) : 0; out.core = Math.max(op?.core ?? 0, scar);
    return out;
  }
}
