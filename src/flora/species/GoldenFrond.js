import { Vector3, Color } from 'three';
import { TreeSpecies } from '../TreeSpecies.js';
import { gradient } from '../../core/color.js';
import { smoothstep, plateau, lerp, grade } from '../../core/math.js';

const GOLD = gradient([[0, '#8f4a08'], [0.25, '#c4720a'], [0.5, '#e6960e'], [0.75, '#f7b314'], [0.93, '#fcc52a'], [1, '#ffe694']], 0.76);

/** Stacked brushstrokes of long blades, all swept the way the wind blows. */
export class GoldenFrond extends TreeSpecies {
  id = 'frond'; label = 'Windswept golden frond'; swatch = '#f5b21a'; share = 1.5;
  motion = { twist: 0.06 };
  shading = { marks: 2, sway: 2.6, streak: 0.24, glow: 0.45, night: 1 };
  windAligned = true;

  constructor() {
    super({
      height: { min: 34, max: 76 },
      clumps: { min: 5, max: 10, int: true, weight: 1.4 },
      drift: { min: 0.05, max: 0.55 },     // how far the stack leans downwind
      arc: { min: 1.55, max: 2.35 },       // radians swept by each stroke
      frond: { min: 12, max: 22 },
      blades: { min: 12, max: 20, int: true },
      ragged: { min: 0.12, max: 0.42 },
      taper: { min: 0.35, max: 0.8 },
    });
  }

  suitability(s) {
    if (s.mountain) return 0;
    const damp = Math.max(plateau(6, 16, 90, 260, s.water), 0.4 * plateau(20, 40, 160, 340, s.track));
    return damp * smoothstep(20, 40, s.track) * (0.15 + 0.85 * smoothstep(-0.2, 0.45, s.grove)) * (1 - 0.8 * s.hub);
  }

  adapt(g, site, rng) {
    super.adapt(g, site, rng);
    // Wetter ground: denser, taller. Exposed ground: thin and swept.
    const wet = 1 - smoothstep(10, 120, site.water);
    g.height *= 0.9 + 0.22 * wet;
    g.blades += wet * 3;
    g.drift += 0.12 * Math.min(1, Math.max(0, site.elevation) / 130);
  }

  build(g, rng, detail, mb) {
    const seg = grade(4, 9, detail), shells = detail > 0.6 ? 2 : 1, blades = Math.round(g.blades * lerp(0.55, 1, detail));
    const fatten = detail > 1 ? 1 / lerp(0.55, 1, detail) ** 0.5 : lerp(1.7, 1, detail);
    for (let c = 0; c < g.clumps; c++) {
      const t = c / (g.clumps - 1), size = g.frond * lerp(1.12, 1.12 * g.taper + 0.2, t) * rng.range(0.88, 1.12);
      const cy = lerp(size * 0.42, g.height - size * 0.5, Math.pow(t, 0.92));
      const cx = g.drift * g.height * t * t + Math.sin(c * 2.1) * size * 0.12, cz = rng.range(-0.14, 0.14) * size;
      const yaw = rng.range(-0.3, 0.3), cs = Math.cos(yaw), sn = Math.sin(yaw), tilt = rng.range(-0.12, 0.2) + t * 0.12;
      for (let sh = 0; sh < shells; sh++) {
        const k = 1 - sh * 0.24;
        for (let b = 0; b < blades; b++) {
          const q = ((b + rng.range(-0.3, 0.3)) / (blades - 1)) * 2 - 1, phi = q * 1.32;
          const a0 = -0.3 + rng.range(-g.ragged, g.ragged) - (1 - Math.abs(q)) * 0.25, a1 = g.arc * (1 - 0.18 * Math.abs(q)) + rng.range(-g.ragged, g.ragged) * 1.3;
          const pts = [], out = [];
          for (let i = 0; i <= seg; i++) {
            const a = lerp(a0, a1, i / seg), x = -Math.cos(a), y = Math.sin(a) * Math.cos(phi) * 0.78, z = Math.sin(phi) * (0.4 + 0.16 * Math.sin(Math.max(0, a)));
            const X = x * cs - z * sn, Z = x * sn + z * cs;
            pts.push(new Vector3(cx + X * size * k, cy + (y + x * tilt) * size * k, cz + Z * size * k));
            out.push(new Vector3(-Math.cos(a) * 0.5, Math.sin(a) * Math.cos(phi) + 0.25, Math.sin(phi)));
          }
          const w = size * k * rng.range(0.14, 0.25) * fatten, tone = rng.range(-0.1, 0.1) - sh * 0.24, col = [new Color(), new Color()];
          mb.ribbon(pts, (i) => new Vector3(-sn * Math.cos(phi), -Math.sin(phi), cs * Math.cos(phi)).normalize(),
            (u) => w * Math.pow(smoothstep(0, 0.3, u), 0.8) * Math.pow(smoothstep(1, 0.55, u), 0.75) + 0.02,
            (u) => {
              GOLD(0.3 + 0.5 * smoothstep(0, 0.6, u) + 0.24 * Math.cos(phi) * smoothstep(0.2, 0.55, u) * smoothstep(1, 0.6, u) + tone, col[0]);
              GOLD(0.12 + 0.3 * u + tone * 0.5, col[1]);
              return col;
            },
            { outward: (i) => out[i], tip: (u) => 0.25 + 0.75 * Math.abs(u * 2 - 1) ** 1.5 });
        }
      }
    }
    // Slender stems seen between the strokes.
    for (let i = 0; i < 3; i++) {
      const o = rng.range(-1.6, 1.6), col = [GOLD(0.12), GOLD(0.05)], pts = [];
      for (let j = 0; j <= 7; j++) { const t = j / 7; pts.push(new Vector3(g.drift * g.height * t * t * 0.42 - g.frond * 0.12 + o * (1 - t), g.height * 0.66 * t - 1, o * 0.6)); }
      mb.ribbon(pts, () => new Vector3(0.6, 0, 0.8), (u) => 0.9 * (1 - 0.6 * u), () => col);
    }
  }
}
