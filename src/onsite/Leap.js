import { lerp, smoothstep } from '../core/math.js';

/** Felt in metres a second squared, gravity included. A jump: the legs push off, then for a while nothing weighs anything. */
const PUSH = 13.5, WEIGHTLESS = 4.6; // more than this just before; less than this in the air
const FLOATS = 170, WITHIN = 450;    // milliseconds in the air before it counts (running has 100 to 150, a shake less), and since the push: a phone that is dropped was not pushed
/** Up fast, against the air, and down like something with hardly any weight. */
const UP = { most: 62, thrust: 16, air: 1.2, sinks: 4.6, lands: 1.4, soft: 9 }; // metres a second at first, how quickly that is reached, drag, sinking speed, the same on touching down, and from how many metres above ground it slows

/**
 * Whoever jumps with the phone in hand shoots up some 50 m in this world and floats back down to where they stand. As long as
 * they walk they stay up and travel through the air; standing still they sink again.
 * No DOM in here, so it runs in Node.
 */
export class Leap {
  constructor() { this.height = 0; this.calm = false; this.reset(); }
  reset() { this.height = this.speed = 0; this.aloft = false; this.t = 0; this.pushed = -Infinity; this.since = null; this.held = 0; }

  /** @returns {boolean}  whether one has just jumped */
  feel(ax, ay, az, now) {
    const a = Math.hypot(ax, ay, az); if (!Number.isFinite(a)) return false;
    if (a > PUSH) this.pushed = now;
    if (a > WEIGHTLESS) { this.since = null; return false; }
    if (this.since === null) this.since = now - this.pushed < WITHIN ? now : Infinity;
    if (now - this.since < FLOATS || this.since === Infinity) return false;
    this.since = Infinity; return this.go(); // once a jump
  }

  /** Off the ground. Not again before one is down. */
  go() { if (this.aloft) return false; this.aloft = true; this.t = 0; this.speed = 0; return true; }

  /**
   * @param {number} roof  metres above the ground to whatever hangs there
   * @param {boolean} walks  whether one is on one's way: then one keeps one's height
   * @param {number} floor  metres above the ground to the top of masonry one floats over, or 0
   * @returns {number} metres above the ground
   */
  update(dt, roof = Infinity, walks = false, floor = 0) {
    if (!this.aloft) return 0;
    for (let left = Math.min(dt, 0.25); left > 0; left -= STEP) {
      const h = Math.min(left, STEP), most = this.calm ? 20 : UP.most; this.t += h; this.held += ((walks ? 1 : 0) - this.held) * (1 - Math.exp(-h * (walks ? 2.2 : 0.7))); // sooner held than let go: between two steps nobody drops
      if (this.t < 0.22) this.speed += (most - this.speed) * (1 - Math.exp(-UP.thrust * h));
      else { const sink = lerp(UP.lands, UP.sinks, smoothstep(0, UP.soft, this.height - floor)) * (1 - this.held) + (this.calm ? 0 : 0.35 * this.held * Math.sin(this.t * 0.8)); // held up one still rides the air a little
        this.speed = (this.speed + sink) * Math.exp(-UP.air * h) - sink; }
      this.height += this.speed * h;
      if (this.height > roof) { this.height = Math.max(0, roof); this.speed = Math.min(this.speed, 0); }
      if (floor > 0 && this.height < floor && this.t > 0.3) { this.height += Math.min(floor - this.height, 6 * h); this.speed = Math.max(this.speed, 0); }
      if (this.height <= 0 && this.t > 0.3) { this.height = this.speed = 0; this.aloft = false; break; }
    }
    return this.height;
  }
}
const STEP = 1 / 120;
