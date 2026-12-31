import { Matrix4, Vector3, Quaternion } from 'three';
import { TreeSpecies } from '../TreeSpecies.js';
import { C } from '../../core/color.js';
import { TAU, smoothstep, lerp, grade } from '../../core/math.js';
import { slopes } from '../rock.js';
import { FOLDS, SLOTS, WAYS, bent, folded, grow, lower, plain, reach, slot, spot, traits, upper, wishes } from '../discWays.js';

const pal = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, C(v, 0.76)]));
const PALETTES = [
  pal({ body: '#fbb3ae', band: '#fff0ec', deep: '#ee8088', under: '#eab0c2', rim: '#ffd9d0' }), // shell pink
  pal({ body: '#f6ecee', band: '#ffd4d2', deep: '#d9c6dc', under: '#ccd0e6', rim: '#fffaf5' }), // chalk white
  pal({ body: '#9fdde6', band: '#eefaf8', deep: '#58bccd', under: '#93c9e0', rim: '#d5f4f2' }), // pale cyan
];

/**
 * Spinning-top towers: dishes joined by hourglass stems, each rocking on its own joint. Beside the tower they
 * grow in nine other ways, and over these lie traits: where a tree is broad, when it stops growing (discWays.js). All are planted by the room the tower takes, so that none has moved.
 */
export class StackedDisc extends TreeSpecies {
  id = 'disc'; label = 'Stacked-disc canopy'; swatch = '#ffa8b8'; share = 1.25; archetypes = 16;
  ways = WAYS; replanned = true; // planted by the older drawing, in which dishes and stems were parts by themselves, so that no tree moved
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

  /** How much a place asks for each of the ways. */
  wishes(site) { return wishes(site); }

  /** What sets the trees of one form apart beside their way, or null. */
  traits(way, rng) { const t = traits(way, rng); return plain(t) ? null : t; }

