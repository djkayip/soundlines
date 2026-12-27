import { Vector3 } from 'three';
import { clamp, smoothstep } from '../core/math.js';

const TURNS = 1.25, WIDE = 1.7; // of the spiral round its way, and how far from it, metres
const a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3();

/** Share of the way covered after a share `u` of the time: it lifts off slowly and is drawn in ever faster. */
export const drawnIn = (u) => u * u * (1.5 - 0.5 * u);

/**
 * Where a seed is on its way to the visitor. A curve from where it hovered up and out to one
 * side, round into the view and in from the front, with a loose spiral wound about it. The end
 * is wherever the visitor is now, and the start is taken along by degrees, so it arrives at any
 * speed. It depends only on `u` and on the visitor, never on how many frames there were.
 * @param {Vector3} out
 * @param {{from:Vector3, eye:Vector3, hand:number, phase:number}} trip  start, where the visitor was then, side it swings out to
 * @param {number} u  0 at the start, 1 on arrival
 * @param {{position:Vector3, right:Vector3, up:Vector3, ahead:Vector3}} eye  the visitor now
 */
export function seedFlight(out, { from, eye: was, hand, phase }, u, eye) {
  u = clamp(u);
  const e = drawnIn(u), k = 1 - e, away = from.distanceTo(was), wide = Math.min(1, away / 40);
  a.subVectors(eye.position, was).multiplyScalar(smoothstep(0, 0.55, u)).add(from);
  b.copy(a).addScaledVector(eye.right, hand * 10 * wide); b.y += 9 * wide;
  d.copy(eye.position).addScaledVector(eye.ahead, 3).addScaledVector(eye.up, -0.3);
  c.copy(d).addScaledVector(eye.ahead, 15 * wide).addScaledVector(eye.right, hand * 8 * wide).addScaledVector(eye.up, 4 * wide);
  out.copy(a).multiplyScalar(k * k * k).addScaledVector(b, 3 * k * k * e).addScaledVector(c, 3 * k * e * e).addScaledVector(d, e * e * e);
  const turn = hand * u * TURNS * Math.PI * 2 + phase, r = WIDE * wide * Math.sin(Math.PI * e);
  return out.addScaledVector(eye.right, Math.cos(turn) * r).addScaledVector(eye.up, Math.sin(turn) * r);
}
