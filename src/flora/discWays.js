import { clamp, lerp, TAU } from '../core/math.js';
import { LAG, GALE } from './rock.js';

/**
 * Ways in which a disc tree departs from the plain tower, each known from the evolution of real plants
 * (sources on the character sheet): `fork`, side shoots grow out (maize); `whorl`, dishes stand round the stem on
 * arms (phyllotaxis); `cup`, the middle of a dish grows more than its edge, or less, for a hood (leaf curvature);
 * `fuse`, the border between two neighbours is lost; `fold`, the edge of a dish grows more than its middle (leaf waves);
 * `split`, growth is held back in places along the edge (leaflets); `side`, one side outgrows the other (flowers with
 * a face); `crest`, the growing tip widens to a line (tomato, cockscomb); `coil`, every storey turns the same way.
 * Over any of them lie the `traits` of a tree: where it is broad, when it stops growing, whether its genes are doubled.
 * In numbers only, no meshes: `lay` tells where every dish and stem would stand, `part` makes room between them.
 */
export const WAYS = ['tower', 'fork', null, 'whorl', 'cup', 'fuse', 'fold', 'split', 'side', 'crest', 'coil']; // null: a way given up (CLAUDE.md, "Begun anew"). Its place is kept, or every tree would draw another way

/**
 * What a place asks for, as weights in the order of WAYS: whorls by the water, bodies grown together on
 * slopes, cups and hoods high up, forks round the stations, as in the trials of evolution. The later five: folds by the
 * water, split dishes high up, where wind goes through them, one-sided ones on slopes, crests along the tracks, coils round the stations.
 */
export const wishes = ({ water, slope, elevation, hub, track }) => [1, 0.36 + 0.3 * hub, 0, 0.34 + 0.7 * clamp(1 - water / 160), 0.34 + 0.6 * clamp(elevation / 120), 0.3 + 1.2 * slope, 0.24 + 0.4 * clamp(1 - water / 160), 0.24 + 0.4 * clamp(elevation / 120), 0.24 + 0.8 * slope, 0.24 + 0.4 * clamp(1 - track / 110), 0.24 + 0.2 * hub];

/**
 * What else sets one tree apart, whatever its way. `zones`: signals that make the dishes at some height broad. There is one
 * to begin with, at the tip, the foot or between; it may be copied, and the copy moves elsewhere, which gives one broad
 * place more. `crown`: a crown where none belongs, at that height. `bare`: the dishes between foot and crown are lost.
 * `clock`: growth stops early (below 0) or runs on. `giga`: all genes doubled, everything thick, with fewer storeys.
 */
export function traits(way, rng) {
  const tower = way === 'tower', t = { zones: [], crown: 0, bare: 0, clock: 0, giga: 0 }, kind = rng.next(), time = rng.next(), size = rng.next(), place = rng.next();
  const ats = [place < 0.4 ? rng.range(0.92, 1) : place < 0.68 ? rng.range(0, 0.08) : rng.range(0.35, 0.65)], copies = [rng.next(), rng.next(), rng.next()], moves = [rng.next(), rng.next(), rng.next()];
  if (kind < 0.62) {
    for (let n = 0; n < 3 && copies[n] < 0.58; n++) { // a copy settles where the signals before it leave most room, or near there
      const free = Array.from({ length: 21 }, (_, i) => i / 20).filter((v) => ats.every((o) => Math.abs(o - v) > 0.24)); if (!free.length) break;
      ats.push(free[Math.floor(moves[n] * free.length)]);
    }
    const reach = ats.length > 1 ? 0.11 : 0.15 + 0.12 * size; t.zones = ats.map((at) => ({ at, reach }));
  } else if (kind < 0.72) t.crown = 0.3 + 0.35 * place; else if (kind < (way === 'whorl' ? 0.72 : 0.82)) t.bare = 1; // a whorl has no dishes on its stem to lose
  // Few seedlings bear many great changes at once: where the body is another already, time and size seldom change as well.
  const often = tower ? 0.2 : 0.11; if (time < often) t.clock = -(0.6 + 0.4 * size); else if (time < 2 * often) t.clock = 0.6 + 0.4 * size; else if (time < 2.6 * often) t.giga = 1;
  return t;
}
export const plain = (t) => !t.zones.length && !t.crown && !t.bare && !t.clock && !t.giga;
/** How strongly the signals call for a broad dish at height t, 0 to 1. */
const call = (zones, t) => clamp(zones.reduce((s, z) => s + Math.exp(-(((t - z.at) / z.reach) ** 2)), 0));
const PLAIN = { zones: [], crown: 0, bare: 0, clock: 0, giga: 0 };

