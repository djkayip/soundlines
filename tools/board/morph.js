// From what the DNA says to the parts of a disc tree, in numbers only. A trial, not part of the app.
// Each way in which a form can depart from today's tower is one that is known from real plants:
//   clock  growth stops early or runs on (heterochrony)          curve  middle or edge grows more: cup, hood, saddle (CIN, TNI)
//   cut    growth held back in places along the edge (RCO)       side   one side grows more than the other (CYC)
//   many, arm, turn  how many dishes to a joint and at what angle (phyllotaxis)   oval  the growing tip widens to a crest (CLV, WUS)
//   fork   side shoots grow out (TB1, TFL1)                      nest   a dish begins the whole tree anew (cauliflower)
//   fuse   the border between two neighbours is lost (CUC)       wind   every storey turned the same way (tubulin)
//   bare   dishes are lost between foot and crown                giga   the whole genome doubled: everything thick and large
//   alike  a crown where no crown belongs (heterotopy)
import { slopes, LAG } from '../../src/flora/rock.js';
export const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), TAU = Math.PI * 2;
const PLAIN = { clock: 0, fork: 0, forks: 2, nest: 0, oval: 0, arm: 0, many: 1, turn: 2.4, fuse: 0, wind: 0, bare: 0, giga: 0, zones: [] };
export const TOOLS = ['wide', 'curve', 'wave', 'cut', 'side', 'alike'];
const near = (w, t) => { let v = 0; for (let k = w.beat ? -4 : 0; k <= (w.beat ? 4 : 0); k++) v = Math.max(v, Math.exp(-Math.abs(t - w.at - k * w.beat) / (w.beat ? Math.min(w.reach, w.beat * 0.3) : w.reach))); return v * w.on; };
/** What the genes at work ask for at height t (0..1): each tool from -1 to 1. */
export const zone = (zones, k, t) => clamp(zones.reduce((s, w) => s + near(w, t) * (w[k] ?? 0), 0), -1, 1);

