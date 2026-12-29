import { Color, Vector3 } from 'three';
import { TreeSpecies } from '../TreeSpecies.js';
import { MeshBuilder } from '../MeshBuilder.js';
import { run } from '../running.js';
import { gradient, C } from '../../core/color.js';
import { TAU, smoothstep, plateau, lerp, grade } from '../../core/math.js';

const CORAL = gradient([[0, '#d93a14'], [0.4, '#f4501c'], [0.75, '#ff7a35'], [1, '#ffb27a']], 0.72);
const WHITE = C('#f4e6ee', 0.75), RIM = C('#ffae78', 0.76), HOLLOW = C('#d2401c', 0.72);
const CROSS = 0.04; // how steeply their rims pass through each other there
const LAP = 0.13; // how far joined rings lie over one another, in steps from one to the next

/**
 * Closed rings set one against the next, after the artist's printed model and pictures: thin bands,
 * each a crescent, broad on one flank and narrow on the other, and each tilted another way. The broad
 * flanks lap over one another and are joined there; the narrow ones fan out. Low arches at the root,
 * then a rising curve, and a basket of wide rings at the crown. The rings stand still, but their
 * shape runs round them: broad flanks, tilts and joints travel along the rims (running.js). (The id is from when it was one helix.)
 */
export class HelicalRibbon extends TreeSpecies {
  id = 'helical'; label = 'Joined rings'; swatch = '#ff6428'; share = 0.95;
  motion = { coil: 0.08, twist: 0.03 };
  replanned = true; // drawn with softer flanks than it is planted by, for two waves to follow them (running.js) and no tree to move
  shading = { marks: 1, sway: 1, streak: 0.02, glow: 0.3, night: 1 };

