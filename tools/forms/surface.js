/* Curved surfaces from straight lines (ruled: Gaudi, Candela) and from flat panels (planar quads: Liu and others 2006). */
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
/** Points `n` + 1 at even distance along a line of points. */
export function even(line, n) { const s = [0]; for (let i = 1; i < line.length; i++) s.push(s[i - 1] + Math.hypot(...line[i].map((v, k) => v - line[i - 1][k]))); return Array.from({ length: n + 1 }, (_, q) => { const d = (q / n) * s.at(-1); let i = 1; while (i < line.length - 1 && s[i] < d) i++; return mix(line[i - 1], line[i], (d - s[i - 1]) / (s[i] - s[i - 1] || 1)); }); }
/** Straight lines from one curve to another; `shift` lets each begin that much further on, and the surface twists. Rows for `loft`. */
export function ruled(a, b, { across = 40, along = 12, shift = 0 } = {}) { const A = even(a, across), B = even(b, across), at = (i) => { const t = Math.min(across, Math.max(0, i)), k = Math.min(across - 1, Math.floor(t)); return mix(B[k], B[k + 1], t - k); }; return A.map((p, i) => Array.from({ length: along + 1 }, (_, j) => mix(p, at(i + shift * across), j / along))); }

/**
 * The same surface out of flat four-sided panels. Each panel asks its corners onto its own mean plane, and they meet half way (a method of projections; the paper itself uses SQP).
 * `hold`: how strongly a corner keeps its first place, `calm`: how strongly rows stay fair. Returns the rows and how far the worst panel still is from flat, as a share of its diagonal.
 */
export function flatten(rows, { turns = 1500, hold = 0.01, calm = 0.03, keep = () => false } = {}) {
  const n = rows.length, m = rows[0].length, P = rows.map((r) => r.map((p) => [...p])), O = rows.map((r) => r.map((p) => [...p]));
  const plane = (q) => { const c = [0, 1, 2].map((k) => (q[0][k] + q[1][k] + q[2][k] + q[3][k]) / 4), u = [0, 1, 2].map((k) => q[2][k] - q[0][k]), v = [0, 1, 2].map((k) => q[3][k] - q[1][k]), w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...w) || 1; return [c, w.map((x) => x / l), Math.max(Math.hypot(...u), Math.hypot(...v))]; };
  const off = () => { let worst = 0; for (let i = 0; i < n - 1; i++) for (let j = 0; j < m - 1; j++) { const q = [P[i][j], P[i + 1][j], P[i + 1][j + 1], P[i][j + 1]], [c, w, d] = plane(q); for (const p of q) worst = Math.max(worst, Math.abs(p.reduce((s, v, k) => s + (v - c[k]) * w[k], 0)) / d); } return worst; }, before = off();
  for (let t = 0; t < turns; t++) {
    const S = P.map((r) => r.map(() => [0, 0, 0, 0])), h = hold * (1 - t / turns), a = calm * (1 - t / turns), add = (i, j, p, w) => { for (let k = 0; k < 3; k++) S[i][j][k] += p[k] * w; S[i][j][3] += w; };
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < m - 1; j++) { const id = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], [c, w] = plane(id.map(([a, b]) => P[a][b])); for (const [x, y] of id) { const p = P[x][y], d = p.reduce((s, v, k) => s + (v - c[k]) * w[k], 0); add(x, y, p.map((v, k) => v - d * w[k]), 1); } }
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { add(i, j, O[i][j], h); if (i && i < n - 1) add(i, j, mix(P[i - 1][j], P[i + 1][j], 0.5), a); if (j && j < m - 1) add(i, j, mix(P[i][j - 1], P[i][j + 1], 0.5), a); }
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) if (!keep(i, j)) P[i][j] = [0, 1, 2].map((k) => S[i][j][k] / S[i][j][3]);
  }
  return { rows: P, before, after: off() };
}
