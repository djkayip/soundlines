import { Vector3 } from 'three';
import { TreeSpecies } from '../TreeSpecies.js';
import { gradient } from '../../core/color.js';
import { TAU, smoothstep, plateau, lerp } from '../../core/math.js';

const STRING = gradient([[0, '#3576cc'], [0.5, '#74aeea'], [1, '#d6e9fb']], 0.76);

const PRESS = 0.36; // share of its height it gives up when it sinks
const WIND = 1.1;   // radians the crown winds up meanwhile

/** Supporting species: strung facets, a harp grown on the foothills. It sinks, its corners push out, and it winds up as it does. */
export class StringSpindle extends TreeSpecies {
  id = 'spindle'; label = 'String spindle'; swatch = '#6f92e6'; share = 0.32; archetypes = 8;
  motion = { twist: 0.22 }; // on top of the sinking and swelling, `press` in MeshBuilder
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

  /**
   * Every string is one unbroken thread from under the ground to the tip, pulled straight from
   * ring to ring, so that the form is drawn by taut lines and turns a sharp corner at each
   * swelling. Half of them wind one way and half the other.
   */
  build(g, rng, detail, mb) {
    const n = Math.round(g.strings * lerp(0.5, 1, Math.min(1, detail)) * (mb.young ? 0.6 : 1)), wide = Math.max(0.12, lerp(0.5, 0.26, detail)) * (mb.young ? 2.6 : 1), /* a sown one is a few metres tall: with the threads of a tower it could not be seen */ R = g.radius, knots = [];
    for (let i = 0; i <= g.cells; i++) {
      const t = i / g.cells, r = i === g.cells ? 0.03 : i === 0 ? 0.4 : (i % 2 ? 1 : 0.24) * (1 + g.swell * Math.sin(t * 5 + 1) * 0.5) * (1 - t * 0.35);
      knots.push({ r: r * R, y: g.height * Math.pow(t, 0.9), gain: 0 });
    }
    // The threads do not stretch: as the plant sinks, each corner is pushed out by the length they have to spare, and grows sharper.
    const half = Math.PI / n, shear = Math.max(1, Math.round(g.shear / half)) * half, cos = Math.cos(shear), sin = Math.sin(shear); // in half steps, so that the two ways stay evenly spaced at every ring
    for (let i = 1; i < g.cells; i += 2) {
      const k = knots[i]; let out = 0;
      for (const o of [knots[i - 1], knots[i + 1]]) { const spare = (k.y - o.y) ** 2 * (1 - (1 - PRESS) ** 2), c = o.r * cos; out += (c + Math.sqrt((k.r - c) ** 2 + spare)) / 2; }
      k.gain = Math.min(0.95, Math.max(0.2, out / k.r - 1));
    }
    const per = Math.max(4, Math.round(lerp(4, 6, detail))), rows = [{ y: -0.035 * g.height, r: knots[0].r, gain: 0, turn: 0 }];
    for (let i = 0; i < g.cells; i++) {
      const a = knots[i], b = knots[i + 1];
      const along = (q, ra, rb) => [ra * (1 - q) + rb * q * cos, rb * q * sin]; // a point of the straight run between two rings, seen from above
      for (let s = 0; s < per; s++) {
        const q = s / per, [x, z] = along(q, a.r, b.r), r = Math.hypot(x, z), pressed = Math.hypot(...along(q, a.r * (1 + a.gain), b.r * (1 + b.gain)));
        rows.push({ y: lerp(a.y, b.y, q), r, gain: pressed / r - 1, turn: i * shear + Math.atan2(z, x) }); // it stays straight while it is pushed out
      }
    }
    rows.push({ ...knots[g.cells], turn: g.cells * shear });

    const tones = [0, 0.33, 0.66, 1];
    for (const way of [-1, 1]) for (let s = 0; s < n; s++) {
      const start = ((s + (way > 0 ? 0.5 : 0)) / n) * TAU, out = rows.map((k) => new Vector3(Math.cos(start + way * k.turn), 0, Math.sin(start + way * k.turn)));
      const points = rows.map((k, i) => out[i].clone().multiplyScalar(Math.max(0.01, k.r + (way > 0 ? 0.05 : -0.05))).setY(k.y));
      // Width runs level round the form: so a thread is as wide at a corner as beside it, however far the plant has sunk or wound up.
      const side = out.map((o) => new Vector3(-o.z, 0, o.x));
      const tone = tones[s % 4] * 0.62, thin = (u) => { const k = rows[Math.round(u * (rows.length - 1))]; return (wide * lerp(0.6, 1, Math.min(1, k.r / R))) / (1 + k.gain * 0.75); }; // swelling widens the thread too, so it starts out finer there
      mb.press((i) => [rows[i].gain, PRESS, WIND]);
      mb.ribbon(points, (i) => side[i], thin, (u) => [STRING(tone + 0.3 * u), STRING(tone + 0.3 * u + 0.16)], { outward: (i) => out[i] });
    }
    mb.press();
  }
}
