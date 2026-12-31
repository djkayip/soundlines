// Growth signals that are inherited themselves. In growth.js there are two and no more; here each signal is a gene that says where
// along the stem it starts, how far it reaches, whether it comes again further up, and what it does to the dishes there. Now and then a
// gene is copied whole; the copy changes by itself from then on, so the number of body plans is not fixed by anybody.
import * as old from './dna.js'; import { RNG } from '../../src/core/prng.js'; import { signal } from './growth.js'; import { CHANGE, HIDDEN, LOCI, lives } from './genome.js';
export { lives };
export const MOST = 6, COPY = 0.012, LOSS = 0.006, LONE = 0.85; // genes to a half; chance for one to be copied, to be lost; strength of a gene that only one parent gave
const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const EFFECTS = ['at', 'reach', 'beat', 'wide', 'lean', 'space'], normal = (r) => (r.next() + r.next() + r.next() + r.next() - 2) * 1.73; // all from 0 to 1; the last three count from -1 to 1
let nextGene = 1, nextHidden = 1;
/** The two signals every tree begins with, one at the tip and one at the foot: the four plans of growth.js. */
const first = (r, quiet, id) => ({ id, str: Array.from({ length: LOCI }, () => r.next() * (1 - quiet)), at: id === 'sky' ? 1 - 0.1 * r.next() : 0.1 * r.next(), reach: r.next() * 0.6, beat: r.next() * 0.4, wide: 0.9 + 0.1 * r.next(), lean: id === 'sky' ? 0.7 + 0.3 * r.next() : 0.4 + 0.2 * r.next(), space: 0.4 + 0.2 * r.next() });
export function wild(r, quiet = 0) { const d = old.wild(r); d.chrom = [0, 1].map(() => [first(r, quiet, 'sky'), first(r, quiet, 'ground')]); d.hidden = [new Uint32Array(HIDDEN), new Uint32Array(HIDDEN)]; d.choosy = [0, 0]; return d; }

