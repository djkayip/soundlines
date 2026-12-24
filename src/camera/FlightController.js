import * as THREE from 'three';
import { clamp, smoothstep } from '../core/math.js';

/** Frame-rate-independent easing: the share of a gap to close in `dt` at rate `k`. */
export const damp = (k, dt) => 1 - Math.exp(-k * dt);

/**
 * The craft is a whale the size of a city bus: 12 m, or 2.7 units. Speeds, cushion and
 * climb follow from that, so the valley keeps its real size: about 5 lengths a second.
 */
export const FLIGHT = {
  cruise: 14, turbo: 50, slow: 4.5,         // world units per second: about 220, 790 and 70 km/h
  climb: 9,                                 // straight up or down, on Q and E
  pitchRate: 0.62, pitchLimit: 1.12,        // radians; well short of straight up or down
  spring: 12, damping: 0.45, give: 0.15,    // let go of up or down and the nose swings back once, just past its line, and rests
  bank: 0.78, turnGain: 0.95,               // full bank, and yaw rate per radian of bank
  clearance: 5, floor: 1.8,                 // cushion height, and the height never crossed
  ceiling: 1000,
  step: 1 / 120, maxDt: 0.1,
};

/**
 * Light-aircraft handling, free of DOM and rendering so it can be tested on its own.
 * Angles are kept as yaw, pitch and roll and turned into a quaternion once per frame;
 * pitch is limited, so the attitude never reaches gimbal lock.
 */
export class FlightController {
  /**
   * @param {(x:number, z:number, y:number) => number} surface  height of whatever lies below `y`
   * @param {number} limit                                      half-size of the flyable area
   * @param {(x:number, z:number, y:number) => number} soffit   underside of whatever hangs above `y`
   */
  constructor(surface, limit, soffit = () => Infinity) {
    this.surface = surface; this.limit = limit; this.soffit = soffit;
    this.invert = true;          // W / up pushes the nose down, as on a stick
    this.throttle = 1;
    this.bounce = 1;             // strength of the spring in the pitch, 0 = none
    this.position = new THREE.Vector3(); this.quaternion = new THREE.Quaternion();
    this.reset();
  }

  reset() {
    this.yaw = this.pitch = this.roll = 0;
    this.pitchVel = this.flex = this.flexVel = this.yawVel = this.speed = this.lift = this.boost = 0;
  }

