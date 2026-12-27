import { Quaternion, Vector3 } from 'three';
import { SEED_FORCES, WIND_DIR } from '../config.js';
import { clamp, smoothstep } from '../core/math.js';

/**
 * How seeds move: not along drawn paths, but as bodies that forces act on. Nothing here knows how
 * long a journey takes or where it leads; that comes out of the forces, and differs each time with
 * the wind, the visitor's speed and what stands in the way. Units are metres, seconds, and a mass of 1.
 *
 * - Attraction: the visitor's craft is a magnet, its pole at the nose. The pull grows as one nears.
 * - Tether: a seed hangs at its place as on a soft spring. The pull stretches it; past `tether.holds` it comes loose.
 * - Swirl: a charge crossing a magnetic field is pushed sideways, so ways bend into coils of their own.
 * - Air: gusts push it, and a slender body slips along its length but is held across it, so it sails and swoops as leaves do.
 * - Wake: a loose seed is carried along by the moving craft, or none could follow it.
 * - Ground, trees, the craft itself and other seeds push it off.
 * - Turning: it has inertia. The air turns its tip into the wind of its own movement, the field pulls the tip to the pole, and it swings past both.
 */
export const FORCES = { pull: 1, swirl: 1, drag: 1 }; // the visitor's sliders: shares of the values in SEED_FORCES
const { pull: PULL, field: FIELD, swirl: SWIRL, eddy: EDDY, squeeze: SQUEEZE, along: ALONG, across: ACROSS, tether: TETHER } = SEED_FORCES;
const LOST = 135, STEP = 1 / 120;

const to = new Vector3(), force = new Vector3(), rel = new Vector3(), blow = new Vector3(), tip = new Vector3(), torque = new Vector3(), v = new Vector3(), field = new Vector3(), turn = new Quaternion();
const DOWN = new Vector3(0, -1, 0);

/** A seed as a body at rest. `charge` (-1 or 1) says which way round the field bends its way. */
export const seedBody = (home, charge, spin) => ({ home, at: home.clone(), velocity: new Vector3(), facing: new Quaternion(), whirl: new Vector3(), charge, spin, loose: false, wake: 0, near: 0, age: 0, trees: [] });

/** The wind at a place and time: a steady breeze with gusts some tens of metres wide that travel with it. */
export function breeze(out, { x, y, z }, time, strength) {
  const [dx, dz] = WIND_DIR, along = x * dx + z * dz - time * 6, across = x * dz - z * dx, g = SEED_FORCES.gust;
  const a = Math.sin(along * 0.061 + across * 0.037 + y * 0.05), b = Math.sin(across * 0.083 - along * 0.043 + time * 0.31), c = Math.sin(along * 0.107 + y * 0.13 + time * 0.47) * Math.sin(across * 0.051 + 1.7);
  const push = SEED_FORCES.breeze + g * (0.6 * a + 0.4 * c), side = g * (0.75 * b + 0.45 * a * c);
  return out.set(dx * push + dz * side, g * (0.4 * c + 0.35 * b * a), dz * push - dx * side).multiplyScalar(strength);
}

/**
 * Moves the bodies on by `dt`, in steps short enough that the frame rate does not matter.
 * @param {ReturnType<typeof seedBody>[]} bodies
 * @param {{from:Vector3, eye:Vector3, ahead:Vector3, up:Vector3, going:Vector3}} craft  where the visitor was a frame ago and is now, the way they look, their velocity
 * @param {{time:number, wind:number, floor:(x:number, z:number, y:number)=>number}} world
 */
export function stepSeeds(bodies, dt, craft, world) {
  const n = Math.max(1, Math.ceil(Math.min(dt, 0.1) / STEP - 1e-6)), h = Math.min(dt, 0.1) / n;
  for (let i = 1; i <= n; i++) {
    eye.lerpVectors(craft.from, craft.eye, i / n);
    for (const b of bodies) step(b, bodies, h, craft, world, world.time - dt + (i / n) * dt);
  }
}
const eye = new Vector3();
export const NOSE = 3.6;              // metres from the eye to the pole

