import { block, frame, KIND } from '../solids.js';

const TAU = Math.PI * 2, STOREY = 5.6, BAY = 3.6, PITCH = 0.66;
/*
 * Told to the shader by tone, and by functions, so that no two of them ever run into each other:
 * 1 = a window (mullions, rails, dark panes), .7 = a strip of level louvres, .93 = the inside of a room.
 */
const SCREEN = { tone: () => 1, kind: KIND.panel }, LOUVRE = { tone: () => 0.7, kind: KIND.panel }, INSIDE = { tone: () => 0.93, kind: KIND.panel };
const BAND = { tone: () => 0.02 }, PLATES = { tone: () => 0.32 }, WALL = { tone: () => 0.1 }, STEPS = { tone: () => 0.16, kind: KIND.stair }; // smooth level bands; closed walls clad with large plates; walls cast between boards
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Rounds the edge between faces i and j of a block (a0, a1, b0, b1, c0, c1 = 0 to 5) with radius r. */
function round(P, i, j, r) {
  const out = [...P], a = P.subarray(i * 4, i * 4 + 4), b = P.subarray(j * 4, j * 4 + 4);
  for (const q of [0.39, 0.785, 1.18]) {
    const c = Math.cos(q), s = Math.sin(q), n = [0, 1, 2].map((m) => a[m] * c + b[m] * s), l = Math.hypot(...n);
    out.push(n[0] / l, n[1] / l, n[2] / l, ((a[3] - r) * c + (b[3] - r) * s) / l + r);
  }
  return Float64Array.from(out);
}

/**
 * A Brutalist tower that is planned as a building is, from rooms, floors, daylight and the way through it:
 *
 *   floors     every floor is level and lies on one grid of storeys, 5.6 m apart; widths go in bays of 3.6 m.
 *   platforms  the rooms lie in long bars, two to four storeys high, one across the other, each slid along past the one below.
 *              Between two bars lies a storey that is set back and open all round: light reaches the middle there, and the roof
 *              below is its terrace.
 *   two axes   the plan knows two directions and no third: the axis of the street and one aslant to it, turned from the square
 *              towards the sun (by 14 to 24 degrees). Banded bars lie along the first, closed halls along the second, and each is cut
 *              off at its ends along the other. So every line in plan runs with one of the two: shaft, piers, stair and rooms too,
 *              and the second tower stands where the axis of the first one leads.
 *   daylight   a room is no deeper than two and a half times the height of its opening, so its ceiling rises towards the light;
 *              one that is deeper still gets a lantern on its roof. Towards the sun the roof oversails as a hood, to east and west
 *              the wall on the sun's side does, away from the sun the room opens wide and leans back to the sky.
 *   structure  a shaft with stairs and lifts runs through all of it and out at the top; four splayed piers, flush with its sides, carry the lowest bar.
 *              A bar is deepest at its root and thins towards its end, as a cantilever must.
 *   leaning    all outer walls lean one way, towards the sun, by the same angle: what oversails as a hood on one side leans back to
 *              the sky on the other, and every slanting edge of the tower is parallel to all the others.
 *   skins      two kinds of bar take turns. In one, level bands run round its rounded corners without a break, each slid a little
 *              past the one below, and the windows lie deep between them. The other is a closed hall clad with plates: one large
 *              window at its end, set back in a frame, and long strips of louvres in its sides.
 *   the way    one climbs a broad stair from the ground to the hall under the first bar, and from there goes up in the shaft.
 *   nothing    is laid on for its looks: whatever is there carries, lights, or leads somewhere.
 */
