import { clamp, lerp, TAU } from '../core/math.js';
import { LAG, GALE } from './rock.js';

/**
 * Ways in which a disc tree departs from the plain tower, each known from the evolution of real plants
 * (sources on the character sheet): `fork`, side shoots grow out (maize); `nest`, a dish begins the whole tree anew
 * (cauliflower); `whorl`, dishes stand round the stem on arms (phyllotaxis); `cup`, the middle of a dish grows more
 * than its edge, or less, for a hood (leaf curvature); `fuse`, the border between two neighbours is lost.
 * In numbers only, no meshes: `lay` tells where every dish and stem would stand, `part` makes room between them.
 */
export const WAYS = ['tower', 'fork', 'nest', 'whorl', 'cup', 'fuse'];

/**
 * What a place asks for, as weights in the order of WAYS: whorls by the water, bodies grown together on
 * slopes, cups and hoods high up, forks round the stations, as in the trials of evolution.
 */
export const wishes = ({ water, slope, elevation, hub }) => [1, 0.36 + 0.3 * hub, 0.44, 0.34 + 0.7 * clamp(1 - water / 160), 0.34 + 0.6 * clamp(elevation / 120), 0.3 + 1.2 * slope];

const HOLLOW = 0.5;   // depth of the deepest cup, as a share of its radius
const STEEP = 0.62;   // radians a dish leans at most
/**
 * @typedef {{at:number[], R:number, thick:number, lean:number[], amp:number, tier:number, curve:number, body:number, top?:boolean, knot?:boolean}} Dish
 * `fewer` storeys than there might be
 *   body = metres by which it rises to its middle, once two have become one; knot = where arms leave the stem
 * @returns {{dishes:Dish[], stems:{from:number, to:number, root?:number[], w:number}[], foot:number}} `from` -1 = the ground
 */
