import { Vector3 } from 'three';
import { TreeSpecies } from '../TreeSpecies.js';
import { gradient, C } from '../../core/color.js';
import { TAU, smoothstep, lerp } from '../../core/math.js';

const SHELL = gradient([[0, '#2c0d1e'], [0.45, '#6a1a2a'], [1, '#d2403a']], 0.74);  // outside: from near black to brick
const LINING = gradient([[0, '#a81f2e'], [0.5, '#f5443f'], [1, '#ff8a72']], 0.8); // inside: it seems lit from within
const WIRE = C('#e6dcf4', 0.82), VEIN = C('#ff5a78', 0.78);

const OVER = [1, 4, 6, 9]; // corners whose wire is seen from foot to crown

/**
 * A tower of angular bands strung on taut wires, after the artist's drawings of one form in two states.
 * Between the two lies its motion (`lattice` in floraMaterial.js): bands draw shut until only their two
 * rims are left as a frame of wire, while others open wide; the middle of each long side folds inward,
 * so that a box becomes a star; a swelling and a waist climb the tower, and it turns as they pass.
 */
export class BandedLattice extends TreeSpecies {
  id = 'lattice'; label = 'Banded lattice'; swatch = '#ff3f4c'; share = 0; archetypes = 9;
  late = true; // planted after all others, on ground they left free: see ForestPlan.join
  motion = { twist: 0.6 };
  shading = { sway: 0.8, streak: 0, // no drawn marks: smooth sides, told apart by the light alone
    glow: 0.4, night: 1.2 };

  constructor() {
    super({
      height: { min: 42, max: 84 },
      bands: { min: 6, max: 13, int: true, weight: 1.3 },
      radius: { min: 8, max: 14 },
      depth: { min: 0.5, max: 0.78 },      // of the section, beside its breadth
      cut: { min: 0.16, max: 0.42 },        // how much of the corners is cut off
      swell: { min: 0.25, max: 0.72 },     // where up the tower it is widest
      foot: { min: 0.26, max: 0.5 }, crown: { min: 0.3, max: 0.85 },
      waist: { min: 0, max: 0.35 },
      turn: { min: -2.1, max: 2.1, weight: 1.3 },       // from foot to crown, in radians
      bend: { min: -0.3, max: 0.3 },
      fill: { min: 0.42, max: 0.56 },      // how much of its storey a band takes up at rest
    });
  }

  suitability() { return 0; }

