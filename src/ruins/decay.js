import { block, frame, hash3, KIND, noise3 } from './solids.js';

/**
 * What time does to a finished building. Every rule reads the same few numbers (0..1):
 *
 *   collapse  how much has come down: from the crown, and from the ruin's own weak side
 *   erosion   how far edges are worn round and facing stone has fallen away
 *   burial    how deep it has sunk, and how high the ground has drifted against it
 *
 * With all three at zero the building stands as it was made.
 */
export const DECAY = { collapse: 0.6, erosion: 0.65, burial: 0.45, overgrowth: 0.75 };
export const DECAY_PRESETS = {
  Fresh: { collapse: 0, erosion: 0.08, burial: 0.05, overgrowth: 0.1 },
  Worn: { collapse: 0.25, erosion: 0.35, burial: 0.15, overgrowth: 0.35 },
  Ancient: { ...DECAY },
  Remnant: { collapse: 0.89, erosion: 1, burial: 0.84, overgrowth: 1 },
};

/** Ages that ruins of one style may have side by side: -1 is Worn, 0 the setting of the whole world, 1 Remnant. */
export const AGES = [-1, -0.5, 0, 0.5, 1];
/** The world's setting as it has come out at a ruin of this age. What was set to nothing stays so. */
export function aged(decay, age = 0) {
  if (!age) return decay;
  const to = DECAY_PRESETS[age < 0 ? 'Worn' : 'Remnant'], out = { ...decay };
  for (const k of Object.keys(DECAY)) out[k] = Math.min(1, decay[k] * (1 + Math.abs(age) * (to[k] / DECAY[k] - 1)));
  return out;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;

/** 0 on the side that holds, 1 on the side that gives way. */
const weakness = (g) => (x, z) => ease(-0.75, 0.95, (x * g.weak[0]) / (g.L * 0.5) + (z * g.weak[1]) / (g.W * 0.5));

/** Decides the end of one projecting chamber. Always draws the same numbers, so the design never shifts. */
export const fateOf = (g, decay) => (yaw, rise, rng) => {
  const luck = rng.next(), at = rng.range(0.42, 0.7), lean = rng.range(-0.7, 0.7);
  const side = 0.5 + 0.5 * (Math.cos(yaw) * g.weak[0] + Math.sin(yaw) * g.weak[1]);
  return { lost: luck < decay.collapse * (0.18 + 0.62 * side + 0.3 * rise), at, lean };
};

/** Openings torn through a thin skin, most of them high up and on the weak side. */
export const holesOf = (g, decay) => (f, skin, h) => {
  const { collapse: c } = decay;
  if (c < 0.03) return;
  const weak = weakness(g), o = g.seed % 97, broken = (x, y, z) => {
    const n = noise3(x / 27 + o, y / 21, z / 27 + 5) * 0.72 + noise3(x / 9.5 + 3, y / 9.5 + o, z / 9.5) * 0.28;
    return (1.02 - c * (0.34 + 0.3 * weak(x, z) + 0.12 * clamp01(y / h)) - n) * 9.5;
  };
  f.cut((x, y, z) => broken(x, y, z), { broken: true });
};

/** Bring the crown down along a stepped, ragged line that follows the courses of the masonry. */
export function breakDown(f, g, decay) {
  const { collapse: c } = decay, { style, H, L, seed } = g;
  if (c < 0.03) return;
  const weak = weakness(g), o = (seed % 211) * 0.37, q = style === 'inverted' ? 2.6 : style === 'cluster' ? 4.2 : 1.2, wide = Math.max(24, H * (style === 'cluster' ? 0.6 : 0.42));
  const depth = { inverted: 0.85, cluster: 0.95, shell: 0.5, sweep: 0.56 }[style], thin = style === 'shell' || style === 'sweep', crown = style === 'shell' ? 1.12 : style === 'sweep' ? 1.2 : 1.14;
  const line = (x, z) => {
    const n = noise3(x / wide + o, 0.5, z / wide) * 0.68 + noise3(x / (wide * 0.36), 4.5, z / (wide * 0.36) + o) * 0.32;
    return H * (crown - depth * c * (0.26 + 0.84 * weak(x, z)) + (n - 0.5) * c * (style === 'inverted' ? 0.62 : 0.52));
  };
  f.cut((x, y, z) => {
    const l = line(x, z);
    if (thin) return (l - y) / 2.4; // a thin skin tears, it does not shed courses
    const far = Math.abs(y - l) - q;
    if (far > 5) return (y > l ? -far : far) / 3.6;
    // Near the break, bricks and panels come away whole: jitter by block, then snap to courses.
    const b = q * 1.7, j = (hash3(Math.floor((x + z * 0.31) / b), 7, Math.floor((z - x * 0.31) / b)) - 0.5) * q * 0.9, v = (l + j) / q, i = Math.floor(v);
    return (q * (i + clamp01((v - i - 0.5) * 2.4 + 0.5)) - y) / 4;
  }, { broken: true });
  if (style !== 'cluster' || c < 0.2) return;
  // Slab construction also shears: one clean, tilted plane through the weak shoulder.
  const F = frame(g.weak[0] * L * 0.2, H * (1.02 - 0.34 * c), g.weak[1] * g.W * 0.2, Math.atan2(g.weak[1], g.weak[0]));
  f.void(block(F, -H, H * 3, [0, -0.62], H * 3, -H * 3, H * 3), { broken: true });
}

/**
 * Everything that has gathered at the foot: talus below the break, half-buried blocks
 * fanned out from the weak side, and drifted earth. `lie(x, z)` is the ground, `room(x, z)`
 * how far it is to the nearest track, both in the ruin's own frame.
 */
export function gather(f, g, decay, rng, { lie, room, edge }) {
  const { collapse: c, burial: b, erosion: e } = decay, { H, L, W, style, seed } = g, weak = weakness(g), o = (seed % 173) * 0.41;
  const heap = c * H * { inverted: 0.2, cluster: 0.27, shell: 0.17, sweep: 0.075 }[style] + e * 1.6;
  // Drifts bank against the weather side and flow out into the valley floor.
  const drift = (x, z) => (b > 0.02 ? Math.min(b * H * 0.2 * (0.25 + 1.3 * noise3(x / 34 + 8, 3.5, z / 34 + o)) * (1.1 - 0.6 * weak(x, z)) - Math.max(0, edge(x, z)) * 0.36, room(x, z) * 0.45) : 0) - 1;
  if (heap > 1) {
    const talus = (x, z) => {
      const n = noise3(x / 21 + o, 1.5, z / 21), m = noise3(x / 6.5, 2.5, z / 6.5 + o), out = Math.max(0, edge(x, z));
      const t = heap * (0.16 + 0.84 * weak(x, z)) * (0.35 + 1.1 * n) - out * (0.5 + 0.25 * m) + (m - 0.5) * 3.2 + (noise3(x / 3.1, 5.5, z / 3.1 + o) - 0.5) * 2.2;
      const bed = Math.max(0, drift(x, z)), v = Math.min(t, room(x, z) * 0.6) - 1.2 - bed;
      return bed + (v < 1 ? v * 2 - 1 : v); // dips under the ground, or the drift on it, at a clear edge: two skins that nearly touch would flicker between stone and earth
    };
    f.add((x, y, z) => { const t = lie(x, z) + talus(x, z); return y - t > 9 || y - t < -14 ? (y - t) / 2 : (y - t) / 1.7; }, { core: 1, kind: KIND.rubble, tone: 0.3 });
    // Fallen blocks, the largest nearest the wall. They lie in the fan of the collapse, never on a track.
    const count = Math.round((5 + 30 * c) * Math.min(1.3, (L + W) / 190)), hollow = style === 'cluster' ? 3 : 0, rim = style === 'inverted' ? L * 0.14 : 0; // what breaks off a widening mass lands well away from its foot
    const heading = Math.atan2(g.weak[1] * L, g.weak[0] * W);
    for (let i = 0, tries = 0; i < count && tries < count * 4; tries++) {
      const a = heading + rng.bell() * 1.75, u = rng.next(), size = i < hollow ? rng.range(7, 10.5) : rng.range(1.6, 5.4) * (1 - 0.45 * u) * (style === 'shell' ? 0.8 : 1), spin = rng.range(0, TAU), tip = rng.range(-0.5, 0.5), rake = [rng.range(-0.3, 0.3), rng.range(-0.3, 0.3)], ratio = [rng.range(0.7, 1.5), rng.range(0.5, 0.8), rng.range(0.6, 1)];
      const ca = Math.cos(a), sa = Math.sin(a); let r = 0;
      while (edge(ca * r, sa * r) < size * 0.6 + rim * u + u * u * (8 + H * 0.4 * c) && r < 300) r += 3;
      const x = ca * r, z = sa * r;
      if (room(x, z) < size * 1.6 + 2) continue;
      i++;
      const F = frame(x, lie(x, z) + Math.max(0, talus(x, z)) + size * 0.16, z, spin, tip), [p, q, s] = ratio.map((v) => v * size);
      const body = block(F, [-p, rake[1]], [p, rake[0]], [-q, 0.1], [q, -0.08], [-s, 0, rake[0]], [s, 0, rake[1]]);
      if (i <= hollow && c > 0.3) { // a chamber that came down in one piece
        const k = g.thin; f.solid(block(F, -p * 1.3, [p * 1.3, 0.3], -q * 1.5, q * 1.5, -s, s), { tone: 0.2, kind: KIND.panel });
        f.void(block(F, -p * 0.4, p * 9, -q * 1.5 + k, q * 1.5 - k, -s + k, s - k), { tone: () => 0.93 });
      } else f.solid(body, { tone: 0.15 + 0.2 * u, core: 0.35 });
    }
  }
  if (b > 0.02) f.add((x, y, z) => (y - lie(x, z) - drift(x, z)) / 1.3, { kind: KIND.earth, tone: 0.5 });
}

/** How far a ruin has sunk, in units, and how far it leans, in radians. */
export const settling = (g, decay) => ({ sink: decay.burial * g.H * 0.17, tilt: decay.burial * g.tilt });
