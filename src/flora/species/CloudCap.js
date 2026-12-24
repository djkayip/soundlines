import { Matrix4, Vector3, Quaternion, Euler } from 'three';
import { TreeSpecies } from '../TreeSpecies.js';
import { gradient } from '../../core/color.js';
import { smoothstep, plateau, lerp, grade } from '../../core/math.js';

const BLUE = gradient([[0, '#2f6fa8'], [0.3, '#5f9fcb'], [0.6, '#97c4e2'], [0.85, '#c3dcf0'], [1, '#ecf4fb']], 0.74);
const TEAL = gradient([[0, '#0f6f8e'], [0.3, '#2597b4'], [0.6, '#5fc1d3'], [0.85, '#a4e0e6'], [1, '#e2f7f5']], 0.74);

/** Supporting species: heavy folded blue domes, like a cabbage crossed with a cumulus. */
export class CloudCap extends TreeSpecies {
  id = 'cap'; label = 'Folded cloud-cap'; swatch = '#8fc3e0'; share = 0.5; archetypes = 9;
  motion = { pulse: 0.085 };
  shading = { marks: 3, sway: 0.9, streak: 0.06, glow: 0.15, fill: 0.14, night: 0.75 };

  constructor() {
    super({
      radius: { min: 10, max: 20 },
      caps: { min: 1, max: 3, int: true, weight: 1.3 },
      lobes: { min: 3, max: 7, int: true },
      fold: { min: 0.05, max: 0.2 },
      squash: { min: 0.55, max: 1 },
      stem: { min: 0.3, max: 0.9 },
      teal: { min: 0, max: 1 },
    });
  }

  suitability(s) {
    return (s.mountain ? 0.25 : 1) * smoothstep(28, 55, s.track) * smoothstep(0.05, 0.55, s.grove) * (0.4 + 0.6 * plateau(18, 52, 175, 400, s.elevation)) * (1 - s.slope);
  }

  adapt(g, site, rng) {
    super.adapt(g, site, rng);
    g.squash -= site.slope * 0.4;
    g.teal += site.water < 80 ? 0.35 : -0.15;
  }

  build(g, rng, detail, mb) {
    const seg = grade(14, 36, detail), paint = (t) => BLUE(t).lerp(TEAL(t), g.teal), M = new Matrix4(), q = new Quaternion();
    const R = g.radius, H = R * g.stem;
    M.identity();
    mb.rock(new Vector3(), 1);
    mb.lathe([[R * 0.42, -1, paint(0.35)], [R * 0.4, H * 0.12, paint(0.55)], [R * 0.2, H * 0.4, paint(0.4)], [R * 0.17, H * 0.8, paint(0.2)], [R * 0.4, H * 1.35, paint(0.1)]], grade(8, 18, detail), M);
    for (let c = 0; c < g.caps; c++) {
      const k = lerp(1, 0.66, c / 3), r = R * k, y = H + c * R * 0.42 * g.squash;
      const p1 = rng.next() * 6.28, p2 = rng.next() * 6.28, rings = [], N = grade(7, 16, detail);
      // Curled lip, then the dome.
      rings.push([r * 0.5, r * 0.16, paint(0.02)], [r * 0.82, r * 0.02, paint(0.08)], [r * 0.97, -r * 0.06, paint(0.25)]);
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 0.5;
        rings.push([r * 1.03 * Math.pow(Math.cos(a), 0.72), r * g.squash * Math.sin(a), paint(0.34 + 0.6 * Math.sin(a) + 0.05 * Math.sin(i * 1.7))]);
      }
      const off = rng.range(-0.14, 0.14) * R;
      M.compose(new Vector3(off * c, y, -off * c), q.setFromEuler(new Euler(rng.range(-0.16, 0.16), 0, rng.range(-0.16, 0.16))), new Vector3(1, 1, 1));
      mb.rock(new Vector3(off * c, y, -off * c), c + 1, 0.11 + 0.04 * c); // each fold nods on the one below
      mb.lathe(rings, seg, M, {
        tip: 0.1,
        shape: (th, i) => 1 + (g.fold * Math.abs(Math.sin((th * g.lobes) / 2 + p1)) - g.fold * 0.5 + 0.05 * Math.sin(th * 2 + p2)) * (1 - (i / rings.length) * 0.75),
      });
    }
  }
}
