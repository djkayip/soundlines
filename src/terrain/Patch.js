import { Vector3 } from 'three';
import { clamp } from '../core/math.js';
import { CELL } from '../config.js';

/** The ground of one region and what can be asked of it: height, slope, distance to tracks and water. */
export class Patch {
  /** @param {import('../open/Region.js').Region} region */
  constructor(region, data) {
    this.region = region; this.nx = Math.round(region.w / CELL) + 1; this.nz = Math.round(region.d / CELL) + 1;
    this.near = 1; // metres to one step of the two rasters of distances
    if (data) { Object.assign(this, data); this.paths = data.paths.map(unpack); }
  }

  sample(raster, x, z) {
    const n = this.nx, { x0, z0 } = this.region, fx = clamp((x - x0) / CELL, 0, n - 1.001), fz = clamp((z - z0) / CELL, 0, this.nz - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * n + i;
    return (raster[k] * (1 - u) + raster[k + 1] * u) * (1 - v) + (raster[k + n] * (1 - u) + raster[k + n + 1] * u) * v;
  }

  /** Visible surface height (ground or mountain, whichever is on top). */
  heightAt(x, z) { return this.sample(this.surface, x, z); }
  groundAt(x, z) { return this.sample(this.ground, x, z); }
  isMountain(x, z) { return this.heightAt(x, z) > this.groundAt(x, z) + 0.05; }
  distToTrack(x, z) { return this.sample(this.trackDist, x, z) * this.near; }
  distToWater(x, z) { return this.sample(this.waterDist, x, z) * this.near; }

  /** Gradient of the surface, as [dh/dx, dh/dz]. */
  slopeAt(x, z, e = 6) {
    return [(this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e), (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e)];
  }

  /** Itself as plain data, small enough to be handed on: distances to the decimetre, as what is drawn asks no more. */
  pack() {
    const coarse = (raster) => Uint16Array.from(raster, (d) => Math.min(65535, Math.round(d * 10)));
    return { near: 0.1, ground: this.ground.slice(), surface: this.surface.slice(), trackDist: coarse(this.trackDist), waterDist: coarse(this.waterDist), hubs: this.hubs, paths: this.paths.map(({ kind, rank, name, ko, loose, points }) => ({ kind, rank, name, ko, loose, line: Float32Array.from(points.flatMap((p) => [p.x, p.z, p.half])) })) };
  }
}

const unpack = ({ line, ...path }) => ({ ...path, points: Array.from({ length: line.length / 3 }, (_, i) => Object.assign(new Vector3(line[i * 3], 0, line[i * 3 + 1]), { half: line[i * 3 + 2] })) });