  /** Take over from any camera pose, keeping its bank so nothing snaps. */
  enter(position, quaternion, speed = 0) {
    this.reset();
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
    const F = FLIGHT, p = this.position;
    this.boost += ((turbo ? 1 : 0) - this.boost) * damp(turbo ? 1.9 : 1.35, h);

    // Near the edge of the map the aircraft leans back toward the middle by itself.
    const ahead = 1.8 * this.speed, ax = p.x - Math.sin(this.yaw) * ahead, az = p.z - Math.cos(this.yaw) * ahead;
    const edge = smoothstep(0.86, 1.04, Math.max(Math.abs(ax), Math.abs(az)) / this.limit);
    if (edge > 0) {
      const home = Math.atan2(p.x, p.z), off = Math.atan2(Math.sin(home - this.yaw), Math.cos(home - this.yaw));
      turn += (clamp(-off * 1.4, -1, 1) - turn) * edge;
    }

    // Pitch: the stick asks for a rate; the last stretch before the limit resists.
    const nose = clamp(push, -1, 1) * (this.invert ? -1 : 1);
    let rate = nose * F.pitchRate * (1 - 0.25 * this.boost);
    if (rate * this.pitch > 0) rate *= 1 - smoothstep(0.55, 1, Math.abs(this.pitch) / F.pitchLimit);
    this.pitchVel += (rate - this.pitchVel) * damp(Math.abs(nose) > 0.02 ? 4 : 18, h);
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
    this.pitch += -this.pitch * damp(0.3 * (1 - Math.min(1, Math.abs(nose) * 4)), h);
    if (Math.abs(this.pitch) > F.pitchLimit) this.pitch += (Math.sign(this.pitch) * F.pitchLimit - this.pitch) * damp(3, h);

    // Bank first, turn as a consequence of the bank.
    const bank = -clamp(turn, -1, 1) * F.bank;
    this.roll += (bank - this.roll) * damp(Math.abs(turn) > 0.02 ? 10 : 6, h);
    this.yawVel += (this.roll * F.turnGain * (1 - 0.3 * this.boost) - this.yawVel) * damp(20, h);
    this.yaw += this.yawVel * h;

    const cruise = (slow ? F.slow : F.cruise) * this.throttle, want = cruise + (F.turbo * Math.max(this.throttle, 0.35) - cruise) * this.boost;
    this.speed += (want - this.speed) * damp(1.8, h);

    // Outward speed runs out just before the boundary, so it is never a wall.
    const spare = (at, v) => (at * v > 0 ? v * (1 - smoothstep(0.93, 1, Math.abs(at) / this.limit)) : v);
    const attitude = this.pitch + this.flex, cp = Math.cos(attitude), vx = spare(p.x, -Math.sin(this.yaw) * cp * this.speed), vz = spare(p.z, -Math.cos(this.yaw) * cp * this.speed);
    let vy = Math.sin(attitude) * this.speed + clamp(lift, -1, 1) * F.climb;
    if (vy > 0) vy *= 1 - smoothstep(F.ceiling * 0.7, F.ceiling, p.y);

    // Cushion: look along the path and find the climb that clears everything ahead.
    let climb = -Infinity;
    let sink = Infinity;
    const reach = clamp(42 / Math.max(this.speed, 1), 2.1, 3.2), looks = clamp(Math.ceil((this.speed * reach) / 6), 8, 36); // seconds ahead; no more than ~6 units apart
    for (let i = 0; i <= looks; i++) {
      const t = reach * (i / looks);
      const x = p.x + vx * t, z = p.z + vz * t, over = this.surface(x, z, p.y), under = this.soffit(x, z, p.y);
      climb = Math.max(climb, (over + F.clearance - p.y) / Math.max(t, 0.3));
      // Under a wing the cushion presses down instead, but never below the floor's own.
      if (under < Infinity) sink = Math.min(sink, (Math.max(under - F.clearance, over + F.floor * 1.5) - p.y) / Math.max(t, 0.3));
    }
    if (vy > sink && climb < sink) vy = Math.max(sink, -40);
    const need = clamp(climb - vy, 0, 40 + this.speed);
    this.lift += (need - this.lift) * damp(need > this.lift ? 7 : 2.5, h);
    vy += this.lift;
    // The nose follows the lift, so skimming a slope looks like flying it.
    if (this.lift > 0.5 && this.speed > 1) {
      const path = clamp(vy / this.speed, -0.6, 0.6);
      if (path > this.pitch) this.pitch += (path - this.pitch) * damp(1.5 * smoothstep(0.5, 14, this.lift), h);
    }

    p.x = clamp(p.x + vx * h, -this.limit, this.limit);
    p.z = clamp(p.z + vz * h, -this.limit, this.limit);
    const from = p.y;
    p.y = Math.min(p.y + vy * h, this.soffit(p.x, p.z, from) - F.floor);
    p.y = Math.max(p.y, this.surface(p.x, p.z, from) + F.floor);
  }

  #pose() {
    const ok = [this.yaw, this.pitch, this.flex, this.roll, this.speed, this.lift, this.position.x, this.position.y, this.position.z].every(Number.isFinite);
    if (!ok) { this.reset(); this.position.copy(this.safe ?? this.position.set(0, 120, 0)); } // never hand a broken pose to the renderer
    (this.safe ??= new THREE.Vector3()).copy(this.position);
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
    this.quaternion.setFromEuler(euler.set(clamp(this.pitch + this.flex, -1.45, 1.45), this.yaw, this.roll, 'YXZ'));
  }
}
const euler = new THREE.Euler();
