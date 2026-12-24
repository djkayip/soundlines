import { Matrix4, Vector3, Quaternion } from 'three';
import { TreeSpecies } from '../TreeSpecies.js';
import { C } from '../../core/color.js';
import { TAU, smoothstep, lerp, grade } from '../../core/math.js';

const pal = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, C(v, 0.76)]));
const PALETTES = [
  pal({ body: '#fbb3ae', band: '#fff0ec', deep: '#ee8088', under: '#eab0c2', rim: '#ffd9d0' }), // shell pink
  pal({ body: '#f6ecee', band: '#ffd4d2', deep: '#d9c6dc', under: '#ccd0e6', rim: '#fffaf5' }), // chalk white
  pal({ body: '#9fdde6', band: '#eefaf8', deep: '#58bccd', under: '#93c9e0', rim: '#d5f4f2' }), // pale cyan
];

/** Spinning-top towers: dishes joined by hourglass stems, each rocking on its own joint. */
export class StackedDisc extends TreeSpecies {
  id = 'disc'; label = 'Stacked-disc canopy'; swatch = '#ffa8b8'; share = 1.25; archetypes = 16;
  motion = { twist: 0.04 };
  shading = { marks: 4, sway: 0.4, streak: 0.03, glow: 0.12, fill: 0.1, night: 0.62 };

  constructor() {
    super({
      height: { min: 30, max: 86, weight: 1.3 },
      tiers: { min: 3, max: 9, int: true, weight: 1.4 },
      radius: { min: 12, max: 31 },
      alternate: { min: 0.15, max: 0.75 },   // big/small rhythm between tiers
      crown: { min: 0.35, max: 1.15 },       // top disc size relative to base
      tilt: { min: 0.03, max: 0.85, weight: 1.3 },
      waist: { min: 0.07, max: 0.2 },
      wander: { min: 0, max: 0.16 },
      tint: { min: 0, max: 2, int: true, weight: 1.5 },
    });
  }

  suitability(s) {
    if (s.mountain) return 0;
    return (0.08 * smoothstep(0, 0.6, s.grove) + Math.pow(s.hub, 0.8)) * smoothstep(24, 48, s.track) * (1 - s.slope * 1.4);
  }

  adapt(g, site, rng) {
    super.adapt(g, site, rng);
    g.height *= 0.78 + 0.5 * site.hub;         // tallest at the heart of a hub
    g.tiers += (site.hub - 0.5) * 3;
    g.tilt += site.slope * 0.5 - site.hub * 0.08;
    // Pink dominates; cyan collects near water, white on higher ground.
    const r = rng.next();
    g.tint = site.water < 70 && r < 0.45 ? 2 : r < 0.24 + Math.max(0, site.elevation) * 0.0014 ? 1 : r > 0.93 ? 2 : 0;
  }

  build(g, rng, detail, mb) {
    const p = PALETTES[g.tint], seg = detail < 0.3 ? 12 : grade(16, 40, detail), gap = g.height / g.tiers;
    const axis = new Vector3(), q = new Quaternion(), S = new Vector3(), at = new Vector3(0, 0, 0), M = new Matrix4();
    const heading = rng.next() * TAU;

    // Wide striped plate resting on the ground.
    const base = g.radius * rng.range(0.75, 1.05);
    M.compose(new Vector3(0, 0.2, 0), q.identity(), S.set(base, base * 0.6, base));
    mb.lathe([[1, -0.12, p.under], [1, 0.02, p.rim], [0.86, 0.045, p.body], [0.85, 0.045, p.deep], [0.72, 0.06, p.deep], [0.71, 0.06, p.band], [0.5, 0.085, p.body], [0.3, 0.16, p.deep], [0.16, 0.3, p.body], [0.1, 0.5, p.body]], seg, M);

    for (let i = 0; i < g.tiers; i++) {
      const t = (i + 1) / g.tiers;
      const from = at.clone(), ang = heading + i * 2.4;
      at.set(Math.cos(ang) * g.wander * g.radius * t, gap * (i + 1) * rng.range(0.94, 1.04), Math.sin(ang) * g.wander * g.radius * t);
      const big = i % 2 ? 1 : 1 - g.alternate;
      const R = g.radius * lerp(1, g.crown, t) * lerp(big, 1, 0.12) * rng.range(0.88, 1.14);

      // Hourglass stem from the previous tier.
      const stem = at.clone().sub(from), len = stem.length(), w = g.waist * g.radius;
      M.compose(from, q.setFromUnitVectors(new Vector3(0, 1, 0), stem.normalize()), S.set(1, len, 1));
      mb.rock(from, i + 1); // stems breathe with the stack but do not tilt
      mb.lathe([[w * 1.9, 0, p.deep], [w * 1.25, 0.16, p.body], [w * 0.72, 0.42, p.band], [w * 0.8, 0.6, p.body], [w * 1.5, 0.82, p.deep], [w * 2.4, 1, p.under]], grade(8, 16, detail), M);

      // Dish. The tilt grows with height so crowns gesture and bases stay grounded.
      const a = heading + rng.range(-0.7, 0.7) + (rng.chance(0.25) ? Math.PI : 0);
      axis.set(Math.cos(a), 0, Math.sin(a));
      const tilt = g.tilt * (0.35 + 0.9 * t) * rng.range(0.5, 1.25);
      M.compose(at, q.setFromAxisAngle(axis, tilt), S.set(R, R * rng.range(0.85, 1.25), R));
      mb.rock(at, i + 1, 0.115 + 0.13 * t);
      const b1 = rng.range(0.74, 0.86), b2 = b1 - rng.range(0.08, 0.2), b3 = rng.range(0.3, 0.45);
      mb.lathe(detail < 0.3 ? [[0.1, -0.24, p.deep], [0.69, -0.069, p.under], [1, 0, p.rim], [b1, 0.05, p.body], [b2, 0.066, p.band], [b3, 0.1, p.deep], [0.13, 0.2, p.deep], [0, 0.22, p.band]] : [
        [0.1, -0.24, p.deep], [0.3, -0.15, p.under], [0.55, -0.095, p.body], [0.56, -0.094, p.band], [0.68, -0.07, p.band], [0.69, -0.069, p.under], [0.97, -0.025, p.under],
        [1, 0.0, p.rim], [0.975, 0.022, p.rim], [b1, 0.05, p.body], [b1 - 0.01, 0.05, p.band], [b2, 0.066, p.band], [b2 - 0.01, 0.066, p.body],
        [b3, 0.1, p.deep], [b3 - 0.08, 0.112, p.body], [0.17, 0.15, p.band], [0.13, 0.2, p.deep], [0.09, 0.215, p.body], [0, 0.22, p.band],
      ], seg, M);
    }
    // Finial bead: rides on the top dish.
    M.compose(at, q.identity(), S.setScalar(g.radius * 0.16));
    mb.lathe([[0.4, 0.6, p.deep], [1, 1.5, p.body], [0.8, 2.1, p.band], [0.3, 2.6, p.deep], [0.42, 3.4, p.body], [0, 3.8, p.band]], grade(8, 16, detail), M);
  }
}
