import { Quaternion, Vector3 } from 'three';
import { SEED_FORCES, WIND_DIR } from '../config.js';
import { clamp, lerp, smoothstep } from '../core/math.js';

/**
 * How seeds move: not along drawn paths, but as bodies that forces act on. Nothing here knows how
 * long a journey takes or where it leads; that comes out of the forces, and differs each time with
 * the wind, the visitor's speed and what stands in the way. Units are metres, seconds, and a mass of 1.
 *
 * - Attraction: the visitor's craft is a magnet, its pole at the nose. The pull grows as one nears.
 * - Tether: a seed hangs at its place as on a soft spring. The pull stretches it; past `tether.holds` it comes loose.
 * - Swirl: the lines of its field do not run straight but wind across the land like a river, wide bends far off, short ones near by.
 *   A loose seed is held in their trough, low over the ground, and swings through it by its own weight. Which way round and how wide is
 *   settled as it tears loose (`chart`): so that it weaves between the trees and ruins that stand there, and not through them.
 * - Air: gusts push it, and a slender body slips along its length but is held across it, so it sails and swoops as leaves do.
 * - Ground, trees, the craft itself and other seeds push it off; the ground also stops it, by its full size.
 * Everything happens in the world. Nothing holds a seed still before the visitor: that made it look like a picture laid over the screen.
 * - Turning: it has inertia. While moored, the air turns its tip into the wind, the field pulls the tip to the pole, and it swings past both.
 *   Once loose its length is held along its way, as the visitor sees that way from the moving craft.
 *   Once loose it spins about its length like a rugby ball in a long pass; being a gyroscope then, it answers a push sideways, and its axis draws small circles.
 */
export const FORCES = { pull: 1, swirl: 1, drag: 1 }; // the visitor's sliders: shares of the values in SEED_FORCES
const { pull: PULL, field: FIELD, haste: HASTE, bends: BENDS, sway: SWAY, hold: HOLD, calm: CALM, grip: GRIP, steer: STEER, soar: SOAR, roll: ROLL, gyre: GYRE, along: ALONG, across: ACROSS, tether: TETHER } = SEED_FORCES;
const DRIFT = 0.45; // share of the craft's speed at which a loose seed is driven on before it, until the last stretch: so it lets go near by, and still has time to wind
const LOST = 280, CATCH = 7.5, STEP = 1 / 120;
const leisure = (speed) => 1 / (1 + (speed / 110) ** 2); // in turbo there is no time for wide bends
const straight = (speed, from) => Math.min(18 + 0.4 * speed, 0.36 * from); // metres before the craft at which the bends are over: about half a second of flight // CATCH: metres beside the nose at which a seed that is met still goes in

const to = new Vector3(), force = new Vector3(), rel = new Vector3(), blow = new Vector3(), tip = new Vector3(), torque = new Vector3(), v = new Vector3(), field = new Vector3(), right = new Vector3(), turn = new Quaternion();
const DOWN = new Vector3(0, -1, 0), UP = new Vector3(0, 1, 0);

/** A seed as a body at rest. `charge` (-1 or 1) says which way round the field bends its way; `girth` how far it reaches from its middle, `ground` the height below it. */
export const seedBody = (home, charge, spin, girth, ground) => ({ home, at: home.clone(), velocity: new Vector3(), facing: new Quaternion(), whirl: new Vector3(), charge, spin, girth, ground, loose: false, caught: false, free: 0, near: 0, age: 0, wait: 0, past: 0, way: null, course: new Vector3(), seen: 0, trees: [] });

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
export const TOUCH = 15;            // metres within which a visitor on foot can touch a seed
export function stepSeeds(bodies, dt, craft, world) {
  const n = Math.max(1, Math.ceil(Math.min(dt, 0.1) / STEP - 1e-6)), h = Math.min(dt, 0.1) / n;
  for (let i = 1; i <= n; i++) {
    eye.lerpVectors(craft.from, craft.eye, i / n);
    for (const b of bodies) if (!b.caught) step(b, h, bodies, craft, world, world.time - dt + (i / n) * dt);
  }
}
const eye = new Vector3();
export const NOSE = 3.6;              // metres from the eye to the pole

/** How far to the side the trough of the field runs, at a distance from the craft. */
function bend(way, off) {
  const s = clamp((off - way.straight) / Math.max(way.from - way.straight, 1)); // the bends are over a little before the craft: the last stretch is straight ahead of it
  return way.beside * s * s + way.side * way.sway * (off / (1 + off / 400)) * smoothstep(way.straight, way.straight * 1.8, off) * Math.sin(Math.PI * way.bends * s ** 0.85);
}