const HOLLOW = 0.5;   // depth of the deepest cup, as a share of its radius
const STEEP = 0.62;   // radians a dish leans at most
/**
 * @typedef {{at:number[], R:number, thick:number, lean:number[], amp:number, tier:number, curve:number, body:number, fold?:number, split?:number, side?:number, crest?:number, face?:number, top?:boolean, knot?:boolean}} Dish
 * `fewer` storeys than there might be
 *   body = metres by which it rises to its middle, once two have become one; knot = where arms leave the stem;
 *   fold, split, side, crest = how strongly it is folded, cut in from the edge, one-sided or drawn out; face = towards where
 * @returns {{dishes:Dish[], stems:{from:number, to:number, root?:number[], w:number}[], foot:number}} `from` -1 = the ground
 */
export function lay(way, g, rng, fewer = 0, more = PLAIN) {
  const dishes = [], stems = [], heading = rng.next() * TAU, early = Math.max(0, -more.clock), late = Math.max(0, more.clock), W = g.waist * g.radius * (more.giga ? 1.5 : 1) * (way === 'crest' ? 1.2 : 1), foot = g.radius * rng.range(0.75, 1.05), hood = rng.chance(0.35), whole = rng.chance(0.55), arms = rng.int(1, 3), forks = rng.chance(0.55) ? 2 : 3, parts = rng.range(0.35, 0.75), turned = rng.next(); // `turned` was drawn for the way given up
  const most = g.radius * lerp(1.2, 1.45, clamp((g.waist - 0.07) / 0.13)) * (more.giga ? 1.12 : 1); // no dish outgrows what its stem can carry and feed
  /** One shoot: `H` metres up from a point, all sizes times k, standing on dish `hold`. */
  const shoot = (from, H, k, hold = -1, away = [0, 0]) => {
    const main = hold < 0, room = Math.floor(H / (g.radius * k * (way === 'whorl' ? 0.62 : 0.42) * lerp(1, 0.6, late))) - fewer, tiers = Math.round(g.tiers * lerp(1, 0.42, early) * lerp(1, 1.8, late) * (more.giga ? 0.75 : 1)), n = main ? Math.max(way === 'cup' || early ? 2 : 3, Math.min(tiers - fewer, room, way === 'whorl' ? 6 : late ? 13 : 9)) : clamp(Math.min(Math.round(g.tiers * 0.6), room), 2, 4), forkAt = main && way === 'fork' ? Math.max(0, Math.round((n - 1) * parts) - 1) : n, tier0 = main ? 0 : dishes[hold].tier, w = W * k;
    // Growth that runs on leaves shorter and shorter storeys.
    const steps = Array.from({ length: n }, (_, i) => lerp(1, 0.45, (late * i) / n)), sum = steps.reduce((a, b) => a + b), strange = more.crown ? clamp(Math.round(more.crown * (n - 1)), 1, n - 2) : -1;
    let last = hold, up = 0;
    for (let i = 0; i < n; i++) {
      const T = (i + 1) / n, t = n > 1 ? i / (n - 1) : 1, end = i === n - 1, veer = rng.range(-0.7, 0.7), coil = heading + (turned < 0.5 ? -1 : 1) * lerp(0.5, 0.85, Math.abs(turned * 2 - 1)) * i, spin = way === 'coil' ? coil : heading + i * 2.4, a = way === 'coil' ? coil + veer * 0.1 : heading + veer, drift = g.wander * g.radius * k * T + (way === 'coil' ? g.radius * k * 0.4 * Math.min(1, 0.2 + 0.4 * i) : 0);
      up += steps[i] / sum; const Y = late ? up : T, called = more.zones.length > 0, crown = main ? g.crown : Math.max(0.85, g.crown);
      let R = g.radius * k * lerp(1, called ? lerp(crown, 1, 0.75) : crown, T) * lerp(i % 2 ? 1 : 1 - g.alternate, 1, called ? 0.7 : 0.12) * rng.range(0.88, 1.14) * lerp(1, 1.3, early) * lerp(1, 0.45, late * T) * (more.giga ? 1.22 : 1) * (way === 'coil' ? 0.84 : 1);
      if (called) R *= lerp(0.5, 1.5, call(more.zones, t));
      if (strange > 0) R = i === strange ? g.radius * k * 1.4 : R * 0.62;
      if (end) R = Math.max(R, 0.6 * Math.max(0, ...dishes.filter((d) => !d.knot).map((d) => d.R))); // never a tip
      if (end && more.bare) R = Math.max(R, 0.95 * g.radius * k); // what is left has room to spread
      R = Math.min(most * k, R); const lost = more.bare && main && !end && i > 0 && i !== forkAt; if (lost) R = Math.min(R, w * 2.7);
      const tilt = Math.min(STEEP, g.tilt * (0.35 + 0.9 * T) * rng.range(0.5, 1.25) + (way === 'coil' ? 0.16 : 0)) * (main ? 1 : 0.6);
      const at = [from[0] + away[0] * T + Math.cos(spin) * drift, from[1] + H * Y, from[2] + away[1] * T + Math.sin(spin) * drift];
      const own = lost ? 0 : whole ? 1 : clamp(1.5 * t - 0.4), one = { at, R, thick: R * rng.range(0.85, 1.25) * (more.giga ? 1.45 : 1), lean: [Math.cos(a) * tilt, Math.sin(a) * tilt], amp: (0.13 + 0.15 * T) * (main ? 1 : 0.5) * (more.giga ? 0.6 : 1), tier: Math.min(15, tier0 + i + 1), curve: way === 'cup' ? (hood ? -0.85 : 0.95) * own : 0, body: 0, top: end || i === strange, ...(SHAPED.includes(way) && !lost && { face: way === 'side' || way === 'split' ? a : heading, [way]: way === 'crest' ? 0.75 : way === 'side' ? 0.62 : (way === 'fold' ? 0.95 : 0.85) * lerp(0.35, 1, own) }) };
      if (lost) one.thick = R * 1.5; if (end && main && more !== PLAIN) one.last = true;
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
        for (let b = 0; b < forks; b++) { const q = heading + 0.5 + (b * TAU) / forks; shoot(at, H * (1 - Y + 0.1) * rng.range(0.82, 1.1), forks > 2 ? 0.52 : 0.62, here, [Math.cos(q) * spread, Math.sin(q) * spread]); }
        return;
      }
    }
  };
  shoot([0, 0.2, 0], g.height, 1);
  if (way === 'fuse') { // of two neighbours without a border one body is left, as high as both
    for (let i = dishes.length - 2; i > 0; i -= whole ? 2 : 3) {
      const lo = dishes[i - 1], hi = dishes[i]; if (more.bare) lo.R = Math.max(lo.R, g.radius * 0.7); // else there would be nothing left to grow together
      lo.R = Math.max(lo.R, hi.R) * 0.94; lo.body = Math.min((hi.at[1] - lo.at[1]) * 0.82, lo.R * 1.1);
      for (const s of stems) if (s.from === i) s.from = i - 1; else if (s.to === i) s.gone = true;
      hi.gone = true;
    }
  }
  const number = new Map([[-1, -1]]); dishes.forEach((d, i) => { if (!d.gone) number.set(i, number.size - 1); });
  return { foot, dishes: dishes.filter((d) => !d.gone), stems: stems.filter((s) => !s.gone).map((s) => ({ ...s, from: number.get(s.from), to: number.get(s.to) })) };
}