export function lay(way, g, rng, fewer = 0) {
  const dishes = [], stems = [], heading = rng.next() * TAU, W = g.waist * g.radius, foot = g.radius * rng.range(0.75, 1.05), hood = rng.chance(0.35), whole = rng.chance(0.55), arms = rng.int(1, 3), forks = rng.chance(0.55) ? 2 : 3, early = rng.range(0.35, 0.75), young = rng.chance(0.4) ? 1 : 3;
  const most = g.radius * lerp(1.2, 1.45, clamp((g.waist - 0.07) / 0.13)); // no dish outgrows what its stem can carry and feed
  /** One shoot: `H` metres up from a point, all sizes times k, standing on dish `hold`. */
  const shoot = (from, H, k, hold = -1, away = [0, 0]) => {
    const main = hold < 0, room = Math.floor(H / (g.radius * k * (way === 'whorl' ? 0.62 : 0.42))) - fewer, n = main ? Math.max(way === 'cup' ? 2 : 3, Math.min(g.tiers, room, way === 'whorl' ? 6 : 9)) : clamp(Math.min(Math.round(g.tiers * 0.6), room), 2, 4), forkAt = main && way === 'fork' ? Math.max(0, Math.round((n - 1) * early) - 1) : n, tier0 = main ? 0 : dishes[hold].tier, w = W * k;
    let last = hold;
    for (let i = 0; i < n; i++) {
      const T = (i + 1) / n, t = n > 1 ? i / (n - 1) : 1, end = i === n - 1, a = heading + rng.range(-0.7, 0.7), spin = heading + i * 2.4, drift = g.wander * g.radius * k * T;
      const R = Math.min(most * k, g.radius * k * lerp(1, main ? g.crown : Math.max(0.85, g.crown), T) * lerp(i % 2 ? 1 : 1 - g.alternate, 1, 0.12) * rng.range(0.88, 1.14)), tilt = Math.min(STEEP, g.tilt * (0.35 + 0.9 * T) * rng.range(0.5, 1.25)) * (main ? 1 : 0.6);
      const at = [from[0] + away[0] * T + Math.cos(spin) * drift, from[1] + H * T, from[2] + away[1] * T + Math.sin(spin) * drift];
      const one = { at, R, thick: R * rng.range(0.85, 1.25), lean: [Math.cos(a) * tilt, Math.sin(a) * tilt], amp: (0.13 + 0.15 * T) * (main ? 1 : 0.5), tier: Math.min(15, tier0 + i + 1), curve: way === 'cup' ? (hood ? -0.85 : 0.95) * (whole ? 1 : clamp(1.5 * t - 0.4)) : 0, body: 0, top: end };
      const root = last < 0 || (i === 0 && !main) ? from : undefined;
      if (way === 'whorl' && !end && i > 0) { // dishes held out on arms from a knot in the stem
        const knot = dishes.push({ ...one, R: w * 2.1, thick: w * 2.6, lean: [0, 0], amp: 0.02, knot: true }) - 1, r = R * lerp(0.86, 0.56, (arms - 1) / 2);
        stems.push({ from: last, to: knot, root, w });
        for (let m = 0; m < arms; m++) {
          const q = spin + (m * TAU) / arms, far = r * 0.78 + w * 2.2;
          stems.push({ from: knot, w: w * 0.62, to: dishes.push({ ...one, at: [at[0] + Math.cos(q) * far, at[1] + (H / n) * 0.42, at[2] + Math.sin(q) * far], R: r, thick: Math.min(one.thick, r * 1.1), lean: [Math.cos(q) * 0.24, Math.sin(q) * 0.24], amp: one.amp * 0.6 }) - 1 });
        }
        last = knot; continue;
      }
      const here = dishes.push(one) - 1; stems.push({ from: last, to: here, root, w }); last = here;
      if (i === forkAt) { // the tower parts into shoots of its own kind
        Object.assign(one, { amp: 0.02, lean: [0, 0], top: false });
        const spread = g.radius * (forks > 2 ? 1.36 : 1.02);
        for (let b = 0; b < forks; b++) { const q = heading + 0.5 + (b * TAU) / forks; shoot(at, H * (1 - T + 0.1) * rng.range(0.82, 1.1), forks > 2 ? 0.52 : 0.62, here, [Math.cos(q) * spread, Math.sin(q) * spread]); }
        return;
      }
      if (way === 'nest' && main && end) { // young towers on the uppermost dish, which holds still for them
        Object.assign(one, { R: Math.max(R, g.radius * (young > 1 ? 1.12 : 0.95)), lean: [0, 0], amp: 0, top: false }); one.thick = one.R * 0.8;
        for (let b = 0; b < young; b++) { const q = heading + (b * TAU) / young, far = young > 1 ? one.R * 0.58 : 0; shoot([at[0] + Math.cos(q) * far, at[1] + one.thick * (young > 1 ? 0.06 : 0.12), at[2] + Math.sin(q) * far], H * (young > 1 ? 0.42 : 0.6), young > 1 ? 0.27 : 0.42, here); }
      }
    }
  };
  shoot([0, 0.2, 0], g.height * (way === 'nest' ? 0.7 : 1), 1);
  if (way === 'fuse') { // of two neighbours without a border one body is left, as high as both
    for (let i = dishes.length - 2; i > 0; i -= whole ? 2 : 3) {
      const lo = dishes[i - 1], hi = dishes[i];
      lo.R = Math.max(lo.R, hi.R) * 0.94; lo.body = Math.min((hi.at[1] - lo.at[1]) * 0.82, lo.R * 1.1);
      for (const s of stems) if (s.from === i) s.from = i - 1; else if (s.to === i) s.gone = true;
      hi.gone = true;
    }
  }
  const number = new Map([[-1, -1]]); dishes.forEach((d, i) => { if (!d.gone) number.set(i, number.size - 1); });
  return { foot, dishes: dishes.filter((d) => !d.gone), stems: stems.filter((s) => !s.gone).map((s) => ({ ...s, from: number.get(s.from), to: number.get(s.to) })) };
}

/** A tree of this way with room between all its parts, of fewer storeys or more slender if need be. `seed()` gives the same random numbers each time. Null if it cannot be: then it stays a tower. */
export function grow(way, genes, seed) {
  for (const slim of [1, 0.72]) for (let fewer = 0; fewer < 4; fewer++) { const tree = part(lay(way, { ...genes, radius: genes.radius * slim }, seed(), fewer)); if (tree) return tree; }
  return null;
}

/** Outline of a dish above and below its joint, in thicknesses, at a share `r` of its radius. */
export const upper = (r) => (r > 1 ? 0 : r > 0.86 ? lerp(0.05, 0.01, (r - 0.86) / 0.14) : r > 0.45 ? lerp(0.105, 0.05, (r - 0.45) / 0.41) : r > 0.13 ? lerp(0.2, 0.105, (r - 0.13) / 0.32) : 0.22);
export const lower = (r) => (r > 1 ? 0 : r > 0.69 ? lerp(0.07, 0, (r - 0.69) / 0.31) : r > 0.3 ? lerp(0.15, 0.07, (r - 0.3) / 0.39) : 0.24);
/** Metres by which its middle plane is bent up, or down, there. */
export const bent = (d, r) => { const s = Math.max(0, r - 0.16) / 0.84; return d.curve ? d.R * d.curve * HOLLOW * s * Math.sqrt(s) : 0; };

