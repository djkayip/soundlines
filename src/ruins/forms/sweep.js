import { KIND, smax, smin, wear } from '../solids.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const STOREY = 5.6;            // metres from deck to deck
const FLOW = 25.5, ROAD = 19.7; // `tone` of these slabs says how many metres in from the edge a point lies, or, round ROAD, how far to the left or right of the middle of a road (its edge is 5.5 away); on an upright face, how many metres under its upper edge: the shader draws lines along them

/** A bend through four points, each with as many numbers as one likes. */
const bend = (P, n) => Array.from({ length: n + 1 }, (_, i) => { const a = i / n, b = 1 - a, w = [b * b * b, 3 * b * b * a, 3 * b * a * a, a * a * a]; return P[0].map((_, k) => w.reduce((s, c, j) => s + c * P[j][k], 0)); });
/** Nearest place on it in plan: `out` = distance to its flank (the third number is half its width), its height there (the fourth), how far along (0..1), on which side, and the distance to its middle. */
const beside = (X, u, v, out) => {
  let best = Infinity; const n = X.length - 1;
  for (let i = 0; i < n; i++) {
    const p = X[i], q = X[i + 1], ex = q[0] - p[0], ez = q[1] - p[1], a = clamp01(((u - p[0]) * ex + (v - p[1]) * ez) / (ex * ex + ez * ez)), dx = u - p[0] - ex * a, dz = v - p[1] - ez * a, m = Math.sqrt(dx * dx + dz * dz), d = m - p[2] - (q[2] - p[2]) * a;
    if (d < best) { best = d; out[1] = p[3] + (q[3] - p[3]) * a; out[2] = (i + a) / n; out[3] = ex * (v - p[1]) - ez * (u - p[0]) < 0 ? -1 : 1; out[4] = m; }
  }
  out[0] = best;
  return out;
};

/** What `fill(u, v, out)` says, `k` numbers a place, read from a grid whose corners are worked out when first asked for: everything in plan is asked for at every height again, but whoever looks for a site asks in few places. */
const chart = (L, D, step, k, fill) => {
  const n = Math.ceil((L + 16) / step) + 2, m = Math.ceil((D + 16) / step) + 2, x0 = -L / 2 - 8, z0 = -D / 2 - 8, A = new Float32Array(n * m * k), known = new Uint8Array(n * m), one = new Array(k).fill(0), out = new Array(k).fill(0);
  const know = (i, j) => { const c = j * n + i; if (known[c]) return; known[c] = 1; fill(x0 + i * step, z0 + j * step, one); A.set(one, c * k); };
  let lu = NaN, lv = NaN;
  return (u, v) => {
    if (u === lu && v === lv) return out;
    lu = u; lv = v;
    const a = Math.max(0, Math.min(n - 1.001, (u - x0) / step)), b = Math.max(0, Math.min(m - 1.001, (v - z0) / step)), i = Math.floor(a), j = Math.floor(b), p = a - i, q = b - j, o = (j * n + i) * k, w = n * k;
    know(i, j); know(i + 1, j); know(i, j + 1); know(i + 1, j + 1);
    for (let c = 0; c < k; c++) out[c] = (A[o + c] * (1 - p) + A[o + k + c] * p) * (1 - q) + (A[o + w + c] * (1 - p) + A[o + w + k + c] * p) * q;
    return out;
  };
};

/**
 * After a picture the artist gave, and in the spirit of Zaha Hadid: the building flows out of the land. It is one skin.
 * It leaves the ground as a long foot, level with it at first, swells into a broad saddle and runs out into two horns: one
 * rises backward, with a lens-shaped opening; the higher one climbs round a bowl, and its end folds back beneath it as a
 * lip, which runs on low round a sunken court and sinks into the ground again. Every edge is one long curve. Storeys stand
 * set back in the mouth, under the skin. The decks before the mouth draw together towards their end until the ground has
 * them, and on the other side the land climbs to the skin in steps that lie like contour lines.
 */
