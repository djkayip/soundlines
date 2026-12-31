import { Vector3 } from 'three';
import { TreeSpecies } from '../TreeSpecies.js';
import { C } from '../../core/color.js';
import { TAU, smoothstep, lerp } from '../../core/math.js';

const pal = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, C(v, 0.78)]));
/** One family of colour to a tree: the ribs are its deep end, the cells its light one, the inside a shade lighter still, and they pass into each other. */
const PALETTES = [
  pal({ rib: '#3d2596', ridge: '#6a48c8', cell: '#ab8ef6', shade: '#7f60e2', inside: '#d0b8ff', deep: '#8f70ee' }), // violet
  pal({ rib: '#14328c', ridge: '#2a5ed0', cell: '#64a0ff', shade: '#3c78e8', inside: '#a6ccff', deep: '#4f8cf5' }), // cobalt
  pal({ rib: '#0f6484', ridge: '#239aaa', cell: '#56d2c6', shade: '#2ba6b0', inside: '#9cf0dc', deep: '#3fbfc0' }), // turquoise
  pal({ rib: '#b07a18', ridge: '#dcae2c', cell: '#ffe768', shade: '#f0c840', inside: '#fff3a8', deep: '#f7d050' }), // lemon
  pal({ rib: '#56781a', ridge: '#88ae2e', cell: '#d0ec66', shade: '#a6cc46', inside: '#ecf8a8', deep: '#b8dc58' }), // lime
  pal({ rib: '#8e1a78', ridge: '#c93a98', cell: '#f272b4', shade: '#d44aa0', inside: '#ff9ac4', deep: '#e85a9e' }), // magenta, seldom: the valley has enough of red
];
const NONE = { r: 0, g: 0, b: 0 };
/** aHinge.w of a cell: -(CELL + its beat in 64ths of a round). aHinge.xyz = the way a point goes as the cell shuts. */
const CELL = 4194304;

/**
 * A frame of thin upright ribs that opens into a body and gathers again, with slanting cells set into it one by one: after a
 * hanging lantern the artist showed. The ribs are kin to the soundlines on the ground, a bundle of parallel lines: thin
 * plates set on edge that reach far in towards the axis, each in one piece from the ground to the crown, close together where they
 * are gathered, with open air between them where the body begins and ends. Between two neighbours stands a column of cells. Each is a low pyramid of four folded planes that
 * *stands out* from the frame and is cut off at its top by a window, from whose rim
 * walls go down into it, so that it is felt as a body and not as a sheet; its uppermost edge stands off a little farther.
 * The windows open and shut one after another and shine as they open, so that light winds up the body; shut, a small lozenge is left of them.
 * Trees differ in how many ribs and rows there are, which way and how far the cells slant, where the body
 * is widest, in having one body or up to three on one bundle, and in a crown that gathers or opens as a cup.
 */
export class CellLantern extends TreeSpecies {
  id = 'cell'; label = 'Cell lanterns'; swatch = '#9f84f5'; share = 0; archetypes = 10;
  late = true;
  replanned = true; // planted by the points of its first drawing, so that none moved
  tints = ['#9f84f5', '#5c98ff', '#4fd6c8', '#ffe060', '#c8ec5c', '#f272b4']; // what each family sheds as light
  /** Stature, how many in the valley, room in metres, heights, and how far those lean to the small end. From one a metre tall among the shards to one that rises over everything. */
  sizes = [['colossus', 1, 30, [460, 600], 1], ['giant', 5, 28, [215, 390], 1], ['great', 12, 26, [100, 205], 1.3], ['grown', 42, 15, [17, 98], 1.2], ['sapling', 82, 4, [0.9, 17], 1.8]];
  motion = { twist: 0.3, pulse: 0.07 };
  shading = { sway: 0.7, streak: 0, glow: 0.35, night: 0.62 };

  constructor() {
    super({
      height: { min: 34, max: 78 },
      ribs: { min: 9, max: 19, old: 24, int: true, weight: 1.2 },
      rows: { min: 4, max: 9, old: 14, int: true, weight: 1.2 },
      girth: { min: 0.15, max: 0.27, weight: 1.2 }, // radius of the body beside the height
      belly: { min: 0.68, max: 1.5, weight: 1.2 },  // below 1 it is widest low down, above it high up
      slant: { min: -1.8, max: 1.8, weight: 1.3 },  // in rows, from one rib to the next
      window: { min: 0.44, max: 0.74 },
      depth: { min: 0.12, max: 0.42 },
      lift: { min: 0.05, max: 0.42 },
      bodies: { min: 0.6, max: 3.2, weight: 1.2 },
      crown: { min: 0, max: 1, weight: 1.2 },       // from 0.6 on the ribs open again as a cup
      turn: { min: -1.1, max: 1.1 },
      tint: { min: 0, max: 5, int: true, weight: 6 },
    });
  }