  /** Corner `i` of the section at height `t`, 0 at the ground and 1 at the crown. Corners 3 and 8 are the middles of the long sides, which fold in. */
  #corner(g, t, i) {
    const up = Math.max(0, Math.min(1, t)), wide = up < g.swell ? lerp(g.foot, 1, smoothstep(0, g.swell, up)) : lerp(1, g.crown, smoothstep(g.swell, 1, up));
    const a = g.radius * wide * (1 - g.waist * Math.sin(up * 9 + 1) * smoothstep(0, 0.2, up)), b = a * g.depth, c = b * g.cut;
    const [x, z] = [[a, -b + c], [a, b - c], [a - c, b], [0, b], [-a + c, b], [-a, b - c], [-a, -b + c], [-a + c, -b], [0, -b], [a - c, -b]][i];
    const turn = g.turn * up, cos = Math.cos(turn), sin = Math.sin(turn);
    return new Vector3(x * cos - z * sin + g.bend * g.radius * Math.sin(up * 4.4), t * g.height, x * sin + z * cos);
  }

  build(g, rng, detail, mb) {
    const N = 10, storey = 1 / (g.bands + 0.9), wire = mb.young ? 0.24 : 0.06, /* of a tower; a sown one is a few metres tall */ rims = [], still = new Vector3();
    // Each rim knows the way to the middle of its band, where it meets the other when the band draws shut.
    const rim = (t, k, mid = t) => rims.push({ k, at: Array.from({ length: N }, (_, i) => { const p = this.#corner(g, t, i); return { p, shut: mid === t ? still : this.#corner(g, mid, i).sub(p) }; }) }) - 1;
    const put = (r, i, p, n, front, back, s, t) => { mb.hinge = [...r.at[i].shut.toArray(), -(1 + r.k + (i === 3 || i === 8 ? 0.8 : 0))]; return mb.vertex(p, n, front, back, s, t); };
    const n = new Vector3(), d = new Vector3(), u = new Vector3(), q = new Vector3();
    const string = (ra, i, rb, j, tone, w = wire) => {
      const a = rims[ra].at[i].p, b = rims[rb].at[j].p, ids = [];
      d.subVectors(b, a); if (d.lengthSq() < 1e-6) return; d.normalize(); u.set(-d.z, 0.31, d.x).cross(d).normalize();
      for (const [r, k, p] of [[rims[ra], i, a], [rims[rb], j, b]]) for (let e = 0; e < 3; e++) { n.copy(u).applyAxisAngle(d, (e * TAU) / 3); ids.push(put(r, k, q.copy(p).addScaledVector(n, w), n, tone, tone, 0, 0)); }
      const tri = []; for (let e = 0; e < 3; e++) { const f = (e + 1) % 3; tri.push(ids[e], ids[f], ids[e + 3], ids[f], ids[f + 3], ids[e + 3]); }
      mb.idx.push(...tri); mb.barbs.push({ tri, size: w * 3 });
    };

    rim(-0.05, 0); // under the ground
    const bands = [];
    for (let k = 0; k < g.bands; k++) {
      const mid = (k + 0.75) * storey, half = (storey * g.fill * (k === g.bands - 1 ? 1.35 : 1)) / 2;
      bands.push([rim(mid - half, k + 1, mid), rim(mid + half, k + 1, mid)]);
    }
    rim(1, g.bands + 1); // an open frame above the last band: it is not finished growing

    for (const [k, [low, high]] of bands.entries()) {
      const tone = rng.range(-0.12, 0.12), lit = rng.chance(0.28) ? 0.4 : 0, gap = rng.chance(0.4) ? rng.int(0, N - 1) : -1; // now and then a side is left open
      let run = 0;
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N, A = rims[low], B = rims[high], [a, b, c, e] = [A.at[i].p, A.at[j].p, B.at[i].p, B.at[j].p], long = a.distanceTo(b), facet = rng.range(-0.12, 0.12), slope = rng.range(-0.2, 0.2);
        if (i !== gap) {
          n.crossVectors(d.subVectors(c, a), u.subVectors(b, a)).normalize();
          const start = mb.count, y0 = a.y, y1 = c.y, up = k / g.bands;
          // Light lies on each side as on paper: it runs out evenly from one corner to the other.
          const paint = (h, v) => [SHELL(0.34 + lit * 0.7 + tone + facet + 0.34 * (v - 0.5) + slope * h), LINING(0.5 + tone + facet - 0.42 * (v - 0.5) - slope * h + 0.1 * up)].map((x) => x.clone());
          for (const [r, y, v, l, m] of [[A, y0, 0, a, b], [B, y1, 1, c, e]]) { put(r, i, l, n, ...paint(-1, v), run, y); put(r, j, m, n, ...paint(1, v), run + long, y); }
          mb.idx.push(start, start + 2, start + 1, start + 1, start + 2, start + 3); mb.grids.push({ start, rows: 2, row: 2 });
        }
        run += long;
      }
    }
    for (let r = 0; r < rims.length; r++) for (let i = 0; i < N; i++) {
      if (r > 0) string(r, i, r, (i + 1) % N, WIRE, wire * 0.8);
      // The wires run on over the bands at a few corners only: the others show between them, as if they passed behind.
      if (r < rims.length - 1 && (r % 2 === 0 || OVER.includes(i))) string(r, i, r + 1, i, i === 3 || i === 8 ? VEIN : WIRE);
    }
    // A few long wires cross the inside from corner to far corner.
    for (let k = rng.int(0, 1); k + 2 < g.bands; k += rng.int(2, 3)) { const i = rng.int(0, N - 1); string(bands[k][1], i, bands[k + 2][0], (i + 4 + rng.int(0, 2)) % N, k % 2 ? VEIN : WIRE, wire * 0.7); }
    mb.hinge = [0, 0, 0, 0];
  }
}
