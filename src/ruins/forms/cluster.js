import { block, frame, KIND } from '../solids.js';

const TAU = Math.PI * 2;

/**
 * After the great Brutalist cluster towers: splayed piers around a dark undercroft, and
 * above them hooded, hollow chambers thrust out on a few shared headings, smaller with
 * every storey, so the whole gathers into a leaning pyramid.
 */
export function cluster(f, g, rng, fate) {
  const { L, W, H, deep, hand } = g, turn = rng.pick([0, Math.PI / 4]) + rng.range(-0.12, 0.12);
  const towers = L > 150 ? [[0.02, 1], [-0.62, 0.56], [0.64, 0.68]] : L > 92 ? [[-0.24, 1], [0.52, 0.62]] : [[0, 1]];
  const voids = [];

  /** A chamber: walls that flare toward the mouth, a roof that oversails its floor. */
  const pod = (o, yaw, tip, { len, w, h, tray, fin, tone, hold = 0 }) => {
    const F = frame(o[0], o[1], o[2], yaw, tip), flare = 0.1, hood = 0.34, t = Math.max(g.thin * 0.92, w * 0.12);
    const { lost, at, lean } = fate(yaw, o[1] / H, rng);
    const mouth = lost ? [len * at, lean, -lean * 0.7] : [len, hood], back = Math.max(len * 0.3, hold);
    f.solid(block(F, -len * 0.2, mouth, [-h * 0.5, -0.03], [h * 0.5, flare], [-w, -flare * 0.6], [w, flare * 0.6]), { tone });
    if (!lost || len * at > back + 4) voids.push(block(F, back, lost ? [len * at + 1, lean, -lean * 0.7] : [len + 1.5, hood], [-h * 0.5 + t, -0.03], [h * 0.5 - t, flare], [-w + t, -flare * 0.6], [w - t, flare * 0.6]));
    if (fin && !lost) f.late.push(block(F, 0, [len - 3, hood], -h * 0.5, h * 0.5, w * fin - g.thin * 0.5, w * fin + g.thin * 0.5));
    if (tray && !lost) { // a balcony hung below the mouth
      const y = -h * 0.5 - len * 0.03, a = len - h * 0.5 * hood;
      f.solid(block(F, a - 9, [a + 6, 0.12], y - 4, y + 1.8, -w * 0.8, w * 0.8), { tone: tone + 0.05 });
      voids.push(block(F, a - 6, [a + 6 - g.thin, 0.12], y - 1.4, y + 9, -w * 0.8 + g.thin, w * 0.8 - g.thin));
    }
    return lost ? null : { F, len, w, h };
  };

  for (const [along, share] of towers) {
    const cx = along * L * 0.5, h = H * share, r = Math.min(W * 0.52, h * 0.5, L * 0.36) * (share < 1 ? 0.88 : 1);
    const core = r * 0.44, legs = r > 26 ? 6 : 5, base = turn + rng.range(-0.05, 0.05), top = h * 0.93;
    // The trunk: two battered blocks, one turned against the other.
    for (const [a, k, y] of [[0, 1, top], [Math.PI / 4, 0.92, top * 0.82]]) {
      const c = core * k, s = (c * 0.52) / top;
      f.solid(block(frame(cx, 0, 0, base + a), [-c, s], [c, -s], -deep, [y, 0.3 * hand], [-c, 0, s], [c, 0, -s]), { tone: 0.32 });
    }
    // Piers, broad at the foot and leaning in. The gaps between them lead into the dark.
    for (let i = 0; i < legs; i++) {
      const yaw = base + (i / legs) * TAU, tall = h * (0.4 + 0.17 * ((i * 2 + 1) % 3) * 0.5) * rng.range(0.92, 1.06), foot = r * rng.range(0.94, 1.1), w = r * rng.range(0.21, 0.27);
      const F = frame(cx, 0, 0, yaw), rake = (foot - core * 0.8) / tall;
      f.solid(block(F, core * 0.3, [foot, -rake], -deep, [tall, -0.22], [-w, 0, 0.055], [w, 0, -0.055]), { tone: 0.12 });
      const F2 = frame(cx, 0, 0, yaw + TAU / legs / 2);
      voids.push(block(F2, 0, 90, -deep, [tall * 0.44, -0.2], [-w * 0.62, 0, 0.06], [w * 0.62, 0, -0.06]));
    }
    // Chambers by storey, each ring turned half a step from the one below.
    const unit = r * 0.33, storeys = Math.max(3, Math.round((h * 0.5) / (unit * 1.35)) + 1);
    for (let k = 0; k < storeys; k++) {
      const u = k / (storeys - 1), n = u < 0.5 ? 4 : u < 0.85 ? 3 : 2, ring = r * (1.12 - 0.6 * u);
      for (let i = 0; i < n; i++) {
        const yaw = base + ((i + (k % 2) * 0.5) / n) * TAU + (n === 2 ? 0.6 * hand : 0), size = rng.pick([1, 0.86, 0.7]) * (1 - 0.36 * u), s = Math.max(5, unit * size);
        const y = h * (0.36 + 0.5 * u) + rng.range(-0.18, 0.18) * s, len = Math.max(ring * rng.range(0.94, 1.18), core + s * 1.5), tip = rng.pick([0, 0.08, 0.2]);
        pod([cx, y, 0], yaw, tip, { len, w: s, h: s * rng.range(1.75, 2.15), hold: core * (0.95 - 0.4 * u), tray: rng.chance(0.45), fin: size > 0.8 && rng.chance(0.35) ? 0.3 * rng.sign() : 0, tone: 0.04 + 0.1 * rng.next() });
      }
    }
    // The crown: shafts that climb steeply out of the trunk and open to the sky.
    for (let i = 0; i < 3; i++) {
      const s = Math.max(4.2, core * (0.52 - 0.09 * i));
      pod([cx, h * (0.7 - 0.05 * i), 0], base + 0.5 + i * 2.2 * hand, 1.36 - 0.13 * i, { len: h * (0.32 - 0.045 * i), w: s, h: s * 1.9, hold: h * 0.14, tone: 0.04 });
    }
  }
  // One long beam ties the towers together and rests on a pier at its far end.
  if (towers.length > 1) {
    const x0 = Math.min(...towers.map((t) => t[0])) * L * 0.5 - 8, x1 = Math.max(...towers.map((t) => t[0])) * L * 0.5 + 8, y = H * 0.21, w = Math.max(5.5, W * 0.09);
    f.solid(block(frame(0, y, W * 0.05 * hand), x0, x1, 0, [H * 0.1, 0], [-w, 0, -0.12], [w, 0, 0.12]), { tone: 0.1 });
    voids.push(block(frame(0, y, W * 0.05 * hand), x0 + 3, x1 - 3, 2.6, H * 0.1 + 9, -w + g.thin, w - g.thin));
  }
  for (const v of voids) f.void(v, { tone: 0.95, kind: KIND.panel });
  for (const p of f.late) f.solid(p, { tone: 0.3 });
}