const change = (v, r) => (r.next() < old.RATE ? clamp(v + (r.next() < old.LEAP ? (r.next() < 0.5 ? -1 : 1) * old.FAR : normal(r) * old.STEP)) : v);
function gamete(p, r, copies) {
  const out = []; for (const id of new Set(p.chrom.flat().map((g) => g.id))) {
    const from = p.chrom[r.next() < 0.5 ? 0 : 1].find((g) => g.id === id); if (!from || r.next() < LOSS) continue;
    const make = (id) => ({ id, str: from.str.map((v) => change(v, r)), ...Object.fromEntries(EFFECTS.map((k) => [k, change(from[k], r)])) }); out.push(make(id));
    if (copies && r.next() < COPY && out.length < MOST) out.push(make(nextGene++));
  } return out.slice(0, MOST);
}
export function child(a, b, r, copies = true) {
  const c = old.child(a, b, r); c.chrom = [a, b].map((p) => gamete(p, r, copies));
  c.hidden = [a, b].map((p) => { const g = new Uint32Array(HIDDEN); for (let i = 0; i < HIDDEN; i++) g[i] = r.next() < CHANGE ? nextHidden++ : p.hidden[r.next() < 0.5 ? 0 : 1][i]; return g; });
  c.choosy = [a, b].map((p) => clamp(r.pick(p.choosy) + (r.next() < 0.06 ? (r.next() - 0.5) * 0.4 : 0))); return c;
}
/** What shows of the two halves: the signals that are switched on, with their mean effect. */
export function waves(d) {
  return [...new Set(d.chrom.flat().map((g) => g.id))].map((id) => { const l = d.chrom.map((h) => h.find((g) => g.id === id)).filter(Boolean), m = (k) => mean(l.map((g) => g[k])), beat = m('beat');
    return { on: signal(mean(l.flatMap((g) => g.str)) * (l.length < 2 ? LONE : 1)), at: m('at'), reach: lerp(0.1, 0.42, m('reach')), beat: beat > 0.6 ? lerp(0.6, 0.34, (beat - 0.6) / 0.4) : 0, wide: m('wide') * 2 - 1, lean: m('lean') * 2 - 1, space: m('space') * 2 - 1 }; }).filter((w) => w.on > 0.02);
}
const near = (w, t, far = 1) => { let v = 0; for (let k = w.beat ? -4 : 0; k <= (w.beat ? 4 : 0); k++) v = Math.max(v, Math.exp(-Math.abs(t - w.at - k * w.beat) / (w.beat ? Math.min(w.reach, w.beat * 0.3) : w.reach) / far)); return v * w.on; };
/** How broad the plan wants the stack at height t (0..1), and how far it departs from a tower at all. */
export function field(list) {
  const force = (w) => Math.min(1, Math.abs(w.wide) * 2), p = Math.max(0, ...list.map((w) => w.on * force(w))), broadens = Math.max(0, ...list.filter((w) => w.wide > 0).map((w) => w.on * force(w)));
  const wide = (t) => { let up = 0, down = 0; for (const w of list) { const v = near(w, t) * force(w); if (w.wide > 0) up = Math.max(up, v); else down = Math.max(down, v); } const rest = lerp(1, 0.33, broadens); return (rest + (1.55 - rest) * up) * (1 - 0.72 * down); };
  return { p, wide, lean: (t) => clamp(list.reduce((s, w) => s + near(w, t, 2) * w.lean, 0), -1, 1), space: (t) => clamp(list.reduce((s, w) => s + near(w, t) * w.space, 0), -1, 1), beats: list.some((w) => w.beat) };
}
export function weave(g, rng) {
  const f = field(g.waves), p = f.p, n = p < 0.02 ? Math.max(2, g.tiers) : f.beats ? Math.max(5, g.tiers) : Math.max(3, Math.min(7, Math.round(lerp(g.tiers, 3 + (g.tiers - 3) * 0.65, p)))), R = [], tilt = [], need = [];
  for (let i = 0; i < n; i++) { const t = i / (n - 1), T = (i + 1) / n, tower = lerp(1, g.crown, T) * lerp(i % 2 ? 1 : 1 - g.alternate, 1, 0.12) * lerp(0.88, 1.14, rng.next()); R.push(g.radius * Math.exp(lerp(Math.log(tower), Math.log(f.wide(t) * lerp(0.9, 1.1, rng.next())), p))); tilt.push(g.tilt * (0.35 + 0.9 * T) * 0.875 * (1 - 0.6 * p) + 0.75 * f.lean(t)); }
  const top = Math.max(...R); for (let i = 0; i < n; i++) need.push(lerp(1, 0.32 + 0.24 * R[i] / top + 0.9 * Math.min(R[i], R[i - 1] ?? R[i]) / top * Math.abs(tilt[i] - (tilt[i - 1] ?? 0)), p) * Math.exp(0.8 * f.space(i / (n - 1))));
  const sum = need.reduce((a, b) => a + b); let y = 0; return { p: Math.max(p, ...g.waves.map((w) => w.on * Math.max(Math.abs(w.lean), Math.abs(w.space)))), n, R, tilt, side: 0.35 + 0.65 * Math.abs(f.lean(1)), y: need.map((v) => (y += (g.height * v) / sum)), foot: g.radius * lerp(0.9, 1.35, g.ground), stem: g.waist * g.radius };
}
/** Broad and narrow stretches from foot to tip: 'nB' a great head, 'Bn' a great foot, 'BnB' a waist, 'nBn' a belly and so on, as far as there are dishes to show it. */
export function planOf(g) { const f = field(g.waves); if (f.p < 0.5) return 'tower'; const n = weave(g, new RNG(1)).n, v = Array.from({ length: n }, (_, i) => f.wide(i / (n - 1))), most = Math.max(...v); return v.map((x) => (x > 0.6 * most ? 'B' : 'n')).join('').replace(/(.)\1+/g, '$1'); }
export function genes(d) { const w = waves(d), f = field(w), at = (t) => (f.p < 0.02 ? 0 : clamp((f.wide(t) - 0.5) / 0.9) * f.p); return { ...old.genes(d), waves: w, sky: at(1), ground: at(0), loose: f.p * (1 - at(1)) }; }
export function body(d) {
  const g = genes(d), l = weave(g, new RNG(d.seed)), area = l.R.map((v) => v * v), all = area.reduce((a, b) => a + b), H = l.y.at(-1), big = Math.max(...l.R), at = (t) => { const x = t * (l.n - 1), i = Math.min(l.n - 2, Math.floor(x)); return lerp(l.R[i], l.R[i + 1], x - i); };
  return { g, plan: planOf(g), H, all, R: l.R, y: l.y, foot: l.foot, share: { height: old.share(d, 'height'), radius: old.share(d, 'radius') }, head: area.at(-1), low: area[0] + l.foot ** 2, load: l.R.reduce((s, v, i) => s + v * v * l.y[i], 0) / (H * all), stem: l.stem / big, girth: l.stem, genes: d.chrom[0].length + d.chrom[1].length, form: [...[0, 0.25, 0.5, 0.75, 1].map((t) => Math.log(at(t) / big) * 0.6), Math.log(big / H), Math.log(l.n) * 0.7] };
}
