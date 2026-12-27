import { Vector3 } from 'three';
import { clamp, smoothstep } from '../core/math.js';

const a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3();

/** Share of the way covered after a share `u` of the time: it lifts off slowly, drifts, and is drawn in at the end. */
export const drawnIn = (u) => u * u * (2 - u);

/**
 * Where a seed is on its way to the visitor. It floats in as a grain of the flocks on the wind
 * does (`stream` in WindStreams.js): on two slow waves of different length, one across and one up
 * and down, while winding round them, wide at first, close at a waist, wide again. The waves are
 * as broad as the view has room for at that distance, so it stays in sight on a narrow phone too.
 * The end is wherever the visitor is now, and the start is taken along by degrees, so it arrives
 * at any speed. It depends only on `u` and on the visitor, never on how many frames there were.
 * @param {Vector3} out
 * @param {{from:Vector3, eye:Vector3, hand:number, phase:number}} trip  start, where the visitor was then, which way round it goes; `phase` says where in the wave it starts
 * @param {number} u  0 at the start, 1 on arrival
 * @param {{position:Vector3, right:Vector3, up:Vector3, ahead:Vector3, span:number}} eye  the visitor now; `span`: half the width of the view one metre ahead
 */
export function seedFlight(out, { from, eye: was, hand, phase }, u, eye) {
  u = clamp(u);
  const e = drawnIn(u), k = 1 - e, wide = Math.min(1, from.distanceTo(was) / 40);
  a.subVectors(eye.position, was).multiplyScalar(smoothstep(0, 0.4, u)).add(from);
  b.copy(a); b.y += 7 * wide;
  d.copy(eye.position).addScaledVector(eye.ahead, 3).addScaledVector(eye.up, -0.15);
  c.copy(d).addScaledVector(eye.ahead, 14 * wide).addScaledVector(eye.up, 2.5 * wide);
  out.copy(a).multiplyScalar(k * k * k).addScaledVector(b, 3 * k * k * e).addScaledVector(c, 3 * k * e * e).addScaledVector(d, e * e * e);
  const depth = b.subVectors(out, eye.position).dot(eye.ahead), before = (depth + Math.sqrt(depth * depth + 16)) / 2;
  const within = (most, room) => (most * room) / (most + room), across = within(16, before * eye.span * 0.95), high = within(10, before * 0.46);
  const swell = Math.sin(Math.PI * u) ** 1.3, turn = phase + hand * u * -9, r = 0.03 + 0.25 * Math.abs(u - 0.46) ** 1.25;
  const x = Math.sin(phase + hand * u * 7) + Math.cos(turn) * r, y = Math.cos(phase + hand * u * 5.7) * 0.9 + Math.sin(turn) * r;
  return out.addScaledVector(eye.right, x * across * swell).addScaledVector(eye.up, y * high * swell);
}
