import { Vector3 } from 'three';
import { clamp, smoothstep } from '../core/math.js';

const r = new Vector3(), side = new Vector3(), rise = new Vector3(), UP = new Vector3(0, 1, 0);

/** Share of the pull that has done its work after a share `u` of the time: hardly any at first, then ever more, as a magnet takes hold of iron. */
export const pulled = (u) => u ** 2.5;

/**
 * Where a seed is on its way to the visitor. It is drawn as by a magnet, yet goes on living: it
 * lets go of its place slowly, then swings round the line of the pull in a wide coil that tightens
 * as it comes. The coil is never regular: a smaller, quicker turn rides on the large one, so that
 * its bends open and close, and it lies aslant, so that the seed is carried away from the visitor
 * and flung back as well as from side to side. It climbs high and skims the ground. All this
 * happens in the world, not on the screen; it ends in front of the eye, wherever the visitor has
 * gone or turned meanwhile. It depends only on `u` and on the visitor, never on how many frames there were.
 * @param {Vector3} out
 * @param {{from:Vector3, eye:Vector3, going:Vector3, phase:number, hand:number, turns:number}} trip  start; where the visitor was then, and how far one would have flown by the end; where on the coil it begins, which way round and how often
 * @param {number} u  0 at the start, 1 on arrival
 * @param {{position:Vector3, up:Vector3, right:Vector3, ahead:Vector3, span:number}} eye  the visitor now; `span`: half the width of the view one metre ahead
 */
export function seedFlight(out, { from, eye: was, going, phase, hand, turns }, u, eye) {
  u = clamp(u);
  const e = pulled(u), far = r.subVectors(from, was).length() || 1, own = Math.min(1, (0.42 * far) / (0.148 * going.length() + 1e-3));
  r.multiplyScalar(1 - e).addScaledVector(going, -own * u * (1 - u) ** 2); // from the visitor to the seed; the second term keeps it at rest in the world at first
  const large = phase + hand * turns * 6.283 * u ** 1.35, small = phase * 2.3 + hand * turns * 13.2 * u ** 1.2;
  const open = Math.sin(Math.PI * u ** 0.75), ride = 0.34 * Math.sin(Math.PI * u) ** 1.5;
  const x = Math.cos(large) * open + Math.cos(small) * ride, y = Math.sin(large) * open + Math.sin(small) * ride;
  const away = r.length(), turn = smoothstep(0.1, 0.8, u);
  if (away > 1e-4) r.divideScalar(away).lerp(eye.ahead, turn);
  side.crossVectors(r, UP); if (side.lengthSq() < 1e-4) side.copy(eye.right);
  side.normalize(); rise.crossVectors(side, r).normalize();
  if (r.lengthSq() < 0.05) r.addScaledVector(side, 0.3); // it comes from straight behind: round one side
  r.normalize().multiplyScalar(away * (1 + 0.24 * (Math.sin(large + 0.8) * open + Math.sin(small) * ride)));
  const wide = away * Math.min(0.4, eye.span * 0.62), high = away * 0.2;
  out.copy(eye.position).add(r).addScaledVector(eye.ahead, 3 * e).addScaledVector(eye.up, -0.15 * e);
  return out.addScaledVector(side, wide * x).addScaledVector(rise, high * (y + 0.6 * open));
}
