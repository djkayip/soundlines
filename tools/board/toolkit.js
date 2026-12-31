// The DNA of a disc tree, built as plants are known to be built. A trial, not part of the app; successor of signals.js.
//   1 signals   genes with an address (where on the stem, how far, whether again) and tools (what they do to a dish there). Copied whole now
//               and then; a copy wanders to another address or takes up another tool (RCO beside LMI1).
//   2 switches  few genes for the whole axis, each turned by many small ones together: fork, oval, whorl, fuse, wind, bare. `nest` (begun anew) was one
//               until the artist took it out of this species; morph.js can still draw it, for another. The trials on the sheet were run with it.
//   3 clock     when growth stops.          4 measures  dna.js, as before.          5 hidden genes and taste: who can have young with whom.
//   6 sets      two of everything, seldom four: one step to a new species.
// A tool or switch near its middle does nothing, so change gathers unseen before it shows.
import * as old from './dna.js'; import { RNG } from '../../src/core/prng.js'; import { signal } from './growth.js'; import { CHANGE, HIDDEN, LOCI, lives as fertile } from './genome.js'; import { TOOLS, grow, zone, clamp, lerp, slot, spot, TAU } from './morph.js';
export const MOST = 6, COPY = 0.012, LOSS = 0.006, LONE = 0.85, DOUBLE = 0.002, SELF = 0.3, SWITCHES = ['fork', 'oval', 'whorl', 'fuse', 'wind', 'bare'], DEAD = 0.3; // DOUBLE: chance that all genes are doubled; SELF: share of young a doubled tree has by itself
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length, normal = (r) => (r.next() + r.next() + r.next() + r.next() - 2) * 1.73, change = (v, r) => (r.next() < old.RATE ? clamp(v + (r.next() < old.LEAP ? (r.next() < 0.5 ? -1 : 1) * old.FAR : normal(r) * old.STEP)) : v);
const PARTS = ['at', 'reach', 'beat', ...TOOLS], VALUES = ['clock', 'turn', 'count', 'hand'], four = (f) => Array.from({ length: LOCI }, f); let nextGene = 1, nextHidden = 1;
const first = (r, quiet, id) => ({ id, str: four(() => r.next() * (1 - quiet)), at: id === 'sky' ? 1 - 0.1 * r.next() : 0.1 * r.next(), reach: r.next() * 0.6, beat: r.next() * 0.4, ...Object.fromEntries(TOOLS.map((k) => [k, k === 'wide' ? 0.75 + 0.25 * r.next() : 0.4 + 0.2 * r.next()])) });
export function wild(r, quiet = 0) { const d = old.wild(r); d.chrom = [0, 1].map(() => [first(r, quiet, 'sky'), first(r, quiet, 'ground')]); d.axis = [0, 1].map(() => ({ ...Object.fromEntries(SWITCHES.map((k) => [k, four(() => r.next() * (1 - quiet))])), ...Object.fromEntries(VALUES.map((k) => [k, k === 'clock' ? 0.35 + 0.3 * r.next() : r.next()])) })); d.hidden = [new Uint32Array(HIDDEN), new Uint32Array(HIDDEN)]; d.choosy = [0, 0]; d.sets = 2; return d; }
function gamete(p, r, copies) {
  const out = []; for (const id of new Set(p.chrom.flat().map((g) => g.id))) { const from = p.chrom[r.next() < 0.5 ? 0 : 1].find((g) => g.id === id); if (!from || r.next() < LOSS) continue; const make = (id) => ({ id, str: from.str.map((v) => change(v, r)), ...Object.fromEntries(PARTS.map((k) => [k, change(from[k], r)])) }); out.push(make(id)); if (copies && r.next() < COPY && out.length < MOST) out.push(make(nextGene++)); }
  return out.slice(0, MOST);
}
export function child(a, b, r, copies = true) {
  if (a.sets === 4 && r.next() < SELF) b = a; const c = old.child(a, b, r), P = [a, b]; c.chrom = P.map((p) => gamete(p, r, copies));
  c.axis = P.map((p) => ({ ...Object.fromEntries(SWITCHES.map((k) => [k, p.axis[0][k].map((_, i) => change(p.axis[r.next() < 0.5 ? 0 : 1][k][i], r))])), ...Object.fromEntries(VALUES.map((k) => [k, change(p.axis[r.next() < 0.5 ? 0 : 1][k], r)])) }));
  c.hidden = P.map((p) => { const g = new Uint32Array(HIDDEN); for (let i = 0; i < HIDDEN; i++) g[i] = r.next() < CHANGE ? nextHidden++ : p.hidden[r.next() < 0.5 ? 0 : 1][i]; return g; }); c.choosy = P.map((p) => clamp(r.pick(p.choosy) + (r.next() < 0.06 ? (r.next() - 0.5) * 0.4 : 0))); c.sets = a.sets === b.sets ? a.sets : 3;
  if (copies && c.sets === 2 && r.next() < DOUBLE) { c.sets = 4; const ids = new Map(); c.chrom = c.chrom.map((h) => [...h, ...h.map((g) => ({ ...g, id: ids.get(g.id) ?? (ids.set(g.id, nextGene++), ids.get(g.id)) }))].slice(0, MOST)); }
  return c;
}
/** Few seedlings bear many great changes at once: two are free, a third costs a third of them, a fourth three quarters. */
export const EASY = 2, BURDEN = 0.35, burden = (n) => Math.exp(-BURDEN * Math.max(0, n - EASY) ** 2);
export const lives = (c) => (c.sets === 3 ? 0.02 : 1) * fertile(c) * burden(seen(genes(c)).length);
const act = (v) => { const x = v * 2 - 1; return Math.sign(x) * clamp((Math.abs(x) - DEAD) / (0.85 - DEAD)); };
export function zones(d) { return [...new Set(d.chrom.flat().map((g) => g.id))].map((id) => { const l = d.chrom.map((h) => h.find((g) => g.id === id)).filter(Boolean), m = (k) => mean(l.map((g) => g[k])), beat = m('beat'); return { on: signal(mean(l.flatMap((g) => g.str)) * (l.length < 2 ? LONE : 1)), at: m('at'), reach: lerp(0.1, 0.5, m('reach')), beat: beat > 0.6 ? lerp(0.6, 0.34, (beat - 0.6) / 0.4) : 0, ...Object.fromEntries(TOOLS.map((k) => [k, act(m(k))])) }; }).filter((w) => w.on > 0.05 && TOOLS.some((k) => Math.abs(w[k]) > 0.02)); }
/** What shows of the DNA. */
export function genes(d) {
  const on = Object.fromEntries(SWITCHES.map((k) => [k, signal(mean(d.axis.flatMap((h) => h[k])))])), v = (k) => mean(d.axis.map((h) => h[k])), s = (k) => (on[k] > 0.4 ? on[k] : 0), whorl = s('whorl'), count = v('count'), turn = v('turn'), o = old.genes(d);
  return { ...o, zones: zones(d), clock: act(v('clock')), fork: s('fork') ? lerp(0.35, 1, v('turn')) : 0, forks: count > 0.55 ? 3 : 2, nest: 0, oval: s('oval'), arm: whorl ? lerp(0.4, 1, count) : 0, many: whorl && count > 0.5 ? (count > 0.68 ? 3 : 2) : 1, turn: turn < 0.42 ? Math.PI : turn < 0.62 ? 2.4 : Math.PI / 3, fuse: s('fuse') ? lerp(0.5, 1, count) : 0, wind: s('wind') ? (v('hand') < 0.5 ? -1 : 1) * lerp(0.5, 0.95, turn) : 0, bare: s('bare'), giga: d.sets === 4 ? 1 : 0 };
}
export const NAMES = { broad: '넓고 좁은 자리', cup: '그릇', hood: '갓', wave: '접힘', cut: '갈라짐', side: '한쪽으로', alike: '자리 바꿈', early: '일찍 멈춤', late: '늦게까지', fork: '가지', nest: '되풀이', oval: '띠', whorl: '돌려나기', fuse: '합쳐짐', wind: '감김', bare: '사라짐', giga: '두 배' };
/** Which of the known processes can be seen in this tree. */
export function seen(g) {
  const at = [0, 0.25, 0.5, 0.75, 1], z = (k) => at.map((t) => zone(g.zones, k, t)), most = (k) => Math.max(...z(k)), out = [], w = z('wide'); if (Math.max(...w) - Math.min(...w) > 0.45) out.push('broad'); if (most('curve') > 0.35) out.push('cup'); if (Math.min(...z('curve')) < -0.35) out.push('hood'); if (Math.max(...z('wave').map(Math.abs)) > 0.35) out.push('wave'); if (most('cut') > 0.3) out.push('cut'); if (Math.max(...z('side').map(Math.abs)) > 0.35) out.push('side'); if (most('alike') > 0.35) out.push('alike');
  if (g.clock < -0.3) out.push('early'); if (g.clock > 0.3) out.push('late'); for (const k of ['fork', 'nest', 'oval', 'fuse', 'wind', 'bare', 'giga']) if (g[k]) out.push(k); if (g.arm) out.push('whorl'); return out;
}
export function body(d) {
  const g = genes(d), l = grow(g, new RNG(d.seed)), D = l.dishes.filter((p) => !p.knot).sort((a, b) => a.at[1] - b.at[1]), H = Math.max(...D.map((p) => p.at[1])), big = Math.max(...D.map((p) => p.R)), wide = (t) => { let s = 0, n = 0; for (const p of D) { const e = Math.exp(-(((p.at[1] / H - t) / 0.13) ** 2)); s += e * p.R; n += e; } return s / (n + 1e-9); }, m = (f) => D.reduce((s, p) => s + f(p) * p.R ** 2, 0) / D.reduce((s, p) => s + p.R ** 2, 0), what = seen(g);
  return { g, D, H, foot: l.foot, girth: l.W, plan: what.join('+') || 'tower', what, share: { height: old.share(d, 'height'), radius: old.share(d, 'radius') }, genes: d.chrom[0].length + d.chrom[1].length,
    form: [...[0.1, 0.32, 0.55, 0.78, 1].map((t) => Math.log(Math.max(0.05, wide(t) / big)) * 0.6), Math.log(big / H), Math.log(D.length) * 0.7, m((p) => p.curve), m((p) => p.wave) * 0.7, m((p) => p.cut), m((p) => p.side), g.fork ? 0.5 + 0.2 * g.forks : 0, g.nest, g.oval * 0.8, g.arm * 0.9, g.fuse * 0.8, g.wind * 0.8, g.giga * 0.4] };
}
// What such a body takes and costs, for places.js. Shade is counted on a grid seen from above, for these trees are no longer one stack.
const GRID = 15, HALF = 45, STOREYS = 10; export const FEED = { cup: 0.8, hood: 0.5 }; // how much more water a cup holds, how much a hood sheds. In return a cup shades itself from the side and is heavy, a hood lets wind pass; what grows to one side pulls at the stem
export function takes(b, c) {
  const u = new Float64Array(STOREYS * 3 + 1), seen = new Uint8Array(GRID * GRID), D = b.D, cell = (2 * HALF / GRID) ** 2 / Math.PI; u[STOREYS * 3] = c.damp * b.foot ** 2;
  for (let i = D.length - 1; i >= 0; i--) {
    const d = D[i], y = d.at[1], dark = (c.crowd * 0.9) / (1 + Math.exp((y - 55) / 7)), s = Math.min(STOREYS - 1, Math.floor(y / 12)), R = d.R, A = R * R * (1 - 0.35 * d.cut), hold = 1 + (d.curve > 0 ? FEED.cup : FEED.hood) * d.curve; let fresh = 0, all = 0;
    const lo = (v) => Math.max(0, Math.floor(((v + HALF) / (2 * HALF)) * GRID)), hi = (v) => Math.min(GRID - 1, Math.floor(((v + HALF) / (2 * HALF)) * GRID)); for (let a = lo(d.at[0] - R); a <= hi(d.at[0] + R); a++) for (let e = lo(d.at[2] - R); e <= hi(d.at[2] + R); e++) { const x = ((a + 0.5) / GRID) * 2 * HALF - HALF - d.at[0], z = ((e + 0.5) / GRID) * 2 * HALF - HALF - d.at[2]; if (x * x + z * z > R * R) continue; all++; const k = a * GRID + e; if (!seen[k]) { fresh++; if (d.cut < 0.3 || (a + e) % 3) seen[k] = 1; } }
    let gap = 60; for (let k = i + 1; k < D.length; k++) if (D[k].R > 0.7 * R && Math.hypot(D[k].at[0] - d.at[0], D[k].at[2] - d.at[2]) < R) { gap = D[k].at[1] - y; break; }
    u[s] += 0.8 * c.over * A * (all ? fresh / all : 1) * (1 - dark); u[STOREYS + s] += 0.8 * c.side * A * (1 + 0.15 * Math.abs(d.wave)) * (1 - (d.curve > 0 ? 0.5 : 0.15) * d.curve) * Math.min(1, gap / (0.9 * R)) * (1 - 0.8 * dark); u[STOREYS * 2 + s] += 1.6 * c.mist * A * hold * Math.exp(-(((y - c.band * 90) / 26) ** 2)); u[STOREYS * 3] += 2 * c.damp * A * hold * Math.exp(-y / 14);
  } return u;
}
export function price(b, c) { let all = 0, load = 0; for (const d of b.D) { const A = d.R ** 2 * (1 - 0.35 * d.cut) * (b.g.giga ? 1.3 : 1) * (1 + 0.15 * Math.abs(d.wave)); all += A; load += A * d.at[1] * (1 + (d.curve > 0 ? 0.3 : 0.25) * d.curve) * (1 + 0.6 * Math.abs(d.side)); } return 0.55 * Math.log(all + b.foot ** 2 * 0.5 + 0.12 * b.girth * b.H + 50) + 0.9 * c.wind * Math.log(1 + (load * (1 + 0.25 * b.g.oval)) / (3000 * b.girth)); } // a ribbon is strong one way only
