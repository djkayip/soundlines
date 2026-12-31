// Descent in three lands with the layered DNA of genome.js. A land never names a plan: it judges only the grown body, by what light, wind and damp do to it.
import * as layered from './genome.js';
const ln = Math.log;
export const LANDS = {
  station: (b) => 1.3 * ln(b.head) + 1.6 * ln(b.H) - 0.9 * ln(b.all),                        // crowded: light comes from above only, whatever is grown must be paid for
  slope: (b) => 0.8 * ln(b.all) - 1.2 * ln(b.load * b.H * b.all) + 0.8 * ln(b.stem),       // wind: the pull on the foot is area times height, a stout stem holds it
  water: (b) => 1.3 * ln(b.low) - 0.4 * ln(b.all) - 0.3 * ln(b.H),                             // damp rises from the ground: catch it low
};
export const PULL = 0.5, STAND = 60, LINE = 0.1;
const apart = (a, b) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0), likes = (a, b) => Math.exp(-3 * ((a.choosy[0] + a.choosy[1]) / 2) * apart(a.body.form, b.body.form)), grown = (d, dna) => { d.body = dna.body(d); return d; };
export const together = (a, b, r, dna = layered) => likes(a, b) * dna.lives(dna.child(a, b, r));
/** What an extreme size costs anywhere: without it every line runs to the largest or smallest there is. */
const cost = (b, steady) => (steady && b.share ? steady * ((b.share.height - 0.5) ** 2 + (b.share.radius - 0.5) ** 2) : 0);
export function run(r, { carried = 0.05, ages = 400, quiet = 0.25, same = null, every = 20, frozen = false, dna = layered, steady = 0, copies = true } = {}) {
  const ids = Object.keys(LANDS), start = Array.from({ length: STAND }, () => grown(dna.wild(r, quiet), dna)); let stands = ids.map(() => start.slice()); const log = [], young = (a, b) => { const c = dna.child(a, b, r, copies); if (frozen) for (const s in c.plan) c.plan[s] = a.plan[s]; return c; };
  for (let g = 0; g <= ages; g++) {
    if (g % every === 0) { const mean = (A, B) => { let s = 0; for (let k = 0; k < 120; k++) s += together(r.pick(A), r.pick(B), r, dna); return s / 120; }, home = stands.map((A) => mean(A, A)); log.push({ g, plans: stands.map((A) => dna === layered ? ['tower', 'head', 'foot', 'waist'].map((p) => A.filter((d) => d.body.plan === p).length / STAND) : A.reduce((o, d) => ((o[d.body.plan] = (o[d.body.plan] ?? 0) + 1), o), {})), kin: [[0, 1], [1, 2], [0, 2]].map(([i, j]) => (2 * mean(stands[i], stands[j])) / (home[i] + home[j])) }); }
    if (g === ages) break;
    const wheel = stands.map((A, i) => { const f = A.map((d) => PULL * LANDS[same ?? ids[i]](d.body) - cost(d.body, steady)), top = Math.max(...f), sum = []; let t = 0; for (const v of f) sum.push((t += Math.exp(v - top))); return () => { const v = r.next() * t; return A[sum.findIndex((s) => s >= v)] ?? A[0]; }; });
    stands = stands.map((_, i) => { const out = []; for (let k = 0; out.length < STAND && k < 40000; k++) { const a = wheel[i](), b = r.next() < carried ? r.pick(stands[(i + 1 + (r.next() < 0.5 ? 0 : 1)) % 3]) : wheel[i](); if (r.next() > likes(a, b)) continue; const c = young(a, b); if (r.next() < dna.lives(c)) out.push(grown(c, dna)); } return out; });
  }
  return { stands, log };
}