/** Whether making room has cost too much: the tower ends in a tip, or, if `radius` is given, its dishes are lost against that and the stem that carries them. */
function poor({ dishes, stems }, radius) {
  const last = dishes.find((d) => d.last), widest = Math.max(...dishes.map((d) => d.R)), broad = Math.max(...dishes.map(reach));
  return (last && last.R < 0.4 * widest) || (radius && (broad < 0.62 * radius || Math.max(...stems.map((s) => s.w)) > 0.27 * widest));
}
const SHAPED = ['fold', 'split', 'side', 'crest'];

/** A tree of this way with room between all its parts, of fewer storeys or more slender if need be. `seed()` gives the same random numbers each time. Null if it cannot be: then it stays a tower. */
export function grow(way, genes, seed, more) {
  for (const slim of [1, 0.72]) for (let fewer = 0; fewer < 4; fewer++) { const tree = part(lay(way, { ...genes, radius: genes.radius * slim }, seed(), fewer, more), SHAPED.includes(way) || way === 'coil' ? genes.radius : 0); if (tree) return tree; }
  return more && way !== 'tower' ? grow(way, genes, seed) : null; // rather its way alone than none
}

/** Outline of a dish above and below its joint, in thicknesses, at a share `r` of its radius. */
export const upper = (r) => (r > 1 ? 0 : r > 0.86 ? lerp(0.05, 0.01, (r - 0.86) / 0.14) : r > 0.45 ? lerp(0.105, 0.05, (r - 0.45) / 0.41) : r > 0.13 ? lerp(0.2, 0.105, (r - 0.13) / 0.32) : 0.22);
export const lower = (r) => (r > 1 ? 0 : r > 0.69 ? lerp(0.07, 0, (r - 0.69) / 0.31) : r > 0.3 ? lerp(0.15, 0.07, (r - 0.3) / 0.39) : 0.24);
/** Metres by which its middle plane is bent up, or down, there. */
export const bent = (d, r) => { const s = Math.max(0, r - 0.16) / 0.84; return d.curve ? d.R * d.curve * HOLLOW * s * Math.sqrt(s) : 0; };


