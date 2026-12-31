import { Euler, Quaternion, Vector3 } from 'three';
import { DECLINATION } from '../config.js';
import { clamp, smoothstep } from '../core/math.js';

const RAD = Math.PI / 180, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const euler = new Euler(), v = new Vector3(), turned = new Quaternion(), UP = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const OUT = new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2); // a camera looks out of the back of the phone, not out of its top edge

/** What a phone says of its attitude, as a camera: x east, y up, z south. */
function attitude(alpha, beta, gamma, out) { return out.setFromEuler(euler.set(beta * RAD, alpha * RAD, -gamma * RAD, 'YXZ')).multiply(OUT); }

/** Compass heading of one of its sides, clockwise from north, and how much of it lies level: at 0 it points straight up or down and says nothing. */
function side(q, x, y, z) { v.set(x, y, z).applyQuaternion(q); return { heading: Math.atan2(v.x, -v.z), level: Math.hypot(v.x, v.z) }; }

/**
 * How far the picture on the screen is turned against the device, as its sensors understand it: 0, 90, -90 or 180.
 * They mean the device held upright, always. `screen.orientation.angle` does not: on an iPad it is counted from landscape,
 * so that everything lay on its side however one held it. So on Apple's devices the kind of picture comes from its name
 * (`portrait-primary`), the side from `window.orientation`, and where that is missing or says something else, from gravity.
 * @param {{type?:string, angle?:number, turned?:number, apple:boolean}} o  @param {Quaternion|null} raw  the device's attitude  @param {number} last
 */
export function screenTurn({ type = '', angle, turned: old, apple }, raw, last = 0) {
  if (!apple) return angle ?? old ?? 0;
  const lies = type ? type.startsWith('landscape') : Math.abs(old ?? 0) === 90;
  if (Number.isFinite(old) && (Math.abs(old) === 90) === lies) return old;
  const up = raw ? v.set(...(lies ? [1, 0, 0] : [0, 1, 0])).applyQuaternion(raw).y : 0; // which of its edges is the upper one
  if (Math.abs(up) > 0.25) return lies ? (up > 0 ? 90 : -90) : up > 0 ? 0 : 180;
  return (Math.abs(last) === 90) === lies ? last : lies ? 90 : 0;
}

/**
 * Where a phone looks. Two sensors share the work: the gyroscope follows every turn at once and smoothly but does not
 * know north, the compass knows north but trembles and is late. So the gyroscope turns the view, and the
 * compass only corrects, slowly, by how much the gyroscope's own north is off. No DOM in here, so it runs in Node.
 */
export class Heading {
  constructor() { this.raw = new Quaternion(); this.facing = new Quaternion(); this.known = false; this.off = null; this.sure = 0; this.trim = 0; this.screen = 0; this.last = 0; this.pace = 0; this.astray = 0; }

  /** The gyroscope: angles in degrees as in a `deviceorientation` event. */
  turn(alpha, beta, gamma, now) {
    attitude(alpha, beta, gamma, turned);
    if (this.known && now > this.last) this.pace += ((this.raw.angleTo(turned) / (now - this.last)) * 1000 - this.pace) * 0.2; // radians a second
    this.raw.copy(turned); this.last = now;
    if (!this.known) { this.known = true; this.fresh = true; }
  }

  /**
   * The iPhone's compass: degrees clockwise from magnetic north. It means the top edge of the phone, or its back once it is held
   * upright, and does not say which. So it counts in full only where the two agree, and otherwise just to refine what is known.
   */
  compass(degrees, accuracy, now) {
    if (!this.known || !Number.isFinite(degrees) || accuracy < 0) return;
    const heading = (degrees + DECLINATION) * RAD, top = side(this.raw, 0, 1, 0), back = side(this.raw, 0, 0, -1);
    const [a, b] = [wrap(top.heading - heading), wrap(back.heading - heading)], agree = top.level > 0.17 && back.level > 0.3 && Math.abs(wrap(a - b)) < 0.25 && v.set(0, 1, 0).applyQuaternion(this.raw).y > 0;
    const onSide = Math.abs(v.set(1, 0, 0).applyQuaternion(this.raw).y) > 0.6; // held across: its top edge lies level and points to the left or right, and that is what is meant
    if (onSide && top.level > 0.8) this.#correct(a, 1, accuracy, now);
    else if (agree) this.#correct(wrap(b + wrap(a - b) * 0.5), 1, accuracy, now);
    else {
      const likely = this.off === null ? (back.level > 0.5 ? b : a) : Math.abs(wrap(a - this.off)) * (2 - top.level) < Math.abs(wrap(b - this.off)) * (2 - back.level) ? a : b;
      if (this.sure < 1 || Math.abs(wrap(likely - this.off)) < 0.5) this.#correct(likely, 0.15, accuracy, now);
    }
  }

  /** Android's compass: a whole attitude that knows magnetic north, in the angles of `deviceorientationabsolute`. */
  absolute(alpha, beta, gamma, now) {
    attitude(alpha, beta, gamma, turned);
    if (!this.known) return;
    const mine = side(this.raw, 0, 0, -1), theirs = side(turned, 0, 0, -1);
    if (mine.level > 0.3 && theirs.level > 0.3) this.#correct(wrap(mine.heading - theirs.heading - DECLINATION * RAD), 1, 10, now);
  }

  #correct(off, weight, accuracy, now) {
    const pause = clamp((now - (this.heard ?? now)) / 1000, 0, 0.2); this.heard = now;
    if (this.off === null) { this.off = off; return; }
    if (weight === 1 && this.sure < 1) { this.off = this.sure ? this.off : off; this.sure = 1; } // the first reading to be trusted
    const gap = wrap(off - this.off);
    this.astray = Math.abs(gap) > 0.45 && weight === 1 ? this.astray + pause : 0; // wrong for seconds on end: the gyroscope has slipped, or the compass has come to its senses
    const rate = (this.age ?? 0) < 3 ? 2.5 : this.astray > 2.5 ? 1.2 : 0.16; this.age = (this.age ?? 0) + pause * weight;
    this.off = wrap(this.off + gap * (1 - Math.exp(-pause * rate * weight * (1 - smoothstep(0.8, 2.5, this.pace)) / Math.max(1, accuracy / 15)))); // while the phone is swung about, the compass lags behind
  }

  /** The finger sets right what the compass got wrong, or turns the view where there are no sensors. Radians to the left. */
  nudge(left, up = 0) { this.trim = wrap(this.trim + left); if (!this.known) this.tilt = clamp((this.tilt ?? 0) + up, -1.4, 1.4); }

  /** Compass heading of the view, radians clockwise from north. */
  get heading() { return side(this.facing, 0, 0, -1).heading; }

  /** The camera's attitude now. */
  update(dt) {
    if (!this.known) { this.facing.setFromEuler(euler.set(this.tilt ?? 0, this.trim, 0, 'YXZ')); return this.facing; }
    goal.setFromAxisAngle(UP, (this.off ?? 0) + this.trim).multiply(this.raw).multiply(turned.setFromAxisAngle(Z, -this.screen * RAD));
    if (this.fresh) { this.facing.copy(goal); this.fresh = false; } else this.facing.slerp(goal, 1 - Math.exp(-26 * dt));
    return this.facing;
  }
}
const goal = new Quaternion();
