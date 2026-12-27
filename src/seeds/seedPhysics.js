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
 * - Ground, trees, the craft itself and other seeds push it off; the ground also stops it, by its full size.
 * Everything happens in the world. Nothing carries a seed along with the visitor or keeps it in view: that made it look like a picture laid over the screen.
 * - Turning: it has inertia. The air turns its tip into the wind of its own movement, the field pulls the tip to the pole, and it swings past both.
 *   Once loose it spins about its length like a rugby ball in a long pass; being a gyroscope then, it answers a push sideways, and its axis draws small circles.
 */
export const FORCES = { pull: 1, swirl: 1, drag: 1 }; // the visitor's sliders: shares of the values in SEED_FORCES
const { pull: PULL, field: FIELD, swirl: SWIRL, lens: LENS, squeeze: SQUEEZE, grip: GRIP, haste: HASTE, roll: ROLL, gyre: GYRE, along: ALONG, across: ACROSS, tether: TETHER } = SEED_FORCES;
const LOST = 170, CATCH = 7.5, STEP = 1 / 120; // CATCH: metres beside the nose at which a seed that is met still goes in

const to = new Vector3(), force = new Vector3(), rel = new Vector3(), blow = new Vector3(), tip = new Vector3(), torque = new Vector3(), v = new Vector3(), field = new Vector3(), turn = new Quaternion();
const DOWN = new Vector3(0, -1, 0);

/** A seed as a body at rest. `charge` (-1 or 1) says which way round the field bends its way; `girth` how far it reaches from its middle, `ground` the height below it. */
export const seedBody = (home, charge, spin, girth, ground) => ({ home, at: home.clone(), velocity: new Vector3(), facing: new Quaternion(), whirl: new Vector3(), charge, spin, girth, ground, loose: false, caught: false, free: 0, near: 0, age: 0, wait: 0, past: 0, trees: [] });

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
    for (const b of bodies) if (!b.caught) step(b, h, bodies, craft, world, world.time - dt + (i / n) * dt);
  }
}
const eye = new Vector3();
export const NOSE = 3.6;              // metres from the eye to the pole