/** @returns {{dishes:object[], stems:object[], foot:number}} the tree as it wants to grow; `settle` makes room */
export function grow(genes, rng) {
  const g = { ...PLAIN, ...genes }, dishes = [], stems = [], heading = rng.next() * TAU, big = g.giga ? 1.22 : 1, W = g.waist * g.radius * (g.giga ? 1.7 : 1) * lerp(1, 1.25, g.oval), foot = g.radius * lerp(0.75, 1.05, rng.next()) * big;
  const broad = g.zones.some((z) => (z.wide ?? 0) > 0.15) ? 1 : 0;
  /** One shoot: from a point, so many metres up, all sizes times k. `hold` = the dish it stands on, -1 = the ground. */
  const shoot = ([x, y, z], H, k, hold, depth, away = [0, 0]) => {
    const late = Math.max(0, g.clock), early = Math.max(0, -g.clock), n = Math.max(depth ? 3 : 2, Math.min(depth ? 4 : 13, Math.round(g.tiers * lerp(1, 0.42, early) * lerp(1, 1.8, late) * (g.giga ? 0.75 : 1)))), forkAt = g.fork > 0 && !depth ? Math.max(0, Math.round((n - 1) * (1 - g.fork) * 0.8)) : n, tier0 = hold < 0 ? 0 : dishes[hold].tier;
    let last = hold, w = W * k; const nestAt = g.nest > 0 && !depth ? n - 1 : -1;
    const need = Array.from({ length: n }, (_, i) => lerp(1, 0.5, late * (i / n))), sum = need.reduce((a, b) => a + b); let up = 0;
    for (let i = 0; i < n; i++) {
      const T = (i + 1) / n, t = n > 1 ? i / (n - 1) : 1, end = i === n - 1; up += need[i] / sum; if (i > forkAt) break;
      const tool = (name) => (g.zones.length ? zone(g.zones, name, t) : 0), wide = tool('wide'), like = tool('alike');
      let R = g.radius * k * big * lerp(1, g.crown, T) * lerp(i % 2 ? 1 : 1 - g.alternate, 1, 0.12) * lerp(0.88, 1.14, rng.next()) * lerp(1, 1.3, early) * lerp(1, 0.42, late * T) * (g.wind ? 0.82 : 1);
      R *= wide >= 0 ? lerp(broad ? 0.62 : 1, 1.5, wide) : lerp(1, 0.42, -wide); if (like > 0.35) R = g.radius * k * big * lerp(1, 1.5, like); else if (g.zones.some((z) => z.alike > 0.35)) R *= 0.62;
      R = Math.min(R, g.radius * k * lerp(1.2, 1.45, clamp((g.waist - 0.07) / 0.13)) * lerp(1, 1.12, g.giga)); // no dish outgrows what its stem can carry and feed (Corner's rules)
      const a = heading + lerp(-0.7, 0.7, rng.next()) * (g.wind ? 0.1 : 1) + g.wind * i, spin = heading + i * g.turn, step = H * up - (dishes[last]?.at[1] ?? y) + y, tilt = Math.min(0.62, (g.tilt * (0.35 + 0.9 * T) * lerp(0.5, 1.25, rng.next()) + Math.abs(g.wind) * 0.22) * (depth ? 0.6 : 1)), drift = g.wander * g.radius * k * T + (g.wind ? g.radius * k * 0.42 : 0), dir = g.wind ? a : spin;
      const at = [x + away[0] * T + Math.cos(dir) * drift, y + H * up, z + away[1] * T + Math.sin(dir) * drift], tier = Math.min(15, tier0 + i + 1), one = { tier, amp: (0.13 + 0.15 * T) * (g.giga ? 0.6 : 1) * (depth ? 0.5 : 1), thick: R * lerp(0.85, 1.25, rng.next()) * (g.giga ? 1.5 : 1), curve: tool('curve'), wave: tool('wave'), cut: Math.max(0, tool('cut')), side: tool('side') * 0.74, face: heading, oval: g.oval, top: end || like > 0.35, k };
      const bare = g.bare > 0 && !end && i > 0 ? g.bare : 0, count = !end && i > 0 && !depth ? g.many : 1, arm = count > 1 ? Math.max(0.9, g.arm) : g.arm;
      if (bare > 0) { R = lerp(R, w * 2.6, bare); one.thick = lerp(one.thick, R * 1.6, bare); one.curve = one.cut = one.wave = one.side = 0; }
      if (arm > 0.05 && !end && !bare) { // dishes held out on arms from a knot in the stem
        const knot = dishes.push({ ...one, at, R: w * 2.1, thick: w * 2.6, lean: [0, 0], amp: 0.02, curve: 0, cut: 0, wave: 0, side: 0, knot: true }) - 1; stems.push({ from: last, to: knot, root: last < 0 ? [x, y, z] : null, w }); const r = R * (count > 1 ? lerp(0.62, 0.5, (count - 2) / 2) : 0.86);
        for (let m = 0; m < count; m++) { const q = spin + (m * TAU) / count, far = (r * 0.62 + w * 2) * lerp(0.7, 1.3, arm), d = dishes.push({ ...one, at: [at[0] + Math.cos(q) * far, at[1] + step * 0.42, at[2] + Math.sin(q) * far], R: r, thick: Math.min(one.thick, r * 1.1), lean: [Math.cos(q) * 0.24, Math.sin(q) * 0.24], amp: one.amp * 0.6 }) - 1; stems.push({ from: knot, to: d, w: w * 0.62 }); }
        last = knot;
      } else { const here = dishes.push({ ...one, at, R, lean: [Math.cos(a) * tilt, Math.sin(a) * tilt] }) - 1; stems.push({ from: last, to: here, root: last < 0 ? [x, y, z] : null, w }); last = here; }
      if (i === forkAt) { const rest = H * (1 - up) + H * 0.1, m = g.forks; Object.assign(dishes[last], { amp: 0.02, lean: [0, 0], top: false }); for (let b = 0; b < m; b++) { const q = heading + 0.5 + (b * TAU) / m, spread = g.radius * k * lerp(1, 1.35, (m - 2) / 2) * 1.02; shoot(at, rest * lerp(0.82, 1.12, rng.next()), k * lerp(0.62, 0.5, (m - 2) / 2), last, depth + 1, [Math.cos(q) * spread, Math.sin(q) * spread]); } break; }
      if (i === nestAt) { const host = dishes[last], m = g.nest > 0.6 ? 3 + Math.round((g.nest - 0.6) * 5) : 1; host.R = Math.max(host.R, g.radius * k * big * (m > 1 ? 1.15 : 0.95)); Object.assign(host, { lean: [0, 0], amp: 0, curve: Math.max(0, host.curve) * 0.4, wave: 0, side: 0, top: false }); host.thick = host.R * 0.8; for (let b = 0; b < m; b++) { const q = heading + (b * TAU) / m, far = m > 1 ? host.R * 0.58 : 0; shoot([at[0] + Math.cos(q) * far, at[1] + (m > 1 ? host.R * 0.05 : 0), at[2] + Math.sin(q) * far], H * (m > 1 ? 0.42 : 0.62), m > 1 ? 0.27 : 0.42, last, depth + 1); if (m > 1) stems.at(-1); } }
    }
  };
  shoot([0, 0.2, 0], g.height * lerp(1, 0.8, Math.max(0, -g.clock)) * lerp(1, 1.15, Math.max(0, g.clock)) * (g.giga ? 1.12 : 1) * (g.nest ? 0.72 : 1), 1, -1, 0);
  if (g.fuse > 0) { // two neighbours whose border is gone become one body with a seam where their edges met
    const line = dishes.filter((d) => !d.knot && d.k === 1); for (let i = line.length - 2; i > 0; i -= g.fuse > 0.7 ? 2 : 3) { const lo = line[i - 1], hi = line[i], j = dishes.indexOf(hi), l = dishes.indexOf(lo); if (l < 0 || j < 0) continue; lo.R = Math.max(lo.R, hi.R) * 0.94; lo.body = Math.min((hi.at[1] - lo.at[1]) * 0.82, lo.R * 1.1); lo.curve = lo.cut = lo.wave = 0; lo.top = false; for (const s of stems) { if (s.from === j) s.from = l; if (s.to === j) s.gone = true; } hi.gone = true; }
  }
  const map = new Map(); dishes.forEach((d, i) => { if (!d.gone) map.set(i, map.size); });
  return { foot, W, dishes: dishes.filter((d) => !d.gone), stems: stems.filter((s) => !s.gone).map((s) => ({ ...s, from: s.from < 0 ? -1 : map.get(s.from), to: map.get(s.to) })) };
}

