import { regionAt } from '../open/Region.js';

/** All the land there is just now, asked as one: the fine ground of every open region, and the far land around and between. */
export class Land {
  constructor(far) { this.far = far; /** @type {Map<string, import('./Patch.js').Patch>} */ this.patches = new Map(); }

  patchAt(x, z) { const r = regionAt(x, z); return r && this.patches.get(r.id); }

  heightAt(x, z) { return this.patchAt(x, z)?.heightAt(x, z) ?? this.far.at(x, z); }
  groundAt(x, z) { return this.patchAt(x, z)?.groundAt(x, z) ?? this.far.at(x, z); }
  isMountain(x, z) { return this.patchAt(x, z)?.isMountain(x, z) ?? false; }
  distToTrack(x, z) { return this.patchAt(x, z)?.distToTrack(x, z) ?? Infinity; }
  distToWater(x, z) { return this.patchAt(x, z)?.distToWater(x, z) ?? Infinity; }

  get paths() { return [...this.patches.values()].flatMap((p) => p.paths); }
  get hubs() { return [...this.patches.values()].flatMap((p) => p.hubs); }
}
