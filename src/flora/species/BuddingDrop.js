import { Matrix4, Quaternion, Vector3 } from 'three';
import { TreeSpecies } from '../TreeSpecies.js';
import { C } from '../../core/color.js';
import { smoothstep, lerp, grade } from '../../core/math.js';
import { carry, dropHinge, pack } from '../swell.js';

const pal = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, C(v, 0.76)]));
const PALETTES = [
  pal({ tip: '#f2b154', body: '#fdf0bd', crown: '#fffbe6', seam: '#eda24a' }), // lemon cream, honey in the seams
  pal({ tip: '#6cb892', body: '#d9f2cc', crown: '#f2fbe4', seam: '#5aa98e' }), // celadon
  pal({ tip: '#f08a6c', body: '#ffdcc4', crown: '#fff0e2', seam: '#e67866' }), // apricot
];
const UP = new Vector3(0, 1, 0), BREATH = 0.2;

/**
 * Drops that bud from drops, after a model the artist printed: each is a ball drawn out into a point by a
 * straight cone, set with that point on the shoulder of the one before, leaning the other way and larger.
 * What sets one tree apart from another is the order in which it buds: how many times, by how much each
 * outgrows the last and where that stops (`peak`), how far round it turns each time (from a zigzag to a
 * spiral), how far down the shoulder it sits (from a string of beads to a cluster pressed flank to flank),
 * how pointed and how leaning; whether the chain forks, and how many shoots stand on it.
 * A breath climbs the chain (`swell.js`), and the shoots come out of their drops and draw back into them.
 */
export class BuddingDrop extends TreeSpecies {
  id = 'drop'; label = 'Budding drops'; swatch = '#ffc684'; share = 0; archetypes = 12;
  late = true;
  motion = { twist: 0.1 };
  shading = { marks: 5, sway: 0.7, streak: 0, glow: 0.34, fill: 0.03, night: 0.58 };

  constructor() {
    super({
      height: { min: 24, max: 64 },
      buds: { min: 4, max: 10, int: true, weight: 1.4 },
      growth: { min: 1.14, max: 1.7, weight: 1.3 },
      peak: { min: 0.55, max: 1.25, weight: 1.2 }, // where up the chain the largest is; from 1 on, at its very end
      turn: { min: 2.0, max: 3.8, weight: 1.2 },   // radians from one bud to the next
      press: { min: 0.75, max: 1.75, weight: 1.4 }, // radians down the shoulder
      lean: { min: 0.5, max: 1.05, weight: 1.2 },
      point: { min: 1.14, max: 1.75, weight: 1.3 }, // from the point to the middle of the ball, in radii
      fork: { min: 0, max: 1 },
      shoots: { min: 0, max: 3, int: true },
      tint: { min: 0, max: 2, int: true, weight: 1.5 },
    });
  }

  suitability() { return 0; }

  /** By water it buds freely and round; on slopes it leans and reaches; near stations the chains are longest. */
  adapt(g, site, rng) {
    super.adapt(g, site, rng);
    const wet = 1 - smoothstep(20, 130, site.water);
    g.shoots += wet * 1.5; g.point -= wet * 0.25; g.press += wet * 0.3;
    g.lean += site.slope * 0.4; g.point += site.slope * 0.5;
    g.buds += (site.hub - 0.4) * 2.5; g.height *= 0.85 + 0.4 * site.hub;
    const r = rng.next(); g.tint = r < 0.16 + 0.3 * wet ? 1 : r > 0.84 ? 2 : 0;
  }

