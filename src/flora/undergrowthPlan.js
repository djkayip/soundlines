import { RNG, hashSeed } from '../core/prng.js';
import { Noise2D } from '../core/noise.js';
import { quality } from '../core/quality.js';
import { smoothstep } from '../core/math.js';
import { Scatter } from '../open/scatter.js';

export const FORMS = 5;
const TILE = 400, FIELD_COUNT = 78000;
const SPROUTS = 370000, NURSERY = 200; // plants of 10 cm to 1 m: how many the valley has, and the size of their tiles
export const TONES = [['#f2542f', 5], ['#ff7a50', 4], ['#d92b3a', 3], ['#ffab86', 2.4], ['#f7ece6', 1.8], ['#a81c34', 1]]; // colours, and how common they are
const totalW = TONES.reduce((s, c) => s + c[1], 0);

/** Where coral buds, pale shards and sprouts stand in one region. Undergrowth.js draws them. */
export function growUnder(field, trees, seed, ruins) {
  const { region } = field, rng = new RNG(hashSeed(seed, 'under', ...region.salt)), patch = new Noise2D(hashSeed(seed, 'patch')), out = new Scatter();
  const put = (x, z, scale, y = null, sprout = false) => {
    if (y === null) {
      if (region.core(x, z) > -10 || field.distToTrack(x, z) < (sprout ? 6.5 : 14) || field.distToWater(x, z) < (sprout ? 8 : 11) || field.isMountain(x, z) || ruins.blocked(x, z)) return false;
    }
    const s = sprout ? 0.08 + 0.55 * rng.next() ** 2.2 : scale * (0.3 + 1.9 * rng.next() ** 2.5); // many small, few large
    const turn = [rng.bell() * 0.3, rng.next() * 6.28, rng.bell() * 0.3], size = [s * rng.range(0.8, 1.3), s * rng.range(0.6, 1.25), s];
    let w = rng.next() * totalW, c = 0;
    while ((w -= TONES[c][1]) > 0) c++;
    const shade = rng.range(0.85, 1.12);
    out.put(sprout ? 'sprouts' : y === null ? 'open' : 'terrace', sprout ? NURSERY : TILE, x, (y ?? field.heightAt(x, z)) - 0.15 * s, z, turn, size, c, shade, rng.int(0, FORMS - 1) + (sprout ? 8 : 0));
    return true;
  };
  const skirt = (x, z, n, r0, reach, scale = 1.25, arm = null) => { for (let i = 0; i < n; i++) { const a = rng.next() * 6.28, r = r0 + rng.next() ** 1.6 * reach; if (arm) put(x + arm[0] * (((i * 0.618) % 1) * 2 - 1) + Math.cos(a) * r, z + arm[1] * (((i * 0.618) % 1) * 2 - 1) + Math.sin(a) * r, scale); else put(x + Math.cos(a) * r, z + Math.sin(a) * r, scale); } };

  // Skirts around every tree, and drifts gathered against the ruins.
  for (const t of trees) {
    const { x, z } = t.position;
    if (t.stage === 'sapling') skirt(x, z, rng.int(1, 4), 0.6 + t.foot * 0.5, 5, 0.7);
    else skirt(x, z, Math.round(rng.range(6, 18) * Math.max(1, t.foot / 14)), Math.min(4 + t.sphere.radius * 0.25, t.foot * 0.8 + 3), 26 + t.foot * 0.4);
  }
  for (const r of ruins.list) skirt(r.x, r.z, rng.int(60, 110), r.reach * 0.35, r.reach * 1.1, undefined, r.arm);
  for (const s of ruins.sockets) {
    if (s.kind === 'crevice') skirt(s.x, s.z, 14, 1, 14);
    else for (let i = 0; i < 7; i++) put(s.x + rng.bell() * 6, s.z + rng.bell() * 6, 1.2, s.y);
  }
  // Drifts across open ground, thickest along noise ridges.
  const drifts = region.portion(FIELD_COUNT);
  for (let i = 0, tries = 0; i < drifts && tries < drifts * 8; tries++) {
    const [x, z] = region.anywhere(rng);
    const d = smoothstep(0.52, 0.86, patch.ridged(x / 170, z / 170, 3)) * (field.distToTrack(x, z) < 400 ? 1 : 0.35);
    if (!rng.chance(d)) continue;
    put(x, z, 1.05); i++;
  }
  // Sprouts come up in beds: at the feet of trees, along the tracks and in the open.
  const tracks = field.paths.filter((p) => p.kind !== 'water'), feet = trees.filter((t) => region.core(t.position.x, t.position.z) < 0);
  const sprouts = region.portion(SPROUTS) * quality.sprouts;
  for (let i = 0, tries = 0; i < sprouts && tries < sprouts; tries++) {
    const where = rng.next(), a = rng.next() * 6.28;
    let [x, z] = region.anywhere(rng);
    if (where < 0.62 && tracks.length) { const q = rng.pick(rng.pick(tracks).points), d = q.half + 2 + 62 * rng.next() ** 1.5; x = q.x + Math.cos(a) * d; z = q.z + Math.sin(a) * d; }
    else if (where < 0.76 && feet.length) { const t = rng.pick(feet), d = t.foot + rng.range(1, 14); x = t.position.x + Math.cos(a) * d; z = t.position.z + Math.sin(a) * d; }
    if (region.core(x, z) > 0) continue;
    const spread = rng.range(1.5, 9);
    for (let n = rng.int(6, 26); n > 0; n--) { const r = spread * rng.next() ** 0.8, b = rng.next() * 6.28; if (put(x + Math.cos(b) * r, z + Math.sin(b) * r, 1, null, true)) i++; }
  }
  return out.pack();
}
