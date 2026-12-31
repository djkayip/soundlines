import { clamp, smoothstep } from '../core/math.js';

const STRIDE = 0.72;               // metres a step
const PAUSE = 1300;                // milliseconds without a step after which one stands
const STALE = 200;                 // metres of uncertainty above which a place says nothing
const CUT = 45;                    // metres of error at which the view is set down anew instead of gliding there

/**
 * Where someone on foot is, out of a satellite fix a second that is metres off, and the steps the phone feels.
 * A Kalman filter keeps place and velocity together, so that between two fixes one goes on at the pace one has; steps say at
 * once when one sets off and when one stands, which satellites tell seconds late. What is shown glides after that estimate and
 * hardly moves while one stands. World metres, x east, z south; milliseconds. No DOM in here, so it runs in Node.
 */
export class Footing {
  constructor() { this.reset(); }
  reset() {
    this.known = false; this.x = this.z = this.vx = this.vz = 0; this.pp = 1e4; this.pv = 0; this.vv = 1; this.when = 0;
    this.shown = { x: 0, z: 0 }; this.gx = this.gz = 0; this.accuracy = Infinity; this.fixed = -Infinity; this.feels = false; this.steps = []; this.high = 9.81; this.low = 0; this.up = false; this.cut = false;
  }

  /** Stand here, for want of a true place. */
  begin(x, z, now) { Object.assign(this, { known: true, x, z, vx: 0, vz: 0, pp: 1, pv: 0, vv: 0.5, when: now, cut: true }); this.shown.x = x; this.shown.z = z; }

  /** A place from the satellites. `accuracy` metres; `speed` m/s and `course` radians clockwise from north, where known. */
  fix(x, z, accuracy, speed, course, now) {
    if (!(accuracy < 2000)) return;
    if (this.known && accuracy > STALE && accuracy > this.accuracy) return;
    const was = this.fixed; this.fixed = now;
    if (!this.known) { this.begin(x, z, now); this.accuracy = accuracy; this.pp = accuracy ** 2; return; }
    this.#to(now); this.accuracy = accuracy;
    const away = Math.hypot(x - this.x, z - this.z), noise = Math.max(3, accuracy) ** 2;
    if ((away > 4 * accuracy + CUT) || now - was > 20000) { Object.assign(this, { x, z, vx: 0, vz: 0, pp: noise, pv: 0, vv: 1 }); return; } // out of a tunnel, or the phone was asleep
    this.#place(x, z, noise * (this.standing(now) ? 8 : 1)); // while one stands, a place that wanders is not one's own doing
    if (speed >= 0.5 && Number.isFinite(course)) this.#pace(Math.sin(course) * speed, -Math.cos(course) * speed, 0.2);
    else if (speed >= 0 && speed < 0.4) this.#pace(0, 0, 0.15);
    this.speed = speed >= 0 ? speed : undefined;
  }

  /** The phone's acceleration, gravity included, in m/s². `heading` is where it looks: the way one sets off. */
  feel(ax, ay, az, heading, now) {
    const a = Math.hypot(ax, ay, az), dt = clamp((now - (this.felt ?? now)) / 1000, 0, 0.1); this.felt = now;
    if (!Number.isFinite(a)) return;
    this.feels = true;
    this.high += (a - this.high) * (1 - Math.exp(-dt / 0.6)); this.low += (a - this.high - this.low) * (1 - Math.exp(-dt / 0.05)); // what is slow is gravity, what is quick is a rattle
    if (this.low < 0.1) this.up = false;
    if (this.up || this.low < 0.7) return;
    this.up = true; const last = this.steps.at(-1) ?? -Infinity;
    if (now - last < 270) return;
    if (now - last > PAUSE) this.steps.length = 0;
    this.steps.push(now); if (this.steps.length > 5) this.steps.shift();
    const s = this.steps, gap = (now - s[0]) / (s.length - 1);
    if (s.length < 3 || gap > 1000 || !this.known) return; // a rhythm, not a jolt
    this.#to(now);
    const pace = clamp((STRIDE * 1000) / gap, 0.6, 2.4), going = Math.hypot(this.vx, this.vz), known = going > 0.6 && now - this.fixed < 4000; // once under way the satellites know the way better than the eyes, which may look aside
    const [e, s2] = known ? [this.vx / going, this.vz / going] : [Math.sin(heading), -Math.cos(heading)];
    this.#pace(e * pace, s2 * pace, known ? 0.6 : 0.3); this.walked = now;
  }

  /** No steps are felt. Where there is no sensor for them, or in a car or a train, one never knows; and whom the satellites see moving at a walk does walk, however quietly. */
  standing(now) { return this.feels && now - (this.walked ?? -Infinity) > PAUSE && !(this.speed > 1.2); }

  /** Whether one is on one's way, by steps or by satellite. */
  going(now) { return this.known && ((!this.standing(now) && Math.hypot(this.vx, this.vz) > 0.45) || (this.speed > 0.8 && now - this.fixed < 3000)); }

  #to(now) {
    const dt = clamp((now - this.when) / 1000, 0, 1); this.when = Math.max(now, this.when);
    if (!dt) return;
    const still = this.standing(now), lost = now - this.fixed > 6000 && now - (this.walked ?? -Infinity) > PAUSE, q = still ? 0.02 : 0.35;
    this.x += this.vx * dt; this.z += this.vz * dt;
    this.pp += 2 * dt * this.pv + dt * dt * this.vv + (q * dt ** 3) / 3; this.pv += dt * this.vv + (q * dt * dt) / 2; this.vv += q * dt;
    if (still || lost) { const keep = Math.exp(-dt * (still ? 5 : 1.5)); this.vx *= keep; this.vz *= keep; this.vv = Math.max(0.02, this.vv * keep); this.pv *= keep; }
  }
  #place(x, z, noise) {
    const s = this.pp + noise, k = this.pp / s, l = this.pv / s, dx = x - this.x, dz = z - this.z;
    this.x += k * dx; this.z += k * dz; this.vx += l * dx; this.vz += l * dz;
    this.vv -= l * this.pv; this.pv *= 1 - k; this.pp *= 1 - k;
  }
  #pace(vx, vz, noise) {
    const s = this.vv + noise, k = this.pv / s, l = this.vv / s, dx = vx - this.vx, dz = vz - this.vz;
    this.x += k * dx; this.z += k * dz; this.vx += l * dx; this.vz += l * dz;
    this.pp -= k * this.pv; this.pv *= 1 - l; this.vv *= 1 - l;
  }

  /** What to show now. Sets `cut` when the place is too far off to glide there. */
  update(dt, now) {
    if (!this.known) return this.shown;
    this.#to(now);
    const { shown } = this, speed = Math.hypot(this.vx, this.vz), dx = this.x - shown.x, dz = this.z - shown.z, off = Math.hypot(dx, dz);
    const ease = 1 - Math.exp(-3.5 * dt); this.gx += (this.vx - this.gx) * ease; this.gz += (this.vz - this.gz) * ease; // nobody is at full pace at once
    if (off > CUT) { shown.x = this.x; shown.z = this.z; this.cut = true; return shown; }
    // It moves at one's own pace, and what is amiss is made up for so gently that it is not felt as sliding.
    const most = this.standing(now) ? 0.05 + 0.6 * smoothstep(8, 25, off) : 0.3 + 0.45 * speed + 1.2 * smoothstep(8, 25, off), mend = off > 1e-4 ? (Math.min(off * 0.9, most) * dt) / off : 0;
    shown.x += this.gx * dt + dx * mend; shown.z += this.gz * dt + dz * mend;
    return shown;
  }
}
