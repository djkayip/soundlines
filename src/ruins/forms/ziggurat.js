import { block, frame, KIND, ribs } from '../solids.js';

/**
 * After the ziggurat of Ur: a solid mass in battered tiers, its walls broken only by a
 * steady rank of shallow buttresses, and three long stairs that meet at one gate.
 */
export function ziggurat(f, g, rng) {
  const { L, W, H, deep } = g, h1 = H * rng.range(0.4, 0.47), h2 = H * rng.range(0.23, 0.28), h3 = H * rng.range(0.15, 0.19);
  const batter = rng.range(0.13, 0.2), back = -W * 0.1, a1 = L * 0.47, b1 = W * 0.4;
  const pace = rng.range(8.6, 11.5), relief = 1.7;

  /** One tier: the core, a buttressed face on all four sides, and a sunk terrace behind a parapet. */
  const tier = (z, a, b, y, h, foot, tone) => {
    const F = frame(0, y, z), raked = (p, q, lo, hi) => block(F, [-p, batter], [p, -batter], lo, hi, [-q, 0, batter], [q, 0, -batter]);
    f.solid(raked(a, b, -foot, h), { tone });
    const n = Math.max(2, Math.round((a * 2 - 14) / pace)), m = Math.max(1, Math.round((b * 2 - 14) / pace));
    const rank = (p, axis, half, count, z0) => {
      const step = (half * 2 - 12) / count, slabs = ribs(p, axis, step, step * 0.29, z0 + (count % 2 ? 0 : step / 2));
      f.grow([[-a - relief, 0, z - b - relief], [a + relief, 0, z + b + relief]]);
      f.add(slabs, { tone: tone + 0.04 });
    };
    rank(raked(a - 1.5, b + relief, -foot, h - 3.4), 0, a, n, 0);
    rank(raked(a + relief, b - 1.5, -foot, h - 3.4), 2, b, m, z);
    const rim = 3.2, drop = h - 1.9;
    f.void(block(F, [-a + rim, batter], [a - rim, -batter], drop, h + 40, [-b + rim, 0, batter], [b - rim, 0, -batter]), { tone: 0.12 });
    return y + drop;
  };
  /** A stair between two walls, falling away from (x, z) along `yaw`. Its steps are drawn by the shader. */
  const flight = (x, y, z, yaw, rise, slope, half, foot, wall = 2.6) => {
    const F = frame(x, y, z, yaw), run = rise / slope, end = run + foot / slope;
    f.solid(block(F, -4, end, -foot, [rise, -slope], -half, half), { tone: 0.16, kind: KIND.stair });
    for (const s of [-1, 1]) f.solid(block(F, -4, end + 3, -foot, [rise + 3, -slope], s > 0 ? half - 0.4 : -half - wall, s > 0 ? half + wall : -half + 0.4), { tone: 0.02 });
    return run;
  };

  const t1 = tier(back, a1, b1, 0, h1, deep, 0.2), front = back + b1;
  const a2 = a1 * rng.range(0.6, 0.68), b2 = b1 * rng.range(0.62, 0.7), z2 = back - (b1 - b2) * 0.34;
  const t2 = tier(z2, a2, b2, t1, h2 + 1.9, 2, 0.1);
  const a3 = a2 * rng.range(0.56, 0.66), b3 = b2 * rng.range(0.62, 0.7), z3 = z2 - (b2 - b3) * 0.2;
  const t3 = tier(z3, a3, b3, t2, h3 + 1.9, 2, 0.05);

  // The shrine on top: a block with a single deep door.
  const a4 = a3 * 0.56, b4 = b3 * 0.6, h4 = Math.max(9, H - t3), S = frame(0, t3, z3);
  f.solid(block(S, [-a4, 0.09], [a4, -0.09], -2, h4, [-b4, 0, 0.09], [b4, 0, -0.09]), { tone: 0 });
  f.void(block(S, -a4 * 0.3, a4 * 0.3, -0.2, h4 * 0.68, -b4 * 0.3, b4 + 9));

  // Three stairs to one gate.
  const slope = rng.range(0.7, 0.82), half = Math.max(5, L * 0.045), landing = front + 9;
  const F = frame(0, 0, front - h1 * batter);
  f.solid(block(F, [-half - 7, 0.08], [half + 7, -0.08], -deep, h1 + 1.2, -6, [18 + h1 * batter, 0, -0.08]), { tone: 0.08 });
  const gate = h1 * 0.42 + 6;
  f.solid(block(frame(0, h1, front - h1 * batter), [-half - 6, 0.1], [half + 6, -0.1], -2, gate, -4, [13, 0, -0.1]), { tone: 0 });
  flight(0, 0, landing + 8, Math.PI / 2, h1, slope, half, deep);
  const lateral = Math.min(a1 * 0.98 - half - 6, h1 / slope), steep = h1 / lateral;
  for (const s of [0, Math.PI]) flight(Math.cos(s) * (half + 6), 0, front + 4.6, s, h1, steep, 3.6, deep, 2.4);
  // Bastions stand in the two corners between the stairs.
  const bw = Math.min(lateral * 0.42, 24), bd = Math.min((h1 / slope) * 0.52, 26), bh = h1 * rng.range(0.52, 0.64);
  for (const s of [-1, 1]) {
    const B = frame(s * (half + 4 + bw / 2), 0, front + 9), body = (e, top) => block(B, [-bw / 2 - e, batter * 0.7], [bw / 2 + e, -batter * 0.7], -deep, top, -4, [bd + e, 0, -batter * 0.7]);
    f.solid(body(0, bh), { tone: 0.14 });
    f.add(ribs(body(1.5, bh - 3), 0, bw / 2.5, bw / 8.4, B.o[0]), { tone: 0.18 });
    f.void(block(B, -bw / 2 + 3 + bh * batter * 0.7, bw / 2 - 3 - bh * batter * 0.7, bh - 1.7, bh + 30, 3, bd - 3 - bh * batter * 0.7), { tone: 0.12 });
  }
  // The middle stair goes on, narrower, to each terrace.
  flight(0, t1, z2 + b2 - 2, Math.PI / 2, t2 - t1 + 1, 0.95, half * 0.66, 2, 2.1);
  flight(0, t2, z3 + b3 - 2, Math.PI / 2, t3 - t2 + 1, 1.05, half * 0.5, 2, 2);
  // The passage under the gate, straight through on both axes.
  const G = frame(0, h1 + 1.2, front - h1 * batter);
  f.void(block(G, -half * 0.62, half * 0.62, 0, gate * 0.62, -3, 40));
  f.void(block(G, -half - 30, half + 30, 0, gate * 0.5, 2.6, 9.4));
}
