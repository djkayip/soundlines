/* Supports that branch towards what they have to carry: space colonisation (Runions and others 2007), thickness by the pipe model. */
import { settle } from './force.js';
/** @param goals [[x, y, z], ...] to be reached  @param roots [[x, y, z], ...]  @param kill a goal is reached at this distance, `step` length of a piece, `see` how far a node sees a goal, `up` a constant wish to rise */
export function colonise(goals, roots, { step = 2, kill = 4, see = 60, up = 0, most = 400 } = {}) {
  const nodes = roots.map((p) => ({ p, from: -1 })); let open = goals.map((g) => ({ g, near: -1, d: Infinity })), seen = 0;
  for (let t = 0; t < most && open.length; t++) {
    for (; seen < nodes.length; seen++) for (const o of open) { const d = Math.hypot(...nodes[seen].p.map((v, k) => v - o.g[k])); if (d < o.d) { o.d = d; o.near = seen; } }
    open = open.filter((o) => { if (o.d > kill) return true; (nodes[o.near].tips ??= []).push(o.g); return false; });
    const wish = new Map(); for (const o of open) { if (o.d > see) continue; const p = nodes[o.near].p, w = wish.get(o.near) ?? [0, 0, 0]; for (let k = 0; k < 3; k++) w[k] += (o.g[k] - p[k]) / o.d; wish.set(o.near, w); }
    if (!wish.size) break; let born = 0;
    for (const [i, w] of wish) { w[1] += up; const l = Math.hypot(...w); if (l < 1e-3) continue; const p = nodes[i].p.map((v, k) => v + (w[k] / l) * step); if (nodes.some((n) => n.from === i && Math.hypot(...n.p.map((v, k) => v - p[k])) < step * 0.1)) continue; nodes.push({ p, from: i }); born++; } 
    if (!born) { const o = open.reduce((a, b) => (b.d < a.d ? b : a)), p = nodes[o.near].p; nodes.push({ p: p.map((v, k) => v + ((o.g[k] - v) / o.d) * step), from: o.near }); } // held between two goals: the nearer one is taken first
  }
  const ends = nodes.flatMap((n, i) => (n.tips ?? []).map((g) => ({ p: g, from: i }))); nodes.push(...ends); return { nodes, left: open.length };
}
/** Only forks are kept, and they move to where the pushes of their limbs balance (Frei Otto's threads, as force densities): `low` above 1 draws the forks down, below 1 up to the load. */
export function relax(nodes, { low = 1 } = {}) {
  const kids = nodes.map(() => []), load = new Float64Array(nodes.length); nodes.forEach((v, i) => { if (v.from >= 0) kids[v.from].push(i); }); for (let i = nodes.length - 1; i >= 0; i--) { if (!kids[i].length) load[i] = 1; if (nodes[i].from >= 0) load[nodes[i].from] += load[i]; }
  const keep = nodes.map((v, i) => v.from < 0 || kids[i].length !== 1), id = new Int32Array(nodes.length), out = []; nodes.forEach((v, i) => { if (!keep[i]) return; let f = v.from; while (f >= 0 && !keep[f]) f = nodes[f].from; id[i] = out.push({ p: v.p, from: f < 0 ? -1 : id[f], load: load[i] }) - 1; });
  const end = out.map((_, i) => !out.some((o) => o.from === i)), edges = [], w = []; out.forEach((v, i) => { if (v.from >= 0) { edges.push(v.from, i); w.push(v.load * (end[i] ? 1 : low)); } });
  const P = settle(out.flatMap((v) => v.p), edges, w, out.map((v, i) => (v.from < 0 || end[i] ? 1 : 0)), new Float64Array(out.length)); out.forEach((v, i) => { v.p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]; }); return out;
}
/** Pieces in one line become one taut bar, and each is as thick as all it carries: r^n = r1^n + r2^n. Returns bars for `bars`. */
export function limbs(nodes, { tip = 0.5, n = 2.4, taut = 0.9 } = {}) {
  const kids = nodes.map(() => []); nodes.forEach((v, i) => { if (v.from >= 0) kids[v.from].push(i); }); const r = new Float64Array(nodes.length); for (let i = nodes.length - 1; i >= 0; i--) r[i] = kids[i].length ? kids[i].reduce((s, k) => s + r[k] ** n, 0) ** (1 / n) : tip; // children come after their parents
  const out = [], walk = (i) => { for (const k of kids[i]) { let j = k, last = i; const d0 = nodes[k].p.map((v, a) => v - nodes[i].p[a]), l0 = Math.hypot(...d0); while (kids[j].length === 1) { const q = kids[j][0], d = nodes[q].p.map((v, a) => v - nodes[j].p[a]), l = Math.hypot(...d); if (d.reduce((s, v, a) => s + v * d0[a], 0) < taut * l * l0) break; last = j; j = q; } out.push({ a: nodes[i].p, b: nodes[j].p, wide: r[j] * 2 }); walk(j); } }; nodes.forEach((v, i) => { if (v.from < 0) walk(i); }); return out;
}