  suitability() { return 0; }

  /** In the open the bodies are wide and few; close to a track the ribs are more and the cells finer. */
  adapt(g, site, rng) {
    super.adapt(g, site, rng);
    const near = 1 - smoothstep(25, 140, site.track);
    g.ribs += near * 3 - 1; g.rows += near * 1.5; g.girth += (1 - near) * 0.02;
    const r = rng.next(); g.tint = site.water < 90 && r < 0.45 ? 2 : r < 0.27 ? 0 : r < 0.46 ? 1 : r < 0.62 ? 2 : r < 0.81 ? 3 : r < 0.93 ? 4 : 5;
  }

  build(g, rng, detail, mb) {
    const p = PALETTES[g.tint], H = g.height, N = g.ribs, R = g.girth * H, core = Math.max(0.05 * R, 0.55), up = new Vector3(0, 1, 0);
    const count = Math.max(1, Math.min(3, Math.round(g.bodies))), hand = g.slant < 0 ? -1 : 1, slant = Math.max(0.6, Math.abs(g.slant)), rounds = rng.int(1, 2), climb = rng.range(0.5, 0.95);
    const foot = rng.range(0.1, 0.17), head = rng.range(0.12, 0.2), cup = Math.max(0, g.crown - 0.6) / 0.4;
    // The bodies share the height between foot and head, larger ones getting more of it.
    const grow = rng.range(0.62, 1.45), sizes = Array.from({ length: count }, (_, b) => grow ** b), all = sizes.reduce((a, b) => a + b), bodies = [];
    let from = foot * 0.45;
    for (const s of sizes) { const long = ((1 - head * 0.45 - foot * 0.45) * s) / all; bodies.push({ a: from, b: from + long, R: R * (s / Math.max(...sizes)) ** 0.7 * (count > 1 ? 0.85 : 1) }); from += long; }
    const radius = (t) => {
      let r = core * (1 + 0.9 * smoothstep(0.08, 0, t));
      for (const { a, b, R } of bodies) if (t > a && t < b) r += (R - core) * Math.sin(Math.PI * ((t - a) / (b - a)) ** g.belly) ** 1.35;
      return r + cup * R * 0.55 * smoothstep(1 - head * 0.75, 1.02, t) ** 1.6;
    };
    const at = (u, t, out = 1) => { const a = ((u * TAU) / N + g.turn * t) * hand, r = radius(t) * out; return new Vector3(Math.cos(a) * r, t * H, Math.sin(a) * r); };
    const n = new Vector3(), d = new Vector3(), e = new Vector3(), still = [0, 0, 0, -CELL];
    /** A flat piece with corners a b (below) and c d (above), its front to the outside, or to where `away` points. */
    const plane = (pts, ways, w, front, back, more, away = pts[0]) => {
      n.crossVectors(d.subVectors(pts[2], pts[0]), e.subVectors(pts[1], pts[0])).normalize();
      const o = n.x * away.x + n.z * away.z + (away === pts[0] ? 0 : n.y * away.y) < 0 ? [1, 0, 3, 2] : [0, 1, 2, 3], start = mb.count;
      if (o[0]) n.negate();
      for (const k of o) { mb.hinge = [...ways[k].toArray(), w]; mb.vertex(pts[k], n, front[k], back[k], 0, 0); }
      mb.idx.push(start, start + 2, start + 1, start + 1, start + 2, start + 3); mb.grids.push({ start, rows: 2, row: 2, ...more });
    };
    const blade = (0.36 * TAU * core) / N;
    /** The frame: one thin plate to a rib, set on edge and reaching far in towards the axis: its outer edge and its two sides, from under the ground to the crown. */
    const frame = () => {
      const K = 18 + 12 * count;
      for (let i = 0; i < N; i++) for (const face of [0, 1, 2]) {
        const start = mb.count;
        for (let k = 0; k <= K; k++) {
          const t = lerp(-0.03, 1, k / K), pos = at(i, t), r = radius(t), out = n.set(pos.x, 0, pos.z).normalize().clone(), side = new Vector3(-out.z, 0, out.x), wide = smoothstep(core * 1.6, R * 0.8, r);
          const deep = r - core * 0.12, half = 0.5 * blade, front = [side.clone().multiplyScalar(-half), side.clone().multiplyScalar(half)], back = front.map((q) => q.clone().addScaledVector(out, -deep));
          const ends = [front, [front[1], back[1]], [back[0], front[0]]][face], way = face ? side.multiplyScalar(face === 1 ? 1 : -1) : out;
          const outer = p.ridge.clone().lerp(p.shade, face ? 0.1 + 0.25 * wide : 0.3 + 0.3 * wide), inner = p.rib;
          mb.hinge = still;
          ends.forEach((q, j) => { const c = face && (face === 1 ? j : 1 - j) ? inner : outer; mb.vertex(q.clone().add(pos).addScaledVector(out, blade * 0.3), way, c, c, 0, 0); });
        }
        mb.grids.push({ start, rows: K + 1, row: 2, ...(face && { skin: core * 0.8 }) });
        for (let k = 0; k < K; k++) { const q = start + k * 2; mb.idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
      }
    };

    if (!mb.planning) frame();
    let below = -0.03, risen = 0;
    for (const [b, body] of bodies.entries()) {
      const long = body.b - body.a, t0 = body.a + long * 0.2, t1 = body.b - long * 0.17, rows = Math.max(3, Math.round(g.rows * (count > 1 ? 0.45 + (0.45 * long) / 0.5 : 1))), step = (t1 - t0) / (rows + slant), rise = step * slant;
      const width = (TAU * body.R) / N, small = Math.min(width, step * H) * g.window * 0.6;
      if (mb.planning) { this.#room(at, mb, { N, rows, step, slant, t0, t1, below, risen, rise, lift: g.lift }); below = t0 + rows * step; risen = rise; continue; }
      for (let i = 0; i < N; i++) for (let k = 0; k < rows; k++) {
        const v = (k + 0.5) / rows, full = Math.sin(Math.PI * lerp(0.1, 0.9, v)) ** 0.6;
        // Its corners lie against the sides of the two ribs; cells of a column meet edge to edge.
        const corner = (u, w) => { const t = t0 + (k + w + u * slant) * step, gap = (0.42 * blade * N) / (TAU * radius(t)); return at(i + lerp(gap, 1 - gap, u), t); }, outer = [corner(0, 0), corner(1, 0), corner(0, 1), corner(1, 1)];
        const mid = outer[0].clone().add(outer[1]).add(outer[2]).add(outer[3]).multiplyScalar(0.25), out = new Vector3(mid.x, 0, mid.z).normalize(), size = Math.min(outer[0].distanceTo(outer[1]), outer[0].distanceTo(outer[2]));
        const open = g.window * 0.78 * full * rng.range(0.85, 1.12), high = (0.16 + 0.55 * g.depth) * size, heart = mid.clone().addScaledVector(out, high);
        const inner = outer.map((o, j) => heart.clone().lerp(o, open).addScaledVector(out, open * high + (j > 1 ? 0.35 : 0) * g.lift * size)); // back out to the height of the heart: the window lies flat on top, its upper edge farther out
        const zero = new Vector3(), shut = inner.map((q) => heart.clone().sub(q).multiplyScalar(0.7).addScaledVector(out, high * 0.25));
        // From the rim of the window four walls go down into the cell: by them it is felt as a body, not as a sheet.
        const wall = high * 0.8 + 0.2 * size, sole = inner.map((q) => q.clone().lerp(heart, 0.14).addScaledVector(out, -wall)), sunk = shut.map((q) => q.clone().multiplyScalar(0.94));
        const beat = Math.round((((k * climb) / TAU + (i * rounds) / N + b * 0.3) % 1) * 64), w = -(CELL + beat);
        // Lightest in the middle of the body, passing into the ribs towards either end.
        const end = smoothstep(0.3, 0, Math.min(v, 1 - v)) * 0.75, own = rng.range(0, 0.45), face = p.cell.clone().lerp(p.shade, Math.max(own, end * 1.2)), lip = face.clone().lerp(p.inside, 0.4), inn = p.inside.clone().lerp(p.deep, 0.2 + 0.6 * end + rng.range(0, 0.3));
        for (const [x, y] of [[0, 1], [1, 3], [3, 2], [2, 0]]) plane([outer[x], outer[y], inner[x], inner[y]], [zero, zero, shut[x], shut[y]], w, [face, face, lip, lip], [inn, inn, inn, inn], { skin: small });
        const top = inn.clone().lerp(p.cell, 0.25), low = p.deep.clone().lerp(p.ridge, 0.35 + 0.4 * end), back = [p.shade, p.shade, low, low];
        for (const [x, y] of [[0, 1], [1, 3], [3, 2], [2, 0]]) plane([inner[x], inner[y], sole[x], sole[y]], [shut[x], shut[y], sunk[x], sunk[y]], w, [top, top, low, low], back, { skin: small }, heart.clone().sub(inner[x].clone().add(inner[y]).multiplyScalar(0.5)));
      }
      // From where no window could be seen any more, the body is one sheet.
      const start = mb.count, K = 9;
      for (let k = 0; k <= K; k++) for (let j = 0; j <= N; j++) {
        const i = hand > 0 ? j : N - j, v = k / K, pos = at(i, lerp(t0 + rise * 0.5, t1 - rise * 0.5, v)), tone = p.cell.clone().lerp(p.shade, 0.35).lerp(p.inside, 0.12).lerp(p.shade, smoothstep(0.3, 0, Math.min(v, 1 - v)) * 0.9);
        mb.hinge = [0, 0, 0, -(CELL + (Math.round((((v * rows * climb) / TAU + (i * rounds) / N + b * 0.3) % 1) * 64)))]; mb.vertex(pos, n.set(pos.x, 0, pos.z).normalize(), tone, p.inside, 0, 0);
      }
      mb.grids.push({ start, rows: K + 1, row: N + 1, round: true, far: small });
    }
    if (mb.planning) this.#room(at, mb, { N, rows: 0, t0: 1, below, risen, rise: cup ? 0.03 : 0 });
    mb.hinge = [0, 0, 0, 0];
  }

  /** Only for planting: points of the first drawing, which had ribs folded over half a cell and cells with one corner lifted. */
  #room(at, mb, { N, rows, step, slant, t0, t1, below, risen, rise, lift }) {
    const put = (q) => mb.vertex(q, q, NONE, NONE, 0, 0); mb.hinge = [0, 0, 0, -CELL];
    for (let i = 0; i < N; i++) {
      for (const side of [0, 1]) for (let k = 0; k <= 5; k++) for (const s of [0, 1]) { const u = side ? 0.5 + s * 0.46 : 0.04 + s * 0.46; put(at(i + u, lerp(below + risen * u, t0 + rise * u, k / 5), 1 + 0.16 * (side ? 1 - s : s))); }
      if (!rows) continue;
      for (let k = 0; k <= 9; k++) for (const [u, out] of [[-0.055, 0.985], [-0.022, 1.03], [0, 0.99], [0.022, 1.03], [0.055, 0.985]]) put(at(i + u, lerp(t0 - step * 0.3, t1 + step * 0.3, k / 9), out));
      for (let k = 0; k < rows; k++) {
        const corner = (u, w) => at(i + lerp(0.035, 0.965, u), t0 + (k + w + u * slant) * step), q = [corner(0, 0), corner(1, 0), corner(0, 1), corner(1, 1)], mid = q[0].clone().add(q[1]).add(q[2]).add(q[3]).multiplyScalar(0.25);
        q[3].addScaledVector(new Vector3(mid.x, 0, mid.z).normalize(), lift * q[0].distanceTo(q[1]) * Math.sin(Math.PI * lerp(0.1, 0.9, (k + 0.5) / rows)) ** 0.6); q.forEach(put);
      }
    }
  }
}

export const GLSL_CELL = /* glsl */`
bool isCell(){ return aHinge.w < -3e6; }
/** 0 = the cell stands open, 1 = shut. The beat winds up the body, cell after cell. */
float cellShut(){
  float shut = smoothstep(.36, .96, .5 - .5 * sin(now() * 1.15 + aGene.z - (-aHinge.w - ${CELL}.) * .0981748));
  #ifdef SOWN
    shut = max(shut, sownShut());
  #endif
  return shut;
}`;