/** A dish at one moment as a turn, row by row: first its lean, then the rocking of floraRock() in rock.js. */
function pose(d, [p, q, r, s], out) {
  const t = Math.hypot(...d.lean), ux = t ? d.lean[0] / t : 1, uz = t ? d.lean[1] / t : 0, c = Math.cos(t), n = Math.sin(t), k = 1 - c;
  const L = [c + ux * ux * k, -uz * n, ux * uz * k, uz * n, c, -ux * n, ux * uz * k, ux * n, c + uz * uz * k];
  const m = d.amp * GALE, a = m * (Math.sin(p - d.tier * LAG[0]) + 0.35 * Math.sin(q - d.tier * LAG[1])), b = m * (0.8 * Math.cos(r - d.tier * LAG[2]) + 0.3 * Math.sin(s - d.tier * LAG[3]));
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), K = [cb, sa * sb, ca * sb, 0, ca, -sa, -sb, sa * cb, ca * cb];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out[i * 3 + j] = K[i * 3] * L[j] + K[i * 3 + 1] * L[3 + j] + K[i * 3 + 2] * L[6 + j];
  return out;
}

/** How closely two dishes are looked at: rings, places round them, moments of a gale. */
const gaze = (rings, round, moments, from) => ({ rings, spokes: Array.from({ length: round }, (_, i) => [Math.cos(((i + from) / round) * TAU), Math.sin(((i + from) / round) * TAU)]), moments: Array.from({ length: moments }, (_, i) => [0.8566749, 0.7338919, 0.6287068, 0.5385973].map((k) => (((i + 0.5 + from) * k) % 1) * TAU)) });
const GLANCE = gaze([0.3, 0.6, 1], 14, 10, 0), CLOSE = gaze([0.14, 0.27, 0.42, 0.56, 0.7, 0.85, 1], 32, 64, 0);
/** Other places and moments than those by which room is made: for checks. */
export const CHECK = gaze([0.12, 0.24, 0.41, 0.57, 0.73, 0.9, 1], 62, 90, 0.37);

const A = new Float64Array(9), B = new Float64Array(9);
const deep = (d) => Math.abs(d.curve) * HOLLOW * d.R + 0.24 * d.thick + d.body;
/** On which side of dish `o` all of `s` lies, turned as S and O tell: 1 above, -1 below, 0 if on neither, 2 if beside it. */
function side(s, o, S, O, gap, { rings, spokes }) {
  const ox = s.at[0] - o.at[0], oy = s.at[1] - o.at[1], oz = s.at[2] - o.at[2], cx = O[0] * ox + O[3] * oy + O[6] * oz, cy = O[1] * ox + O[4] * oy + O[7] * oz, cz = O[2] * ox + O[5] * oy + O[8] * oz;
  // From the frame of the one straight into that of the other.
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => O[i] * S[j] + O[3 + i] * S[3 + j] + O[6 + i] * S[6 + j]));
  const { R, thick, body } = o, edge = R + gap, most = edge * edge; let found = 0;
  for (let i = rings.length - 1; i >= 0; i--) { // the rim first, where they are most likely to meet
    const r = rings[i], mid = bent(s, r), up = mid + upper(r) * s.thick + s.body * (1 - r), dn = mid - lower(r) * s.thick, q = r * s.R;
    for (let k = 0; k < spokes.length; k++) {
      const x = spokes[k][0] * q, z = spokes[k][1] * q, u0 = xx * x + xz * z + cx, v0 = yx * x + yz * z + cy, w0 = zx * x + zz * z + cz;
      for (let face = 0; face < 2; face++) {
        const y = face ? up : dn, u = u0 + xy * y, w = w0 + zy * y, far = u * u + w * w;
        if (far > most) continue;
        const v = v0 + yy * y, at = Math.min(1, Math.sqrt(far) / R), plane = o.curve ? bent(o, at) : 0, now = v > plane + upper(at) * thick + body * (1 - at) + gap ? 1 : v < plane - lower(at) * thick - gap ? -1 : 0;
        if (!now || now === -found) return 0;
        found = now;
      }
    }
  }
  return found || 2;
}

