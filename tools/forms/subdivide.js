/* A coarse cage made finer and finer: Catmull-Clark with the weights opened up (Hansmeyer 2010), and with edges held sharp. */
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => add(a, b, -1), X = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); }, mean = (l) => l.reduce((a, b) => add(a, b), [0, 0, 0]).map((v) => v / l.length);
/**
 * @param cage { points: [[x, y, z], ...], faces: [[a, b, c, d], ...], sharp?: Map("a,b" with a < b → for how many rounds the edge stays sharp) }
 * @param weigh (point, round) → { face, edge, vertex: pushed outward, as a share of the face's size; w1, w2: 0 = smooth, towards -1 or 1 = the corners or middles of the cage win; hold: corners stay, so that faces stay flat and edges sharp }
 */
export function subdivide(cage, rounds, weigh = () => ({})) {
  let { points: P, faces: F, sharp = new Map(), tags = F.map((_, i) => i) } = cage;
  for (let r = 0; r < rounds; r++) {
    const edges = new Map(), key = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`), at = Array.from({ length: P.length }, () => ({ f: [], e: [] })), N = [], size = [];
    F.forEach((f, i) => { const n = X(sub(P[f[2]], P[f[0]]), sub(P[f[3] ?? f[0]], P[f[1]])); N.push(unit(n)); size.push(Math.sqrt(Math.hypot(...n) / 2)); f.forEach((v, k) => { at[v].f.push(i); const q = key(v, f[(k + 1) % f.length]); if (!edges.has(q)) { edges.set(q, { a: v, b: f[(k + 1) % f.length], f: [], id: 0 }); at[v].e.push(q); at[f[(k + 1) % f.length]].e.push(q); } edges.get(q).f.push(i); }); });
    const out = [], faceAt = F.map((f, i) => { const c = mean(f.map((v) => P[v])), w = weigh(c, r, tags[i]); return out.push(add(c, N[i], (w.face ?? 0) * size[i])) - 1; }), next = new Map(), hard = (q) => edges.get(q).f.length < 2 || (sharp.get(q) ?? 0) > r;
    for (const [q, e] of edges) { const m = mean([P[e.a], P[e.b]]), w = weigh(m, r, tags[e.f[0]]), n = unit(mean(e.f.map((i) => N[i]))), s = mean(e.f.map((i) => [size[i], 0, 0]))[0], k = w.w1 ?? 0; const p = hard(q) ? m : add(add([0, 0, 0], mean(e.f.map((i) => out[faceAt[i]])), (1 + k) / 2), m, (1 - k) / 2); e.id = out.push(add(p, n, (hard(q) ? 0 : w.edge ?? 0) * s)) - 1; }
    const corner = P.map((p, v) => { const { f, e } = at[v], n = f.length, h = e.filter(hard); if (!n) return -1; const w = weigh(p, r, tags[f[0]]), k = w.w2 ?? 0;
      let q; if (w.hold || h.length > 2 || (h.length && n === 1)) q = p; else if (h.length === 2) { const o = h.map((k2) => { const g = edges.get(k2); return P[g.a === v ? g.b : g.a]; }); q = add(add([0, 0, 0], p, 0.75), mean(o), 0.25); } else { const f0 = mean(f.map((i) => out[faceAt[i]])), m0 = mean(e.map((k2) => mean([P[edges.get(k2).a], P[edges.get(k2).b]]))); q = add(add(f0.map((c) => (c * (1 + k)) / n), m0, (2 * (1 - k / 2)) / n), p, (n - 3) / n); }
      return out.push(add(q, unit(mean(f.map((i) => N[i]))), (h.length ? 0 : w.vertex ?? 0) * mean(f.map((i) => [size[i], 0, 0]))[0])) - 1; });
    for (const [q, e] of edges) if ((sharp.get(q) ?? 0) > r) { const s = sharp.get(q); next.set(key(corner[e.a], e.id), s); next.set(key(e.id, corner[e.b]), s); }
    const G = [], T = []; F.forEach((f, i) => f.forEach((v, k) => { G.push([corner[v], edges.get(key(v, f[(k + 1) % f.length])).id, faceAt[i], edges.get(key(f[(k + f.length - 1) % f.length], v)).id]); T.push(tags[i]); })); P = out; F = G; sharp = next; tags = T;
  }
  return { points: P, faces: F, tags };
}
export const triangles = ({ points, faces }) => ({ position: Float64Array.from(points.flat()), index: faces.flatMap(([a, b, c, d]) => (d === undefined ? [a, b, c] : [a, b, c, a, c, d])) });
