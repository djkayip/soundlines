import { CORE, REGIONS, SUMMIT } from '../config.js';
import { beyond, clamp } from '../core/math.js';
import { lonLatToWorld } from '../data/projection.js';

const EDGE = 60; // metres that plants of a round region keep from the end of its land

/** One part of the open world: where its land lies, and which of it is planted (REGIONS in config.js). Knows nothing of what stands there. */
export class Region {
  constructor({ land: [x0, z0, w, d], core, middle, radius, start, ...rest }) {
    Object.assign(this, rest, { x0, z0, w, d, radius });
    /** What sets its random numbers apart from those of other regions. */
    this.salt = rest.id === REGIONS[0].id ? [] : [rest.id];
    this.cx = x0 + w / 2; this.cz = z0 + d / 2;
    const [x, z] = middle ? lonLatToWorld(middle.lon, middle.lat) : [this.cx, this.cz];
    /** The planted part: its middle and half-sizes. */
    this.at = { x, z }; this.half = core ?? { x: radius, z: radius };
    const [sx, sz] = lonLatToWorld(start.lon, start.lat); this.start = { x: sx, z: sz };
    const [tx, tz] = lonLatToWorld(SUMMIT.lon, SUMMIT.lat), far = Math.hypot(tx - sx, tz - sz);
    /** From there towards Bukhansan. */
    this.view = { x: (tx - sx) / far, z: (tz - sz) / far, yaw: Math.atan2(tz - sz, tx - sx) };
    /** Planted ground compared with that of the valley: how many of everything grow here. */
    this.share = (radius ? Math.PI * radius ** 2 : 4 * core.x * core.z) / (4 * CORE.x * CORE.z);
  }

  /** How many of something stand here, if the valley has `n`. */
  portion(n) { return this.share === 1 ? n : Math.max(1, Math.round(n * this.share)); }

  /** Metres outside the fine ground, negative within. */
  land(x, z) { return Math.max(Math.abs(x - this.cx) - this.w / 2, Math.abs(z - this.cz) - this.d / 2); }

  /** Metres outside the planted part, negative within. */
  core(x, z) { return this.radius ? Math.max(Math.hypot(x - this.at.x, z - this.at.z) - this.radius, this.land(x, z) + EDGE) : beyond(x - this.at.x, z - this.at.z, this.half); }

  /** The place within the planted part, `inset` from its rim, that is nearest to this one or nearly so. */
  into(x, z, inset = 0) {
    const { at, half } = this, a = half.x - inset, b = half.z - inset; let u = clamp(x - at.x, -a, a), v = clamp(z - at.z, -b, b);
    if (this.radius) { const far = Math.hypot(u, v), k = Math.min(1, a / (far || 1)); u *= k; v *= k; }
    return [at.x + u, at.z + v];
  }

  /** Whether this lies within `gap` metres of a region that is planned before this one: what is large keeps clear of what may stand there. */
  yields(x, z, gap) { for (const r of regions) { if (r === this) return false; if (r.land(x, z) < gap) return true; } return false; }

  /** A place in the box round the planted part, at least `inset` metres from its rim. */
  anywhere(rng, inset = 0) { const { x, z } = this.half; return [this.at.x + rng.range(inset - x, x - inset), this.at.z + rng.range(inset - z, z - inset)]; }
}

export const regions = REGIONS.map((r) => new Region(r));
export const regionOf = (id) => regions.find((r) => r.id === id);
/** The region whose land this is, or none. */
export const regionAt = (x, z) => regions.find((r) => r.land(x, z) <= 0);
/** Metres to the nearest fine ground, negative on it. */
export const outside = (x, z) => regions.reduce((m, r) => Math.min(m, r.land(x, z)), Infinity);
