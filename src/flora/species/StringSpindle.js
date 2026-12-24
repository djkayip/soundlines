import { Vector3 } from 'three';
import { TreeSpecies } from '../TreeSpecies.js';
import { gradient } from '../../core/color.js';
import { TAU, smoothstep, plateau, lerp } from '../../core/math.js';

const STRING = gradient([[0, '#3576cc'], [0.5, '#74aeea'], [1, '#d6e9fb']], 0.76);

/** Supporting species: strung hyperboloids, a harp grown on the foothills. */
export class StringSpindle extends TreeSpecies {
  id = 'spindle'; label = 'String spindle'; swatch = '#6f92e6'; share = 0.32; archetypes = 8;
  motion = { twist: 0.42, pulse: 0.05 };
  shading = { sway: 1.1, streak: 0, glow: 0.5, night: 1.25 };

  constructor() {
    super({
      height: { min: 34, max: 72 },
      cells: { min: 3, max: 6, int: true, weight: 1.4 },
      radius: { min: 5, max: 12 },
      strings: { min: 22, max: 40, int: true },
      shear: { min: 0.8, max: 2.4 },
      swell: { min: 0.3, max: 1.2 },
    });
  }

  suitability(s) {
    return smoothstep(40, 80, s.track) * smoothstep(0.1, 0.6, s.grove) * plateau(13, 44, 265, 570, s.elevation) * (1 - s.slope * 0.7) * (s.mountain ? 0.8 : 1);
  }

  build(g, rng, detail, mb) {
    const n = Math.round(g.strings * lerp(0.5, 1, detail)), w = Math.max(0.12, lerp(0.5, 0.26, detail)), rings = [];
    for (let i = 0; i <= g.cells; i++) {
      const t = i / g.cells, r = i === g.cells ? 0.05 : i === 0 ? 0.35 : (i % 2 ? 1 : 0.24) * (1 + g.swell * Math.sin(t * 5 + 1) * 0.5) * (1 - t * 0.35);
      rings.push([r * g.radius, g.height * Math.pow(t, 0.9), rng.range(0, TAU)]);
    }
    const cols = [0, 0.33, 0.66, 1].map((t) => [STRING(t * 0.7), STRING(t * 0.7 + 0.2)]);
    for (let i = 0; i < g.cells; i++) for (const dir of [-1, 1]) for (let s = 0; s < n; s++) {
      const [r0, y0] = rings[i], [r1, y1] = rings[i + 1], a = (s / n) * TAU, b = a + dir * g.shear;
      const p = new Vector3(Math.cos(a) * r0, y0, Math.sin(a) * r0), q = new Vector3(Math.cos(b) * r1, y1, Math.sin(b) * r1);
      const m = (a + b) / 2, side = new Vector3(-Math.sin(m), 0, Math.cos(m)), c = cols[(s + i) % 4];
      mb.ribbon([p, q], () => side, () => w, () => c);
    }
  }
}
