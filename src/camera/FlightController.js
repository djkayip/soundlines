import * as THREE from 'three';
import { clamp, smoothstep } from '../core/math.js';

/** Frame-rate-independent easing: the share of a gap to close in `dt` at rate `k`. */
export const damp = (k, dt) => 1 - Math.exp(-k * dt);

/**
 * The craft is a whale of 7 to 8 m, and a unit is a metre, so these are true speeds:
 * cruising is 147 km/h, about 5 lengths a second.
 */
export const FLIGHT = {
  cruise: 40.7, turbo: 150, slow: 19.5,     // metres per second: 147, 540 and 70 km/h
  climb: 34,                                // straight up or down, on Q and E
  pitchRate: 1.12, pitchLimit: 1.12,        // radians; well short of straight up or down
  nod: [6.5, 14],                           // how briskly the nose takes up a push, and lets go of it: eases in and out
  spring: 9, damping: 0.45, give: 0.14,      // let go of up or down and the nose swings back once, just past its line, and rests
  bank: 0.8, turnGain: 0.57,                // full bank (46 degrees), and yaw rate per radian of bank: 26 degrees a second
  roll: 4,                                  // how briskly it leans over: eases in and out, there in about 1.2 s
  cushion: [2.5, 4, 8],                     // height it settles at over open ground when slow, cruising and in turbo
  berth: 8,                                 // at least this much over masonry, whose shape is known only roughly
  floor: 1.5,                               // the height never crossed: a belly brushing the ground
  brake: 1,                                 // seconds ahead at which open ground is felt; ruins and steep rises are felt sooner
  ceiling: 1400,                            // above the ground below
  step: 1 / 120, maxDt: 0.1,
};

const LINGER = { stop: 12, gain: 0.7, turn: 1.1, over: 2.5 }; // coming to look at what one has sown: metres before it at which one hangs still, and how briskly one comes there; how briskly one turns to it; metres above its middle
/** Taking off from where one stood on foot, in seconds: it floats up first, and the way ahead comes by and by. `up`: metres a second at most. */
const GATHER = 6.5; // seconds from standing still, hovering or before a sown plant, to full speed: it gathers way like something heavy, without a jolt
const RISE = { up: 3.2, lifts: 2.2, rests: [5, 9], goes: [1, 9.5], nose: 0.04 };

/** Metres before the edge of the map: where it begins to turn one back, how far past it that is complete, and where outward speed runs out. */
const EDGE = { from: 320, whole: 160, brake: 110 };

/** Cushion height at a speed. */
export const cushionAt = (v) => { const { slow, cruise, turbo, cushion: [a, b, c] } = FLIGHT; return a + (b - a) * smoothstep(slow, cruise, v) + (c - b) * smoothstep(cruise, turbo, v); };

/**
 * Light-aircraft handling, free of DOM and rendering so it can be tested on its own.
 * Angles are kept as yaw, pitch and roll and turned into a quaternion once per frame;
 * pitch is limited, so the attitude never reaches gimbal lock.
 */
export class FlightController {
  /**
   * @param {(x:number, z:number, y:number) => number} surface  height of whatever lies below `y`
   * @param {{x:number, z:number, cx?:number, cz?:number}} limit  half-sizes of the flyable area about (cx, cz)
   * @param {(x:number, z:number, y:number) => number} soffit   underside of whatever hangs above `y`
   * @param {(x:number, z:number) => number} ground             bare ground, so that it can be told from masonry
   */
  constructor(surface, limit, soffit = () => Infinity, ground = surface) {
    this.ground = ground; this.surface = surface; this.limit = { cx: 0, cz: 0, ...limit }; this.soffit = soffit;
    this.invert = true;          // W / up pushes the nose down, as on a stick
    this.throttle = 1;
    this.bounce = 1;             // strength of the spring in the pitch, 0 = none
    this.position = new THREE.Vector3(); this.quaternion = new THREE.Quaternion();
    this.reset();
  }