  build(g, rng, detail, mb) {
    const p = PALETTES[g.tint], seg = detail < 0.3 ? 12 : grade(16, 40, detail);
    const other = mb.way && grow(mb.way.name, g, mb.way.seed, mb.way.traits ?? undefined);
    if (other) { this.#other(other, p, seg, detail, mb); return; }
    const tiers = Math.max(2, Math.min(g.tiers, Math.floor(g.height / (g.radius * 0.36)))), gap = g.height / tiers; // room to lean between broad dishes
    const q = new Quaternion(), S = new Vector3(), M = new Matrix4();
    const heading = rng.next() * TAU;

    // Wide striped plate resting on the ground.
    const base = g.radius * rng.range(0.75, 1.05);
    if (mb.planning) this.#plate(base, p, seg, mb);

    // First every joint and dish, then how far each may lean, then the mesh.
    const dishes = [];
    for (let i = 0; i < tiers; i++) {
      const t = (i + 1) / tiers, ang = heading + i * 2.4;
      const at = new Vector3(Math.cos(ang) * g.wander * g.radius * t, gap * (i + 1 + rng.range(-0.06, 0.04) * Math.min(i + 1, 3)), Math.sin(ang) * g.wander * g.radius * t);
      const big = i % 2 ? 1 : 1 - g.alternate;
      const R = g.radius * lerp(1, g.crown, t) * lerp(big, 1, 0.12) * rng.range(0.88, 1.14);
      // The tilt grows with height so crowns gesture and bases stay grounded.
      const a = heading + rng.range(-0.7, 0.7) + (rng.chance(0.25) ? Math.PI : 0), tilt = Math.min(STEEP, g.tilt * (0.35 + 0.9 * t) * rng.range(0.5, 1.25));
      const thick = R * rng.range(0.85, 1.25);
      dishes.push({ at, R, thick, tier: i + 1, amp: 0.13 + 0.15 * t, lean: [Math.cos(a) * tilt, Math.sin(a) * tilt], b1: rng.range(0.74, 0.86), db: rng.range(0.08, 0.2), b3: rng.range(0.3, 0.45) });
    }
    // A dish is never thicker than its storey.
    const thin = () => dishes.forEach((d, i) => { d.thick = Math.min(d.thick, 1.7 * Math.min(d.at.y - (dishes[i - 1]?.at.y ?? 0), (dishes[i + 1]?.at.y ?? Infinity) - d.at.y)); });
    thin();
    this.#part(dishes, base);
    // Trees are planted by the height they had with a finial on top, so that none has moved since it was taken off.
    const top = dishes.at(-1), broad = 0.8 * Math.max(...dishes.slice(0, -1).map((d) => d.R));
    mb.headroom = top.at.y + new Vector3(0, 3.8 * 0.16 * g.radius, 0).applyQuaternion(top.turn).y;
    // The tower ends in a broad dish, open to the sky, never in a small one or a tip.
    if (top.R < broad) { top.thick *= broad / top.R; top.R = broad; thin(); this.#part(dishes, base); }

    if (!mb.planning) {
      dishes.forEach((d, i) => {
        const { b1, db, b3 } = d, b2 = b1 - db, few = detail < 0.3; Object.assign(d, { curve: 0, body: 0 });
        d.under = few ? UNDER.filter((q) => q[3]) : UNDER;
        d.over = few ? [[1, 0, 'rim'], [b1, 0.05, 'body'], [b2, 0.066, 'band'], [b3, 0.1, 'deep']] : [[1, 0, 'rim'], [0.975, 0.022, 'rim'], [b1, 0.05, 'body'], [b1 - 0.01, 0.05, 'band'], [b2, 0.066, 'band'], [b2 - 0.01, 0.066, 'body'], [b3, 0.1, 'deep'], [b3 - 0.08, 0.112, 'body']];
        d.heart = i < dishes.length - 1 ? HEART : few ? [[0.18, 0.127, 'deep'], [0.155, 0.166, 'rim'], [0, 0.174, 'band']] : BUTTON;
      });
      this.#skin(dishes, dishes.map((_, i) => ({ from: i - 1, to: i, w: g.waist * g.radius })), base, p, seg, detail, mb);
      return;
    }
    dishes.forEach(({ at, R, thick, tier, amp, turn, b1, db, b3 }, i) => {
      const below = dishes[i - 1];
      this.#stem(below, { at, R, thick, tier, amp, turn }, below?.at ?? new Vector3(), g.waist * g.radius, p, detail, mb);
      M.compose(at, turn, S.set(R, thick, R));
      mb.rock(at, tier, amp);
      const b2 = b1 - db, last = i === dishes.length - 1;
      mb.lathe(detail < 0.3 ? [[0.1, -0.24, p.deep], [0.69, -0.069, p.under], [1, 0, p.rim], [b1, 0.05, p.body], [b2, 0.066, p.band], [b3, 0.1, p.deep], ...(last ? [[0.18, 0.127, p.deep], [0.155, 0.166, p.rim], [0, 0.174, p.band]] : [[0.13, 0.2, p.deep], [0, 0.22, p.band]])] : [
        [0.1, -0.24, p.deep], [0.3, -0.15, p.under], [0.55, -0.095, p.body], [0.56, -0.094, p.band], [0.68, -0.07, p.band], [0.69, -0.069, p.under], [0.97, -0.025, p.under],
        [1, 0.0, p.rim], [0.975, 0.022, p.rim], [b1, 0.05, p.body], [b1 - 0.01, 0.05, p.band], [b2, 0.066, p.band], [b2 - 0.01, 0.066, p.body],
        [b3, 0.1, p.deep], [b3 - 0.08, 0.112, p.body],
        ...(last ? BUTTON.map(([r, y, tone]) => [r, y, p[tone]]) : [[0.17, 0.15, p.band], [0.13, 0.2, p.deep], [0.09, 0.215, p.body], [0, 0.22, p.band]]),
      ], seg, M);
    });
  }

  /** Only for planting (`mb.planning`): the plate by itself. */
  #plate(size, p, seg, mb) {
    mb.lathe([[1, -0.12, p.under], [1, 0.02, p.rim], [0.86, 0.045, p.body], [0.85, 0.045, p.deep], [0.72, 0.06, p.deep], [0.71, 0.06, p.band], [0.5, 0.085, p.body], [0.3, 0.16, p.deep], [0.16, 0.3, p.body], [0.1, 0.5, p.body]], seg, new Matrix4().set(size, 0, 0, 0, 0, size * 0.6, 0, 0.2, 0, 0, size, 0, 0, 0, 0, 1));
  }

  /** Only for planting: hourglass stem, `w` wide, from the dish below, or the ground, up to dish `d`. Its ends lean with the dishes they join. */
  #stem(below, { at, R, thick, tier, amp, turn }, from, w, p, detail, mb) {
    const stem = at.clone().sub(from), len = stem.length(), still = new Quaternion();
    const rise = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), stem.normalize()), level = rise.clone().invert(), under = below ? Math.min(w * 1.9, below.R * 0.36) : w * 1.9, over = Math.min(w * 2.4, R * 0.4);
    const rootward = (below?.turn ?? still).clone().multiply(level), crownward = turn.clone().multiply(level), hinge = below?.at ?? from;
    const foot = [1, 0.45], neck = [0, 0, 0, 0.12, 0.5, 1];
    mb.lathe([[under, 0, p.deep], [Math.min(under, w * 1.25), 0.16, p.body], [w * 0.72, 0.42, p.band], [w * 0.8, 0.6, p.body], [Math.min(over, w * 1.5), 0.82, p.deep], [over, 1 - (0.02 * thick) / len, p.under]], grade(8, 16, detail), new Matrix4().compose(from, rise, new Vector3(1, len, 1)), {
      joint: (ring) => (ring < 2 ? [hinge, below?.tier ?? 1, (below?.amp ?? 0) * foot[ring], still.clone().slerp(rootward, foot[ring])] : [at, tier, amp * neck[ring], still.clone().slerp(crownward, neck[ring])]),
    });
  }

  /** The mesh of a tree that grew in another way than the tower's, made to fit into the room of the tower it is planted by. */
  #other({ foot, dishes, stems }, p, seg, detail, mb) {
    const { height, radius } = mb.way, v = new Vector3();
    let top = 0, wide = foot;
    for (const d of dishes) {
      const tilt = Math.hypot(...d.lean), lift = Math.max(bent(d, 1) + Math.abs(folded(d, 1, 0)), 0.22 * d.thick + d.body), R = reach(d); d.at = new Vector3(...d.at);
      d.turn = new Quaternion().setFromAxisAngle(v.set(d.lean[0] / (tilt || 1), 0, d.lean[1] / (tilt || 1)), tilt);
      top = Math.max(top, d.at.y + lift + R * Math.sin(tilt)); wide = Math.max(wide, Math.hypot(d.at.x, d.at.z) + R);
    }
    const k = Math.min(1.1, height / top, radius / wide);
    for (const d of dishes) { d.at.multiplyScalar(k); d.R *= k; d.thick *= k; d.body *= k; }
    const few = detail < 0.3, some = (rings) => (few ? rings.filter((q) => q[3]) : rings);
    for (const d of dishes) {
      const whole = d.knot ? KNOT : d.body ? some(GROWN) : null, rim = whole?.findIndex(([r]) => r === 1);
      d.under = whole ? whole.slice(0, rim) : few && !d.curve ? some(UNDER) : UNDER; d.over = whole ? whole.slice(rim) : some(OVER); d.heart = whole ? [] : d.top && !few ? BUTTON : HEART;
    }
    this.#skin(dishes, stems.map((s) => ({ ...s, w: s.w * k })), foot * k, p, seg, detail, mb);
  }

  /**
   * The body of a tree as one skin without a seam: from the plate on the ground up a stem, out along the lower face of a dish, round its
   * rim, in along the upper face and up the next stem, to the heart of the last. A stem begins and ends as a ring *of the dish itself*, square
   * to it, and rocks with it there. Where a tree parts, the thickest shoot goes on in the same skin; the others have their root inside the dish.
   */
  #skin(dishes, stems, foot, p, seg, detail, mb) {
    const few = detail < 0.3, widest = Math.max(...dishes.map((d) => d.R)), face = dishes.find((d) => d.face !== undefined)?.face ?? 0;
    const plate = { at: new Vector3(0, 0.2, 0), turn: new Quaternion(), R: foot, thick: foot * 0.6, curve: 0, body: 0, under: [], over: PLATE, heart: [], still: true };
    // Rings are given in thicknesses. A cup bends them up, a grown body draws them out to its middle.
    const high = (d, r, y) => y * d.thick + bent(d, r) + (y > 0.05 ? d.body * (1 - r) : 0);
    const local = (d, r, y, q) => { const [x, z] = spot(d, r, q); return new Vector3(x, high(d, r, y) + folded(d, r, q), z); };
    const height = (rings, r) => { let i = 1; while (i < rings.length - 1 && (rings[i][0] - r) * (rings[0][0] - r) > 0) i++; const [a, b] = [rings[i - 1], rings[i]]; return lerp(a[1], b[1], Math.min(1, Math.max(0, (r - a[0]) / (b[0] - a[0] || 1)))); };
    const grown = new Set(), next = (i) => { const all = stems.filter((s) => s.from === i).sort((a, b) => b.w - a.w); return all.length === 1 || (all.length && all[0].w > all[1].w * 1.05) ? all[0] : null; };
    const chain = (first) => {
      const line = [first]; for (let s; (s = next(line.at(-1).to)); ) line.push(s); for (const s of line) grown.add(s);
      const own = line.map((s) => dishes[s.to]), broad = Math.max(...own.map((d) => d.R)), round = Math.max(12, Math.round((seg * Math.sqrt(broad / widest)) / 2) * 2); // small shoots need fewer corners
      // Every ring has as many points, each dish its own angles: close to its ridges and slots.
      const cuts = new Map(own.map((d) => [d, d.fold || d.split ? around(round, d) : null])), count = Math.max(round + 1, ...[...cuts.values()].map((c) => c?.length ?? 0));
      const angles = (d) => { const c = cuts.get(d); if (!c) return Array.from({ length: count }, (_, i) => (i / (count - 1)) * TAU + (face - (d.face ?? 0))); while (c.length < count) { let g = 1; for (let i = 2; i < c.length; i++) if (c[i] - c[i - 1] > c[g] - c[g - 1]) g = i; c.splice(g, 0, (c[g] + c[g - 1]) / 2); } return c; };
      const rows = [], joint = (d) => (d.still ? [ORIGIN, 0, 0] : [d.at, d.tier, d.amp]);
      const ring = (d, r, y, tone, q) => { const cut = d.split && slot(d); return { at: q.map((v) => { const most = cut && ((((v * SLOTS) / TAU) % 1) + 1) % 1 < cut[0] ? cut[1] : 1, a = Math.min(r, most); const [x, z] = spot(d, a, v); return new Vector3(x, high(d, a, y) + folded(d, a, v), z).applyQuaternion(d.turn).add(d.at); }), tone, r, angles: q, joint: joint(d) }; };
      /** Where a stem meets a dish: middle, way out, radius, and how each of its points departs from a plain circle. */
      const end = (d, r, y, q) => { const mid = high(d, r, y), R = r * d.R, turn = q.map((v) => v + (d.face ?? 0)); return { d, R, turn, at: UP.clone().multiplyScalar(mid).applyQuaternion(d.turn).add(d.at), way: UP.clone().applyQuaternion(d.turn), off: q.map((v, i) => local(d, r, y, v).sub(new Vector3(Math.cos(turn[i]) * R, mid, Math.sin(turn[i]) * R))) }; };
      const bud = (lo, w) => { const R = Math.min(w * 1.5, lo.R * 0.3), q = Array.from({ length: count }, (_, i) => (i / (count - 1)) * TAU + face); return { d: lo, R, turn: q, at: UP.clone().multiplyScalar(0.4 * high(lo, 0.15, 0.17)).applyQuaternion(lo.turn).add(lo.at), way: UP.clone().applyQuaternion(lo.turn), off: q.map(() => new Vector3()), hidden: true }; };
      const climb = (a, b, w) => {
        const far = a.at.distanceTo(b.at) * 0.36, P1 = a.at.clone().addScaledVector(a.way, far), P2 = b.at.clone().addScaledVector(b.way, -far), at = new Vector3(), way = new Vector3(), turn = new Quaternion(), waist = w * 0.72;
        for (const t of few ? CLIMB.filter((_, i) => i % 2) : CLIMB) {
          const u = 1 - t, R = waist + (a.R - waist) * Math.max(0, 1 - t / 0.42) ** 2.3 + (b.R - waist) * Math.max(0, (t - 0.44) / 0.56) ** 1.9, low = t < 0.36;
          at.set(0, 0, 0).addScaledVector(a.at, u * u * u).addScaledVector(P1, 3 * u * u * t).addScaledVector(P2, 3 * u * t * t).addScaledVector(b.at, t * t * t);
          way.set(0, 0, 0).addScaledVector(a.at, -u * u).addScaledVector(P1, u * u - 2 * u * t).addScaledVector(P2, 2 * u * t - t * t).addScaledVector(b.at, t * t).normalize(); turn.setFromUnitVectors(UP, way);
          const q = a.turn.map((v, i) => lerp(v, b.turn[i], smoothstep(0, 1, t))), j = low ? a.d : b.d, loose = low ? 1 - smoothstep(0, 0.32, t) : smoothstep(0.4, 1, t);
          rows.push({ at: q.map((v, i) => new Vector3(Math.cos(v) * R, 0, Math.sin(v) * R).addScaledVector(a.off[i], u ** 4).addScaledVector(b.off[i], t ** 4).applyQuaternion(turn).add(at)), tone: shade(p, t), r: R / b.d.R, angles: q, joint: j.still ? [ORIGIN, 1, 0] : [j.at, j.tier, j.amp * loose] });
        }
      };
      let foot = null, lo = first.from < 0 ? plate : dishes[first.from];
      const top = (d, w, q) => { const r = Math.min(0.36, Math.max(d.still ? 0.13 : 0.1, (w * 1.9) / d.R)); for (const [e, y, tone] of d.over) if (e > r * 1.12) rows.push(ring(d, e, y, p[tone], q)); const y = height([...d.over, ...d.heart], r); rows.push(ring(d, r, y, p.deep, q)); return end(d, r, y, q); };
      if (lo.still) foot = top(plate, first.w, angles(plate)); else { foot = bud(lo, first.w); rows.push({ at: foot.turn.map((v) => new Vector3(Math.cos(v) * foot.R, 0, Math.sin(v) * foot.R).applyQuaternion(lo.turn).add(foot.at)), tone: p.deep, r: 0.1, angles: foot.turn, joint: joint(lo) }); }
      line.forEach((s, n) => {
        const d = own[n], q = angles(d), r = Math.min(0.4, Math.max(0.1, (s.w * 2.4) / d.R)), y = height([...d.under, [1, 0]], r);
        climb(foot, end(d, r, y, q), s.w);
        rows.push(ring(d, r, y, p.deep, q)); for (const [e, y, tone] of d.under) if (e > r * 1.12) rows.push(ring(d, e, y, p[tone], q));
        const on = line[n + 1]; if (on) foot = top(d, on.w, q); else for (const [e, y, tone] of [...d.over, ...d.heart]) rows.push(ring(d, e, y, p[tone], q));
      });
      mb.sheet(rows);
    };
    chain(stems.find((s) => s.from < 0)); for (const s of stems) if (!grown.has(s)) chain(s);
    mb.rock();
  }

  /**
   * Turns each dish from its wished-for lean and sway to ones at which it meets none of the three
   * below it, however the stack rocks: as near the wish as there is room, else along with its neighbour.
   */
  #part(dishes, base) {
    const level = new Vector3(0, 1, 0), wishes = dishes.map(({ lean, amp }) => ({ lean, amp }));
    const ground = { at: new Vector3(0, 0.2, 0), R: base * 1.2, thick: base * 0.6, lean: [0, 0], amp: 0, slope: slopes(level, 0, 0) };
    const pose = (d, lean, amp) => {
      const tilt = Math.hypot(...lean);
      d.turn = new Quaternion().setFromAxisAngle(new Vector3(lean[0] / (tilt || 1), 0, lean[1] / (tilt || 1)), tilt);
      d.lean = lean; d.amp = amp; d.slope = slopes(level.clone().applyQuaternion(d.turn), d.tier, amp);
    };
    const clear = (lo, hi) => {
      const dx = hi.at.x - lo.at.x, dy = hi.at.y - lo.at.y, dz = hi.at.z - lo.at.z, reach = Math.min(hi.R, lo.R + Math.hypot(dx, dz));
      const thick = SPOTS.map((e) => upper((e * reach) / lo.R) * lo.thick + lower((e * reach) / hi.R) * hi.thick + 0.02 * dy);
      for (let k = 0; k < lo.slope.length; k += 2) {
        const sx = lo.slope[k], sz = lo.slope[k + 1], ax = hi.slope[k] - sx, az = hi.slope[k + 1] - sz, apart = Math.hypot(ax, az), steep = Math.hypot(sx, sz) + apart;
        const long = Math.sqrt(1 + steep * steep), room = dy - (sx * dx + sz * dz);
        // They come closest on the side where their slopes run together; a tilted dish reaches less far there.
        const along = apart > 1e-6 ? Math.abs((sx + ax / 2) * ax + (sz + az / 2) * az) / apart : 0, far = reach / Math.sqrt(1 + along * along);
        for (let n = 0; n < SPOTS.length; n++) if (room - apart * SPOTS[n] * far < thick[n] * long) return false;
      }
      return true;
    };
    for (let calm = 1; calm > 0.05; calm *= 0.8) {
      const done = dishes.every((d, i) => {
        const under = [dishes[i - 1] ?? ground, dishes[i - 2], dishes[i - 3]].filter(Boolean), like = under[0], wish = wishes[i];
        const fits = (k) => { pose(d, [0, 1].map((n) => lerp(like.lean[n], wish.lean[n] * calm, k)), lerp(like.amp, wish.amp * calm, k)); return under.every((o) => clear(o, d)); };
        if (fits(1)) return true;
        let lo = 0, hi = 1;
        for (let n = 0; n < 5; n++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
        return fits(lo);
      });
      if (done) return;
    }
    for (const d of dishes) pose(d, [0, 0], 0.01);
  }
}