// The shape of a dish in its own frame. r and the angle run over a round dish; what comes out is the dish as it grew.
export const HOLLOW = 0.5, FLUTE = 0.17, SLOTS = 5, FOLDS = 6;
export const slot = (d, q) => { if (d.cut < 0.08) return 1; const n = d.slots ?? SLOTS, f = (((q - d.face) * n) / TAU % 1 + 1) % 1; return f < lerp(0.12, 0.42, d.cut) ? lerp(0.86, 0.28, d.cut) : 1; };
export const outline = (r) => [r > 1 ? 0 : r > 0.86 ? lerp(0.05, 0.01, (r - 0.86) / 0.14) : r > 0.45 ? lerp(0.105, 0.05, (r - 0.45) / 0.41) : r > 0.13 ? lerp(0.2, 0.105, (r - 0.13) / 0.32) : 0.22, r > 1 ? 0 : r > 0.69 ? lerp(0.07, 0, (r - 0.69) / 0.31) : r > 0.3 ? lerp(0.15, 0.07, (r - 0.3) / 0.39) : 0.24];
export const lift = (d, r, q) => { const s = Math.max(0, r - 0.16) / 0.84; return d.R * (d.curve * HOLLOW * s ** 1.6 + d.wave * FLUTE * s * fold(q - d.face, FOLDS)); };
/** A fold with straight flanks and a clear ridge, not a soft wave. */
const fold = (q, n) => { const f = ((q * n) / TAU % 1 + 1) % 1; return Math.abs(f - 0.5) * 4 - 1; };
const wideOf = (d) => [1 + 0.75 * d.oval, 1 / (1 + 0.75 * d.oval)];
export function spot(d, r, q) { const [p, s] = wideOf(d), c = Math.cos(d.face), k = Math.sin(d.face), u = r * (Math.cos(q - d.face) + d.side) * p, v = r * Math.sin(q - d.face) * s; return [(u * c - v * k) * d.R, (u * k + v * c) * d.R]; }
/** The other way about: which r and angle lie at a place of the dish's own plane. */
export function whence(d, x, z) { const [p, s] = wideOf(d), c = Math.cos(d.face), k = Math.sin(d.face), u = (x * c + z * k) / d.R / p, v = (z * c - x * k) / d.R / s, o = d.side, A = 1 - o * o, r = (-u * o + Math.sqrt(Math.max(0, u * u * o * o + A * (u * u + v * v)))) / A; return [r, Math.atan2(v, u - o * r) + d.face]; }

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export function turnOf(lean) { const t = Math.hypot(...lean); return t < 1e-6 ? [0, 0, 0, 1] : [(lean[0] / t) * Math.sin(t / 2), 0, (lean[1] / t) * Math.sin(t / 2), Math.cos(t / 2)]; }
const spin = ([x, y, z, w], v) => { const a = cross([x, y, z], v), b = cross([x, y, z], a); return [0, 1, 2].map((i) => v[i] + 2 * (w * a[i] + b[i])); }, back = ([x, y, z, w], v) => spin([-x, -y, -z, w], v);
const GALE = 0.45 + 0.55 * 1.8, MOMENTS = Array.from({ length: 14 }, (_, i) => [0.8566749, 0.7338919, 0.6287068, 0.5385973].map((k) => ((i + 0.5) * k % 1) * TAU));
/** The rocking of the shader, as a turn about the joint at one moment. */
const rocked = (d, [p, q, r, s]) => { const m = d.amp * GALE, a = m * (Math.sin(p - d.tier * LAG[0]) + 0.35 * Math.sin(q - d.tier * LAG[1])), b = m * (0.8 * Math.cos(r - d.tier * LAG[2]) + 0.3 * Math.sin(s - d.tier * LAG[3])), [ca, sa, cb, sb] = [Math.cos(a / 2), Math.sin(a / 2), Math.cos(b / 2), Math.sin(b / 2)]; return mul([0, sb, 0, cb], [sa, 0, 0, ca]); };
const mul = ([a, b, c, d], [x, y, z, w]) => [d * x + a * w + b * z - c * y, d * y - a * z + b * w + c * x, d * z + a * y - b * x + c * w, d * w - a * x - b * y - c * z];
const moment = (n, o) => Array.from({ length: n }, (_, i) => [0.8566749, 0.7338919, 0.6287068, 0.5385973].map((k) => ((i + o) * k % 1) * TAU));
let RINGS, AROUND, moments; const look = (how) => { [RINGS, AROUND, moments] = how; }, GLANCE = [[0.2, 0.45, 0.72, 1], 20, MOMENTS], CLOSE = [[0.15, 0.3, 0.45, 0.6, 0.75, 0.88, 1], 48, moment(40, 0.5)], CHECK = [[0.12, 0.22, 0.37, 0.52, 0.66, 0.81, 0.93, 1], 62, moment(70, 0.13)]; look(GLANCE);
/** An independent look, at other points and moments than those by which room was made: how many parts touch. */
export function examine({ dishes }) { look(CHECK); let n = 0; for (let i = 0; i < dishes.length; i++) for (let j = i + 1; j < dishes.length; j++) if (!dishes[i].knot && touch(dishes[i], dishes[j], 0)) n++; look(GLANCE); return n; }
const reachOf = (d) => d.R * (1 + 0.75 * d.oval) * (1 + Math.abs(d.side));
const deep = (d) => d.R * (Math.abs(d.curve) * HOLLOW + Math.abs(d.wave) * FLUTE) + 0.24 * d.thick + (d.body ?? 0), tall = (d) => reachOf(d) * Math.sin(Math.min(1.5, Math.hypot(...d.lean) + d.amp * GALE * 2.7)) + deep(d);
/** Whether two parts touch at any moment of a gale: seen from either, all of the other must lie on one side. */
function touch(a, b, gap) {
  const far = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1], a.at[2] - b.at[2]); if (far > reachOf(a) + reachOf(b) + (a.body ?? 0) + (b.body ?? 0)) return false;
  if (Math.abs(a.at[1] - b.at[1]) > tall(a) + tall(b) + gap || Math.hypot(a.at[0] - b.at[0], a.at[2] - b.at[2]) > reachOf(a) + reachOf(b) + 0.6 * (deep(a) + deep(b))) return false;
  for (const m of a.amp + b.amp < 0.001 ? [moments[0]] : moments) {
    const qa = mul(rocked(a, m), turnOf(a.lean)), qb = mul(rocked(b, m), turnOf(b.lean)); let above = 0, below = 0;
    for (const [s, qs, o, qo, sign] of [[a, qa, b, qb, 1], [b, qb, a, qa, -1]]) for (const r of RINGS) for (let i = 0; i < AROUND; i++) {
      const q = (i / AROUND) * TAU; if (r > slot(s, q)) continue; const [x, z] = spot(s, r, q), y = lift(s, r, q), [up, dn] = outline(r), top = s.body ? s.body : 0;
      for (const h of [y + up * s.thick + top * (1 - r), y - dn * s.thick]) {
        const p = spin(qs, [x, h, z]).map((v, k) => v + s.at[k] - o.at[k]), l = back(qo, p), [r2, q2] = whence(o, l[0], l[2]); if (r2 > 1.03) continue;
        const y2 = lift(o, r2, q2), [u2, d2] = outline(r2); if (l[1] > y2 + u2 * o.thick + (o.body ?? 0) * (1 - r2) + gap) sign > 0 ? above++ : below++; else if (l[1] < y2 - d2 * o.thick - gap) sign > 0 ? below++ : above++; else return true;
        if (above && below) return true;
      }
    }
  } return false;
}
/** Makes room: whatever touches is levelled, calmed and at last made smaller. Tells how much was given up, from 0 to 1. */
export function settle(tree) {
  const { dishes, stems } = tree, first = dishes.reduce((s, d) => s + d.R ** 2, 0), ground = { at: [0, 0.2, 0], R: tree.foot * 1.15, thick: tree.foot * 0.6, lean: [0, 0], amp: 0, tier: 0, curve: 0, wave: 0, cut: 0, side: 0, oval: 0, face: 0 }, tied = new Set(stems.map((s) => `${Math.min(s.from, s.to)},${Math.max(s.from, s.to)}`));
  dishes.forEach((d) => { const gaps = dishes.filter((o) => o !== d && Math.hypot(o.at[0] - d.at[0], o.at[2] - d.at[2]) < d.R * 0.5).map((o) => Math.abs(o.at[1] - d.at[1])); d.thick = Math.min(d.thick, 1.7 * Math.max(0.4, Math.min(...gaps, d.at[1]))); });
  look(GLANCE); let close = false; const clean = new Map(), mark = (d) => `${d.R.toFixed(4)},${d.amp.toFixed(5)},${d.lean[0].toFixed(4)},${d.curve}`; // what was found clear is looked at again only if it has changed
  for (let round = 0; round < 70; round++) { let hits = 0; if (dishes.reduce((s, d) => s + d.R ** 2, 0) < 0.35 * first) break;
    for (let i = 0; i < dishes.length; i++) { if (touch(dishes[i], ground, 0.1)) { hits++; const d = dishes[i]; d.lean = d.lean.map((v) => v * 0.8); d.amp *= 0.85; d.R *= 0.96; }
      for (let j = i + 1; j < dishes.length; j++) { const a = dishes[i], b = dishes[j]; if (a.knot && tied.has(`${i},${j}`)) continue; const id = i * 100 + j, now = `${close}${mark(a)}${mark(b)}`; if (clean.get(id) === now) continue; if (!touch(a, b, (close ? 0.03 : 0.012) * Math.min(a.R, b.R))) { clean.set(id, now); continue; } hits++; for (const d of [a, b]) { d.lean = d.lean.map((v) => v * 0.84); d.amp *= 0.86; if (round > 5) { d.curve *= 0.93; d.wave *= 0.93; } } if (round > 3) { const s = a.R < b.R && !(a.top && !b.top) ? a : b; s.R *= 0.955; s.thick *= 0.95; if (round > 14) { a.R *= 0.98; b.R *= 0.98; } } } }
    for (const s of stems) for (const [i, d] of dishes.entries()) { if (i === s.from || i === s.to || d.knot) continue; const a = s.root ?? dishes[s.from].at, b = dishes[s.to].at; for (let k = 1; k < 9; k++) { const p = [0, 1, 2].map((n) => lerp(a[n], b[n], k / 9) - d.at[n]), l = back(turnOf(d.lean), p); if (Math.abs(l[1]) > d.R * 0.7) continue; const [r, q] = whence(d, l[0], l[2]), y = lift(d, r, q); if (r < 1 + s.w / d.R && l[1] < y + 0.22 * d.thick + s.w + (d.body ?? 0) && l[1] > y - 0.24 * d.thick - s.w) { hits++; d.R *= 0.95; d.amp *= 0.9; break; } } }
    if (!hits && !close) { close = true; look(CLOSE); continue; }
    if (hits && close && round < 60) { close = false; look(GLANCE); }
    if (!hits) { look(GLANCE); return { rounds: round, lost: 1 - dishes.reduce((s, d) => s + d.R ** 2, 0) / first }; } }
  look(GLANCE); return { lost: 1, failed: true };
}
