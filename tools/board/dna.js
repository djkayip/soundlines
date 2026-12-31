// A trial of inheritance for the character sheets. Not part of the app: a sketch of rules, tried on the real plant code.
// Every gene is kept twice, one half from each parent; what shows is the mean of the two, spread as in TreeGenome, which already
// takes the mean of two draws. So a forest of such DNA looks like the present one.
import { RNG } from '../../src/core/prng.js';
export const BODY = { height: [30, 86], tiers: [3, 9, 1], radius: [12, 31], alternate: [0.15, 0.75], crown: [0.35, 1.15], tilt: [0.03, 0.85], waist: [0.07, 0.2], wander: [0, 0.16] };
export const RATE = 0.06, STEP = 0.14, LEAP = 0.12, FAR = 0.45, BEYOND = 0.2; // chance for a half gene to change, by how much, share of leaps, and theirs; how far a line may pass the first limits
const names = Object.keys(BODY), normal = (r) => (r.next() + r.next() + r.next() + r.next() - 2) * 1.73, keep = (v) => Math.max(-BEYOND, Math.min(1 + BEYOND, v));
export const wild = (r) => ({ seed: r.int(1, 1e9), halves: Object.fromEntries(names.map((n) => [n, [r.next(), r.next()]])), tint: [0, 0].map(() => { const v = r.next(); return v < 0.42 ? 0 : v < 0.72 ? 2 : 1; }) });
/** Pink shows over cyan, cyan over white; what does not show is still handed on. */
export const colour = ({ tint }) => [0, 2, 1].find((c) => tint.includes(c));
export const share = (d, n) => 0.5 + ((d.halves[n][0] + d.halves[n][1]) / 2 - 0.5) * 1.35;
export const genes = (d) => ({ ...Object.fromEntries(names.map((n) => { const [a, b, whole] = BODY[n], v = a + (b - a) * Math.max(-BEYOND, Math.min(1 + BEYOND, share(d, n))), floor = Math.max(n === 'wander' || n === 'tilt' ? 0 : a * 0.75, v); return [n, whole ? Math.round(floor) : floor]; })), tint: colour(d), stretch: 1, size: 1, torsion: 0, lean: 0, warmth: 0, pallor: 0 });
export function child(a, b, r, changed = []) {
  const halves = {};
  for (const n of names) halves[n] = [a, b].map((p) => { let v = r.pick(p.halves[n]); if (r.next() < RATE) { const leap = r.next() < LEAP, was = v; v = keep(v + (leap ? (r.next() < 0.5 ? -1 : 1) * FAR : normal(r) * STEP)); changed.push({ gene: n, by: v - was, leap }); } return v; });
  return { seed: r.pick([a, b]).seed, halves, tint: [a, b].map((p) => r.pick(p.tint)) };
}
/** One line of descent in one place: `fit` says how well a body does there, 0 or more. Returns the most typical tree of each generation asked for. */
export function line(first, fit, marks, r) {
  let folk = first; const out = {};
  for (let g = 0; g <= marks.at(-1); g++) {
    if (marks.includes(g)) { const mean = names.map((n) => folk.reduce((s, d) => s + share(d, n), 0) / folk.length), off = (d) => names.reduce((s, n, i) => s + (share(d, n) - mean[i]) ** 2, 0), tints = [0, 1, 2].map((c) => folk.filter((d) => colour(d) === c).length), most = tints.indexOf(Math.max(...tints)); out[g] = { mean, tints, typical: folk.filter((d) => colour(d) === most).reduce((a, b) => (off(b) < off(a) ? b : a)) }; }
    const worth = folk.map((d) => Math.exp(fit(Object.fromEntries(names.map((n) => [n, share(d, n)])), colour(d)))), all = worth.reduce((a, b) => a + b), pick = () => { let v = r.next() * all; return folk[worth.findIndex((w) => (v -= w) <= 0)] ?? folk[0]; };
    folk = folk.map(() => child(pick(), pick(), r));
  }
  return out;
}