/**
 * Dishes that are not round. Places on them are told by r, 0 to 1, and an angle from the way they face: a circle, pushed
 * to one side (`side`) and drawn out (`crest`). `folded`: metres by which straight folds lift or lower a place.
 */
export const FOLDS = 6, SLOTS = 5;
const FLUTE = 0.17, long = (d) => 1 + 0.75 * (d.crest ?? 0);
export const reach = (d) => d.R * long(d) * (1 + (d.side ?? 0));
export const folded = (d, r, q) => { if (!d.fold) return 0; const f = ((((q * FOLDS) / TAU) % 1) + 1) % 1; return d.R * d.fold * FLUTE * (Math.max(0, r - 0.16) / 0.84) * (Math.abs(f - 0.5) * 4 - 1); };
export function spot(d, r, q) { const p = long(d), c = Math.cos(d.face ?? 0), s = Math.sin(d.face ?? 0), u = r * (Math.cos(q) + (d.side ?? 0)) * p, v = (r * Math.sin(q)) / p; return [(u * c - v * s) * d.R, (u * s + v * c) * d.R]; }
/** The other way about. */
function whence(d, x, z) { if (!d.side && !d.crest) return [Math.hypot(x, z) / d.R, Math.atan2(z, x) - (d.face ?? 0)]; const p = long(d), c = Math.cos(d.face ?? 0), s = Math.sin(d.face ?? 0), u = (x * c + z * s) / d.R / p, v = ((z * c - x * s) / d.R) * p, o = d.side ?? 0, A = 1 - o * o, r = (-u * o + Math.sqrt(Math.max(0, u * u * o * o + A * (u * u + v * v)))) / A; return [r, Math.atan2(v, u - o * r)]; }
/** How far a slot takes up its share of the edge, and how far in it is cut, as a share of r. A slot begins at each fifth of the way round. */
export const slot = (d) => [lerp(0.12, 0.42, d.split), lerp(0.86, 0.3, d.split)];
const odd = (d) => !!(d.fold || d.side || d.crest); // slots are left out of it: what keeps clear of a whole dish keeps clear of one that is cut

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
const around = (round, from) => Array.from({ length: round }, (_, i) => [Math.cos(((i + from) / round) * TAU), Math.sin(((i + from) / round) * TAU), ((i + from) / round) * TAU]);
const gaze = (rings, round, moments, from) => ({ rings, spokes: around(round, from), ridges: around(from ? round : Math.ceil(round / 12) * 12, from), // ridges: places that miss no fold
  moments: Array.from({ length: moments }, (_, i) => [0.8566749, 0.7338919, 0.6287068, 0.5385973].map((k) => (((i + 0.5 + from) * k) % 1) * TAU)) });
const GLANCE = gaze([0.3, 0.6, 1], 14, 10, 0), CLOSE = gaze([0.04, 0.14, 0.27, 0.42, 0.56, 0.7, 0.85, 1], 36, 1000, 0), LOOKS = [GLANCE, CLOSE];
/** Other places and moments than those by which room is made: for checks. */
export const CHECK = gaze([0.12, 0.24, 0.41, 0.57, 0.73, 0.9, 1], 62, 400, 0.37);