/** Of the ways the field may wind, the one that weaves best through what stands between a seed and the craft. */
function chart(b, off, speed, { ahead, span = 0.8 }, { floor, around }) {
  const closing = speed * (1 - DRIFT) + 10, axis = ahead.clone(), side = new Vector3().crossVectors(axis, UP).normalize(), most = clamp(Math.round(off / closing / 1.45), 1, BENDS), wide = Math.min(SWAY, 0.85 * span) * leisure(speed) * Math.min(2, FORCES.swirl);
  const rel = v.subVectors(b.at, eye), beside = rel.dot(side), things = around?.({ x: (b.at.x + eye.x) / 2, z: (b.at.z + eye.z) / 2 }, off / 2 + 50) ?? [];
  let best = null, least = Infinity;
  for (const bends of [most, Math.max(1, most - 1)]) for (const share of [1, 0.75, 0.5, 0.25]) for (const turn of [b.charge, -b.charge]) {
    const way = { axis, from: off, straight: straight(speed, off), beside, side: turn, bends, sway: wide * share };
    let cost = (1 - share) * 4 + (most - bends) * 1.2 + (turn === b.charge ? 0 : 0.3);
    const passed = new Set();
    for (let i = 1; i < 36 && cost < least; i++) {
      const d = off * (1 - i / 36), out = bend(way, d), gone = ((off - d) * speed) / closing + d; // the craft comes to meet it, so all this happens near the seed's place, not the visitor's
      const x = eye.x + axis.x * gone + side.x * out, z = eye.z + axis.z * gone + side.z * out;
      for (const t of things) { const far = Math.hypot(x - t.x, z - t.z) - t.r; if (far < 5) cost += d < way.straight * 3 ? 3 : 1; else if (far < 14) passed.add(t); }
      if (i % 2 && floor(x, z, b.at.y + 4) > b.at.y + 5) cost += 1; // a wall or a hill
    }
    cost -= Math.min(4, passed.size) * 0.15; // to go close round things is what makes it weave
    if (cost < least) { least = cost; best = way; }
  }
  best.last = bend(best, off);
  return best;
}

/** A visitor on foot has laid a finger on it: it lets go and comes to them, by the same forces as to a craft. */
export function release(b, craft, world) { eye.copy(craft.eye); b.loose = true; b.age = 0; b.course.set(0, 0, 0); b.way = chart(b, b.at.distanceTo(eye), 0, craft, world); b.way.sway *= 0.35; b.velocity.y += 1.5; } // in one gentle bend: a phone held upright sees little to either side

