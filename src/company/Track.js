import { Quaternion, Vector3 } from 'three';
import { clamp } from '../core/math.js';

/*
 * Where another visitor is, out of the few places a second they tell of. Free of DOM and scene, so it can be tested in Node.
 */
export const STRIDE = 12;             // numbers told of one seed: which, place and speed seen from the craft, facing, how far loose
const LEAST = 110, MOST = 650;        // milliseconds by which one is shown late, so that there is always a next place to go to
const AHEAD = 320;                    // and at most so many of them are made up for by flying on along the way
const GAP = 1500;                     // a longer silence than this was a rest, not a journey

/** A cubic from place to place that also keeps the speed at both ends. Writes the speed into `rate`. */
function curve(a, va, b, vb, s, t, out, rate) {
  const t2 = t * t, t3 = t2 * t, h0 = 2 * t3 - 3 * t2 + 1, h1 = (t3 - 2 * t2 + t) * s, h2 = 3 * t2 - 2 * t3, h3 = (t3 - t2) * s;
  out.set(0, 0, 0).addScaledVector(a, h0).addScaledVector(va, h1).addScaledVector(b, h2).addScaledVector(vb, h3);
  if (!rate) return;
  const d0 = (6 * t2 - 6 * t) / s, d1 = 3 * t2 - 4 * t + 1, d3 = 3 * t2 - 2 * t;
  rate.set(0, 0, 0).addScaledVector(a, d0).addScaledVector(va, d1).addScaledVector(b, -d0).addScaledVector(vb, d3);
}

export class Track {
  constructor() {
    this.told = []; this.shift = Infinity; this.late = 260; this.every = 125; this.rough = 20;
    this.at = new Vector3(); this.velocity = new Vector3(); this.facing = new Quaternion(); this.boost = 0; this.afoot = false; this.known = false;
    this.seeds = new Map(); // seed -> { at, velocity, facing, free } as seen from the craft
  }

  /** @param {number[]} numbers  stamp, place, facing, velocity, turbo, 1 for one on foot, then STRIDE numbers a seed  @param {number} now  milliseconds */
  hear([stamp, x, y, z, qx, qy, qz, qw, vx, vy, vz, boost, gait, ...rest], now) {
    const last = this.told.at(-1);
    if (last && stamp <= last.stamp) return;
    const it = { stamp, at: new Vector3(x, y, z), facing: new Quaternion(qx, qy, qz, qw).normalize(), velocity: new Vector3(vx, vy, vz), boost, afoot: gait === 1, seeds: new Map() };
    for (let i = 0; i + STRIDE <= rest.length; i += STRIDE) { const [s, a, b, c, u, v, w, fx, fy, fz, fw, free] = rest.slice(i, i + STRIDE); it.seeds.set(s, { at: new Vector3(a, b, c), velocity: new Vector3(u, v, w), facing: new Quaternion(fx, fy, fz, fw).normalize(), free: clamp(free) }); }
    const lag = now - stamp;
    if (last) {
      const gap = stamp - last.stamp;
      if (gap > GAP) this.told.push({ ...last, stamp: stamp - 200, velocity: new Vector3(), seeds: new Map() }); // it had stood still until just now
      else { this.every += (gap - this.every) * 0.15; this.rough += (Math.abs(lag - this.shift) - this.rough) * 0.1; }
      if (last.at.distanceTo(it.at) > 60 + 0.4 * gap) this.told.length = 0; // set down elsewhere, not flown there
    }
    this.shift = lag < this.shift ? lag : this.shift + Math.min(2, lag - this.shift) * 0.05; // the quickest message so far tells how far apart the two clocks are
    this.told.push(it);
    if (this.told.length > 24) this.told.shift();
  }

  /** The moment of theirs that is shown now. */
  moment(now) { return now - this.shift - this.late; }

  /** Bring place, facing and seeds up to `now`. */
  update(now, dt) {
    if (!this.told.length) return;
    const want = clamp(this.every * 1.15 + this.rough * 2 + 20, LEAST, MOST);
    this.late += clamp(want - this.late, -60 * dt, 200 * dt); // so slowly that nobody sees their pace change
    const when = this.moment(now), told = this.told;
    while (told.length > 2 && told[1].stamp < when) told.shift();
    const a = told[0], b = told[1];
    this.seeds.clear(); this.afoot = a.afoot;
    if (!b || when <= a.stamp) { const on = clamp((when - a.stamp) / 1000, -0.5, 0.5); this.at.copy(a.at).addScaledVector(a.velocity, on); this.velocity.copy(a.velocity); this.facing.copy(a.facing); this.boost = a.boost; for (const [k, s] of a.seeds) this.seeds.set(k, s); }
    else {
      const past = when > b.stamp, s = (b.stamp - a.stamp) / 1000, t = Math.min(1, (when - a.stamp) / 1000 / s);
      curve(a.at, a.velocity, b.at, b.velocity, s, t, this.at, this.velocity);
      if (past) this.at.addScaledVector(b.velocity, Math.min(0.5, (when - b.stamp) / 1000)); // nothing newer yet: straight on for a while
      this.facing.slerpQuaternions(a.facing, b.facing, t); this.boost = a.boost + (b.boost - a.boost) * t;
      for (const [k, v] of b.seeds) {
        const u = a.seeds.get(k);
        if (!u) { if (t >= 1) this.seeds.set(k, v); continue; }
        const at = new Vector3(); curve(u.at, u.velocity, v.at, v.velocity, s, t, at);
        this.seeds.set(k, { at, velocity: u.velocity.clone().lerp(v.velocity, t), facing: u.facing.clone().slerp(v.facing, t), free: u.free + (v.free - u.free) * t });
      }
    }
    // They are shown a little late, but one who flies alongside must be seen alongside: so the way is carried on by about that much.
    this.at.addScaledVector(this.velocity, Math.min(this.late, AHEAD) / 1000);
    this.known = true;
  }
}