/** Whether two dishes ever come nearer than `gap`: seen from either, all of the other must lie on one side of it. */
export function meet(a, b, gap, how) {
  const dx = b.at[0] - a.at[0], dy = b.at[1] - a.at[1], dz = b.at[2] - a.at[2], flat = Math.hypot(dx, dz), high = (d) => d.R * Math.sin(Math.min(1.5, Math.hypot(...d.lean) + d.amp * GALE * 1.9)) + deep(d);
  if (Math.abs(dy) > high(a) + high(b) + gap || flat > a.R + b.R + 0.6 * (deep(a) + deep(b)) + gap) return false;
  for (const m of a.amp + b.amp ? how.moments : [how.moments[0]]) {
    pose(a, m, A); pose(b, m, B);
    const one = side(a, b, A, B, gap, how), two = one && side(b, a, B, A, gap, how);
    if (!one || !two || one === two && one !== 2) return true;
  }
  return false;
}

/** Whether a stem runs through a dish it does not belong to. */
export function pierced(s, d, dishes, room = 1) {
  const a = s.root ?? dishes[s.from].at, b = dishes[s.to].at, still = [0, 0, 0, 0], M = pose({ ...d, amp: 0 }, still, A), loose = d.amp * GALE * 1.6;
  for (let k = 1; k < 12; k++) {
    const x = lerp(a[0], b[0], k / 12) - d.at[0], y = lerp(a[1], b[1], k / 12) - d.at[1], z = lerp(a[2], b[2], k / 12) - d.at[2], u = M[0] * x + M[3] * y + M[6] * z, v = M[1] * x + M[4] * y + M[7] * z, w = M[2] * x + M[5] * y + M[8] * z, r = Math.hypot(u, w) / d.R, thick = s.w * 1.25 * room;
    if (r < 1 + thick / d.R && v < bent(d, Math.min(1, r)) + 0.22 * d.thick + d.body + thick + loose * r * d.R && v > bent(d, Math.min(1, r)) - 0.24 * d.thick - thick - loose * r * d.R) return true;
  }
  return false;
}

/**
 * Makes room: whatever meets is levelled and calmed, and at last made smaller, first at a glance and then looked at
 * closely. Null if too little of the tree would be left: then it stays a tower.
 */
export function part(tree) {
  const { dishes, stems, foot } = tree, area = () => dishes.reduce((s, d) => s + d.R ** 2, 0), first = area(), ground = { at: [0, 0.2, 0], R: foot * 1.15, thick: foot * 0.6, lean: [0, 0], amp: 0, tier: 0, curve: 0, body: 0 };
  for (const d of dishes) d.thick = Math.min(d.thick, 1.7 * Math.max(0.03 * foot, Math.min(d.at[1], ...dishes.filter((o) => o !== d && Math.hypot(o.at[0] - d.at[0], o.at[2] - d.at[2]) < d.R * 0.5).map((o) => Math.abs(o.at[1] - d.at[1])))));
  const own = new Set(stems.flatMap((s) => [`${s.from},${s.to}`, `${s.to},${s.from}`])), clean = new Map(), change = (d) => { d.age = (d.age ?? 0) + 1; }, calm = (d, k) => { d.lean = d.lean.map((v) => v * k); d.amp *= k; change(d); };
  let close = false;
  for (let round = 0; round < 90; round++) {
    let hits = 0;
    for (const [i, d] of dishes.entries()) {
      const once = (key, others, test) => { const now = `${close},${d.age ?? 0},${others}`; if (clean.get(key) === now) return false; if (test()) return true; clean.set(key, now); return false; }; // what was found clear is looked at again only once it has changed
      const how = close ? CLOSE : GLANCE, gap = (o) => (close ? 0.04 : 0.05) * Math.min(o.R, d.R);
      if (once(`g${i}`, 0, () => meet(ground, d, gap(ground), how))) { hits++; calm(d, 0.82); d.R *= 0.96; }
      for (let j = i + 1; j < dishes.length; j++) {
        const o = dishes[j]; if ((d.knot || o.knot) && own.has(`${i},${j}`)) continue;
        if (!once(`${i},${j}`, o.age ?? 0, () => meet(d, o, gap(o), how))) continue;
        hits++; calm(d, 0.84); calm(o, 0.84);
        if (round > 5) { d.curve *= 0.93; o.curve *= 0.93; }
        if (round > 3) { const s = d.R < o.R && !(d.top && !o.top) ? d : o; s.R *= 0.955; s.thick *= 0.95; if (round > 14) { d.R *= 0.98; o.R *= 0.98; } }
      }
      for (const s of stems) if (s.from !== i && s.to !== i && !d.knot && pierced(s, d, dishes, 1.15)) { hits++; d.R *= 0.95; d.amp *= 0.9; change(d); }
    }
    if (area() < first * 0.6) return null;
    if (!hits) { if (close) return tree; close = true; }
  }
  return null;
}