function step(b, h, bodies, craft, world, time) {
  const { ahead, up, going } = craft, { wind, floor } = world;
  const { at, velocity, whirl, facing } = b, speed = going.length();
  // The lines of the field bunch together before the nose: a seed far off is led to a point ahead, on the way the craft will come, and only then in to the pole.
  const off = to.subVectors(at, eye).length(), past = to.dot(ahead), beside = Math.sqrt(Math.max(0, off * off - past * past)), lead = (Math.max(0, off - 9) * speed) / (speed + 14); // where the two will meet, if it comes at 14 m/s
  if (b.loose && (Math.hypot(past - NOSE, beside) < 2.6 || (b.past > NOSE && past <= NOSE && past > -4 && beside < CATCH) || (craft.afoot && b.age > 1.6 && off < NOSE + 1.5))) { b.caught = true; return; } // on foot one may have turned away meanwhile
  b.past = past;
  to.copy(eye).addScaledVector(ahead, NOSE + lead).addScaledVector(up, -0.4); to.y = Math.max(to.y, b.ground + b.girth); to.sub(at);
  const d = to.length() || 1e-3; to.divideScalar(d);
  const reach = FIELD + Math.min(130, speed * HASTE * (1 + (speed / 60) ** 2)) * smoothstep(-30, 5, past), near = b.near = 1 / (1 + (Math.max(d, off - 8) / reach) ** 2); // the faster the craft, the farther its field, though not behind it
  b.free += ((b.loose ? 1 : 0) - b.free) * Math.min(1, h * 2.5); b.wait = Math.max(0, b.wait - h);
  if (b.loose) b.age += h;

  const waits = craft.afoot && !b.loose, pull = PULL * FORCES.pull * near * (1 + 0.1 * b.age) * (waits ? 0.05 : 1); // one on foot is no magnet: it only leans to them a little, and waits to be touched
  if (!b.loose || past < 0) force.copy(to).multiplyScalar(pull);
  else { // along the field: on to where the two will meet, and across it: into the trough of its winding lines
    const { way } = b, low = b.ground + b.girth + 0.8, s = Math.min(1, off / way.from);
    way.straight += (straight(speed, way.from) - way.straight) * Math.min(1, 2 * h);
    const close = smoothstep(way.straight * 2.2, way.straight * 0.9, off); // near by the field is stiff, and points exactly where the visitor looks: whichever way a seed came, it goes in at the middle of the view
    field.copy(way.axis); way.axis.lerp(ahead, 1 - Math.exp(-h * lerp(0.4, 12, close))).normalize(); // when the visitor turns, the far end of the field follows late
    const swing = field.subVectors(way.axis, field).multiplyScalar(close / h), hold = HOLD * (1 + 4 * close), calm = CALM * (1 + 1.6 * close), out = bend(way, off);
    right.crossVectors(way.axis, UP).normalize(); v.subVectors(at, eye);
    const along = v.dot(way.axis), line = eye.y + way.axis.y * along;
    // It comes down from up high in the wide bends, skims the ground in the last, and rises to the middle of the view.
    const height = lerp(line, lerp(Math.max(low, line - 4.5), low + SOAR * Math.min(0.7, way.from / 160) * leisure(speed) * smoothstep(0.2, 0.8, s), smoothstep(20, 50 + Math.abs(eye.y - low), off)), smoothstep(way.straight, way.straight * 1.6, off));
    force.copy(way.axis).multiplyScalar((-pull * clamp((along - NOSE - lead) / 8, -1, 1)) / (1 + speed / 60));
    force.addScaledVector(way.axis, 5 * (DRIFT * speed - velocity.dot(way.axis)) * b.free * smoothstep(way.straight * 1.1, way.straight * 1.8, off) * smoothstep(5, 25, speed));
    const firm = Math.min(1, b.age * 4) * Math.min(1.5, FORCES.pull), x = out - v.dot(right), rate = (out - way.last) / h + going.dot(right) + swing.dot(right) * along, climb = close * (going.y + swing.y * along); way.last = out;
    field.copy(right).multiplyScalar(hold * x + calm * (rate - velocity.dot(right)));
    field.y += hold * (height - at.y) + calm * (climb - velocity.y);
    force.addScaledVector(field, firm * Math.min(1, (GRIP * (1 + 2 * close)) / (field.length() + 1e-6)));
  }

  // Air. It is the air of the valley, at rest but for the wind: the craft does not carry it along, nor the seed with it.
  rel.subVectors(velocity, breeze(blow, at, time, wind)); const flow = rel.length();
  tip.copy(DOWN).applyQuaternion(facing);
  const along = rel.dot(tip), thick = FORCES.drag * (0.6 + flow * 0.025);
  force.addScaledVector(rel, -ACROSS * thick).addScaledVector(tip, along * (ACROSS - ALONG) * thick);

  if (!b.loose) { // the tether
    v.subVectors(b.home, at);
    const apart = Math.hypot(at.x - eye.x, at.z - eye.z), low = waits ? 1 : 0; // for one on foot it hangs at the height of their chest, however far off, and calm: over the ground it stands on, its distance can be read
    if (low) { force.addScaledVector(velocity, -2.4 * low); v.y += (b.ground + b.girth + 0.5 - b.home.y) * low; force.y += 2.2 * v.y * low; if (apart < 2.5) { force.x += ((at.x - eye.x) / (apart + 0.1)) * 10 * (2.5 - apart); force.z += ((at.z - eye.z) / (apart + 0.1)) * 10 * (2.5 - apart); } } // and gives way rather than be walked into
    const stretch = v.length();
    if (stretch > 1e-4) force.addScaledVector(v, Math.min(TETHER.spring * stretch, TETHER.most) / stretch);
    if (past > 0 && past < 350 && beside < past * (craft.sight ?? craft.span ?? 0.8) * 0.9) b.seen += h; else b.seen = 0;
    if (((stretch > TETHER.holds && pull > 2.5) || pull > 4.5) && !waits && !b.wait && !b.taken && b.seen > TETHER.seen) { // it snaps, and flings the seed up and to one side, as a pass is thrown; the field then bends that way round to the craft
      b.loose = true; b.age = 0; b.course.set(0, 0, 0); b.way = chart(b, off, speed, craft, world);
      const fling = TETHER.recoil * leisure(speed) * Math.min(1.5, 0.4 + 0.6 * FORCES.swirl), first = bend(b.way, off * 0.9) > b.way.beside ? 1 : -1;
      velocity.addScaledVector(v.crossVectors(ahead, UP).normalize(), first * fling).addScaledVector(up, fling * 0.6);
    }
  } else {
    if (off > LOST + speed * 1.4 || (past < -8 && speed > 12)) { b.loose = false; b.wait = 3; } // flown past, or left behind: it drifts home
    for (const t of b.trees) {
      if (off < 50 && Math.hypot(eye.x - t.x, eye.z - t.z) < t.r + 12) continue; // the visitor is at the foot of this one: it must be able to follow
      const x = at.x - t.x, z = at.z - t.z, r = Math.hypot(x, z) || 1e-3, room = t.r + 8;
      if (r < room && at.y < t.top) { const k = (75 * (1 - 0.85 * smoothstep(b.way.straight * 2.2, b.way.straight * 0.9, off)) * (1 - r / room)) / r, hand = Math.sign(x * velocity.z - z * velocity.x) || 1; force.x += (x - z * hand) * k; force.z += (z + x * hand) * k; } // off, and round it; near the craft its field is the stronger
      if (r < t.r + 1 && at.y < t.top) { const out = Math.min(t.r + 1 - r, 30 * h) / r; at.x += x * out; at.z += z * out; } // never through it
    }
    if (past < 3 && past > -14 && beside < 9 && beside > 1e-3) { v.subVectors(at, eye).addScaledVector(ahead, -past); force.addScaledVector(v, (70 * (1 - beside / 9)) / beside); } // coming from behind it goes round the craft
    for (const o of bodies) if (o !== b && o.loose) { v.subVectors(at, o.at); const r = v.length() || 1e-3; if (r < 10) force.addScaledVector(v, (14 * (1 - r / 10)) / r); }
  }
  // The ground: a cushion of air under it, and then the ground itself, which nothing of the seed ever enters.
  if (b.loose || b.free > 0.02 || velocity.lengthSq() > 30) b.ground = Math.max(floor(at.x, at.z, at.y + 4), floor(at.x + velocity.x * 0.15, at.z + velocity.z * 0.15, at.y + 4));
  const girth = b.loose ? b.girth * clamp((off - NOSE) / 7, 0.1) : b.girth, room = at.y - b.ground - girth; // it is taken in as it nears the pole, and needs less room
  if (room < 3 && !(b.loose && off < 40) && !waits) { force.y += 9 * (3 - Math.max(room, 0)); if (velocity.y < 0) force.y -= velocity.y * 2; }
  velocity.addScaledVector(force, h); at.addScaledVector(velocity, h);
  if (at.y < b.ground + girth) { at.y = b.ground + girth; if (velocity.y < 0) { whirl.addScaledVector(v.set(velocity.z, 0, -velocity.x), 0.05); velocity.y *= -0.35; velocity.x *= 0.97; velocity.z *= 0.97; } } // it bounces, and the touch sets it rolling

  // Turning, about the middle.
  torque.set(0, 0, 0);
  if (!b.loose) {
    if (flow > 0.2) torque.addScaledVector(v.crossVectors(tip, rel).divideScalar(flow), 0.09 * Math.min(flow, 60) * clamp(FORCES.drag, 0.3, 2));
    torque.addScaledVector(v.crossVectors(tip, to), 9 * near * FORCES.pull);
  } else {
    // Once loose its length lies along its way as the visitor sees it, that is, as it moves past the moving craft; over the land alone it would seem to fly askew.
    field.subVectors(velocity, going); const pace = field.length(), firm = b.free * smoothstep(1, 6, pace);
    field.divideScalar(pace + 1e-6);
    if (b.course.lengthSq() === 0) b.course.copy(field);
    const wheel = right.crossVectors(b.course, field).multiplyScalar(1 / h); b.course.copy(field); // how fast its way itself turns
    if (wheel.length() > 25) wheel.setLength(25);
    v.crossVectors(tip, field); const s = v.length(), askew = Math.atan2(s, tip.dot(field));
    if (s < 1e-3) v.copy(UP); else v.divideScalar(s);
    torque.addScaledVector(v, STEER * STEER * askew * firm);
    v.copy(whirl).addScaledVector(tip, -whirl.dot(tip)).sub(wheel); torque.addScaledVector(v, -1.8 * STEER * firm);
  }
  torque.addScaledVector(v.crossVectors(tip, DOWN), 3.2 * (1 - b.free));
  const spin = whirl.dot(tip); v.copy(whirl).addScaledVector(tip, -spin); // what of its turning is not about its length
  torque.addScaledVector(field.crossVectors(v, tip), -GYRE * spin * (b.loose ? 0.4 : 1)).addScaledVector(v, -1.7 - b.free);
  whirl.addScaledVector(torque, h).addScaledVector(tip, (Math.sign(b.spin) * ROLL * b.free * (0.55 + 0.45 * Math.min(1, flow / 14)) + b.spin * (1 - b.free) - spin) * Math.min(1, 2.2 * h)); // the twisted facets set it spinning as the air streams past
  const w = whirl.length();
  if (w > 1e-5) facing.premultiply(turn.setFromAxisAngle(v.copy(whirl).divideScalar(w), w * h)).normalize();
}