const UP = new Vector3(0, 1, 0), ORIGIN = new Vector3();
/** The plate a tree stands on, from its hem to where the stem grows out of it. */
const PLATE = [[1, -0.12, 'under'], [1, 0.02, 'rim'], [0.86, 0.045, 'body'], [0.85, 0.045, 'deep'], [0.72, 0.06, 'deep'], [0.71, 0.06, 'band'], [0.5, 0.085, 'body'], [0.3, 0.16, 'deep'], [0.16, 0.3, 'body'], [0.1, 0.5, 'body']];
/** Rings of a stem, as shares of its way up, and its colours there. */
const CLIMB = [0.05, 0.12, 0.2, 0.3, 0.42, 0.54, 0.66, 0.78, 0.88, 0.95], SHADES = [[0, 'deep'], [0.16, 'body'], [0.42, 'band'], [0.6, 'body'], [0.82, 'deep'], [1, 'deep']];
const shade = (p, t) => { const i = Math.max(1, SHADES.findIndex(([at]) => at >= t)), [a, from] = SHADES[i - 1], [b, to] = SHADES[i]; return p[from].clone().lerp(p[to], (t - a) / (b - a)); };

/** Angles at which a dish that is not round is cut: evenly, and close on both sides of every ridge and every slot's edge, so that these stay sharp. */
function around(count, d) {
  const all = Array.from({ length: count + 1 }, (_, i) => (i / count) * TAU), add = (q, e) => { for (const v of [q - e, q + e]) if (v > 1e-4 && v < TAU - 1e-4) all.push(v); };
  if (d.fold) for (let k = 0; k <= FOLDS * 2; k++) add((k / (FOLDS * 2)) * TAU, 0.006);
  if (d.split) { const [wide] = slot(d); for (let k = 0; k <= SLOTS; k++) { add((k / SLOTS) * TAU, 0.002); add(((k + wide) / SLOTS) * TAU, 0.002); } }
  return all.sort((a, b) => a - b);
}

