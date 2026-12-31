// What the valley itself offers a plant, and what a body makes of it. Unlike lands.js, no place has a rule of its own: the sum is the same everywhere,
// only the conditions differ, and those are read from the real ground: neighbours, tracks, water, slope, height above the sea.
import * as dna from './signals.js';
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
export const BAND = 70, THICK = 26; // the layer of haze that hangs in the app at this height (mist.js)
export const NAMES = ['over', 'crowd', 'side', 'mist', 'band', 'damp', 'wind'];
/** @param trees  of a census, with `site`; gives the conditions at each grown disc-size place */
export function conditions(trees) {
  const tall = trees.filter((t) => t.height > 20).map((t) => [t.matrix[12], t.matrix[14], t.height]);
  return trees.filter((t) => ['grown', 'great'].includes(t.stage)).map((t) => {
    const x = t.matrix[12], z = t.matrix[14], s = t.site; let shade = 0; for (const [a, b, h] of tall) { const d = Math.hypot(a - x, b - z); if (d > 1 && d < 150) shade += Math.min(3, h / 60) * Math.exp(-d / 45); }
    const crowd = clamp(shade / 1.6), open = 1 - crowd;
    return { x, z, over: 1, crowd, side: clamp(0.75 * open + 0.6 * Math.exp(-Math.max(0, s.track - 20) / 50)) , mist: clamp((38 - s.y) / 45), band: clamp((BAND - s.y) / 90, 0, 1.2), damp: Math.exp(-Math.max(0, s.water - 14) / 110), wind: clamp(s.slope * 2.2 + Math.max(0, s.y - 25) / 90 + 0.25 * open) };
  });
}
/** Kinds of place, found by k-means, not named beforehand. */
export function kinds(list, k, r) {
  const mu = NAMES.map((n) => mean(list.map((c) => c[n]))), sd = NAMES.map((n, j) => Math.sqrt(mean(list.map((c) => (c[n] - mu[j]) ** 2))) || 1), Y = list.map((c) => NAMES.map((n, j) => (c[n] - mu[j]) / sd[j])), D = (a, b) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0); let best = null;
  for (let s = 0; s < 12; s++) { let C = Array.from({ length: k }, () => r.pick(Y)), l; for (let i = 0; i < 40; i++) { l = Y.map((y) => C.reduce((b, c, q) => (D(y, c) < D(y, C[b]) ? q : b), 0)); C = C.map((c, q) => { const g = Y.filter((_, i) => l[i] === q); return g.length ? c.map((_, j) => mean(g.map((y) => y[j]))) : c; }); } const e = Y.reduce((s, y, i) => s + D(y, C[l[i]]), 0); if (!best || e < best.e) best = { e, l }; }
  return Array.from({ length: k }, (_, q) => { const g = list.filter((_, i) => best.l[i] === q); return { share: g.length / list.length, ...Object.fromEntries(NAMES.map((n) => [n, mean(g.map((c) => c[n]))])) }; }).sort((a, b) => b.share - a.share);
}
/** Gains and costs of a grown body at a place, in square metres of dish. */
export function yields({ R, y, H, foot, girth: stem }, c) {
  let over = 0, side = 0, mist = 0, damp = foot * foot * 0.5, all = 0, load = 0, above = 0;
  for (let i = R.length - 1; i >= 0; i--) {
    const A = R[i] ** 2, dark = c.crowd * 0.9 / (1 + Math.exp((y[i] - 55) / 7)); // neighbours take the light below their crowns
    over += Math.max(0, A - above) * (1 - dark); above = Math.max(above, A);
    let gap = 60; for (let k = i + 1; k < R.length; k++) if (R[k] > 0.7 * R[i]) { gap = y[k] - y[i]; break; } // light from the side falls in as far as the next broad dish leaves room
    side += A * Math.min(1, gap / (0.9 * R[i])) * (1 - 0.8 * dark); mist += A * Math.exp(-(((y[i] - c.band * 90) / THICK) ** 2)); damp += A * Math.exp(-y[i] / 14); all += A; load += A * y[i];
  }
  return Math.log(0.8 * c.over * over + 0.8 * c.side * side + 1.6 * c.mist * mist + 2 * c.damp * damp + 20) - 0.55 * Math.log(all + foot * foot * 0.5 + 0.12 * stem * H + 50) - 0.9 * c.wind * Math.log(1 + load / (3000 * stem));
}
/** What a body takes, kind by kind and storey by storey (12 m): two trees alike take from the same store, two unlike ones do not. */
export const STOREYS = 10, STORE = 150; // m² of dish at which a store gives half to each
export function takes(b, c) {
  const { R, y, foot } = b, u = new Float64Array(STOREYS * 3 + 1); let above = 0; u[STOREYS * 3] = c.damp * foot * foot;
  for (let i = R.length - 1; i >= 0; i--) {
    const A = R[i] ** 2, dark = c.crowd * 0.9 / (1 + Math.exp((y[i] - 55) / 7)), s = Math.min(STOREYS - 1, Math.floor(y[i] / 12)); let gap = 60; for (let k = i + 1; k < R.length; k++) if (R[k] > 0.7 * R[i]) { gap = y[k] - y[i]; break; }
    u[s] += 0.8 * c.over * Math.max(0, A - above) * (1 - dark); above = Math.max(above, A); u[STOREYS + s] += 0.8 * c.side * A * Math.min(1, gap / (0.9 * R[i])) * (1 - 0.8 * dark);
    u[STOREYS * 2 + s] += 1.6 * c.mist * A * Math.exp(-(((y[i] - c.band * 90) / THICK) ** 2)); u[STOREYS * 3] += 2 * c.damp * A * Math.exp(-y[i] / 14);
  } return u;
}
const price = ({ R, y, H, foot, girth }, c) => { let all = 0, load = 0; R.forEach((r, i) => { all += r * r; load += r * r * y[i]; }); return 0.55 * Math.log(all + foot * foot * 0.5 + 0.12 * girth * H + 50) + 0.9 * c.wind * Math.log(1 + load / (3000 * girth)); };
/** Worth of every tree of a stand at once, the stores shared among them. */
export function shared(stand, c, store = STORE, kit = null) {
  const U = stand.map((b) => (kit?.takes ?? takes)(b, c)), full = U[0].map((_, k) => mean(U.map((u) => u[k])));
  return stand.map((b, i) => PULL * (Math.log(U[i].reduce((s, v, k) => s + v / (1 + full[k] / store), 0) + 20) - (kit?.price ?? price)(b, c)) - STEADY * ((b.share.height - 0.5) ** 2 + (b.share.radius - 0.5) ** 2));
}
/** How seldom each tree's look is in the whole valley: 1 for the usual, more for what one rarely meets. Judged by form alone, never by genes. */
export const rarity = (all) => { const thin = all.map((a) => { let n = 0; for (const b of all) n += Math.exp(-apart(a.body.form, b.body.form) / 0.08); return all.length / n; }), m = mean(thin); return thin.map((v) => v / m); };
export const PULL = 5, STEADY = 6, STAND = 60;
const apart = (a, b) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0), likes = (a, b) => Math.exp(-3 * ((a.choosy[0] + a.choosy[1]) / 2) * apart(a.body.form, b.body.form)), grown = (d, kit = dna) => { d.body = kit.body(d); return d; };
export const worth = (b, c, steady = STEADY) => PULL * yields(b, c) - steady * ((b.share.height - 0.5) ** 2 + (b.share.radius - 0.5) ** 2);
export function run(r, places, { carried = 0.05, ages = 400, quiet = 0.25, every = 40, blind = false, share = false, visitors = 0, drawn = 1, near = 0, store = STORE, copies = true, kit = dna } = {}) {
  const N = places.length, start = Array.from({ length: STAND }, () => grown(kit.wild(r, quiet), kit)), log = []; let stands = places.map(() => start.slice());
  const meet = (A, B) => { let s = 0; for (let k = 0; k < 120; k++) { const a = r.pick(A), b = r.pick(B); s += likes(a, b) * kit.lives(kit.child(a, b, r)); } return s / 120; };
  for (let g = 0; g <= ages; g++) {
    if (g % every === 0) { const home = stands.map((A) => meet(A, A)), kin = []; for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) kin.push((2 * meet(stands[i], stands[j])) / (home[i] + home[j])); log.push({ g, kin, plans: stands.map((A) => A.reduce((o, d) => ((o[d.body.plan] = (o[d.body.plan] ?? 0) + 1), o), {})) }); }
    if (g === ages) break;
    const wheel = stands.map((A, i) => { const f = share ? shared(A.map((d) => d.body), places[i], store, kit) : A.map((d) => (blind ? 0 : worth(d.body, places[i]))), top = Math.max(...f), sum = []; let t = 0; for (const v of f) sum.push((t += Math.exp(v - top))); return () => { const v = r.next() * t; return A[sum.findIndex((s) => s >= v)] ?? A[0]; }; });
    // Visitors carry a share of all seeds, each from a tree whose look drew them, to any place at all. drawn 0: they take whatever is there. near: share of these seeds sown in the place they came from, as on a walk.
    let guest = null; if (visitors) { const all = stands.flatMap((A, i) => A.map((d) => ({ d, i, body: d.body }))), rare = rarity(all), wheelOf = (l) => { const sum = []; let t = 0; for (const [, v] of l) sum.push((t += v ** drawn)); return () => { const v = r.next() * t; return l[sum.findIndex((s) => s >= v)]?.[0] ?? l[0][0]; }; }, pairs = all.map((a, i) => [a, rare[i]]), any = wheelOf(pairs), home = places.map((_, i) => wheelOf(pairs.filter(([a]) => a.i === i))); guest = (i) => (r.next() < near ? home[i]() : any()); }
    stands = stands.map((_, i) => { const out = []; for (let k = 0; out.length < STAND && k < 40000; k++) { if (guest && r.next() < visitors) { const { d: a, i: from } = guest(i), b = wheel[from](); if (r.next() > likes(a, b)) continue; const c = kit.child(a, b, r, copies); if (r.next() < kit.lives(c)) out.push(grown(c, kit)); continue; } const a = wheel[i](), b = r.next() < carried ? r.pick(stands[(i + 1 + Math.floor(r.next() * (N - 1))) % N]) : wheel[i](); if (r.next() > likes(a, b)) continue; const c = kit.child(a, b, r, copies); if (r.next() < kit.lives(c)) out.push(grown(c, kit)); } return out; });
  }
  return { stands, log };
}
