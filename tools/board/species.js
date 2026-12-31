// A trial of how one species becomes several, after what is known of real ones. Three stands of one species in three lands; each
// generation some seeds are carried from land to land by visitors. Nothing here says "now split": whether two stands can still
// have young together is measured, from what has piled up in them.
//   lands choose bodies            ecological speciation (Schluter 2009)
//   hidden genes, each new change differing from every other; a child of two unlike halves fails the more often, with the square of
//   how unlike they are            Dobzhansky-Muller incompatibilities, and their snowball (Orr 1995)
//   choosiness, itself inherited   mating of like with like (Dieckmann & Doebeli 1999), reinforcement (Phlox: Hopkins & Rausher)
import { BODY, child, colour, share } from './dna.js';
const names = Object.keys(BODY);
export const LANDS = {
  slope: (s, c) => -2.4 * s.height - 1.2 * s.crown - 1.2 * s.tiers + 1.2 * s.waist - s.wander + 0.5 * (c === 1),
  station: (s) => 2.2 * s.height + 1.2 * s.tiers + 0.8 * s.crown - 0.8 * s.tilt - 0.5 * s.radius,
  water: (s, c) => 2 * s.radius + 1.2 * s.crown + 1.2 * s.tilt - 0.6 * s.tiers + 0.7 * (c === 2),
};
export const HIDDEN = 120, CHANGE = 0.004, FAILS = 0.5, PULL = 0.4, STAND = 60, LINE = 0.1; // hidden genes; chance for one to change; how unlike the halves are when a third of the young live; how strongly a land chooses; trees to a stand; share of young, beside that at home, below which two are two
const shape = (d) => names.map((n) => share(d, n)), apart = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2; return s; }, unlike = ([a, b]) => { let n = 0; for (let i = 0; i < a.length; i++) n += a[i] !== b[i]; return n / a.length; };
export const lives = (hidden) => Math.exp(-((unlike(hidden) / FAILS) ** 2));
let next = 1;
export const gamete = (d, r) => { const g = new Uint32Array(HIDDEN); for (let i = 0; i < HIDDEN; i++) g[i] = r.next() < CHANGE ? next++ : d.hidden[r.next() < 0.5 ? 0 : 1][i]; return g; };
export function young(a, b, r) { const c = child(a, b, r); c.hidden = [gamete(a, r), gamete(b, r)]; c.choosy = [a, b].map((p) => Math.max(0, Math.min(1, r.pick(p.choosy) + (r.next() < 0.06 ? (r.next() - 0.5) * 0.4 : 0)))); c.shape = shape(c); return c; }
export const likes = (a, b) => Math.exp(-8 * ((a.choosy[0] + a.choosy[1]) / 2) * apart(a.shape, b.shape));
/** Chance that a meeting of two trees leaves a living child. */
export const together = (a, b, r) => likes(a, b) * lives([gamete(a, r), gamete(b, r)]);
/** @param {number} carried  share of all fathers that come from another land */
export function run(wild, carried, ages, r, same = false) {
  const ids = Object.keys(LANDS), start = Array.from({ length: STAND }, () => { const d = wild(r); d.hidden = [new Uint32Array(HIDDEN), new Uint32Array(HIDDEN)]; d.choosy = [0, 0]; d.shape = shape(d); return d; });
  let stands = ids.map(() => start.slice()); const log = [];
  for (let g = 0; g <= ages; g++) {
    if (g % 5 === 0) { const mean = (A, B) => { let s = 0; for (let k = 0; k < 150; k++) s += together(r.pick(A), r.pick(B), r); return s / 150; }, home = stands.map((A) => mean(A, A)), pair = (i, j) => (mean(stands[i], stands[j]) + mean(stands[j], stands[i])) / (home[i] + home[j]); log.push({ g, kin: [pair(0, 1), pair(1, 2), pair(0, 2)], choosy: stands.map((A) => A.reduce((s, d) => s + (d.choosy[0] + d.choosy[1]) / 2, 0) / STAND) }); }
    if (g === ages) break;
    const wheels = stands.map((A, i) => { const w = A.map((d) => Math.exp(PULL * LANDS[ids[same ? 1 : i]](Object.fromEntries(names.map((n, k) => [n, d.shape[k]])), colour(d)))), sum = []; let t = 0; for (const v of w) sum.push((t += v)); return () => { const v = r.next() * t; return A[sum.findIndex((s) => s >= v)] ?? A[0]; }; });
    stands = stands.map((_, i) => { const out = []; for (let tries = 0; out.length < STAND && tries < 60000; tries++) { const a = wheels[i](), far = r.next() < (carried.call ? carried(g) : carried), b = far ? r.pick(stands[(i + 1 + (r.next() < 0.5 ? 0 : 1)) % 3]) : wheels[i](); if (r.next() > likes(a, b)) continue; const c = young(a, b, r); if (r.next() < lives(c.hidden)) out.push(c); } return out; });
  }
  return { stands, log };
}
/** First generation from which two stands stay two species, for each of the three pairs; null: never within the time. */
export const parted = (log) => [0, 1, 2].map((k) => { let at = null; for (const l of log) { if (l.kin[k] < LINE) at ??= l.g; else at = null; } return at; });