const A = new Float64Array(9), B = new Float64Array(9);
const deep = (d) => (Math.abs(d.curve) * HOLLOW + (d.fold ?? 0) * FLUTE) * d.R + 0.24 * d.thick + d.body;
/** Places on the upper and the lower face of a dish, in its own frame, the rim first, where two are most likely to meet: x, z, up, down. */
function skin(d, { rings, spokes, ridges }) {
  const all = d.fold ? ridges : spokes, out = new Float64Array(rings.length * all.length * 4), bend = odd(d); let n = 0;
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i], mid = bent(d, r), up = mid + upper(r) * d.thick + d.body * (1 - r), dn = mid - lower(r) * d.thick;
    for (const [c, s, q] of all) { const [x, z] = bend ? spot(d, r, q) : [c * r * d.R, s * r * d.R], y = folded(d, r, q); out[n++] = x; out[n++] = z; out[n++] = up + y; out[n++] = dn + y; }
  }
  return out;
}
/** On which side of dish `o` all of `s` lies, whose places are `places`, turned as S and O tell: 1 above, -1 below, 0 if on neither, 2 if beside it. */
function side(s, o, S, O, gap, places) {
  const ox = s.at[0] - o.at[0], oy = s.at[1] - o.at[1], oz = s.at[2] - o.at[2], cx = O[0] * ox + O[3] * oy + O[6] * oz, cy = O[1] * ox + O[4] * oy + O[7] * oz, cz = O[2] * ox + O[5] * oy + O[8] * oz;
  // From the frame of the one straight into that of the other.
  const m = (i, j) => O[i] * S[j] + O[3 + i] * S[3 + j] + O[6 + i] * S[6 + j], xx = m(0, 0), xy = m(0, 1), xz = m(0, 2), yx = m(1, 0), yy = m(1, 1), yz = m(1, 2), zx = m(2, 0), zy = m(2, 1), zz = m(2, 2);
  const { R, thick, body } = o, other = odd(o), most = ((other ? reach(o) : R) + gap) ** 2, beyond = (Math.sqrt(most) + Math.hypot(xy, zy) * deep(s)) ** 2, out = 1 + (gap / R) * long(o); let found = 0;
  for (let k = 0; k < places.length; k += 4) {
    const x = places[k], z = places[k + 1], u0 = xx * x + xz * z + cx, v0 = yx * x + yz * z + cy, w0 = zx * x + zz * z + cz; if (u0 * u0 + w0 * w0 > beyond) continue;
    for (let face = 2; face < 4; face++) {
      const y = places[k + face], u = u0 + xy * y, w = w0 + zy * y, far = u * u + w * w;
      if (far > most) continue;
      let at = Math.sqrt(far) / R, plane = 0; if (o.side || o.crest) { [at] = whence(o, u, w); if (at > out) continue; }
      at = Math.min(1, at); if (o.curve) plane += bent(o, at);
      const v = v0 + yy * y; if (o.fold && Math.abs(v - plane) < o.fold * FLUTE * R + 0.24 * thick + body + gap) plane += folded(o, at, Math.atan2(w, u) - (o.face ?? 0)); // farther off no fold matters
      const now = v > plane + upper(at) * thick + body * (1 - at) + gap ? 1 : v < plane - lower(at) * thick - gap ? -1 : 0;
      if (!now || now === -found) return 0;
      found = now;
    }
  }
  return found || 2;
}

/** How far a storey rocks at each moment about the one and the other axis, before it is told how strongly: the same for all trees. */
function waves(tier, how) {
  const kept = (how.waves ??= []);
  return (kept[tier] ??= Float64Array.from(how.moments.flatMap(([p, q, r, s]) => [Math.sin(p - tier * LAG[0]) + 0.35 * Math.sin(q - tier * LAG[1]), 0.8 * Math.cos(r - tier * LAG[2]) + 0.3 * Math.sin(s - tier * LAG[3])])));
}
/** A dish at all moments, as pose() has it, nine numbers each: kept until it changes. */
function poses(d, how) {
  const kept = (d.poses ??= new Map()), age = d.age ?? 0, old = kept.get(how); if (old?.age === age) return old.all;
  const W = waves(d.tier, how), n = how.moments.length, all = old?.all ?? new Float64Array(n * 9), m = d.amp * GALE, L = pose({ lean: d.lean, amp: 0, tier: 0 }, [0, 0, 0, 0], new Float64Array(9));
  for (let i = 0; i < n; i++) {
    const a = m * W[i * 2], b = m * W[i * 2 + 1], ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), o = i * 9;
    for (let j = 0; j < 3; j++) { const x = L[j], y = L[3 + j], z = L[6 + j]; all[o + j] = cb * x + sa * sb * y + ca * sb * z; all[o + 3 + j] = ca * y - sa * z; all[o + 6 + j] = -sb * x + sa * cb * y + ca * cb * z; }
  }
  kept.set(how, { age, all }); return all;
}
/**
 * The moments of a gale at which two dishes come closest. As between two flat plates, the room at a place is a sum of their
 * slopes, so for each of 16 headings, at the rim and further in, the one moment is found that leaves least; and, for steep
 * ones, the 40 at which a slab round either comes least near to keeping out the other. Only these are looked at.
 */
