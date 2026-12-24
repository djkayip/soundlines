import { Vector3 } from 'three';
import { TreeSpecies } from '../TreeSpecies.js';
import { gradient, C } from '../../core/color.js';
import { TAU, smoothstep, plateau, lerp, grade } from '../../core/math.js';

const CORAL = gradient([[0, '#d93a14'], [0.4, '#f4501c'], [0.75, '#ff7a35'], [1, '#ffb27a']], 0.72);
const WHITE = C('#f4e6ee', 0.75), PEACH = C('#ff9a5e', 0.75);

/** Broad ribbons coiling along a rising axis: arches at the root, a basket at the crown. */
export class HelicalRibbon extends TreeSpecies {
  id = 'helical'; label = 'Helical ribbon'; swatch = '#ff6428'; share = 0.95;
  motion = { coil: 0.1, twist: 0.03 };
  shading = { marks: 1, sway: 1, streak: 0.02, glow: 0.3, night: 1 };

  constructor() {
    super({
      radius: { min: 8, max: 17 },
      flare: { min: 1.05, max: 1.9 },
      coils: { min: 4, max: 8.5 },
      length: { min: 34, max: 74 },
      rise: { min: 0, max: 48, weight: 1.6 },
      arch: { min: 1.2, max: 2.6 },
      bow: { min: -14, max: 14 },
      ribbon: { min: 3.4, max: 7 },
      strands: { min: 1, max: 3, int: true },
      whiteness: { min: 0.05, max: 0.85 },
    });
  }

  suitability(s) {
    if (s.mountain) return 0;
    return plateau(16, 40, 130, 330, s.track) * (0.25 + 0.75 * smoothstep(-0.2, 0.5, s.grove)) * (1 - s.slope * 1.5);
  }

  adapt(g, site, rng) {
    super.adapt(g, site, rng);
    // Close to the path trees stay low and arch over; away from it they climb.
    g.rise *= 0.5 + 0.8 * smoothstep(20, 110, site.track);
    g.coils += site.slope * 3;
  }

  build(g, rng, detail, mb) {
    const per = grade(14, 34, detail), across = grade(1, 3, detail);
    for (let strand = 0; strand < g.strands; strand++) {
      const phase = (strand / g.strands) * TAU + rng.range(-0.3, 0.3), rk = 1 - strand * 0.1;
      const n = Math.round(g.coils * per), pts = [], out = [], axis = [];
      for (let i = 0; i <= n; i++) {
        const s = i / n, th = phase + s * g.coils * TAU;
        const y = g.rise * Math.pow(s, g.arch), dy = (g.rise * g.arch * Math.pow(Math.max(s, 1e-3), g.arch - 1)) / g.length;
        const ax = new Vector3(1, dy, ((g.bow * Math.PI) / g.length) * Math.cos(Math.PI * s)).normalize();
        const side = new Vector3(0, 0, 1).addScaledVector(ax, -ax.z).normalize(), up = new Vector3().crossVectors(side, ax);
        const R = g.radius * rk * lerp(0.72, g.flare, s) * (1 - 0.35 * smoothstep(0.86, 1, s));
        const radial = up.multiplyScalar(Math.cos(th)).addScaledVector(side, Math.sin(th));
        // Loops rake forward so each reads as a crescent rather than a flat hoop.
        pts.push(new Vector3(g.length * (s - 0.12), y, g.bow * Math.sin(Math.PI * s))
          .addScaledVector(radial, R).addScaledVector(ax, R * 0.32 * Math.cos(th)));
        out.push(radial); axis.push(ax);
      }
      const front = [CORAL(0), CORAL(0)];
      mb.ribbon(pts, (i) => axis[i],
        (u) => g.ribbon * (0.5 + 0.35 * (1 + Math.cos(phase + u * g.coils * TAU))) * smoothstep(0, 0.03, u) * smoothstep(1, 0.96, u) * lerp(0.8, 1.25, u),
        (u, v) => {
          const th = phase + u * g.coils * TAU;
          CORAL(0.42 + 0.3 * Math.cos(th) + 0.16 * v + 0.12 * Math.sin(u * 9 + phase), front[0]);
          const pale = g.whiteness * (smoothstep(0.34, 0.05, u) + 0.35 * smoothstep(0.55, 1, Math.sin(th * 0.5 + phase)));
          front[0].lerp(WHITE, Math.min(0.95, pale));
          front[1].copy(PEACH).lerp(WHITE, 0.95 * g.whiteness ** 1.6 * (1 - 0.5 * u)).lerp(CORAL(0.6), 0.35 * u);
          return front;
        },
        { across, cup: 0.12, outward: (i) => out[i], tip: (u) => 0.25 * u });
    }
  }
}