  /** Where every drop stands, how large it is and what it grew from. */
  #chain(g, rng) {
    const drops = [], heading = rng.next() * 6.283, side = (a) => new Vector3(Math.cos(a), 0, Math.sin(a));
    const bud = (from, R, a, press, k, swell, lean = g.lean) => {
      const at = from ? from.c.clone().addScaledVector(UP, Math.cos(press) * from.R * 0.9).addScaledVector(side(a), Math.sin(press) * from.R * 0.9) : new Vector3(0, -0.35 * R, 0);
      const out = side(a).multiplyScalar(Math.sin(lean)).addScaledVector(new Vector3(at.x, 0, at.z), -0.035 / R), d = { from, R, at, k, swell }; // the chain keeps its balance over the root
      for (let n = 0; ; n++) {
        d.up = out.clone().clampLength(0, 0.84); d.up.y = Math.sqrt(1 - d.up.lengthSq()); d.c = at.clone().addScaledVector(d.up, R * g.point);
        const near = drops.find((o) => o.c.distanceTo(d.c) < 0.8 * (o.R + R));
        if (!near || n > 7) break;
        out.add(new Vector3(d.c.x - near.c.x, 0, d.c.z - near.c.z).normalize().multiplyScalar(0.14)); // flanks may press together, but not sink into each other
      }
      return d;
    };
    const run = (from, first, count, growth, start, k0, turn, peak) => {
      let d = from, R = first;
      for (let i = 0; i < count; i++) {
        d = bud(d, R, start + i * turn + rng.range(-0.16, 0.16), g.press * rng.range(0.8, 1.15), k0 + i, BREATH, g.lean * rng.range(0.75, 1.2));
        drops.push(d); R *= i + 1 <= peak * (count - 1) ? growth : 1 / rng.range(1.3, 1.6);
      }
    };
    // It always begins with a small drop and ends far larger, however many lie between.
    const steps = g.buds - 1, growth = Math.max(3.4 ** (1 / Math.max(1, steps * Math.min(1, g.peak))), Math.min(g.growth, 17 ** (1 / steps)));
    run(null, 1, g.buds, growth, heading, 0, g.turn, g.peak);
    const main = drops.length, share = rng.range(0.42, 0.62), split = rng.range(0.35, 0.65), arms = rng.int(2, 4);
    if (g.fork > 0.62 && g.buds > 4) { const m = Math.floor(main * split); run(drops[m], drops[m].R * share, arms, Math.min(1.35, growth), heading + (m + 1) * g.turn + Math.PI, m + 1, -g.turn, 1); }
    // Shoots come out of the seams, beside the point where the next drop sits: anywhere else they look like the features of a face.
    const seams = drops.slice(Math.floor(main / 3), main - 1).map((d) => drops.indexOf(d));
    for (let n = 0; n < g.shoots && seams.length; n++) {
      const [i] = seams.splice(rng.int(0, seams.length - 1), 1), // one to a seam: two would stand up like ears
        from = drops[i], next = drops[i + 1], to = Math.atan2(next.at.z - from.c.z, next.at.x - from.c.x), R = from.R * rng.range(0.17, 0.3);
      let best = null, most = -1e9;
      for (let e = 0; e < 7; e++) {
        const d = bud(from, R, to + rng.sign() * rng.range(0.7, 1.5), rng.range(0.5, 1.3), from.k + 1, rng.range(0.45, 0.7), rng.range(0.4, 0.85)), room = Math.min(...drops.filter((o) => o !== from).map((o) => o.c.distanceTo(d.c) - o.R - R * (o === next ? 0.6 : 1.4)));
        if (room > most) { most = room; best = d; }
      }
      if (most > 0) drops.push(best);
    }
    const top = Math.max(...drops.map((d) => d.c.y + d.R)), scale = g.height / top;
    for (const d of drops) { d.R *= scale; d.at.multiplyScalar(scale); d.c.multiplyScalar(scale); }
    for (const d of drops) d.way = d.from ? carry(d.from.way, d.at.clone().sub(d.from.at), d.from.k, d.from.swell, d.from.up) : [new Vector3(), new Vector3()];
    return drops;
  }

  build(g, rng, detail, mb) {
    const p = PALETTES[g.tint], drops = this.#chain(g, rng), largest = Math.max(...drops.map((d) => d.R)), D = g.point, low = Math.asin(1 / D), fine = grade(14, 44, detail);
    const M = new Matrix4(), v = new Vector3(), tone = p.body.clone();
    for (const d of drops) {
      const share = Math.sqrt(d.R / largest), seg = Math.max(10, Math.round(fine * share)), rows = Math.max(5, Math.round(seg * 0.36)), rings = [];
      // The cone, straight from its point to where it touches the ball; then the ball.
      for (const t of [0, 0.3, 0.65]) rings.push([Math.cos(low) * t, (D - 1 / D) * t, tone.copy(p.tip).lerp(p.body, smoothstep(0, 0.9, t * 0.75)).clone()]);
      const ball = (a, col) => rings.push([Math.max(0, Math.cos(a)), D + Math.sin(a), col.clone()]), last = 1.42;
      for (let i = 0; i <= rows; i++) { const a = lerp(-low, last, i / rows); ball(a, tone.copy(p.tip).lerp(p.body, lerp(0.8, 1, smoothstep(0, 0.35, i / rows))).lerp(p.crown, smoothstep(0.45, 1, i / rows))); }
      ball(Math.PI / 2, p.crown);
      const start = mb.count;
      mb.hinge = dropHinge(d.at, d.k, d.swell);
      mb.lathe(rings, seg, M.compose(d.at, new Quaternion().setFromUnitVectors(UP, d.up), new Vector3(d.R, d.R, d.R)));
      const way = pack(d.way);
      for (let i = start; i < mb.count; i++) {
        mb.st[i * 2] = d.up.x; mb.st[i * 2 + 1] = d.up.z;
        for (let c = 0; c < 3; c++) mb.back[i * 3 + c] = way[c];
        // Where drops press together the colour deepens, as light does that has passed through both.
        v.fromArray(mb.pos, i * 3); let close = 0;
        for (const o of drops) if (o !== d) close = Math.max(close, 1 - smoothstep(0, 0.5 * Math.min(o.R, d.R), v.distanceTo(o.c) - o.R));
        if (close > 0) { tone.fromArray(mb.front, i * 3).lerp(p.seam, close * 0.7); tone.toArray(mb.front, i * 3); }
      }
    }
    mb.hinge = [0, 0, 0, 0];
  }
}
