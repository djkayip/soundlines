import { Forest } from '../flora/Forest.js';
import { Undergrowth } from '../flora/Undergrowth.js';
import { Creatures } from '../atmosphere/Creatures.js';
import { RingClouds } from '../atmosphere/RingClouds.js';
import { WindStreams } from '../atmosphere/WindStreams.js';
import { Ruins } from '../ruins/Ruins.js';
import { Patch } from '../terrain/Patch.js';
import { Rocks } from '../terrain/Rocks.js';
import { Soundlines } from '../terrain/Soundlines.js';
import { Terrain } from '../terrain/Terrain.js';

const LIFE = ['ruins', 'forest', 'undergrowth', 'rocks', 'rings', 'wind', 'creatures'];

/** One open region: its ground, its tracks and all that stands and moves there. */
export class Place {
  constructor(region) { this.region = region; this.whole = false; }

  /** Ground and tracks. @param {object} land  from survey() */
  settle({ patch, ground, hills, lines }) {
    this.patch = new Patch(this.region, patch); this.terrain = new Terrain({ ground, hills }); this.lines = new Soundlines(lines);
  }

  /**
   * What stands there, as steps to be done one at a time, a frame each: every one sends a good deal to the graphics chip.
   * Each names its layer and makes it. Without `light` the ruins are the same as before and stay.
   */
  furnish({ seed, life, jobs, light, early, points, decay, quarry, surface, onChange }) {
    const { region, patch } = this, make = {
      ruins: () => new Ruins(patch, life.ruins, jobs, light, quarry, decay, early),
      forest: () => Object.assign(new Forest(life.trees), { onChange }),
      undergrowth: () => new Undergrowth(life.under, seed),
      rocks: () => new Rocks(life.rocks, seed),
      rings: () => new RingClouds(seed, patch, region),
      wind: () => new WindStreams(seed, this.forest.trees, patch, region, surface),
      creatures: () => new Creatures(seed, patch, region, surface),
    };
    this.points = points;
    return LIFE.filter((name) => name !== 'ruins' || light).map((name) => ({ name, make: make[name] }));
  }

  /** Everything that is drawn. */
  get layers() { return [this.terrain, this.lines, ...LIFE.map((name) => this[name])].filter(Boolean); }

  /** Metres from here to what is planted. */
  away({ x, z }) { return Math.max(0, this.region.core(x, z)); }

  solidAt(x, z, y, out) {
    if (this.ruins?.visible) return this.ruins.occupied.solidAt(x, z, y, out);
    out.over = -Infinity; out.under = Infinity; return out;
  }

  dispose() { for (const layer of this.layers) { layer.removeFromParent(); layer.dispose(); } }
}
