import { RNG, hashSeed } from '../core/prng.js';
import { Scatter } from '../open/scatter.js';

export const FORMS = 4;
export const TONES = ['#e6d8b8', '#d3c3a0', '#bdb49c', '#efe7d4', '#a9a48f']; // dry sand and bone: neither the plum of the hills nor the coral of the plants
const TILE = 300, GROUPS = 12500; // groups of stones in the valley: a larger one and what broke off it

/** Where the stones of one region lie, thickest under the hills, by the streams and around the ruins. Rocks.js draws them. */
export function strewRocks(field, seed, ruins) {
  const { region } = field, rng = new RNG(hashSeed(seed, 'rocks', ...region.salt)), out = new Scatter(), groups = region.portion(GROUPS), water = field.paths.filter((p) => p.kind === 'water');
  const put = (x, z, s, tone) => {
    if (region.core(x, z) > -10 || field.distToTrack(x, z) < 8 + s || field.distToWater(x, z) < 5 || field.isMountain(x, z) || ruins.blocked(x, z)) return;
    const turn = [rng.bell() * 0.35, rng.next() * 6.28, rng.bell() * 0.35], size = [s * rng.range(0.8, 1.35), s * rng.range(0.5, 0.95), s], shade = rng.range(0.88, 1.08);
    out.put('rocks', TILE, x, field.heightAt(x, z) - s * 0.08, z, turn, size, tone, shade, rng.int(0, FORMS - 1));
  };
  for (let i = 0; i < groups; i++) {
    const where = rng.next(), a = rng.next() * 6.28;
    let [x, z] = region.anywhere(rng);
    if (where < 0.2 && water.length) { const p = rng.pick(rng.pick(water).points), d = 7 + 26 * rng.next() ** 1.5; x = p.x + Math.cos(a) * d; z = p.z + Math.sin(a) * d; }
    else if (where < 0.42 && ruins.list.length) { const r = rng.pick(ruins.list), d = r.reach * rng.range(0.6, 1.7), t = r.arm ? ((a * 7.3) % 2) - 1 : 0; x = r.x + Math.cos(a) * d + (r.arm?.[0] ?? 0) * t; z = r.z + Math.sin(a) * d + (r.arm?.[1] ?? 0) * t; }
    else if (where < 0.8) { // scree: only where a hill rises close by
      let foot = false;
      for (let k = 0; k < 6 && !foot; k++) foot = field.isMountain(x + Math.cos(k * 1.047) * 28, z + Math.sin(k * 1.047) * 28);
      if (!foot && rng.chance(0.75)) continue;
    }
    const large = 0.18 + 1.15 * rng.next() ** 3, tone = rng.int(0, TONES.length - 1);
    put(x, z, large, tone);
    for (let n = rng.int(3, 11); n > 0; n--) { const d = large + 0.3 + rng.next() ** 1.6 * (3 + large * 5), b = rng.next() * 6.28; put(x + Math.cos(b) * d, z + Math.sin(b) * d, large * rng.range(0.1, 0.5) + 0.04, rng.chance(0.7) ? tone : rng.int(0, TONES.length - 1)); }
  }
  return out.pack();
}
