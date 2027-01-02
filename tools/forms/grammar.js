/*
 * Buildings from rules (Stiny 1972; CGA shape: Müller and others 2006). A scope is a box with its own axes, size and name; a rule takes one scope and leaves others.
 *   split('y', [['foot', 6], ['floor', 1, 'r'], ['roof', 4]])   plain numbers are metres, 'r' shares what is left
 *   repeat('x', 3.2, 'tile')                                     as many as fit, stretched a little so that they come out even
 */
export const scope = (name, o, size, yaw = 0, more = {}) => ({ name, o, size, x: [Math.cos(yaw), 0, Math.sin(yaw)], z: [-Math.sin(yaw), 0, Math.cos(yaw)], depth: 0, ...more });
const A = { x: 0, y: 1, z: 2 }, go = (s, d) => [0, 1, 2].map((k) => s.o[k] + s.x[k] * d[0] + (k === 1 ? d[1] : 0) + s.z[k] * d[2]);
/** The same scope moved or made larger along its own axes: d = [x, y, z] first corner, size in metres. */
export const inside = (s, name, d, size, more = {}) => ({ ...s, ...more, name, o: go(s, d), size });
export const split = (axis, parts) => (s) => {
  const a = A[axis], fix = parts.reduce((t, [, n, r]) => t + (r ? 0 : n), 0), share = parts.reduce((t, [, n, r]) => t + (r ? n : 0), 0), left = Math.max(0, s.size[a] - fix), k = share ? 1 : s.size[a] / fix; let at = 0; // without shares the metres are stretched to fit
  return parts.map(([name, n, r], i) => { const l = r ? (left * n) / share : n * k, d = [0, 0, 0], size = [...s.size]; d[a] = at; size[a] = l; at += l; return inside(s, name, d, size, { i, of: parts.length }); }).filter((q) => q.size[a] > 1e-3);
};
export const repeat = (axis, pace, name) => (s) => { const n = Math.max(1, Math.round(s.size[A[axis]] / pace)); return split(axis, Array.from({ length: n }, () => [name, 1, 'r']))(s); };
/** The four upright sides of a box as scopes `deep` metres thick, x along the wall, z outward. */
export const sides = (name, deep = 0) => (s) => { const [w, h, d] = s.size, n = s.x.map((v) => -v), b = s.z.map((v) => -v); return [[[0, 0, d], s.x, s.z, w], [[w, 0, d], b, s.x, d], [[w, 0, 0], n, b, w], [[0, 0, 0], s.z, n, d]].map(([c, x, z, l], side) => ({ ...s, name, side, x, z, o: go(s, c).map((v, k) => v - z[k] * deep), size: [l, h, deep] })); };
/** Applies rules until only names without a rule are left. rules: { name: (scope, rng) → scope[] | (scope → scope[]) | null } */
export function derive(start, rules, rng, most = 20000) { const done = [], open = [start].flat(); let n = 0; while (open.length && n++ < most) { const s = open.shift(), rule = rules[s.name]; if (!rule) { done.push(s); continue; } let r = rule(s, rng); if (typeof r === 'function') r = r(s); for (const q of [r ?? []].flat()) open.push({ ...q, depth: s.depth + 1 }); } return done; }
/** Six planes for `hull`; `lean(s)` may rake them, as [offset, slope, slope] does in `block`. */
export const body = (s) => { const P = [], c = [0, 1, 2], put = (n, p) => P.push(...n, c.reduce((t, k) => t + n[k] * p[k], 0)), y = [0, 1, 0], far = go(s, s.size); for (const [u, sgn] of [[s.x, 1], [y, 1], [s.z, 1]]) { put(u.map((v) => v * sgn), far); put(u.map((v) => -v * sgn), s.o); } return Float64Array.from(P); };
/** Does any other scope lie in front of this one? (occlusion query) */
export const hidden = (s, others, out = 1) => { const p = [0, 1, 2].map((k) => s.o[k] + (s.x[k] * s.size[0]) / 2 + (k === 1 ? s.size[1] / 2 : 0) + s.z[k] * (s.size[2] + out)); return others.some((b) => { const q = p.map((v, k) => v - b.o[k]), u = q[0] * b.x[0] + q[2] * b.x[2], w = q[0] * b.z[0] + q[2] * b.z[2]; return u > 0 && u < b.size[0] && q[1] > 0 && q[1] < b.size[1] && w > 0 && w < b.size[2]; }); };
