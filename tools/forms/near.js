/*
 * From lines and surfaces to solids: distance to thousands of bars or triangles, exact everywhere,
 * so that whatever a method draws can go straight into a `Field` (src/ruins/solids.js) and the mesher.
 * No three.js and no DOM, like everything a ruin is made of.
 */

/** Boxes in boxes: finds the nearest item without asking all of them. `low`/`high`: bounds, six numbers an item; `dist(i, x, y, z)`. */
function tree(count, box, dist) {
  const order = Uint32Array.from({ length: count }, (_, i) => i), nodes = [], mid = (i, a) => box[i * 6 + a] + box[i * 6 + 3 + a];
  const build = (from, to) => {
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let k = from; k < to; k++) for (let a = 0; a < 3; a++) { b[a] = Math.min(b[a], box[order[k] * 6 + a]); b[a + 3] = Math.max(b[a + 3], box[order[k] * 6 + 3 + a]); }
    const id = nodes.push({ b, from, to, kids: null }) - 1;
    if (to - from > 6) {
      const wide = [0, 1, 2].map((a) => b[a + 3] - b[a]), a = wide.indexOf(Math.max(...wide)), part = order.slice(from, to).sort((i, j) => mid(i, a) - mid(j, a)), half = (from + to) >> 1;
      order.set(part, from); nodes[id].kids = [build(from, half), build(half, to)];
    }
    return id;
  };
  if (count) build(0, count);
  const away = (b, x, y, z) => { const u = Math.max(b[0] - x, 0, x - b[3]), v = Math.max(b[1] - y, 0, y - b[4]), w = Math.max(b[2] - z, 0, z - b[5]); return Math.sqrt(u * u + v * v + w * w); };
  const stack = new Int32Array(128), gap = new Float64Array(128);
  const ask = (x, y, z, limit = Infinity) => {
    let best = limit, n = 0; ask.hit = -1;
    if (!count) return best;
    stack[0] = 0; gap[0] = away(nodes[0].b, x, y, z); n = 1;
    while (n) {
      const g = gap[--n]; if (g >= best) continue;
      const { kids, from, to } = nodes[stack[n]];
      if (!kids) { for (let k = from; k < to; k++) { const d = dist(order[k], x, y, z); if (d < best) { best = d; ask.hit = order[k]; } } continue; }
      const p = away(nodes[kids[0]].b, x, y, z), q = away(nodes[kids[1]].b, x, y, z), first = p < q; // the nearer one is looked at first
      stack[n] = first ? kids[1] : kids[0]; gap[n++] = first ? q : p; stack[n] = first ? kids[0] : kids[1]; gap[n++] = first ? p : q;
    }
    return best;
  };
  ask.bounds = count ? nodes[0].b : null;
  return ask;
}

/**
 * Square-edged bars: [{ a: [x, y, z], b: [x, y, z], wide, high, up? }]. `high` is measured along `up` as far as the bar lets it.
 * Each runs on by half its width, so that bars which meet at a point leave no notch.
 */
export function bars(list, more = 0.5) {
  const n = list.length, D = new Float64Array(n * 15), box = new Float64Array(n * 6);
  list.forEach(({ a, b, wide, high = wide, up = [0, 1, 0] }, i) => {
    const d = [0, 1, 2].map((k) => b[k] - a[k]), l = Math.hypot(...d) || 1e-6, t = d.map((v) => v / l);
    let s = [t[1] * up[2] - t[2] * up[1], t[2] * up[0] - t[0] * up[2], t[0] * up[1] - t[1] * up[0]]; let m = Math.hypot(...s);
    if (m < 1e-3) { s = Math.abs(t[0]) < 0.9 ? [0, t[2], -t[1]] : [-t[2], 0, t[0]]; m = Math.hypot(...s); }
    s = s.map((v) => v / m); const u = [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]], h = [l / 2 + wide * more, high / 2, wide / 2], c = [0, 1, 2].map((k) => (a[k] + b[k]) / 2);
    D.set([...c, ...t, ...u, ...s, ...h], i * 15);
    for (let k = 0; k < 3; k++) { const r = Math.abs(t[k]) * h[0] + Math.abs(u[k]) * h[1] + Math.abs(s[k]) * h[2]; box[i * 6 + k] = c[k] - r; box[i * 6 + 3 + k] = c[k] + r; }
  });
  return tree(n, box, (i, x, y, z) => {
    const o = i * 15, px = x - D[o], py = y - D[o + 1], pz = z - D[o + 2];
    const p = Math.abs(px * D[o + 3] + py * D[o + 4] + pz * D[o + 5]) - D[o + 12], q = Math.abs(px * D[o + 6] + py * D[o + 7] + pz * D[o + 8]) - D[o + 13], r = Math.abs(px * D[o + 9] + py * D[o + 10] + pz * D[o + 11]) - D[o + 14];
    const P = Math.max(p, 0), Q = Math.max(q, 0), R = Math.max(r, 0);
    return Math.sqrt(P * P + Q * Q + R * R) + Math.min(Math.max(p, q, r), 0);
  });
}

