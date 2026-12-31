// DNA in layers, the successor of dna.js: which body (plan genes), what measures (BODY), which colour, and hidden genes that decide who can still
// have young with whom. Higher layers are few and turn the whole; lower ones are many and shade it.
import * as old from './dna.js'; import { RNG } from '../../src/core/prng.js'; import { layout, planOf, signal } from './growth.js';
export const LOCI = 4, SIGNALS = ['sky', 'ground'], HIDDEN = 120, CHANGE = 0.004, FAILS = 0.5; // small genes behind each switch; the rest as in species.js
const normal = (r) => (r.next() + r.next() + r.next() + r.next() - 2) * 1.73, keep = (v) => Math.max(0, Math.min(1, v)), mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
export const leaning = (d, s) => mean(d.plan[s].flat());
/** @param {number} [quiet]  how far the switches lie below the limit at the beginning (0: anything, as in a mixed forest) */
export function wild(r, quiet = 0) { const d = old.wild(r); d.plan = Object.fromEntries(SIGNALS.map((s) => [s, Array.from({ length: LOCI }, () => [0, 1].map(() => r.next() * (1 - quiet)))])); d.reach = [r.next(), r.next()]; d.hidden = [new Uint32Array(HIDDEN), new Uint32Array(HIDDEN)]; d.choosy = [0, 0]; return d; }
export const genes = (d) => ({ ...old.genes(d), sky: signal(leaning(d, 'sky')), ground: signal(leaning(d, 'ground')), reach: mean(d.reach) });
let next = 1; const change = (v, r) => (r.next() < old.RATE ? keep(v + (r.next() < old.LEAP ? (r.next() < 0.5 ? -1 : 1) * old.FAR : normal(r) * old.STEP)) : v);
export function child(a, b, r) {
  const c = old.child(a, b, r); c.plan = Object.fromEntries(SIGNALS.map((s) => [s, a.plan[s].map((_, i) => [a, b].map((p) => change(r.pick(p.plan[s][i]), r)))])); c.reach = [a, b].map((p) => change(r.pick(p.reach), r));
  c.hidden = [a, b].map((p) => { const g = new Uint32Array(HIDDEN); for (let i = 0; i < HIDDEN; i++) g[i] = r.next() < CHANGE ? next++ : p.hidden[r.next() < 0.5 ? 0 : 1][i]; return g; });
  c.choosy = [a, b].map((p) => keep(r.pick(p.choosy) + (r.next() < 0.06 ? (r.next() - 0.5) * 0.4 : 0))); return c;
}
export const lives = (c) => { let n = 0; for (let i = 0; i < HIDDEN; i++) n += c.hidden[0][i] !== c.hidden[1][i]; return Math.exp(-((n / HIDDEN / FAILS) ** 2)); };
/** The grown body in numbers without size, by which trees tell each other apart and lands judge them. */
export function body(d) {
  const g = genes(d), l = layout(g, new RNG(d.seed)), area = l.R.map((v) => v * v), all = area.reduce((a, b) => a + b), H = l.y.at(-1), big = Math.max(...l.R);
  return { g, plan: planOf(g), H, all, head: area.at(-1), low: area[0] + l.foot ** 2, load: l.R.reduce((s, v, i) => s + v * v * l.y[i], 0) / (H * all), stem: l.stem / big,
    form: [Math.log(l.R.at(-1) / Math.max(...l.R.slice(0, -1))), Math.log(l.R[0] / Math.max(...l.R.slice(1))), Math.log(big / H), Math.log(l.n) * 0.7] };
}
