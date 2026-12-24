import { KIND, smax, smin, wear } from '../solids.js';

/** Distance to an ellipsoid, close to exact near its surface. */
const dome = (cx, cy, cz, a, b, c) => (x, y, z) => {
  const px = (x - cx) / a, py = (y - cy) / b, pz = (z - cz) / c, k0 = Math.sqrt(px * px + py * py + pz * pz), qx = px / a, qy = py / b, qz = pz / c, k1 = Math.sqrt(qx * qx + qy * qy + qz * qz);
  return k1 < 1e-6 ? -Math.min(a, b, c) : (k0 * (k0 - 1)) / k1;
};
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * After the Harbin Opera House: two domes drawn together like dunes, wrapped in sheets
 * that lift away from one another toward their edges, and a ribbon wall that sweeps down
 * from the shoulder to the ground.
 */
export function shell(f, g, rng, fate, holes) {
  const { L, W, H, hand: s } = g, h = Math.min(H * 0.8, L * 0.36), t = g.thin * 1.28;
  const x1 = -s * L * rng.range(0.13, 0.18), x2 = s * L * rng.range(0.24, 0.29), a1 = L * 0.31, c1 = Math.min(W * 0.5, a1 * 0.95), h2 = h * rng.range(0.56, 0.7);
  const big = dome(x1, -h * 0.08, 0, a1, h * 1.08, c1), small = dome(x2, -h2 * 0.1, -W * 0.05, L * 0.21, h2 * 1.1, c1 * 0.78), toe = dome(s * L * 0.1, -h * 0.1, W * 0.12, L * 0.46, h * 0.36, c1 * 0.92);
  const k = L * 0.13, drift = rng.range(0.22, 0.4) * s;
  // The whole body leans downwind, as a dune does.
  // Every sheet and rib asks for it at the same point, so the last answer is kept.
  let lx = NaN, ly = NaN, lz = NaN, last = 0;
  const skin = (x, y, z) => {
    if (x === lx && y === ly && z === lz) return last;
    lx = x; ly = y; lz = z; const u = x - y * drift;
    return (last = smin(smin(big(u, y, z), small(u, y, z), k), toe(u, y, z), k * 0.8) * 0.84);
  };
  f.grow([[-L * 0.5, 0, -W * 0.56], [L * 0.5, h * 1.16, W * 0.56]]);

  // A sheet grows out of the body at its root and lifts off toward its lip, leaving a crescent of shadow.
  const sheet = (yaw, cx, cz, lip, bow, lift, reach) => {
    const ca = Math.cos(yaw), sa = Math.sin(yaw);
    return (x, y, z) => {
      const u = (x - cx) * ca + (z - cz) * sa, v = -(x - cx) * sa + (z - cz) * ca, edge = lip - (v * v) / bow - y * 0.12, e = clamp01((u - edge + reach) / reach);
      const rise = (2 * (lift + t) * e) / reach, m = Math.sqrt(1 + rise * rise); // a steep sheet needs more depth for the same wall
      const d = skin(x, y, z), top = (lift + t) * e * e - 1.2, body = smax(d - top, (u - edge) * 0.86, 0.6 + wear.k * 0.3);
      const under = Math.max(d - (top - t * m), 0.2 - d, g.thin - (top - t * m) * 0.9); // hollow only once there is room for it
      return (smax(Math.max(body, -d - t), -under, 0.3) * 0.96) / m;
    };
  };
  f.add((x, y, z) => Math.abs(skin(x, y, z) + t * 0.5) - t * 0.5, { tone: 0.12 });
  // The mouth: a tall arch that lets the light into the hall behind it.
  // Openings are cut straight back, never along the surface, so their edges stay firm.
  const opening = (cx, cy, a, b, from) => { const e = dome(cx, cy, 0, a, b, 1e5); return (x, y, z) => Math.max(e(x, y, 0), from - z); };
  const mx = x1 + s * a1 * 0.2, arch = opening(mx, -2, a1 * 0.46, h * 0.6, c1 * 0.12);
  f.cut(arch, { tone: 0.2 });
  f.cut(opening(x2 + s * L * 0.02, -2, L * 0.1, h2 * 0.5, W * 0.04), { tone: 0.2 });
  const sheets = [
    sheet(s > 0 ? 0.5 : Math.PI - 0.5, x1, 0, a1 * 0.12, a1 * 2.3, 8.5, a1 * 0.9),
    sheet(s > 0 ? -0.35 : Math.PI + 0.35, x1, 0, a1 * 0.62, a1 * 2.8, 6, a1 * 0.7),
    sheet(s > 0 ? Math.PI - 0.6 : 0.6, x2, -W * 0.05, L * 0.05, L * 0.5, 6.5, L * 0.17),
    sheet(s > 0 ? -1.75 : Math.PI + 1.75, x1 - s * a1 * 0.1, 0, c1 * 0.5, a1 * 2, 7, c1 * 0.8),
  ];
  // Only the parts of a sheet above the ground floor of the mouth are kept.
  for (const [i, d] of sheets.entries()) f.add((x, y, z) => smax(d(x, y, z), -arch(x, y, z) * 0.95 - (i ? 0 : 1.5), 0.8), { tone: i * 0.05 });
  holes(f, skin, h);

  // Ribs carry the skin; they outlast it.
  const pace = L / 15;
  f.add((x, y, z) => {
    const q = x + z * 0.22 * s, r = Math.abs(q - pace * Math.round(q / pace)) - t * 0.52, d = skin(x, y, z) + t + 1.1;
    return Math.max(Math.abs(d) - t * 0.7, r * 0.97, -arch(x, y, z) * 0.9 - 4);
  }, { tone: 0.4, kind: KIND.rib });
  // The hall inside: a stepped bowl, seen through the mouth.
  const bowl = dome(x1, -4, -c1 * 0.1, a1 * 0.62, h * 0.5, c1 * 0.6);
  f.add((x, y, z) => { const q = 3.4, m = y - q * Math.round(y / q), lip = 0.9 * Math.max(0, 1 - Math.abs(m) / 1.1); return (bowl(x, y, z) - lip) * 0.72; }, { tone: 0.5 });

  // The ribbon: a wall that leans out, turns round the great dome and sinks into the ground.
  const R = Math.min(a1, c1) * 1.12, from = s > 0 ? Math.PI * 0.94 : Math.PI * 0.06, sweep = -s * Math.PI * rng.range(0.8, 0.98), high = h * rng.range(0.34, 0.44), gz = c1 / Math.max(a1, 1);
  f.grow([[x1 - a1 * 1.4, 0, c1 * 1.5], [x1 + a1 * 1.4, high, 0]]);
  f.add((x, y, z) => {
    const px = x - x1, pz = z / gz; let th = Math.atan2(pz, px) - from;
    th = ((((s > 0 ? -th : th) % 6.28319) + 6.28319) % 6.28319); if (th > 5.2) th -= 6.28319;
    const u = th / Math.abs(sweep), q = clamp01(u), r = Math.hypot(px, pz), top = high * (1 - q) ** 1.35 + 1.2;
    const wall = Math.abs(r * Math.min(1, gz) - (R + a1 * 0.34 * q) * Math.min(1, gz) - y * 0.2) * 0.9 - t * 0.5;
    return smax(Math.max(wall, (Math.abs(u - 0.5) - 0.5) * Math.min(r, 60) * 0.9), (y - top) * 0.9, 0.4);
  }, { tone: 0.02 });
}