export function cluster(f, g, rng, fate) {
  const { L, W, H, deep, hand, sun = 2.55 } = g, t = g.thin, coarse = t > 3.2, voids = [], late = [];
  const gene = { slide: rng.range(0.16, 0.3) * hand, reach: rng.range(1.2, 1.36), wide: rng.range(0.44, 0.54), taper: rng.range(0.66, 0.78), first: rng.pick([0, 1]), beat: rng.pick([[3, 1, 2], [2, 1, 3], [1, 3, 2]]), lean: rng.range(0.36, 0.46), phase: rng.range(0, TAU) };
  const R = Math.min(W * 0.5, H * 0.48, L * 0.36) * 0.92;
  // The two axes: along the street, and aslant. `tilt` is how far the second is off the square; `skew` cuts an end along the other axis.
  const quarter = Math.PI / 2, off = ((((sun % quarter) + quarter * 1.5) % quarter) - quarter * 0.5), tilt = (off < 0 ? -1 : 1) * clamp(Math.abs(off), 0.24, 0.42);
  const street = gene.first * quarter, aslant = street + quarter + tilt, skew = Math.tan(tilt), light = Math.round((sun - tilt) / quarter) * quarter + tilt;
  const towers = (L > 150 ? [[0.02, 1], [-0.62, 0.5], [0.64, 0.66]] : L > 92 ? [[-0.24, 1], [0.54, 0.62]] : [[0, 1]]).map(([along, share]) => ({ cx: along * L * 0.5, share, h: Math.round((H * share) / STOREY) * STOREY, r: R * (0.25 + 0.75 * share) }));
  const middle = towers.reduce((a, b) => a + b.cx * b.share ** 2, 0) / towers.reduce((a, b) => a + b.share ** 2, 0);
  for (const a of towers) a.cz = gene.first ? (a.cx - middle) * skew : 0; // they stand in line along whichever axis leads from one to the other
  for (const a of towers) tower(a);
  towers.slice(1).forEach(bridge);
  for (const [P, o] of voids) f.void(P, o);
  for (const [P, o] of late) f.solid(P, o); // stairs and lanterns are laid on once the rooms are hollow

  function tower(own) {
    const { cx, cz, h, r } = own, N = Math.round(h / STOREY), under = own.under = clamp(Math.round(N * 0.21), 1, 4);
    // Storeys are shared out from below: an open storey over each bar, and bars that grow lower as the tower grows narrower.
    const bars = []; let k = under;
    for (let i = 0; !i || (k < N - 3 && i < 5); i++) { const n = Math.max(1, Math.min(clamp(Math.round((N - k) * 0.28), 2, 4), N - k - 1)); bars.push({ k, n }); k += n + 1; }
    const last = Math.max(1, bars.length - 1);
    const wide = (e) => Math.max(t * 2.1, Math.round((e * gene.wide) / BAY) * BAY), size = (y) => r * (1 - gene.taper * (y / h));
    bars.forEach((b, i) => Object.assign(b, { yaw: i % 2 ? aslant : street, cut: i % 2 ? skew : -skew, e: size(b.k * STOREY), slide: gene.slide * (i % 2 ? -1 : 1) }));

    // The shaft, its twin for the lifts beside it, and on their heads raked lanterns that look away from the sun.
    const top = bars.at(-1), core = Math.max(t * 1.9, r * 0.2), F = frame(cx, 0, cz, top.yaw), q = top.cut;
    for (const [a, c, ha, hc, height, rake] of [[0, 0, core, core * 0.8, h, 0.5], [-core * 1.1, core * 0.9, core * 0.72, core * 0.62, h * 0.89, -0.5]]) {
      f.solid(block(F, [a - ha, 0, q], [a + ha, 0, q], -deep, [height - a * rake, rake], c - hc, c + hc), WALL);
      if (hc > t * 1.25) voids.push([block(F, a - ha * 3, [a + ha - t, 0, q], height - STOREY * 1.9, [height - t * 1.5 - a * rake, rake], c - hc + t * 0.8, c + hc - t * 0.8), SCREEN]);
      voids.push([block(F, [a + ha - 1.7, 0, q], [a + ha + 0.2, 0, q], STOREY * (under + 1), height - STOREY * 2.4, c - t * 0.45, c + t * 0.45), SCREEN]); // daylight on the stairs: one slit from bottom to top
    }

    // The hall on the ground, and the piers.
    const low = bars[0], soffit = low.k * STOREY, hall = r * 0.44;
    const P = frame(cx, 0, cz, low.yaw), q0 = low.cut, v = Math.max(t * 1.5, r * 0.25), breadth = wide(low.e);
    f.solid(block(P, [-hall, 0, q0], [hall, 0, q0], -deep, soffit + 1, -hall, hall), SCREEN);
    for (const a of [-1, 1]) for (const c of [-1, 1]) {
      // Each stands under a corner of the bar, its outer faces running out towards the ground both ways.
      const foot = r * 0.94, head = r * 0.7, wideFoot = breadth + r * 0.24, sa = (foot - head) / soffit, sc = (wideFoot - breadth) / soffit, in0 = head - v * 1.5, in1 = Math.max(breadth - v * 1.1, hall * 0.5);
      const A = [[in0, sa * 0.3], [foot, -sa]], C = [[in1, 0, sc * 0.3], [wideFoot, 0, -sc]], flip = (o, m) => o.map((x, k) => (k < 2 ? x * m : x));
      const [a0, a1] = a > 0 ? A : [flip(A[1], -1), flip(A[0], -1)], [c0, c1] = c > 0 ? C : [[-C[1][0], 0, -C[1][2]], [-C[0][0], 0, -C[0][2]]];
      f.solid(block(P, [a0[0], a0[1], q0], [a1[0], a1[1], q0], -deep, soffit + STOREY * 0.8, c0, c1), WALL);
    }

    bars.forEach((b, i) => {
      const { yaw, e, n } = b, y = b.k * STOREY, w = wide(e), rise = (y + n * STOREY * 0.5) / h;
      for (const s of [1, -1]) room({ own, y, n, yaw: yaw + (s < 0 ? Math.PI : 0), w, out: e * (gene.reach + s * b.slide) * (1 - 0.3 * (i / last)) - (i ? 0 : w * Math.abs(skew) * 0.7), core: e * 0.34, rise, i, cut: b.cut, skin: bars.length > 1 && i % 2 === 0 ? 'bands' : 'hall' });
      // A banded bar has one room more, crosswise on the other axis and a storey lower, on the side away from the sun.
      if (i % 2 === 0) { const a = aslant + (Math.cos(aslant - light) > 0 ? Math.PI : 0); room({ own, y, n: Math.max(1, n - 1), yaw: a, w: Math.max(t * 1.9, Math.round((w * 0.72) / BAY) * BAY), out: w + e * 0.56, core: w * 0.8, rise, i, cut: skew, skin: 'open' }); }
      // The storey set back over it, with posts where the bar above crosses this one.
      if (i < bars.length - 1) {
        const F = frame(cx, y + n * STOREY, cz, yaw), q = b.cut, s = size(y + n * STOREY) * 0.5, p = Math.max(t * 0.55, 1.5), over = wide(bars[i + 1].e) - p * 1.4;
        f.solid(block(F, [-s, 0, q], [s, 0, q], -1, STOREY + 1, -Math.min(s, w - 1), Math.min(s, w - 1)), SCREEN);
        for (const a of [-over, over]) for (const c of [p * 1.4 - w, w - p * 1.4]) f.solid(block(F, [a - p, 0, q], [a + p, 0, q], -1, STOREY + 2, c - p, c + p), WALL);
      }
    });

    // From the ground to the hall, straight out of the lowest bar's open side.
    const E = [aslant, aslant + Math.PI].map((a) => frame(cx, 0, cz, a)).filter((G) => !towers.some((b) => b !== own && G.a[0] * Math.sign(b.cx - cx) > 0.5)).sort((a, b) => (b.a[0] - a.a[0]) * Math.cos(light) + (b.a[2] - a.a[2]) * Math.sin(light))[0];
    if (!E) return; // towers on both sides: the bridges are there already
    const from = hall, half = BAY * 1.5, square = PITCH * skew; // its treads lie along the street
    late.push([block(E, from - 2, from + soffit / PITCH + 2, -deep, [soffit + from * PITCH, -PITCH, square], -half, half), STEPS]);
    if (!coarse) for (const s of [-1, 1]) late.push([block(E, from - 2, from + soffit / PITCH + 3, -deep, [soffit + from * PITCH + 3, -PITCH, square], s > 0 ? half - 0.3 : -half - t * 0.8, s > 0 ? half + t * 0.8 : -half + 0.3), WALL]);
  }

  /** One end of a bar: level floors, leaning walls, and daylight through the skin it has. */
  function room({ own, y, n, yaw, w, out, core, rise, i, cut, skin }) {
    const { lost, at, lean } = fate(yaw, rise, rng), T = n * STOREY, F = frame(own.cx, y, own.cz, yaw);
    const other = towers.find((b) => b !== own && Math.cos(yaw) * Math.sign(b.cx - own.cx) > 0.6 && y < b.h);
    if (other) out = Math.min(out, (Math.abs(other.cx - own.cx) - 9) * (own.r / (own.r + other.r)) * 0.94);
    const across = Math.abs(Math.sin(yaw)); // over the edge of the plot by no more than a deep cantilever
    if (across > 0.6) out = Math.min(out, (W * 0.5 + 11 - Math.sign(Math.sin(yaw)) * own.cz) / across - w * Math.abs(cut) * 0.7);
    if (out < core + 4) return;
    const facing = Math.cos(yaw - light), aside = Math.sin(light - yaw), depth = out - core, hall = skin === 'hall', bands = skin === 'bands';
    const hood = gene.lean * facing, tip = gene.lean * aside, rakes = hood - cut * tip; // an end cut aslant leans the same way in space as all else
    const end = lost ? core + depth * at : out, wall = Math.max(t * 0.9, w * 0.13);
    // The faces, each moved in by so much. They lean about the middle of their height.
    const front = (inset) => (lost ? [end - inset, lean, -lean * 0.7] : [end - inset * Math.hypot(1, cut) - rakes * T * 0.5, rakes, cut]), left = (inset) => [inset - w - tip * T * 0.5, 0, tip], right = (inset) => [w - inset - tip * T * 0.5, 0, tip];

    if (bands) {
      const bend = lost ? 0 : Math.min(w * 0.42, 6.5), glass = 2.7;
      const ring = (inset, b0, b1) => { let P = block(F, 0, front(inset), b0, b1, left(inset), right(inset)); if (bend) { P = round(P, 1, 4, bend); P = round(P, 1, 5, bend); } return P; };
      f.solid(ring(glass, 0, T), SCREEN);
      for (let k = 0; k <= n; k++) { // a floor each, its edge a broad band; they slide a little past each other
        const s = STOREY * k, slip = 0.7 * Math.cos(k * 1.25 + gene.phase + i), thick = coarse ? 1.6 : 1.05;
        f.solid(ring(-slip, k ? s - thick : s - 0.9, k === n ? s + 0.9 : s + thick), BAND);
      }
      return;
    }

    const bold = i === 1 ? 1.5 : 1, up = clamp((depth / 2.5 - T) / out, 0.05, 0.15) * (hall ? bold : 1), lift = (0.13 + 0.05 * n) * (hall ? bold : 1); // a hall has raked seats: a wedge
    const roof = [T, up], floor = [-lift * core, lift * 0.6], high = T + up * out, sill = lift * 0.6 * out - lift * core + t * 0.8;
    f.solid(block(F, 0, front(0), floor, roof, left(0), right(0)), hall ? PLATES : WALL);
    if (hall && !lost) {
      // One large window in a deep frame, its corners rounded.
      const back = front(2.7); let P = block(F, back, [back[0] + 9, back[1], back[2]], sill, [T - t * 0.95, up], left(wall), right(wall));
      const r = Math.min(1.9, w * 0.13); for (const [p, q] of [[2, 4], [2, 5], [3, 4], [3, 5]]) P = round(P, p, q, r);
      voids.push([P, SCREEN]);
    } else {
      const back = Math.max(core + 1, end - 2.5 * high), m = front(-2), open = (b0, b1, a0) => { voids.push([block(F, [a0 + 1.4, 0, cut], m, b0, b1, left(wall), right(wall)), INSIDE]); voids.push([block(F, [a0, 0, cut], [a0 + 1.5, 0, cut], b0, b1, left(wall + 0.5), right(wall + 0.5)), SCREEN]); };
      if (n >= 3 && !lost) { open(sill, STOREY * (n - 1) - t * 0.45, back); open(STOREY * (n - 1) + t * 0.45, [T - t * 0.9, up], back + depth * 0.18); } else open(sill, [T - t * 0.9, up], back);
    }

    // The long walls. A room has ribbon windows in the tower's own beat, more of them away from the sun; a hall has one long strip of louvres low
    // down, which draws to a point towards the end, and by the root an upright one.
    for (const s of [-1, 1]) {
      const shade = 0.5 - 0.5 * Math.cos(yaw + s * quarter - light), tail = end + Math.min(0, s * w * cut) - Math.abs(rakes) * T * 0.5, from = core * 1.15, run = tail * 0.94 - from, half = Math.max(1.4, t * 0.52);
      const slot = (a0, a1, b0, b1, o, deep = 2.6) => { const P = block(F, a0, a1, b0, b1, s > 0 ? right(deep) : -w - 30, s > 0 ? w + 30 : left(deep)); voids.push([o === LOUVRE ? round(round(P, 1, 2, half * 0.8), 1, 3, half * 0.8) : P, o]); };
      if (hall) {
        // It runs along the raked floor to the frame of the window, and grows a little towards it.
        const a1 = tail * 0.95, tall = n > 1 && a1 - from > 20, a0 = tall ? from + 4.2 + t : from, b0 = t * 0.85 - lift * core, rake = lift * 0.6;
        if (a1 - a0 > 6) slot(a0, a1, [b0, rake, 0], [b0 + half * 2.1 - a0 * 0.05, rake + 0.05, 0], LOUVRE);
        if (tall) slot(from, from + 4.2, b0 + rake * from + 1, T - t * 0.8, SCREEN);
        continue;
      }
      const pieces = clamp(Math.floor(run / 9), 1, 3);
      for (let k = 0; k < n; k++) {
        if (coarse ? k % 2 : shade < 0.3 && (k + i) % 2) continue;
        const beat = Array.from({ length: pieces }, (_, q) => gene.beat[(q + k) % 3]), gaps = t * (pieces - 1), used = run * (0.74 + 0.26 * shade), rate = (used - gaps) / beat.reduce((a, v) => a + v, 0), y0 = STOREY * k + 2.8;
        let a = from + (run - used) * ((k + i) % 2);
        for (const v of beat) { const long = v * rate; if (long > t * 0.9 && y0 - half > lift * 0.6 * a - lift * core + t * 0.6) slot(a, a + long, y0 - half, y0 + half, SCREEN); a += long + t; }
      }
    }
    // Deeper than daylight goes: a lantern on the roof over the back of the room, its opening turned from the sun.
    if (!lost && n < 4 && depth > 1.7 * high && w > t * 2) {
      const a = core + depth * 0.52, l = Math.max(t * 1.15, BAY), G = frame(own.cx + Math.cos(yaw) * a, y + T + up * a, own.cz + Math.sin(yaw) * a, yaw + (facing > 0 ? Math.PI : 0)), tall = STOREY * 0.9;
      late.push([block(G, [-l, 0.5, cut], [l, 0, cut], -2, [tall, 0.3], -l * 0.9, l * 0.9), WALL]);
    }
  }

  /** Two towers are one house: a bar two storeys high goes from the great one to the other, on the floor of its first rooms. */
  function bridge(b) {
    const great = towers[0], y = STOREY * b.under, dz = b.cz - great.cz, F = frame(great.cx, y, great.cz, Math.atan2(dz, b.cx - great.cx)), end = Math.hypot(b.cx - great.cx, dz), w = BAY * 1.5;
    f.solid(block(F, 0, end, 0, STOREY * 2, -w, w), WALL);
    for (const side of [-1, 1]) f.void(block(F, great.r * 0.5, end - b.r * 0.5, STOREY + 0.6, STOREY * 2 - 1.9, side > 0 ? w - 2 : -w - 5, side > 0 ? w + 5 : -w + 2), SCREEN);
  }
}