const HEADINGS = Array.from({ length: 16 }, (_, i) => [Math.cos((i / 16) * TAU), Math.sin((i / 16) * TAU)]);
function worst(P, Q, count, a, b, dx, dy, dz, room) {
  const up = dy < 0 ? -1 : 1, ra = reach(a), rb = reach(b), small = Math.min(ra, rb), slab = [];
  for (let k = 0; k < count; k++) {
    const i = k * 9, turn = Math.sqrt(Math.max(0, 1 - (P[i + 1] * Q[i + 1] + P[i + 4] * Q[i + 4] + P[i + 7] * Q[i + 7]) ** 2)), clear = Math.max(Math.abs(P[i + 1] * dx + P[i + 4] * dy + P[i + 7] * dz) - rb * turn, Math.abs(Q[i + 1] * dx + Q[i + 4] * dy + Q[i + 7] * dz) - ra * turn);
    if (clear <= room) slab.push([clear, k, -P[i + 1] / P[i + 4], -P[i + 7] / P[i + 4], -Q[i + 1] / Q[i + 4], -Q[i + 7] / Q[i + 4]]);
  }
  if (slab.length < 90) return slab.map((m) => m[1]);
  const found = new Set(slab.slice(0, 32).map((m) => m[1])); // some at random, for cups and folds are not flat
  for (const far of [small, small * 0.6, small * 0.3]) for (const [c, s] of HEADINGS) {
    let least = Infinity, at = 0;
    for (const [, k, px, pz, qx, qz] of slab) { const left = up * (far * ((qx - px) * c + (qz - pz) * s) - px * dx - pz * dz); if (left < least) { least = left; at = k; } }
    found.add(at);
  }
  for (const m of slab.sort((p, q) => p[0] - q[0]).slice(0, 40)) found.add(m[1]);
  return found;
}

/** Whether two dishes ever come nearer than `gap`: seen from either, all of the other must lie on one side of it. */
export function meet(a, b, gap, how) {
  const dx = b.at[0] - a.at[0], dy = b.at[1] - a.at[1], dz = b.at[2] - a.at[2], flat = Math.hypot(dx, dz), high = (d) => reach(d) * Math.sin(Math.min(1.5, Math.hypot(...d.lean) + d.amp * GALE * 1.9)) + deep(d);
  if (Math.abs(dy) > high(a) + high(b) + gap || flat > reach(a) + reach(b) + 0.6 * (deep(a) + deep(b)) + gap) return false;
  const ra = reach(a), rb = reach(b), room = deep(a) + deep(b) + gap, P = poses(a, how), Q = poses(b, how), count = a.amp + b.amp ? how.moments.length : 1; let sa, sb;
  for (const k of how === CLOSE && count > 1 ? worst(P, Q, count, a, b, dx, dy, dz, room) : Array(count).keys()) {
    const i = k * 9; for (let n = 0; n < 9; n++) { A[n] = P[i + n]; B[n] = Q[i + n]; }
    // Mostly a flat slab round one of them already keeps the other out.
    const turn = Math.sqrt(Math.max(0, 1 - (A[1] * B[1] + A[4] * B[4] + A[7] * B[7]) ** 2)), ha = Math.abs(A[1] * dx + A[4] * dy + A[7] * dz), hb = Math.abs(B[1] * dx + B[4] * dy + B[7] * dz);
    if (ha > room + rb * turn || hb > room + ra * turn) continue;
    sa ??= skin(a, how); sb ??= skin(b, how);
    const one = side(a, b, A, B, gap, sa), two = one && side(b, a, B, A, gap, sb);
    if (!one || !two || one === two && one !== 2) return true;
  }
  return false;
}