export function sweep(f, g, rng) {
  const { L, W, H, hand: s } = g, flat = Math.min(1, W / (0.74 * L)), D = 0.74 * L, fine = g.thin < 2.9; // what is finer than the light form can hold is left out of it
  // Everything is thought in u, v: v is stretched so that a narrow site gets the same drawing, only slimmer.
  const by = (d) => (x, y, z) => d(s * x, y, z / flat) * flat, soft = () => 0.3 + wear.k * 0.4;
  const slab = (flow, below) => ({ tone: (x, y, z, up = 1) => Math.min(FLOW, Math.max(0, Math.abs(up) > 0.72 ? flow(s * x, y, z / flat) : below(s * x, y, z / flat))) / FLOW }), shade = { tone: 0.95, kind: KIND.rib }, inward = (d) => Math.min(12, d * flat);
  const scaled = (P) => P.map(([u, v, w, h]) => [u * L, v * L, w * L, h]), j = (a) => rng.range(-a, a), grid = (k, fill) => chart(L, D, L / (fine ? 150 : 100), k, fill);
  const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  f.grow([[-L * 0.5, 0, -W * 0.5], [L * 0.5, H * 1.04, W * 0.5]]);

  /** The edge of a deck: `d` = distance to its outline (negative within), `below` = metres under its top. */
  const edge = (d, below, thick = 2.3) => smax((d + 0.3 * below) * 0.92, Math.max(-below, below - thick), soft());

  // --- the skin: a spine from the open horn over the saddle to the foot, and the high horn that leaves it
  const saddle = H * rng.range(0.5, 0.56), low = H * rng.range(0.68, 0.78), mouth = [0.06 * L, -0.12 * L];
  const spine = bend(scaled([[-0.49, -0.21 + j(0.02), 0.002, low], [-0.27, -0.04, 0.15, saddle], [-0.14, 0.2, 0.095, saddle * 0.72], [0.24, 0.355, 0.03, -7]]), 30);
  const high = bend(scaled([[-0.21, 0.03, 0.08, saddle], [-0.22, -0.2, 0.1, saddle * 1.1], [-0.02, -0.41, 0.085, H * 0.98], [0.24 + j(0.03), -0.29, 0.001, H]]), 30);
  // Its height is a mean of all places along both, each a small plane tilted up towards the mouth: smooth everywhere, without a fold.
  const planes = [spine, high].flatMap((X, k) => X.map((p, i) => {
    const q = X[Math.min(30, i + 1)], o = X[Math.max(0, i - 1)], e = Math.hypot(q[0] - o[0], q[1] - o[1]), n = [-(q[1] - o[1]) / e, (q[0] - o[0]) / e], t = i / 30, side = n[0] * (mouth[0] - p[0]) + n[1] * (mouth[1] - p[1]) < 0 ? -1 : 1, tilt = side * (k ? 0.24 * Math.sin(Math.PI * Math.min(1, t + 0.3)) : 0.36 * Math.sin(Math.PI * t) ** 1.3), run = (q[3] - o[3]) / e;
    return [p[0], p[1], p[3], n[0] * tilt + (q[0] - o[0]) / e * run, n[1] * tilt + (q[1] - o[1]) / e * run, e];
  }));
  const dir = [high[30][0] - high[12][0], high[30][1] - high[12][1], 0]; dir[2] = dir[0] ** 2 + dir[1] ** 2;
  const a = [0, 0, 0, 0, 0], b = [0, 0, 0, 0, 0], spread = 1 / (0.05 * L) ** 2;
  // q = distance to the outline, top = height, then the two ends: how far along either arm, as far as it is the nearer one
  const over = grid(5, (u, v, out) => {
    beside(spine, u, v, a); beside(high, u, v, b);
    let sum = 1e-9, top = 0, near = Infinity;
    for (const p of planes) near = Math.min(near, (u - p[0]) ** 2 + (v - p[1]) ** 2);
    for (const p of planes) { const du = u - p[0], dv = v - p[1], w = Math.exp((near - du * du - dv * dv) * spread) * p[5]; sum += w; top += w * (p[2] + (p[3] * du + p[4] * dv) * 0.8); }
    out[0] = smin(a[0], b[0], 0.085 * L); out[1] = top / sum; out[2] = a[2]; out[3] = 0.4 + ((u - high[12][0]) * dir[0] + (v - high[12][1]) * dir[1]) * 0.6 / dir[2]; out[4] = a[0] - b[0]; // so wide a blend makes the mouth one hollow curve
  });
  const steep = (d) => d * 0.6, SKIN = 3;

  // --- the plateau before the mouth. Its decks draw together towards the far end, until the ground has them
  const PACE = 4.4, decks = Math.max(2, Math.min(4, Math.round((H * 0.23) / PACE))), plain = PACE * decks, inset = 0.012 * L;
  const field = bend(scaled([[-0.1, 0.02, 0.09, 0], [0.1, 0.05, 0.08, 0], [0.22, -0.16, 0.25, 0], [0.47, -0.04, 0.03, 0]]), 24), pit = bend(scaled([[-0.06, -0.16, 0.07, 0], [0.06, -0.24, 0.11, 0], [0.18, -0.06, 0.1, 0], [0.38, -0.08, 0.01, 0]]), 20), c = [0, 0, 0, 0, 0];
  const plan = grid(3, (u, v, out) => { out[0] = smin(beside(field, u, v, c)[0], Math.hypot(u - 0.04 * L, v + 0.18 * L) - 0.16 * L, 0.14 * L); out[1] = Math.max(beside(pit, u, v, c)[0], out[0] + inset * decks + 4.5); out[2] = 1 - 0.86 * smooth(0.2 * L, 0.49 * L, u + 0.25 * v); });
  const shut = 0.78, nth = (u, v) => Math.max(0, Math.min(decks - 1, Math.round(-plan(u, v)[0] / inset))); // where the decks have drawn together so far (`shut`) the band between them ends
  const level = (u, y, v) => Math.max(1, Math.min(decks, Math.ceil((y - 0.2) / (PACE * plan(u, v)[2]))));
  f.add(by((u, y, v) => { const [q, , k] = plan(u, v), i = level(u, y, v); let d = Infinity; for (let n = Math.max(1, i - 1); n <= Math.min(decks, i + 1); n++) d = Math.min(d, edge(q + inset * (n - 1), PACE * n * k - y)); return d * 0.95; }),
    slab((u, y, v) => inward(-plan(u, v)[0] - inset * (level(u, y - 1, v) - 1)), (u, y, v) => PACE * (nth(u, v) + 1) * plan(u, v)[2] - y));
  f.add(by((u, y, v) => { const [q, , k] = plan(u, v); return Math.max((q + inset * (decks - 1) + 3) * 0.92, (y - plain * k + 0.8) * 0.95); }), shade);
  f.add(by((u, y, v) => { const [q, , k] = plan(u, v); return Math.max((q + inset * Math.max(0, Math.min(decks - 1, y / (PACE * Math.max(0.35, k)) - 0.4)) + 0.3) * 0.7, (y - plain * k + 0.5) * 0.95, (k - shut) * 90); }), slab(() => 10, (u, y, v) => PACE * (nth(u, v) + 1) * plan(u, v)[2] - y));
  f.cut(by((u, y, v) => { const [, q, k] = plan(u, v); return Math.max(q * 0.92, (plain - PACE) * k - y, (0.45 - k) * 40); }), shade); // the sunken court

  // --- on the other side the land climbs to the skin in steps, which lie like contour lines and run out along the foot
  const RISE = fine ? 2.1 : 4.2, crest = bend(scaled([[-0.42, -0.2, 0.05, H * 0.12], [-0.34, -0.03, 0.1, H * 0.46], [-0.22, 0.12, 0.1, H * 0.34], [0.06, 0.31, 0.05, -3]]), 20), foot = 0.5, h = [0, 0, 0, 0, 0];
  const land = grid(1, (u, v, out) => {
    let sum = 1e-9, top = 0; const reach = 1 / (0.06 * L) ** 2;
    beside(crest, u, v, h); for (const p of crest) { const w = Math.exp(-((u - p[0]) ** 2 + (v - p[1]) ** 2) * reach + (h[4] * h[4]) * reach); sum += w; top += w * p[3]; }
    out[0] = top / sum - Math.max(0, h[4] - 0.02 * L) * foot - 0.9 * Math.max(0, Math.abs(u) - 0.43 * L, Math.abs(v) - 0.3 * L);
  });
  f.add(by((u, y, v) => {
    const up = land(u, v)[0], i = Math.max(1, Math.ceil(y / RISE)); let d = Infinity;
    for (let n = Math.max(1, i - 1); n <= i + 1; n++) d = Math.min(d, Math.max((RISE * (n - 0.35) - up) * 1.3, y - RISE * n));
    return Math.max(d, steep(y - over(u, v)[1] + 1.6));
  }), slab(() => 10, (u, y, v) => RISE * Math.max(1, Math.round(land(u, v)[0] / RISE + 0.35)) - y));

  // --- storeys in the mouth: a wall set back under the skin, leaning in as it goes down, and the ends where the horns fly free
  const reach = Math.sqrt(dir[2]) / 0.6, lip = (y) => { const k = (y / H - 0.42) / 0.58; return k > 0 ? 0.55 + 0.38 * k ** 1.6 : 0.55 + 0.5 * k * k; };
  const wall = (u, y, v, out) => {
    const [q, top, ta, tb, ab] = over(u, v), at = ab > 0 ? (tb - lip(y)) * reach * 0.42 : (0.33 - 0.12 * clamp01(y / saddle) - ta) * 0.8 * L;
    return Math.max((q + 3 + 0.18 * Math.max(0, top - y) - out) * 0.86, at);
  };
  f.add(by((u, y, v) => Math.max(wall(u, y, v, 0), steep(y - over(u, v)[1] + 1.4))), shade);
  if (fine) f.add(by((u, y, v) => { const m = y - PACE * Math.round(y / PACE); return smax(Math.max(wall(u, y, v, 2), Math.abs(m) - 0.8), steep(y - over(u, v)[1] + 1.8), 0.3); }), slab(() => 10, (u, y) => 0.8 - y + PACE * Math.round(y / PACE)));
  // the end of the high horn folds back beneath it: the skin goes on as a lip, down to the court
  f.add(by((u, y, v) => { const [q, top, , tb, ab] = over(u, v); return smax(Math.max((q + 0.5 + 0.1 * Math.max(0, top - y)) * 0.88, steep(y - top + 1)), Math.max(Math.abs((tb - lip(y)) * reach) * 0.42 - 1.7, ab * -0.5 - 0.02 * L), soft()); }),
    slab((u, y, v) => inward(-over(u, v)[0]), (u, y, v) => inward(-over(u, v)[0])));

  f.add(by((u, y, v) => { const [q, top] = over(u, v); return smax(q * 0.88, steep(Math.max(y - top, top - SKIN - y)), soft() + 0.4); }), slab((u, y, v) => inward(-over(u, v)[0]), (u, y, v) => (over(u, v)[1] - y) * 0.85));

  // --- openings: a long lens in the open horn
  const lens = (from, to, off, wide) => grid(1, (u, v, out) => { const o = beside(spine, u, v, h), t = clamp01((o[2] - from) / (to - from)); out[0] = Math.max(Math.abs(o[3] * o[4] - off) - wide * Math.sin(Math.PI * t) ** 0.8, o[2] <= from || o[2] >= to ? 2 : -99); });
  const eye = lens(0.09, 0.34, 0.012 * L, 0.036 * L);
  f.cut(by((u, y, v) => Math.max(eye(u, v)[0] * 0.8, over(u, v)[1] - SKIN - 2 - y)), { tone: 0.4 });

  /** A strip that runs on where the skin leaves off, with shaded storeys beneath it down to the ground. */
  const across = (n) => ROAD + (n[3] * 5.5) / Math.max(1, n[4] - n[0]);
  const strip = (P, solid = true) => {
    const X = bend(scaled(P), 24), on = grid(5, (u, v, out) => { beside(X, u, v, out); out[3] *= out[4]; });
    if (solid) f.add(by((u, y, v) => { const n = on(u, v); return Math.max(n[0] + 2.4, y - n[1] + 1.4) * 0.85; }), shade);
    f.add(by((u, y, v) => { const n = on(u, v); return edge(n[0], n[1] - y, 2.6) * 0.85; }), slab((u, y, v) => { const n = on(u, v); return across(n); }, (u, y, v) => on(u, v)[1] - y));
  };
  const [bu, bv] = high[17], [cu, cv, , ch] = spine[15];
  strip([[bu / L, bv / L + 0.02, 0.034, H * 0.42], [0.08, -0.37, 0.026, plain * 0.5], [0.33, -0.34, 0.026, plain * 1.3], [0.485, 0.0, 0.016, -3]]); // from the lip low round the court, and into the ground
  // The foot is forked: a second beam leaves the saddle's inner edge and comes down beside it, with ribs from one to the other.
  const beam = bend(scaled([[cu / L + 0.045, cv / L - 0.03, 0.03, ch - 1], [0.02, 0.11, 0.024, saddle * 0.5], [0.19, 0.16, 0.02, saddle * 0.2], [0.42, 0.21, 0.016, -5]]), 24);
  const fork = grid(5, (u, v, out) => { beside(beam, u, v, out); out[3] *= out[4]; });
  f.add(by((u, y, v) => { const n = fork(u, v); return smax(n[0], Math.max(y - n[1], n[1] - 3.4 - y) * 0.9, soft() + 0.2) * 0.85; }), slab((u, y, v) => across(fork(u, v)), (u, y, v) => fork(u, v)[1] - y));
  if (fine) for (let i = 0; i < 7; i++) {
    const p = spine[19 + i], far = (r) => Math.hypot(r[0] - p[0], r[1] - p[1]), q = beam.reduce((m, r) => (far(r) < far(m) ? r : m)), n = [q[0] - p[0], q[1] - p[1]], e = Math.hypot(...n);
    if (Math.min(p[3], q[3]) > 0) f.add(by((u, y, v) => { const m = ((u - p[0]) * n[0] + (v - p[1]) * n[1]) / e, k = clamp01(m / e), aside = ((u - p[0]) * n[1] - (v - p[1]) * n[0]) / e, top = p[3] + (q[3] - p[3]) * k - 1.2 - 5 * k * (1 - k); return Math.max(Math.abs(aside) - 1, Math.abs(m - e / 2) - e / 2, Math.abs(y - top) - 1.1) * 0.8; }), slab(() => 10, () => 1));
  }
  strip([[-0.15, -0.16, 0.022, saddle * 1.05], [-0.03, -0.2, 0.026, saddle * 0.9], [-0.03, -0.04, 0.024, plain + 1], [0.1, 0.04, 0.018, plain - PACE]], false);       // a ramp down through the mouth
}