function step(b, h, bodies, { ahead, up, going }, { wind, floor }, time) {
  const { at, velocity, whirl, facing } = b, speed = going.length();
  // The lines of the field bunch together before the nose: a seed far off is led to a point ahead, on the way the craft will come, and only then in to the pole.
  const off = to.subVectors(at, eye).length(), past = to.dot(ahead), beside = Math.sqrt(Math.max(0, off * off - past * past)), lead = Math.min(100, 0.68 * Math.max(0, off - 9));
  if (b.loose && (Math.hypot(past - NOSE, beside) < 2.6 || (b.past > NOSE && past <= NOSE && past > -4 && beside < CATCH))) { b.caught = true; return; }
  b.past = past;
  to.copy(eye).addScaledVector(ahead, NOSE + lead).addScaledVector(up, -0.4); to.y = Math.max(to.y, b.ground + b.girth); to.sub(at);
  const d = to.length() || 1e-3; to.divideScalar(d);
  const reach = FIELD + Math.min(110, speed * HASTE) * smoothstep(-30, 5, past), near = b.near = 1 / (1 + (Math.max(d, off - 8) / reach) ** 2); // the faster the craft, the farther its field, though not behind it
  b.free += ((b.loose ? 1 : 0) - b.free) * Math.min(1, h * 2.5); b.wait = Math.max(0, b.wait - h);
  if (b.loose) b.age += h;

  const pull = PULL * FORCES.pull * near * (1 + 0.1 * b.age);
  force.copy(to).multiplyScalar(pull);
  // Swirl: across both the seed's movement and the field of a magnet that points ahead.
  field.copy(to).multiplyScalar(3 * to.dot(ahead)).sub(ahead);
  force.addScaledVector(v.crossVectors(velocity, field), SWIRL * FORCES.swirl * b.charge * Math.sqrt(near) * (b.loose ? 1 : 0.3) * smoothstep(1, 9, d));
  // Where the lines crowd together, close to the craft, they work as a lens: they draw it in to the line of flight, and hold it from slipping out sideways.
  if (b.loose && past > 0) {
    const crowd = smoothstep(GRIP + speed, 8, off);
    force.addScaledVector(v.copy(velocity).addScaledVector(ahead, -velocity.dot(ahead)), -SQUEEZE * crowd);
    v.subVectors(at, eye).addScaledVector(ahead, -past); force.addScaledVector(v, (-LENS * FORCES.pull * crowd * Math.min(beside, 20)) / Math.max(beside, 1e-3));
  }

  // Air. It is the air of the valley, at rest but for the wind: the craft does not carry it along, nor the seed with it.
  rel.subVectors(velocity, breeze(blow, at, time, wind)); const flow = rel.length();
  tip.copy(DOWN).applyQuaternion(facing);
  const along = rel.dot(tip), thick = FORCES.drag * (0.6 + flow * 0.025);
  force.addScaledVector(rel, -ACROSS * thick).addScaledVector(tip, along * (ACROSS - ALONG) * thick);

  if (!b.loose) { // the tether
    v.subVectors(b.home, at); const stretch = v.length();
    if (stretch > 1e-4) force.addScaledVector(v, Math.min(TETHER.spring * stretch, TETHER.most) / stretch);
    if (stretch > TETHER.holds && pull > 2.5 && !b.wait && past > 0) { // it snaps, and flings the seed up and to one side, as a pass is thrown; the field then bends that way round to the craft
      b.loose = true; b.age = 0;
      const lift = 0.45 + 0.35 * Math.sin(b.spin * 40), fling = TETHER.recoil * Math.min(1.5, 0.4 + 0.6 * FORCES.swirl);
      velocity.addScaledVector(v.crossVectors(to, up).normalize(), b.charge * fling * Math.sqrt(1 - lift * lift)).addScaledVector(up, fling * lift);
    }
  } else {
    if (off > LOST + speed * 1.4 || (past < -8 && speed > 12)) { b.loose = false; b.wait = 3; } // flown past, or left behind: it drifts home
    for (const t of b.trees) {
      if (off < 50 && Math.hypot(eye.x - t.x, eye.z - t.z) < t.r + 12) continue; // the visitor is at the foot of this one: it must be able to follow
      const x = at.x - t.x, z = at.z - t.z, r = Math.hypot(x, z) || 1e-3, room = t.r + 8;
      if (r < room && at.y < t.top) { const k = (75 * (1 - r / room)) / r; force.x += (x - z * b.charge) * k; force.z += (z + x * b.charge) * k; } // off, and round it
      if (r < t.r + 1 && at.y < t.top) { const out = Math.min(t.r + 1 - r, 30 * h) / r; at.x += x * out; at.z += z * out; } // never through it
    }
    if (past < 3 && past > -14 && beside < 9 && beside > 1e-3) { v.subVectors(at, eye).addScaledVector(ahead, -past); force.addScaledVector(v, (70 * (1 - beside / 9)) / beside); } // coming from behind it goes round the craft
    for (const o of bodies) if (o !== b && o.loose) { v.subVectors(at, o.at); const r = v.length() || 1e-3; if (r < 10) force.addScaledVector(v, (14 * (1 - r / 10)) / r); }
  }
  // The ground: a cushion of air under it, and then the ground itself, which nothing of the seed ever enters.
  if (b.loose || b.free > 0.02 || velocity.lengthSq() > 30) b.ground = Math.max(floor(at.x, at.z, at.y + 4), floor(at.x + velocity.x * 0.15, at.z + velocity.z * 0.15, at.y + 4));
  const room = at.y - b.ground - b.girth;
  if (room < 3) { force.y += 9 * (3 - Math.max(room, 0)); if (velocity.y < 0) force.y -= velocity.y * 2; }
  velocity.addScaledVector(force, h); at.addScaledVector(velocity, h);
  if (at.y < b.ground + b.girth) { at.y = b.ground + b.girth; if (velocity.y < 0) { whirl.addScaledVector(v.set(velocity.z, 0, -velocity.x), 0.05); velocity.y *= -0.35; velocity.x *= 0.97; velocity.z *= 0.97; } } // it bounces, and the touch sets it rolling

  // Turning, about the middle.
  torque.set(0, 0, 0);
  if (flow > 0.2) torque.addScaledVector(v.crossVectors(tip, rel).divideScalar(flow), (b.loose ? 1.5 : 0.09) * Math.min(flow, 60) * clamp(FORCES.drag, 0.3, 2));
  torque.addScaledVector(v.crossVectors(tip, to), 9 * near * FORCES.pull);
  torque.addScaledVector(v.crossVectors(tip, DOWN), 3.2 * (1 - b.free));
  const spin = whirl.dot(tip); v.copy(whirl).addScaledVector(tip, -spin); // what of its turning is not about its length
  torque.addScaledVector(field.crossVectors(v, tip), -GYRE * spin).addScaledVector(v, -1.7 - b.free);
  whirl.addScaledVector(torque, h).addScaledVector(tip, (Math.sign(b.spin) * ROLL * b.free * (0.55 + 0.45 * Math.min(1, flow / 14)) + b.spin * (1 - b.free) - spin) * Math.min(1, 2.2 * h)); // the twisted facets set it spinning as the air streams past
  const w = whirl.length();
  if (w > 1e-5) facing.premultiply(turn.setFromAxisAngle(v.copy(whirl).divideScalar(w), w * h)).normalize();
}
