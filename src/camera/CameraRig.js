import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { clamp, smoothstep } from '../core/math.js';
import { FLY } from '../config.js';
import { FlightController, FLIGHT, damp } from './FlightController.js';
import { FlightInput } from './FlightInput.js';
import { TOUCH } from '../seeds/seedPhysics.js';
import { OnSite } from '../onsite/OnSite.js';

const EYE = 6, SPEED = 26, SPACING = 5;
const FOV = 52, TALL_FOV = 66, TURBO_WIDER = 16; // degrees, bottom to top; upright phones need the taller lens to see as much
const TAKE_OFF = { height: 5, view: 420, reach: 540 }; // height above the road, how far ahead the way should be clear, and how far from the start of a visit to look for a spot

const SPEEDS = [0, 0.25, 0.5, 1, 1.5, 2, 3]; // on - and +, as shares of the cruise: hovering, 37, 73, 147, 220, 293 and 440 km/h

/** Owns the camera: flight, cinematic track flythrough, walking in the real place, and a still view to turn about (orbit). */
export class CameraRig {
  /** @param {import('../World.js').World} world */
  constructor(camera, dom, world) {
    const { field } = world, surfaceAt = (x, z, y) => world.surfaceAt(x, z, y), soffitAt = (x, z, y) => world.soffitAt(x, z, y);
    this.camera = camera; this.dom = dom; this.world = world; this.field = field; this.surfaceAt = surfaceAt;
    this.mode = 'cinematic';
    this.speed = 1;
    this.fade = 0;               // 0..1 haze dip used when cutting between routes
    this.routes = []; this.route = 0; this.distance = 60;
    this.blend = null;
    this.flight = new FlightController(surfaceAt, FLY, soffitAt, (x, z) => field.heightAt(x, z));
    this.input = new FlightInput(dom, () => this.mode === 'fly');
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (this.calm) this.flight.bounce = 0.3;
    this.motion = { boost: 0, speed: 0, roll: 0, turn: 0 }; // drives the turbo visuals
    this.shakeTime = 0;

    this.walk = new OnSite(dom, (x, z) => field.heightAt(x, z), (x, z, near, y) => world.openAt(x, z, near, y), soffitAt, (x, z, y) => world.surfaceAt(x, z, y)); this.walk.leap.calm = this.calm;
    addEventListener('keydown', (e) => { if (e.code !== 'Space' || this.mode !== 'walk' || e.repeat || (e.target instanceof Element && e.target.closest('input, button, select, textarea'))) return; e.preventDefault(); this.walk.jump(); });
    this.walk.onTouch = (x, y) => { if (!this.hop && world.seeds.visible) this.walk.touched(world.seeds.touch(x, y, this.camera, 80 / innerHeight)); }; // 40 points round it: a fingertip
    this.zoom = 1; this.recoil = 0; // follows walk.zoom, and springs back when the fingers let go
    this.orbit = new OrbitControls(camera, dom);
    Object.assign(this.orbit, { enabled: false, enableDamping: true, dampingFactor: 0.06, minDistance: 12, maxDistance: 2600, maxPolarAngle: Math.PI * 0.497, zoomSpeed: 0.7 });
    dom.addEventListener('wheel', (e) => { // in flight the wheel is the throttle
      if (this.mode === 'walk') { e.preventDefault(); this.walk.closer(Math.exp(-e.deltaY * 0.002)); clearTimeout(this.idle); this.idle = setTimeout(() => this.walk.release(), 350); }
      if (this.mode !== 'fly') return;
      e.preventDefault(); this.setSpeed(clamp(this.speed - e.deltaY * 0.0012, 0, 3));
    }, { passive: false });
  }