function step(b, bodies, h, { ahead, up, going }, { wind, floor }, time) {
  const { at, velocity, whirl, facing } = b, speed = going.length();
  // The lines of the field bunch together before the nose: a seed far off is led to a point well ahead, and only then in to the pole.
  const off = to.subVectors(at, eye).length(), past = to.dot(ahead), lead = Math.min(40, 0.68 * Math.max(0, off - 9));
  to.copy(eye).addScaledVector(ahead, NOSE + lead).addScaledVector(up, -0.2).sub(at); const d = to.length() || 1e-3; to.divideScalar(d);
  const reach = FIELD + Math.min(80, speed * 0.42) * smoothstep(-45, 5, past), near = b.near = 1 / (1 + (Math.max(d, off - 8) / reach) ** 2); // the faster the craft, the farther its field, though not behind it
  b.wake += ((b.loose ? 1 : 0) - b.wake) * Math.min(1, h * (2.4 + speed * 0.03));
  if (b.loose) b.age += h;

  // Attraction, and once loose a line of the field that stretches rather than lets go.
  const pull = PULL * FORCES.pull * near * (1 + 0.1 * b.age) + (b.loose ? 0.35 * FORCES.pull * Math.max(0, off - 40) : 0);
  force.copy(to).multiplyScalar(pull);

  // Swirl: across both the movement and the field of a magnet that points ahead.
  rel.subVectors(velocity, v.copy(going).multiplyScalar(b.wake));
  field.copy(to).multiplyScalar(3 * to.dot(ahead)).sub(ahead);
  force.addScaledVector(v.crossVectors(rel, field), SWIRL * FORCES.swirl * b.charge * Math.sqrt(near) * (b.loose ? 1 : 0.3) * smoothstep(1, 9, d));
  // The field brakes what moves against it, most of all close to the pole; so a seed is caught and does not circle for ever.
  v.subVectors(velocity, going); force.addScaledVector(v, -(EDDY * near * (b.loose ? 1 : 0) + 3 * smoothstep(12, 3, off)));
  if (b.loose) force.addScaledVector(v.addScaledVector(to, -v.dot(to)), -SQUEEZE * smoothstep(34, 8, off)); // where the lines crowd together they hold it from slipping out sideways

  // Air, streaming past the seed.
  breeze(blow, at, time, wind).lerp(going, 0.9 * b.wake * Math.min(1, near * 5));
  rel.subVectors(velocity, blow); const flow = rel.length();
  tip.copy(DOWN).applyQuaternion(facing);
  const along = rel.dot(tip), thick = FORCES.drag * (0.6 + flow * 0.025);
  force.addScaledVector(rel, -ACROSS * thick).addScaledVector(tip, along * (ACROSS - ALONG) * thick);

  if (!b.loose) { // the tether
    v.subVectors(b.home, at); const stretch = v.length();
    if (stretch > 1e-4) force.addScaledVector(v, Math.min(TETHER.spring * stretch, TETHER.most) / stretch);
    if (stretch > TETHER.holds && pull > 4 && off < 70 + speed * 1.4) { b.loose = true; b.age = 0; }
  } else {
    if (off > LOST && (past < 0 || off > LOST + speed * 1.4)) b.loose = false; // left far behind, the line snaps and it drifts home
    const low = at.y - floor(at.x, at.z, at.y + 6) - 3.4;
    if (low < 0) { force.y += 16 * Math.min(9, -low); if (velocity.y < 0) force.y -= velocity.y * 4; if (low < -2.6) at.y += Math.min(0.4, -2.6 - low); } // a steep slope at full speed lifts it
    for (const t of b.trees) {
      const x = at.x - t.x, z = at.z - t.z, r = Math.hypot(x, z) || 1e-3, room = t.r + 8;
      if (r < room && at.y < t.top) { const k = (75 * (1 - r / room)) / r; force.x += (x - z * b.charge) * k; force.z += (z + x * b.charge) * k; } // off, and round it
    }
    v.subVectors(at, eye); v.addScaledVector(ahead, -past); const beside = v.length() || 1e-3; // coming from behind it goes round the craft
    if (past < 3 && past > -14 && beside < 9) force.addScaledVector(v, (70 * (1 - beside / 9)) / beside);
    for (const o of bodies) if (o !== b && o.loose) { v.subVectors(at, o.at); const r = v.length() || 1e-3; if (r < 10) force.addScaledVector(v, (14 * (1 - r / 10)) / r); }
  }
  velocity.addScaledVector(force, h); at.addScaledVector(velocity, h);

  // Turning, about the middle.
  torque.set(0, 0, 0);
  if (flow > 0.2) torque.addScaledVector(v.crossVectors(tip, rel).divideScalar(flow), 0.75 * Math.min(flow, 60) * (b.loose ? 1 : 0.12) * clamp(FORCES.drag, 0.3, 2));
  torque.addScaledVector(v.crossVectors(tip, to), 9 * near * FORCES.pull);
  torque.addScaledVector(v.crossVectors(tip, DOWN), 3.2 * (1 - b.wake));
  whirl.addScaledVector(torque, h).multiplyScalar(Math.exp(-1.7 * h));
  whirl.addScaledVector(tip, (b.spin * (1 + Math.min(flow, 40) * 0.25) - whirl.dot(tip)) * Math.min(1, 2 * h)); // the twisted facets make it spin about its length, as fast as the air streams past
  const w = whirl.length();
  if (w > 1e-5) facing.premultiply(turn.setFromAxisAngle(v.copy(whirl).divideScalar(w), w * h)).normalize();
}