/** Whether a stem runs through a dish it does not belong to. */
export function pierced(s, d, dishes, room = 1) {
  const a = s.root ?? dishes[s.from].at, b = dishes[s.to].at, still = [0, 0, 0, 0], M = pose({ ...d, amp: 0 }, still, A), loose = d.amp * GALE * 1.6;
  for (let k = 1; k < 12; k++) {
    const x = lerp(a[0], b[0], k / 12) - d.at[0], y = lerp(a[1], b[1], k / 12) - d.at[1], z = lerp(a[2], b[2], k / 12) - d.at[2], u = M[0] * x + M[3] * y + M[6] * z, v = M[1] * x + M[4] * y + M[7] * z, w = M[2] * x + M[5] * y + M[8] * z, [r, q] = odd(d) ? whence(d, u, w) : [Math.hypot(u, w) / d.R, 0], thick = s.w * 1.25 * room, at = Math.min(1, r), mid = bent(d, at) + folded(d, at, q), sway = loose * Math.hypot(u, w);
    if (r < 1 + (thick / d.R) * long(d) && v < mid + 0.22 * d.thick + d.body + thick + sway && v > mid - 0.24 * d.thick - thick - sway) return true;
  }
  return false;
}

/**
 * Makes room: whatever meets is levelled and calmed, and at last made smaller, first at a glance and then looked at
 * closely. Null if too little of the tree would be left.
 */
export function part(tree, radius) {
  const { dishes, stems, foot } = tree, area = () => dishes.reduce((s, d) => s + d.R ** 2, 0), first = area(), ground = { at: [0, 0.2, 0], R: foot * 1.15, thick: foot * 0.6, lean: [0, 0], amp: 0, tier: 0, curve: 0, body: 0 };
  for (const d of dishes) d.thick = Math.min(d.thick, 1.7 * Math.max(0.03 * foot, Math.min(d.at[1], ...dishes.filter((o) => o !== d && Math.hypot(o.at[0] - d.at[0], o.at[2] - d.at[2]) < d.R * 0.5).map((o) => Math.abs(o.at[1] - d.at[1])))));
  const own = new Set(stems.flatMap((s) => [`${s.from},${s.to}`, `${s.to},${s.from}`])), clean = new Map(), change = (d) => { d.age = (d.age ?? 0) + 1; }, calm = (d, k) => { d.lean = d.lean.map((v) => v * k); d.amp *= k; change(d); };
  let look = 0;
  for (let round = 0; round < 90; round++) {
    let hits = 0;
    for (const [i, d] of dishes.entries()) {
      const once = (pair, others, test) => { const key = `${look}:${pair}`, now = `${d.age ?? 0},${others}`; if (clean.get(key) === now) return false; if (test()) return true; clean.set(key, now); return false; }; // what was found clear is looked at again only once it has changed
      const how = LOOKS[look], gap = (o) => [0.05, d.fold || o.fold ? 0.08 : 0.05][look] * Math.min(o.R, d.R) + (look && (d.fold || o.fold) ? 0.02 * Math.max(o.R, d.R) : 0);
      if (once(`g${i}`, 0, () => meet(ground, d, gap(ground), how))) { hits++; calm(d, 0.82); d.R *= 0.96; }
      for (let j = i + 1; j < dishes.length; j++) {
        const o = dishes[j]; if ((d.knot || o.knot) && own.has(`${i},${j}`)) continue;
        if (!once(`${i},${j}`, o.age ?? 0, () => meet(d, o, gap(o), how))) continue;
        hits++; calm(d, 0.84); calm(o, 0.84);
        if (round > 5) for (const q of [d, o]) { q.curve *= 0.93; if (q.fold) q.fold *= 0.95; if (q.side) q.side *= 0.95; if (q.crest) q.crest *= 0.97; }
        if (round > 3) { const s = d.R < o.R && !(d.top && !o.top) ? d : o; s.R *= 0.955; s.thick *= 0.95; if (round > 14) { d.R *= 0.98; o.R *= 0.98; } }
      }
      for (const s of stems) if (s.from !== i && s.to !== i && !d.knot && pierced(s, d, dishes, 1.15)) { hits++; d.R *= 0.95; d.amp *= 0.9; change(d); }
    }
    if (area() < first * 0.6) return null;
    if (hits) { look = 0; continue; }
    if (poor(tree, radius)) return null; // before the long look: it would only cost more
    if (++look === LOOKS.length) return tree; // after a change the quicker look comes first again
  }
  return null;
}