  /** The flythrough follows the tracks of the region one is in, so it is laid out anew in another. */
  #chart() {
    const place = this.world.placeNear(this.camera.position);
    if (!place || place === this.charted) return;
    this.charted = place; this.routes = buildRoutes(place); this.route = 0; this.distance = 60;
  }

  /** The next speed up or down: from hovering on the spot to three times the cruise. */
  faster(way) { const at = this.speed; this.setSpeed(way > 0 ? SPEEDS.find((v) => v > at + 0.01) ?? at : SPEEDS.findLast((v) => v < at - 0.01) ?? 0); }
  setSpeed(v) { if (v === this.speed) return; if (v > this.speed) this.flight.linger = null; /* whoever speeds up has looked long enough */ if (this.speed > 0) this.before = this.speed; this.speed = v; this.onSpeed?.(v); }
  /** Stand still in the air, or go on as fast as before. */
  hover(on = this.speed > 0) { this.setSpeed(on ? 0 : this.before ?? 1); }

  get routeName() { return this.routes[this.route]?.name ?? ''; }

  setMode(mode) {
    if (mode === 'walk' && this.mode === 'walk') { if (this.walk.note?.press || this.walk.blind) this.walk.start(); return; } // asked again for leave to use the sensors
    if (mode === this.mode) return;
    if (this.speed === 0) this.hover(false); // whoever hovered does not stand still in the next mode as well
    if (this.mode === 'walk') this.walk.stop();
    const previous = this.mode;
    this.mode = mode;
    this.fade = 0;
    this.input.clear();
    this.camera.near = mode === 'walk' ? 0.5 : 1; this.camera.updateProjectionMatrix(); // on foot things come closer
    this.orbit.enabled = mode === 'orbit';
    const cam = this.camera, fwd = cam.getWorldDirection(new THREE.Vector3());
    if (mode === 'orbit') {
      const t = cam.position.clone().addScaledVector(fwd.setY(0).normalize(), 160);
      t.y = this.field.heightAt(t.x, t.z) + 24;
      this.orbit.target.copy(t);
      cam.up.set(0, 1, 0);
    } else if (mode === 'fly') {
      this.flight.enter(cam.position, cam.quaternion, previous === 'cinematic' ? SPEED * this.speed : 0, previous === 'walk');
    } else if (mode === 'walk') {
      this.hop = null; this.walk.start(Math.atan2(fwd.x, -fwd.z));
    } else {
      this.#chart(); this.blend = { t: 0, pos: cam.position.clone(), quat: cam.quaternion.clone() };
    }
  }

  /** Jump the flythrough to a route and distance (used by ?route=&d= links). */
  seek(route, distance) { this.#chart(); if (!this.routes.length) return; this.route = route % this.routes.length; this.distance = distance; this.#cinematic(0); }

  /**
   * Opening pose in every world: low over a road or the metro line near the start of a region, by Wonheung station as a rule, facing
   * Bukhansan. Of the spots along them it takes one with an open view of the summit and, if it
   * can, a track that runs that way.
   * @param {import('../open/Region.js').Region} region
   */
  takeOff({ start: { x: ox, z: oz }, view: { x: dx, z: dz } }) {
    const things = this.world.landmarks();
    let best = Infinity;
    const spots = this.field.paths.filter((p) => p.kind !== 'water').flatMap(({ points: P }) => P.flatMap((p, i) => {
      if (i % 4 || Math.hypot(p.x - ox, p.z - oz) > TAKE_OFF.reach) return [];
      // How well the track keeps to the line of sight, 80 and 160 m on, whichever way it is drawn.
      const toward = (k) => { const q = P[clamp(i + k, 0, P.length - 1)], l = Math.hypot(q.x - p.x, q.z - p.z); return l > 60 ? ((q.x - p.x) * dx + (q.z - p.z) * dz) / l : -1; };
      return [{ x: p.x, z: p.z, along: Math.max(Math.min(toward(16), toward(32)), Math.min(toward(-16), toward(-32)), 0) }];
    }));
    for (const { x, z, along } of spots.length ? spots : [{ x: ox, z: oz, along: 1 }]) {
      const y = this.surfaceAt(x, z) + TAKE_OFF.height;
      let cost = Math.hypot(x - ox, z - oz) * 0.0008 + (1 - along) * 30, rise = 0;
      for (let d = 0; d <= TAKE_OFF.view; d += SPACING) rise = Math.max(rise, this.surfaceAt(x + dx * d, z + dz * d) - y);
      cost += rise * 0.06;
      for (const o of things) {
        const ahead = (o.x - x) * dx + (o.z - z) * dz, aside = Math.abs((o.z - z) * dx - (o.x - x) * dz), gap = Math.hypot(ahead, aside);
        const wide = o.r / gap, off = ahead > 0 ? aside / ahead - wide : 9; // share of the view it takes, and how far off its middle
        if (gap < o.r + 12) cost += 4;
        else if (o.top > y) cost += wide * (3 * Math.min(1, ((o.top - y) / gap) * 9) * (1 - smoothstep(0.1, 0.42, off)) + 0.8 * (1 - smoothstep(0.5, 1, off)));
      }
      if (cost < best) { best = cost; eye.set(x, y, z); }
    }
    this.walk.home = { x: eye.x, z: eye.z };
    this.camera.position.copy(eye); this.camera.quaternion.setFromRotationMatrix(matrix.lookAt(eye, look.set(eye.x + dx * 1000, eye.y + 20, eye.z + dz * 1000), UP));
  }

  update(dt) {
    if (this.mode === 'cinematic') this.#cinematic(dt);
    else if (this.mode === 'fly') this.#fly(dt);
    else if (this.mode === 'walk') this.#walk(dt);
    else this.orbit.update(dt);
    if (this.mode === 'orbit') {
      const p = this.camera.position;
      p.x = clamp(p.x, FLY.cx - FLY.x, FLY.cx + FLY.x); p.z = clamp(p.z, FLY.cz - FLY.z, FLY.cz + FLY.z);
      p.y = clamp(p.y, this.surfaceAt(p.x, p.z) + FLIGHT.floor, 2800);
    }
    this.#ease(dt);
    this.camera.updateMatrixWorld();
  }

  /** Lens and turbo state, eased in every mode so leaving flight mid-boost is smooth. */
  #ease(dt) {
    const f = this.flight, m = this.motion, flying = this.mode === 'fly';
    if (flying) Object.assign(m, { boost: f.boost, speed: f.speed, roll: f.roll, turn: -f.yawVel });
    else for (const k of Object.keys(m)) m[k] -= m[k] * damp(3, dt);
    if (m.boost < 1e-4) m.boost = 0;
    const s = m.boost * m.boost * (3 - 2 * m.boost), fov = (this.camera.aspect < 1 ? TALL_FOV : FOV) + (this.calm ? 5 : TURBO_WIDER) * s, aim = this.mode === 'walk' ? this.walk.zoom : 1;
    if (this.walk.pinching) { this.zoom += (aim - this.zoom) * damp(26, dt); this.recoil = 0; }
    else if (this.zoom !== 1 || this.recoil) { // a spring, in steps short enough for any frame rate; it swings through once and rests
      for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) { const h = Math.min(left, 1 / 120), off = Math.log(this.zoom); this.recoil -= (95 * off + (this.calm ? 20 : 11.5) * this.recoil) * h; this.zoom = Math.exp(off + this.recoil * h); }
      if (Math.abs(this.zoom - 1) < 1e-3 && Math.abs(this.recoil) < 0.01) { this.zoom = 1; this.recoil = 0; }
    }
    const lens = this.zoom === 1 ? fov : (Math.atan(Math.tan((fov * Math.PI) / 360) / this.zoom) * 360) / Math.PI;
    if (Math.abs(lens - this.camera.fov) > 1e-3) { this.camera.fov = lens; this.camera.updateProjectionMatrix(); }
  }

  /** The phone looks into the world. Set down far off, the view goes there through the haze. */
  #walk(dt) {
    const { walk, camera: cam } = this;
    walk.span = cam.fov * (Math.PI / 180);
    if (walk.update(dt)) this.hop = { t: this.hop && this.fade === 1 ? 0.49 : 0 };
    walk.waiting = !!this.hop && this.hop.t < 0.5 && !this.world.readyAt(walk.position.x, walk.position.z); // the land there is still being worked out: it is waited for in the haze
    cam.quaternion.copy(walk.facing);
    if (this.hop) {
      const t = (this.hop.t = walk.waiting ? Math.min(0.49, this.hop.t + dt) : this.hop.t + dt);
      this.fade = t < 0.5 ? smoothstep(0, 0.45, t) : 1 - smoothstep(0.6, 1.7, t);
      if (t < 0.5) return;
      if (t > 1.7) { this.hop = null; this.fade = 0; }
    }
    if (walk.placed) { cam.position.copy(walk.position); if (this.world.seeds.visible) walk.seeds(this.world.seeds.nearest(), TOUCH); walk.others(this.world.company.met); }
  }

  #cinematic(dt) {
    const r = this.routes[this.route];
    if (!r) return;
    this.distance += dt * SPEED * this.speed;
    const end = r.length - 150;
    this.fade = Math.max(smoothstep(end - 40, end, this.distance), 1 - smoothstep(0, 40, this.distance));
    if (this.blend) this.fade = 0;
    if (this.distance >= end) { this.route = (this.route + 1) % this.routes.length; this.distance = 0; return this.#cinematic(0); }

    const d = this.distance, cam = this.camera;
    r.at(d, eye); r.at(d + 34, near); r.at(d + 78, look);
    const heading = Math.atan2(look.x - eye.x, look.z - eye.z), h2 = Math.atan2(near.x - eye.x, near.z - eye.z);
    // Breathe: small lateral drift and an occasional rise for a wider view.
    const sway = Math.sin(d * 0.011) * 2.2, rise = 5.5 * smoothstep(0.55, 1, Math.sin(d * 0.0062 + 1.1));
    eye.x += Math.cos(heading) * sway; eye.z -= Math.sin(heading) * sway; eye.y += rise;
    look.y += 7 + rise * 0.5;
    matrix.lookAt(eye, look, UP);
    quat.setFromRotationMatrix(matrix);
    const turn = Math.atan2(Math.sin(heading - h2), Math.cos(heading - h2));
    quat.multiply(roll.setFromAxisAngle(Z, clamp(turn * 0.5, -0.12, 0.12)));
    if (this.blend) {
      const k = (this.blend.t += dt / 2.6), s = smoothstep(0, 1, k);
      cam.position.lerpVectors(this.blend.pos, eye, s); cam.quaternion.slerpQuaternions(this.blend.quat, quat, s);
      if (k >= 1) this.blend = null;
    } else { cam.position.copy(eye); cam.quaternion.copy(quat); }
  }

  #fly(dt) {
    const f = this.flight, cam = this.camera;
    const stick = this.input.read();
    if (stick.turbo && this.speed === 0 && !(f.linger && f.linger.left > f.linger.for - 1)) this.setSpeed(Math.max(1, this.before ?? 1)); // turbo ends hovering, and one flies on afterwards
    f.throttle = this.speed;
    f.update(dt, stick);
    cam.position.copy(f.position); cam.quaternion.copy(f.quaternion);
    // Aerodynamic shiver: a few hundredths of a degree, added after the physics.
    const k = this.calm ? 0 : f.boost * f.boost * 0.0011, t = (this.shakeTime += dt);
    if (k > 1e-6) cam.quaternion.multiply(roll.setFromEuler(euler.set(k * (Math.sin(t * 47) + 0.6 * Math.sin(t * 71.3 + 1)), k * (Math.sin(t * 41.7 + 2) + 0.5 * Math.sin(t * 83 + 4)), k * 1.4 * Math.sin(t * 36.1 + 3)))).normalize();
  }
}
const eye = new THREE.Vector3(), near = new THREE.Vector3(), look = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const matrix = new THREE.Matrix4(), quat = new THREE.Quaternion(), roll = new THREE.Quaternion(), euler = new THREE.Euler();