  constructor() {
    super({
      radius: { min: 8, max: 14.5 },
      flare: { min: 1.05, max: 1.75 },     // size of the rings at the crown beside those at the root
      length: { min: 34, max: 70 },
      rise: { min: 8, max: 54, weight: 1.6 },
      arch: { min: 1.5, max: 2.8 },        // how long it stays low before it climbs
      bow: { min: -14, max: 14 },
      ribbon: { min: 0.38, max: 0.56 },    // from one ring to the next, beside their radius
      body: { min: 0.011, max: 0.018 },    // thickness of a band beside the radius
      peak: { min: 0, max: 0.6 },          // 0 = round rings, 1 = pointed arches
      turn: { min: 0.07, max: 0.15 },      // how far a rim swings out on one side and in on the other
      tilt: { min: 0.22, max: 0.42 },       // how far the rings lean this way and that, in steps from one to the next
      open: { min: 0.62, max: 0.8 },      // how much of its breadth a ring loses on its narrow flank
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
  }

  build(g, rng, detail, mb) {
    const n = grade(24, 38, detail), columns = grade(1, 2, detail), { count, at } = this.#steps(g), tone = new Color();
    // A seam between two rings: which way it leans, and about which angle the two are joined.
    const heading = rng.range(0, TAU), turning = rng.chance(0.5) ? 1 : -1;
    const seams = Array.from({ length: count + 1 }, (_, k) => ({ lean: heading + turning * k * 2 + rng.range(-0.3, 0.3), join: heading + turning * k * 1.7 + rng.range(-0.4, 0.4), tint: rng.range(-0.08, 0.08), white: rng.next() }));
    /** Seam k at angle th: how far along the axis (in rings), how far out (beside the radius), and how far it is parted, 0 to 1, and which rim lies outside. */
    const seam = (k, th, gone) => { // `gone`: how far the shape has run round the rings
      const lean = seams[k].lean + gone, join = seams[k].join + gone;
      return [k + g.tilt * Math.cos(th - lean), 1 + g.turn * Math.cos(th - lean - 1.2), mb.planning ? smoothstep(0.02, 0.5, 0.5 - 0.5 * Math.cos(th - join)) : 1 - (0.5 + 0.5 * Math.cos(th - join)) ** 2, CROSS * Math.sin(th - join)];
    };
    for (let k = 0; k < count; k++) {
      const s = at(k + 0.5), thick = g.body * this.#girth(g, s);
      run(mb, () => new MeshBuilder(), (mb, angle) => {
        const rows = [], gone = turning * angle;
        for (let i = 0; i <= n; i++) {
          const th = Math.PI + ((i % n) / n) * TAU, [q0, r0, apart0, lift0] = seam(k, th, gone), [q1, r1, apart1, lift1] = seam(k + 1, th, gone), slim = g.open * 0.5;
          // Where two are joined, their rims lap and pass through each other along one clean line: lying flat on one another, they would flicker.
          const from = lerp(q0 - LAP, lerp(q0, q1, slim), apart0), to = lerp(q1 + LAP, lerp(q1, q0, slim), apart1);
          const front = this.#place(g, at(from), th, r0 + lerp(lift0, 0.07, apart0)), back = this.#place(g, at(to), th, r1 - lerp(lift1, 0.07, apart1));
          rows.push({ p: front.clone().add(back).multiplyScalar(0.5), across: back.sub(front), thick });
        }
        rows.forEach((o, i) => {
          o.width = o.across.length(); o.across.divideScalar(o.width);
          o.along = new Vector3().subVectors(rows[(i % n) + 1].p, rows[(i + n - 1) % n].p); o.along.addScaledVector(o.across, -o.along.dot(o.across)).normalize();
          o.out = new Vector3().crossVectors(o.along, o.across);
        });
        // The first arches are white, and now and then one farther up, or only its hollow.
        const { tint, white } = seams[k], first = smoothstep(0.24, 0.06, s) * smoothstep(0.1, 0.4, g.whiteness), pale = Math.max(first, white < g.whiteness * 0.16 ? 0.95 : 0) * 0.95, lining = Math.max(pale, white > 1 - g.whiteness * 0.45 ? 0.85 : 0);
        mb.band(rows, (u, v, face) => {
          const top = -Math.cos(u * TAU);
          if (face === 'edge') return tone.copy(RIM).lerp(WHITE, pale);
          if (face === 'inner') return tone.copy(HOLLOW).lerp(CORAL(0.85), 0.5 + 0.3 * top + 0.2 * v * v).lerp(WHITE, lining);
          return CORAL(0.38 + tint + 0.34 * top + 0.08 * v, tone).lerp(WHITE, pale);
        }, { columns, crown: 0.03, tip: 0.25 * s, from: k * 57, closed: true });
      });
    }
  }

  /** How many rings there is room for, and where along the axis each seam lies: evenly along its real course, beside the size of the rings. */
  #steps(g) {
    const P = 64, sum = [0];
    for (let i = 1; i <= P; i++) {
      const s = i / P, y = g.rise * (Math.pow(s, g.arch) - Math.pow(s - 1 / P, g.arch));
      sum.push(sum[i - 1] + Math.hypot(g.length / P, y) / this.#girth(g, s));
    }
    const count = Math.min(16, Math.max(5, Math.round(sum[P] / g.ribbon)));
    const at = (q) => {
      const want = (q / count) * sum[P];
      let i = 1;
      while (i < P && sum[i] < want) i++;
      return (i - 1 + (want - sum[i - 1]) / (sum[i] - sum[i - 1])) / P;
    };
    return { count, at };
  }

  #girth(g, s) { return g.radius * lerp(1, g.flare, s); }

  /** The point at angle `th` of the ring at `s`, 0 at the root and 1 at the crown; `out` = 1 on its plain outline. */
  #place(g, s, th, out) {
    const cos = Math.cos(th), at = Math.max(0, s), dy = (g.rise * g.arch * Math.pow(Math.max(at, 1e-3), g.arch - 1)) / g.length, R = this.#girth(g, s);
    const ax = new Vector3(1, dy, ((g.bow * Math.PI) / g.length) * Math.cos(Math.PI * s)).normalize();
    const side = new Vector3(0, 0, 1).addScaledVector(ax, -ax.z).normalize(), up = new Vector3().crossVectors(side, ax);
    // The flanks lean in to a point overhead.
    return new Vector3(g.length * (s - 0.12), g.rise * Math.pow(at, g.arch), g.bow * Math.sin(Math.PI * s))
      .addScaledVector(up, R * out * (cos + g.peak * 0.3 * Math.max(0, cos) ** 5))
      .addScaledVector(side, R * out * Math.sin(th) * (1 - g.peak * 0.2 * (cos + 0.25)))
      .addScaledVector(ax, R * 0.2 * cos);
  }
}