/** Middle of the topmost dish: a low button of rings, with a groove round its heart. */
const BUTTON = [[0.185, 0.126, 'body'], [0.18, 0.127, 'deep'], [0.165, 0.16, 'body'], [0.15, 0.168, 'rim'], [0.1, 0.17, 'band'], [0.092, 0.148, 'deep'], [0.066, 0.148, 'deep'], [0.056, 0.17, 'body'], [0, 0.176, 'band']];
const STEEP = 0.62; // radians: the most a dish leans at rest
const SPOTS = [0.12, 0.3, 0.5, 0.7, 0.85, 1]; // where between axis and rim two dishes are compared, as shares of the narrower one


/** Rings of a dish that grew in another way: below, above, its heart; of a body grown from two; of a knot. Those marked are enough for small trees. */
const UNDER = [[0.1, -0.24, 'deep', 1], [0.3, -0.15, 'under'], [0.42, -0.12, 'body'], [0.55, -0.095, 'body'], [0.56, -0.094, 'band'], [0.68, -0.07, 'band'], [0.69, -0.069, 'under', 1], [0.84, -0.045, 'under'], [0.97, -0.025, 'under']];
const OVER = [[1, 0, 'rim', 1], [0.975, 0.022, 'rim'], [0.9, 0.034, 'body'], [0.8, 0.05, 'body', 1], [0.79, 0.05, 'band'], [0.66, 0.066, 'band', 1], [0.65, 0.066, 'body'], [0.52, 0.085, 'body'], [0.38, 0.1, 'deep', 1], [0.3, 0.112, 'body']];
const HEART = [[0.17, 0.15, 'band'], [0.13, 0.2, 'deep'], [0.09, 0.215, 'body'], [0, 0.22, 'band']];
const GROWN = [[0.1, -0.24, 'deep', 1], [0.3, -0.16, 'under'], [0.55, -0.1, 'body'], [0.56, -0.098, 'band'], [0.69, -0.07, 'band'], [0.7, -0.068, 'under', 1], [0.97, -0.02, 'under'], [1, 0, 'rim', 1], [0.985, 0.052, 'rim', 1], [0.95, 0.06, 'deep', 1], [0.94, 0.06, 'rim'], [0.8, 0.06, 'body', 1], [0.79, 0.06, 'band'], [0.62, 0.06, 'band', 1], [0.61, 0.06, 'body'], [0.4, 0.06, 'deep', 1], [0.39, 0.06, 'body'], [0.16, 0.1, 'deep'], [0, 0.12, 'band', 1]];
const KNOT = [[0.1, -0.24, 'deep'], [0.7, -0.16, 'under'], [1, 0, 'rim'], [0.7, 0.14, 'body'], [0, 0.2, 'band']];
