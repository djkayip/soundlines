import { Vector3 } from 'three';
import { clamp, smoothstep } from '../core/math.js';

const r = new Vector3(), side = new Vector3(), rise = new Vector3(), UP = new Vector3(0, 1, 0);

/** Share of the pull that has done its work after a share `u` of the time: hardly any at first, then ever more, as a magnet takes hold of iron. */
export const pulled = (u) => u ** 2.7;

/**
 * Where a seed is on its way to the visitor. It is drawn as by a magnet: it lets go of its place
 * slowly and comes faster and faster, on one wide bow through the space between, like a line of a
 * magnetic field, with a slight counter-swing. All this happens in the world, not on the screen:
 * at first it stays where it is while the visitor moves on, so that it is seen to have depth.
 * The bow always closes in front of the eye, wherever the visitor has gone or turned meanwhile.
 * It depends only on `u` and on the visitor, never on how many frames there were.
 * @param {Vector3} out
 * @param {{from:Vector3, eye:Vector3, going:Vector3, phase:number}} trip  start; where the visitor was then, and how far one would have flown by the end; which way the bow leans
 * @param {number} u  0 at the start, 1 on arrival
 * @param {{position:Vector3, up:Vector3, ahead:Vector3, span:number}} eye  the visitor now; `span`: half the width of the view one metre ahead
 */
export function seedFlight(out, { from, eye: was, going, phase }, u, eye) {
  u = clamp(u);
  const e = pulled(u), far = r.subVectors(from, was).length() || 1, own = Math.min(1, (0.42 * far) / (0.148 * going.length() + 1e-3));
  r.multiplyScalar(1 - e).addScaledVector(going, -own * u * (1 - u) ** 2); // from the visitor to the seed; the second term keeps it at rest in the world at first
  const away = r.length(), turn = smoothstep(0.1, 0.85, u);
  if (away > 1e-4) r.divideScalar(away).lerp(eye.ahead, turn);
  side.crossVectors(r, UP); if (side.lengthSq() < 1e-4) side.copy(eye.right);
  side.normalize(); rise.crossVectors(side, r).normalize();
  if (r.lengthSq() < 0.05) r.addScaledVector(side, 0.3); // it comes from straight behind: round one side
  r.normalize().multiplyScalar(away);
  const wide = away * Math.min(0.42, eye.span * 0.72), bow = Math.sin(Math.PI * u ** 0.85), back = Math.sin(2 * Math.PI * u) * 0.3;
  out.copy(eye.position).add(r).addScaledVector(eye.ahead, 3 * e).addScaledVector(eye.up, -0.15 * e);
  return out.addScaledVector(side, wide * (Math.cos(phase) * bow - Math.sin(phase) * back)).addScaledVector(rise, wide * 0.75 * (Math.sin(phase) * bow + Math.cos(phase) * back));
}
