import { block, frame, hull, KIND, ribs } from '../solids.js';

/** Half sizes of the one foot it stands on, as shares of length and width. The ground round it is open. */
export const FOOT = 0.155;

/**
 * A pyramid standing on its point: tiers that widen as they rise, each thrust out over the
 * one below. The same number of ribs climbs every storey, over its face and under the next as
 * brackets, so that they fan out from the foot to the sky. It is hollowed the same way from above, a stepped
 * court that narrows toward the foot. One slit runs up the middle of each face, and a single
 * stair climbs out of the open ground and cuts its way into the mass.
 */
export function inverted(f, g, rng, fate) {
  const { L, W, H, deep } = g, n = Math.min(5, Math.max(3, Math.round(H / 12)));
  const a0 = Math.max(7, L * FOOT * rng.range(0.92, 1.12)), b0 = Math.max(6.5, W * FOOT * rng.range(1, 1.25)), aT = L * 0.485, bT = W * 0.47;
  const foot = H * rng.range(0.12, 0.16), swell = rng.range(0.32, 0.46), relief = 1.6, pace = rng.range(8.8, 11.5);
  // Storeys grow taller toward the top, where the weight is.
  const tall = Array.from({ length: n }, (_, k) => 1 + 0.16 * k), sum = tall.reduce((s, v) => s + v, 0);
  const ea = ((aT - a0) / n) * swell, eb = ((bT - b0) / n) * swell, tiers = [];
  for (let k = 0, y = foot; k < n; k++) {
    const h = ((H - foot) * tall[k]) / sum, u = k / (n - 1);
    tiers.push({ y, h, a: a0 + (aT - ea - a0) * u, b: b0 + (bT - eb - b0) * u }); y += h;
  }

  /** A block whose four walls lean out by `sa` and `sb` for each unit it rises. */
  const flared = (y, a, b, sa, sb, lo, hi) => block(frame(0, y, 0), [-a, -sa], [a, sa], lo, hi, [-b, 0, -sb], [b, 0, sb]);
  // As many as the foot has room for, always in pairs either side of the middle.
  const many = (low, high) => Math.max(2, 2 * Math.round(Math.min((low * 2) / 4.6, (high * 2) / pace) / 2)), na = many(a0, aT), nb = many(b0, bT);
  const rank = (P, axis, half, tone) => { const step = (half * 2) / (axis ? nb : na); f.add(ribs(P, axis, step, Math.max(1.35, step * 0.15), step / 2), { tone }); };

  // The foot: a low, battered block, the only thing that touches the ground.
  f.solid(block(frame(), [-a0 * 1.32, (a0 * 0.32) / foot], [a0 * 1.32, (-a0 * 0.32) / foot], -deep, foot + 1, [-b0 * 1.32, 0, (b0 * 0.32) / foot], [b0 * 1.32, 0, (-b0 * 0.32) / foot]), { tone: 0.32 });
  tiers.forEach(({ y, h, a, b }, k) => {
    const sa = ea / h, sb = eb / h, tone = 0.26 - (0.2 * k) / (n - 1), next = tiers[k + 1];
    f.solid(flared(y, a, b, sa, sb, k ? 0 : -1, h + (next ? 1 : 0)), { tone });
    f.grow([[-a - ea - relief, y, -b - eb - relief], [a + ea + relief, y + h, b + eb + relief]]);
    // Pilasters on the face, and under the next storey the brackets that carry it.
    const lo = k ? 0 : 1.5, hi = next ? h + 0.5 : h - 1.6;
    rank(flared(y, a - 1.5, b + relief, sa, sb, lo, hi), 0, a - 1.5, tone + 0.05); rank(flared(y, a + relief, b - 1.5, sa, sb, lo, hi), 2, b - 1.5, tone + 0.05);
    if (!next) return;
    const from = h * 0.4, oa = (next.a - 1.5 - a) / (h - from), ob = (next.b - 1.5 - b) / (h - from);
    rank(flared(y + from, a - 1.5, b, sa, ob, 0, h - from + 0.5), 0, a - 1.5, 0.3); rank(flared(y + from, a, b - 1.5, oa, sb, 0, h - from + 0.5), 2, b - 1.5, 0.3);
  });

  // The court, stepping down toward the foot, behind a parapet.
  const rim = tiers[n - 1];
  f.void(block(frame(0, H - 2, 0), -aT + 3.4, aT - 3.4, 0, 60, -bT + 3.4, bT - 3.4), { tone: 0.16 });
  for (let k = n - 1; k > 0; k--) { const t = tiers[k]; f.void(block(frame(0, t.y + 1.6, 0), -t.a * 0.6, t.a * 0.6, 0, H * 2, -t.b * 0.6, t.b * 0.6), { tone: 0.2 + 0.1 * (n - k) }); }

  // A slit up the middle of every face, from the first overhang to the sky.
  const slit = Math.max(1.9, Math.min(4.2, L * 0.02)), rise = H - foot, first = tiers[1];
  for (const [yaw, near, far] of [[0, a0, aT], [Math.PI / 2, b0, bT], [Math.PI, a0, aT], [-Math.PI / 2, b0, bT]]) {
    f.void(block(frame(0, foot, 0, yaw), [near - 3.5, (far - near) / rise], 400, first.y - foot + 1.5, H * 2, -slit, slit), { tone: 0.75 });
  }

  // The stair: it rises in the shade of the overhang, enters the mass through its underside and ends at a tall gate.
  const slope = rng.range(0.6, 0.7), half = slit + 1.6, top = first.y + 1.6, start = b0 + eb + 1, F = frame(0, 0, start, Math.PI / 2), end = top / slope + deep / slope;
  f.void(block(F, -4, first.b + 30, [top + 0.2, -slope], [top + first.h * 0.72, -slope], -half, half), { tone: 0.6 });
  f.void(block(F, -start, 3, top, top + first.h * 0.72, -slit, slit), { tone: 0.9 });
  f.solid(block(F, -4, end, -deep, [top, -slope], -half, half), { tone: 0.16, kind: KIND.stair });
  // Its side walls rise 3.6 over the treads: any lower, and the step between them falls within one cell of the mesher, which saws them into teeth.
  for (const s of [-1, 1]) f.solid(block(F, -2, end + 3, -deep, [top + 3.6, -slope], s > 0 ? half - 0.4 : -half - 2.4, s > 0 ? half + 2.4 : -half + 0.4), { tone: 0.04 });

  // Corners of the two upper storeys are the first to shear away.
  for (let i = 0; i < 4; i++) {
    const cx = i % 2 ? aT : -aT, cz = i < 2 ? bT : -bT, yaw = Math.atan2(cz, cx), { lost, at, lean } = fate(yaw, 0.8, rng);
    if (lost) f.cut(hull(block(frame(cx, rim.y - tiers[n - 2].h * 0.6, cz, yaw), [-Math.hypot(aT, bT) * (0.52 - 0.4 * at), 0.35 + 0.3 * lean, lean * 0.5], 400, 0, 400, -400, 400)), { broken: true });
  }
}