  reset() {
    this.yaw = this.pitch = this.roll = this.rollVel = 0;
    this.pitchVel = this.pitchAcc = this.flex = this.flexVel = this.yawVel = this.speed = this.lift = this.boost = 0;
    this.gather = 1; this.from = 0; // how far it has got in gathering way, 0 to 1, and the speed it did so from
    this.linger = null;          // { x, y, z, left }: a place to hang before and look at, for so many seconds; turbo ends it
    this.rise = Infinity;        // seconds since one took off from the ground; Infinity when under way
  }

  /** Take over from any camera pose, keeping its bank so nothing snaps. `rising`: from a stand on the ground, slowly. */
  enter(position, quaternion, speed = 0, rising = false) {
    this.reset(); if (rising) this.rise = 0;
    this.position.copy(position);
    euler.setFromQuaternion(quaternion, 'YXZ');
    this.yaw = euler.y; this.roll = euler.z;
    this.pitch = clamp(euler.x, -1.45, 1.45);
    this.speed = speed;
    this.#pose();
  }

  /** @param {{pitch?:number, turn?:number, lift?:number, turbo?:boolean, slow?:boolean}} stick  axes in -1..1; pitch +1 = W, turn +1 = right */
  update(dt, stick) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, FLIGHT.maxDt);
    const n = Math.ceil(dt / FLIGHT.step - 1e-9), h = dt / n;
    for (let i = 0; i < n; i++) this.#step(h, stick);
    this.#pose();
  }

  #step(h, { pitch: push = 0, turn = 0, lift = 0, turbo = false, slow = false }) {
    const F = FLIGHT, p = this.position, L = this.limit;
    this.boost += ((turbo && !this.linger ? 1 : 0) - this.boost) * damp(this.linger ? 3 : turbo ? 1.9 : 1.35, h);

    const t0 = this.rise, rising = t0 < RISE.goes[1]; // who asks for turbo is off the sooner
    this.rise = rising ? t0 + h * (1 + 1.5 * this.boost) : Infinity;
    const floats = rising ? RISE.up * smoothstep(0, RISE.lifts, t0) * (1 - smoothstep(...RISE.rests, t0)) : 0, gone = rising ? smoothstep(...RISE.goes, t0) : 1;

    // At the very edge of the map the aircraft leans back toward the middle by itself: only on
    // the last few hundred metres, and only while it is heading out.
    const px = p.x - L.cx, pz = p.z - L.cz, ahead = 1.8 * this.speed, ax = px - Math.sin(this.yaw) * ahead, az = pz - Math.cos(this.yaw) * ahead;
    let edge = 1 - smoothstep(-EDGE.whole, EDGE.from, Math.min(L.x - Math.abs(ax), L.z - Math.abs(az)));
    if (edge > 0) {
      const slack = Math.max(0, L.x - L.z), home = Math.atan2(px - clamp(px, -slack, slack), pz), // the nearest point of the map's long axis
         off = Math.atan2(Math.sin(home - this.yaw), Math.cos(home - this.yaw));
      edge *= smoothstep(0.7, 1.5, Math.abs(off));
      turn += (clamp(-off * 1.4, -1, 1) - turn) * edge;
    }

    // Something was sown over there: the craft slows down, comes near and looks at it. Whoever steers meanwhile, steers.
    let near = Infinity, down = 0, hold = 0; const look = this.linger;
    if (look) {
      if ((look.left -= h) <= 0 || (turbo && look.left < look.for - 1)) this.linger = null;
      else {
        const dx = look.x - p.x, dz = look.z - p.z, far = Math.hypot(dx, dz), off = Math.atan2(-dx, -dz) - this.yaw, hands = 1 - Math.min(1, Math.hypot(turn, push) * 3), ease = damp(LINGER.turn * hands * smoothstep(0, 1.5, look.for - look.left), h);
        near = Math.max(0, (far - LINGER.stop) * LINGER.gain); // who hovers stays where they are
        hold = hands * smoothstep(0, 1.5, look.for - look.left); down = clamp((look.y + LINGER.over - p.y) * 0.6, -5, 3) * hold * Math.min(1, this.throttle * 4);
        this.yaw += Math.atan2(Math.sin(off), Math.cos(off)) * ease; this.pitch += (clamp(Math.atan2(look.y - p.y, far), -0.7, 0.3) - this.pitch) * ease;
      }
    }

    // Pitch: the stick asks for a rate; the last stretch before the limit resists.
    const nose = clamp(push, -1, 1) * (this.invert ? -1 : 1);
    let rate = nose * F.pitchRate * (1 - 0.25 * this.boost);
    if (rate * this.pitch > 0) rate *= 1 - smoothstep(0.7, 1, Math.abs(this.pitch) / F.pitchLimit);
    // Like the lean below, the rate itself is eased in and out, a little quicker than the lean.
    const nod = F.nod[Math.abs(nose) > 0.02 ? 0 : 1], lag = this.pitchVel - rate, surge = this.pitchAcc + nod * lag, fall = Math.exp(-nod * h);
    this.pitchVel = rate + (lag + surge * h) * fall; this.pitchAcc = (this.pitchAcc - nod * surge * h) * fall;
    this.pitch += this.pitchVel * h;
    // On top of that the airframe flexes: the nose leans into a push, and on release a
    // spring swings it back, once, a little past the line. The lean follows the turn rate
    // rather than the key, so up and down answer as fast as left and right, not faster.
    // Solved exactly, so the swing is the same at every frame rate.
    const w = F.spring, z = F.damping, wd = w * Math.sqrt(1 - z * z), lean = (this.pitchVel / F.pitchRate) * F.give * this.bounce * (1 - 0.3 * this.boost);
    const x0 = this.flex - lean, v0 = this.flexVel, e = Math.exp(-z * w * h), cs = Math.cos(wd * h), sn = Math.sin(wd * h), k0 = (v0 + z * w * x0) / wd;
    this.flex = lean + e * (x0 * cs + k0 * sn);
    this.flexVel = e * ((k0 * wd - z * w * x0) * cs - (x0 * wd + z * w * k0) * sn);
    // Hands off, the nose drifts back to the horizon.
    this.pitch += -this.pitch * damp(0.3 * (1 - hold) * smoothstep(0, F.slow, this.speed) * (1 - Math.min(1, Math.abs(nose) * 4)), h);
    if (rising) this.pitch += (RISE.nose - this.pitch) * damp(1.2 * smoothstep(0, 1.2, t0) * (1 - gone) * (1 - Math.min(1, Math.abs(nose) * 4)), h); // the phone may have pointed at the ground, or the sky
    if (Math.abs(this.pitch) > F.pitchLimit) this.pitch += (Math.sign(this.pitch) * F.pitchLimit - this.pitch) * damp(3, h);

    // Bank first, turn as a consequence of the bank. The body has weight: it starts to lean
    // slowly, swings through and settles without overshoot (a critically damped spring, solved exactly).
    const bank = -clamp(turn, -1, 1) * F.bank;
    const tilt = this.roll - bank, swing = this.rollVel + F.roll * tilt, ease = Math.exp(-F.roll * h);
    this.roll = bank + (tilt + swing * h) * ease; this.rollVel = (this.rollVel - F.roll * swing * h) * ease;
    this.yawVel += (this.roll * F.turnGain * (1 - 0.3 * this.boost) - this.yawVel) * damp(20, h);
    this.yaw += this.yawVel * h;

    const cruise = (slow ? F.slow : F.cruise) * this.throttle, want = cruise + (F.turbo * Math.max(this.throttle, 0.35) - cruise) * this.boost;
    if (this.linger || want < 1) { this.gather = 0; this.from = this.speed; } else this.gather = Math.min(1, this.gather + (h / GATHER) * (1 + 1.6 * this.boost));
    const g = this.gather, goal = this.linger || want <= this.from ? want : this.from + (want - this.from) * g * g * (3 - 2 * g);
    this.speed += (Math.min(goal * gone, near) - this.speed) * damp(this.linger ? 2.8 : 1.8, h);

    // Outward speed runs out just before the boundary, so it is never a wall.
    const spare = (at, v, limit) => (at * v > 0 ? v * (1 - smoothstep(limit - EDGE.brake, limit, Math.abs(at))) : v);
    const attitude = this.pitch + this.flex, cp = Math.cos(attitude), vx = spare(px, -Math.sin(this.yaw) * cp * this.speed, L.x), vz = spare(pz, -Math.cos(this.yaw) * cp * this.speed, L.z);
    let vy = Math.sin(attitude) * this.speed * (1 - hold) + down + clamp(lift, -1, 1) * F.climb * (0.35 + 0.65 * smoothstep(0, F.cruise, this.speed)) + floats;
    if (vy > 0) vy *= 1 - smoothstep(F.ceiling * 0.7, F.ceiling, p.y - Math.max(0, this.ground(p.x, p.z)));

    // Cushion: look along the path and find the climb that clears everything ahead. Open ground
    // counts only for the next second, so one can come down to it; masonry and steep rises count all the way.
    const soft = cushionAt(this.speed) * (rising ? 0.6 + 0.4 * smoothstep(0, 3, t0) : 1), berth = Math.max(soft, F.berth), here = this.ground(p.x, p.z), pace = Math.max(1, Math.hypot(vx, vz));
    let climb = -Infinity, wall = -Infinity;
    let sink = Infinity;
    const reach = clamp(190 / Math.max(this.speed, 1), 2.3, 3.4), looks = clamp(Math.ceil((this.speed * reach) / 6), 8, 60); // seconds ahead; no more than ~6 units apart
    for (let i = 0; i <= looks; i++) {
      const t = reach * (i / looks);
      const x = p.x + vx * t, z = p.z + vz * t, over = this.surface(x, z, p.y), under = this.soffit(x, z, p.y);
      const land = this.ground(x, z), built = smoothstep(0, 2, over - land), late = Math.max(t, 0.3);
      const heed = Math.max(1 - smoothstep(F.brake, F.brake * 1.4, t), smoothstep(0.08, 0.2, (land - here) / (pace * late)));
      climb = Math.max(climb, (land + soft - p.y) / late - (1 - heed) * 90);
      if (built > 0) wall = Math.max(wall, (over + soft + (berth - soft) * built - p.y) / late);
      // Under a wing the cushion presses down instead, but never below the floor's own.
      if (under < Infinity) sink = Math.min(sink, (Math.max(under - berth, over + 3) - p.y) / Math.max(t, 0.3));
    }
    climb = Math.max(climb, wall);
    if (vy > sink && climb < sink) vy = Math.max(sink, -60);
    const need = clamp(climb - vy, 0, 40 + this.speed);
    this.lift += (need - this.lift) * damp(need > this.lift ? 7 : wall > -12 ? 2.5 : 8, h); // let go at once over open ground, gently by a ruin
    vy += this.lift;
    // The nose follows the lift, so skimming a slope looks like flying it. While the
    // stick holds it down it may stay a little lowered, with the horizon still in view.
    if (this.lift > 0.5 && this.speed > 1) {
      const held = nose < -0.1, path = Math.min(clamp(vy / this.speed, -0.6, 0.6), held ? -0.1 : 1);
      if (path > this.pitch) this.pitch += (path - this.pitch) * damp(held ? 3 * smoothstep(0.02, 0.3, this.lift / this.speed) : 1.5 * smoothstep(0.5, 45, this.lift), h);
    }

    p.x = clamp(p.x + vx * h, L.cx - L.x, L.cx + L.x);
    p.z = clamp(p.z + vz * h, L.cz - L.z, L.cz + L.z);
    const from = p.y;
    p.y = Math.min(p.y + vy * h, this.soffit(p.x, p.z, from) - 2.5);
    const under = this.surface(p.x, p.z, from);
    p.y = Math.max(p.y, under + F.floor + clamp(under - this.ground(p.x, p.z), 0, 1));
  }

  #pose() {
    const ok = [this.yaw, this.pitch, this.pitchVel, this.pitchAcc, this.flex, this.roll, this.rollVel, this.speed, this.lift, this.position.x, this.position.y, this.position.z].every(Number.isFinite);
    if (!ok) { this.reset(); this.position.copy(this.safe ?? this.position.set(0, 120, 0)); } // never hand a broken pose to the renderer
    (this.safe ??= new THREE.Vector3()).copy(this.position);
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
    this.quaternion.setFromEuler(euler.set(clamp(this.pitch + this.flex, -1.45, 1.45), this.yaw, this.roll * (0.3 + 0.7 * smoothstep(0, FLIGHT.slow, this.speed)), 'YXZ')); // hovering, it turns nearly level
  }
}
const euler = new THREE.Euler();