/** A sheet of triangles (flat arrays) made `thick` metres thick; `thick` may be a list, one number a vertex. */
export function sheet(position, index, thick) {
  const n = index.length / 3, P = position, T = (v) => (typeof thick === 'number' ? thick : thick[v]) / 2, box = new Float64Array(n * 6), half = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    const v = [index[i * 3], index[i * 3 + 1], index[i * 3 + 2]], t = v.map(T), r = Math.max(...t); half.set(t, i * 3);
    for (let k = 0; k < 3; k++) { const q = v.map((w) => P[w * 3 + k]); box[i * 6 + k] = Math.min(...q) - r; box[i * 6 + 3 + k] = Math.max(...q) + r; }
  }
  return tree(n, box, (i, x, y, z) => { // the nearest point of a triangle, after Ericson
    const a = index[i * 3] * 3, b = index[i * 3 + 1] * 3, c = index[i * 3 + 2] * 3, ax = P[a], ay = P[a + 1], az = P[a + 2];
    const ux = P[b] - ax, uy = P[b + 1] - ay, uz = P[b + 2] - az, vx = P[c] - ax, vy = P[c + 1] - ay, vz = P[c + 2] - az, px = x - ax, py = y - ay, pz = z - az;
    const d1 = ux * px + uy * py + uz * pz, d2 = vx * px + vy * py + vz * pz, uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz;
    const d3 = d1 - uu, d4 = d2 - uv, d5 = d1 - uv, d6 = d2 - vv, vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4; let s, t;
    if (d1 <= 0 && d2 <= 0) s = t = 0; else if (d3 >= 0 && d4 <= d3) { s = 1; t = 0; } else if (vc <= 0 && d1 >= 0 && d3 <= 0) { s = d1 / (d1 - d3); t = 0; } else if (d6 >= 0 && d5 <= d6) { s = 0; t = 1; } else if (vb <= 0 && d2 >= 0 && d6 <= 0) { s = 0; t = d2 / (d2 - d6); } else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { t = (d4 - d3) / (d4 - d3 + d5 - d6); s = 1 - t; } else { const k = 1 / (va + vb + vc); s = vb * k; t = vc * k; }
    const ex = px - ux * s - vx * t, ey = py - uy * s - vy * t, ez = pz - uz * s - vz * t;
    return Math.sqrt(ex * ex + ey * ey + ez * ez) - (half[i * 3] * (1 - s - t) + half[i * 3 + 1] * s + half[i * 3 + 2] * t);
  });
}

/** Rows of points [[x, y, z], ...], all equally many, as a sheet; `loop`: the last row is joined to the first. */
export function loft(rows, loop = false) {
  const m = rows[0].length, position = new Float64Array(rows.length * m * 3), index = []; rows.forEach((r, i) => r.forEach((p, j) => position.set(p, (i * m + j) * 3)));
  for (let i = 0; i < rows.length - (loop ? 0 : 1); i++) for (let j = 0; j < m - 1; j++) { const a = i * m + j, b = ((i + 1) % rows.length) * m + j; index.push(a, b, a + 1, a + 1, b, b + 1); }
  return { position, index };
}
