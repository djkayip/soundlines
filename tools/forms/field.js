/*
 * Directions spread over the ground, and lines drawn along them at even distance (Chen and others 2008, for streets; here for walls, ribs and terraces).
 * A direction has no front or back, so it is kept as twice its angle: [l cos 2a, l sin 2a]. Then directions can simply be added.
 */
export const straight = (a, l = 1) => () => [l * Math.cos(2 * a), l * Math.sin(2 * a)];
/** Rings about a point, and rays across them. */
export const round = (cx, cz) => (x, z) => { const u = x - cx, v = z - cz, r = u * u + v * v || 1; return [(v * v - u * u) / r, (-2 * u * v) / r]; };
/** Along a line of points [[x, z], ...]: a road, a stream, a contour. */
export const beside = (line) => (x, z) => { let best = Infinity, a = 0; for (let i = 1; i < line.length; i++) { const [p, q] = line[i - 1], ex = line[i][0] - p, ez = line[i][1] - q, t = Math.min(1, Math.max(0, ((x - p) * ex + (z - q) * ez) / (ex * ex + ez * ez))), d = Math.hypot(x - p - ex * t, z - q - ez * t); if (d < best) { best = d; a = Math.atan2(ez, ex); } } return [Math.cos(2 * a), Math.sin(2 * a), best]; };
/** Across the fall of the land, as contour lines run. */
export const level = (height, e = 1) => (x, z) => { const a = Math.atan2(height(x, z + e) - height(x, z - e), height(x + e, z) - height(x - e, z)) + Math.PI / 2, s = Math.hypot(height(x + e, z) - height(x - e, z), height(x, z + e) - height(x, z - e)); return [s * Math.cos(2 * a), s * Math.sin(2 * a)]; };
/** Several together: [[field, weight(x, z)], ...]. */
export const blend = (...parts) => (x, z) => { let a = 0, b = 0; for (const [f, w] of parts) { const t = f(x, z), k = typeof w === 'number' ? w : w(x, z, t[2]); a += k * t[0]; b += k * t[1]; } return [a, b]; };
/** How strongly something acts at a distance: whole at it, e^-1 at `r`. */
export const near = (px, pz, r) => (x, z) => Math.exp(-((x - px) ** 2 + (z - pz) ** 2) / (r * r));
export const angle = ([a, b], across = false) => 0.5 * Math.atan2(b, a) + (across ? Math.PI / 2 : 0);

/**
 * Lines along the field and across it, `gap(x, z, across)` apart, each new one begun from one that is there, both kinds in turn, so that they meet.
 * `seeds`: [x, z, across?]; with `more` false only these are drawn.
 * @returns [{ across, points: [[x, z], ...], closed }]
 */
export function draw(field, { inside, gap, seeds, step = 1, test = 0.55, most = 4000, kinds = [false, true], short = 3, more = true, cell = 4 }) {
  const lines = [], grid = [new Map(), new Map()], key = (x, z) => Math.floor(x / cell) * 100003 + Math.floor(z / cell);
  const close = (x, z, g, across, own) => { const r = Math.ceil(g / cell), a = Math.floor(x / cell), b = Math.floor(z / cell); for (let i = -r; i <= r; i++) for (let k = -r; k <= r; k++) for (const [px, pz, o] of grid[+across].get((a + i) * 100003 + b + k) ?? []) if (o !== own && (px - x) ** 2 + (pz - z) ** 2 < g * g) return true; return false; };
  const way = (x, z, across, px, pz) => { const t = field(x, z); if (Math.hypot(t[0], t[1]) < 0.02) return null; const a = angle(t, across); let u = Math.cos(a), v = Math.sin(a); if (u * px + v * pz < 0) { u = -u; v = -v; } return [u, v]; };
  const run = (x, z, across, sign) => { const out = []; let a = angle(field(x, z), across), u = sign * Math.cos(a), v = sign * Math.sin(a), turned = 0; const sx = x, sz = z;
    for (let n = 0; n < most; n++) { const k1 = way(x, z, across, u, v); if (!k1) break; const k2 = way(x + k1[0] * step * 0.5, z + k1[1] * step * 0.5, across, ...k1); if (!k2) break; x += k2[0] * step; z += k2[1] * step; turned += Math.abs(k2[0] * v - k2[1] * u); [u, v] = k2; if (!inside(x, z) || close(x, z, gap(x, z, across) * test, across, -1)) break; out.push([x, z]); if (n > 12 && Math.hypot(x - sx, z - sz) < step * 1.5) return { out, closed: true }; }
    return { out }; };
  const queue = seeds.flatMap(([x, z, k]) => (k === undefined ? kinds.map((q) => [x, z, q]) : [[x, z, k]]));
  while (queue.length) {
    const [x, z, across] = queue.shift(); if (!inside(x, z) || close(x, z, gap(x, z, across) * 0.96, across, -1)) continue;
    const f = run(x, z, across, 1), b = f.closed ? { out: [] } : run(x, z, across, -1), points = [...b.out.reverse(), [x, z], ...f.out]; if (points.length * step < short * gap(x, z, across)) continue;
    const id = lines.push({ across, points, closed: !!f.closed }) - 1; for (const [p, q] of points) { const k = key(p, q), g = grid[+across]; g.has(k) ? g.get(k).push([p, q, id]) : g.set(k, [[p, q, id]]); }
    if (more) points.forEach(([p, q], i) => { if (i % 3) return; const a = angle(field(p, q), across) + Math.PI / 2, g = gap(p, q, across); for (const s of [1, -1]) queue.push([p + s * Math.cos(a) * g, q + s * Math.sin(a) * g, across]); if (kinds.length > 1 && i % Math.max(3, Math.round(gap(p, q, !across) / step)) < 3) queue.push([p, q, !across]); });
    if (lines.length > most) break;
  }
  return lines;
}