/** Longest stretch of each major line within the planted land of a region, smoothed into a gliding path. */
function buildRoutes({ region, patch: field }) {
  const inside = (p) => region.core(p.x, p.z) < -50;
  const routes = [], focus = [region.start.x, region.start.z];
  for (const path of field.paths) {
    let best = [], run = [];
    for (const p of path.points) { if (inside(p)) { run.push(p); if (run.length > best.length) best = run; } else run = []; }
    if (best.length < 90) continue;
    const n = best.length;
    let y = best.map((_, i) => { let m = -1e9; for (let k = -2; k <= 6; k++) { const q = best[clamp(i + k, 0, n - 1)]; m = Math.max(m, field.heightAt(q.x, q.z)); } return m; });
    for (let it = 0; it < 3; it++) y = y.map((_, i) => { let s = 0; for (let k = -6; k <= 6; k++) s += y[clamp(i + k, 0, n - 1)]; return s / 13; });
    const curve = new THREE.CatmullRomCurve3(best.filter((_, i) => i % 4 === 0).map((p, i) => new THREE.Vector3(p.x, Math.max(y[i * 4], field.heightAt(p.x, p.z) - 2) + EYE, p.z)), false, 'centripetal');
    curve.arcLengthDivisions = Math.min(3000, n);
    const length = curve.getLength();
    routes.push({ name: path.ko ?? path.name, length, score: (length / path.rank) * (path.kind === 'road' ? 1.6 : 1) / (1 + (Math.hypot(...best.reduce((c, p) => [c[0] + (p.x - focus[0]) / n, c[1] + (p.z - focus[1]) / n], [0, 0])) / 900) ** 2), at: (d, t) => curve.getPointAt(clamp(d / length), t) });
  }
  return routes.sort((a, b) => b.score - a.score).slice(0, 6);
}
