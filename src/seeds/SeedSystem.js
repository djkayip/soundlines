import * as THREE from 'three';
import { SEEDS as SLOTS } from '../../server/Room.js';
import { clamp, lerp, smoothstep } from '../core/math.js';
import { C } from '../core/color.js';
import { quality } from '../core/quality.js';
import { matt } from '../core/clay.js';
import { shared } from '../core/uniforms.js';
import { mist } from '../atmosphere/mist.js';
import { Motes } from './Motes.js';
import { seedGeometry } from './seedGeometry.js';
import { NOSE, TOUCH, release, seedBody, stepSeeds } from './seedPhysics.js';

const FAR = 2400;               // metres beyond which a seed is lost in the haze
const AFOOT = 0.26;              // its size for one on foot: some 1.5 m tall. At 6 m it looked like something small standing near, and the walk to it was endless
const BEAM = { tall: 95, from: 60, to: 1700 };          // the thread of light above a waiting seed: its height, and from how far to how far it shows
const SPARKS = Math.round(120 * quality.streaks), RIPPLE = 1.7; // sparks when a seed is taken in, and seconds the light takes to run out to the edge of the view
const SHADE = { to: 700 };       // metres from which the shadow under a seed is seen
const GOLDEN = 2.39996;
const THROWN = 4;               // seeds that may be on their way into the ground at once
const SINKS = 1.5, FALL = 9.8;   // seconds in which one that has landed goes into the ground; and the pull of the earth

/**
 * Seeds hovering beside the trees that bore them, moored as on a soft spring and rocked by the
 * wind. The visitor's craft is a magnet: come near one and it leans over, tears loose and is drawn
 * in by the forces of `seedPhysics.js`; then it is gathered, in a small bloom of sparks. Two draw calls in all: the
 * seeds, and their halos, sparks and threads of light.
 *
 * @typedef {Object} Seed
 * @property {string} id           world seed and number, the same on every visit
 * @property {string} speciesId    what it would grow into
 * @property {string} color        its parent's signature colour, as seen on screen
 * @property {{seed:number, genes:object, x:number, z:number}} parent  the genome it inherits
 * @property {THREE.Vector3} originPos  where it hovers
 * @property {THREE.Vector3} position   where it is now
 * @property {object} body              the same as a body with speed and spin, see seedPhysics.js
 * @property {'idle'|'attracting'|'collected'} state
 */
export class SeedSystem extends THREE.Group {
  /**
   * @param {(x:number, z:number, y:number)=>number} surface  top of whatever lies below y: ground or masonry
   * @param {() => object[]} trees  all that stand just now
   * @param {Set<string>} gathered  ids already collected in this world; added to here
   */
  constructor({ field, surface, trees, gathered = new Set() }) {
    super();
    this.name = 'seeds'; this.field = field; this.trees = trees; this.surface = surface; this.gathered = gathered;
    /** @type {Seed[]}  by their numbers, the same for everyone; those of regions that are not open are missing, so go through it with forEach, filter and the like, which leave gaps out */
    this.list = [];
    const g = seedGeometry(), n = SLOTS + THROWN, each = (size) => new THREE.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aTone', each(3)); g.setAttribute('aLife', each(3));
    this.pods = new THREE.InstancedMesh(g, podMaterial(), n);
    this.pods.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.pods.frustumCulled = false; this.pods.count = 0;
    this.pods.castShadow = this.pods.receiveShadow = true; this.pods.customDepthMaterial = podShadow();
    this.motes = new Motes(n * 2 + 900);
    this.small = 0; // 1 for one on foot
    this.thrown = [];  // on their way into the ground, see cast()
    this.sparks = []; // those in the air: { age, life, space, at, way, size, tone }
    this.eye = { position: new THREE.Vector3(), from: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(), ahead: new THREE.Vector3(), span: 1 };
    this.add(this.pods, this.motes);
  }

  /** The seeds of a region take their places; `places` from scatterSeeds(). */
  sow(places) {
    for (const { slot, at: [x, y, z], ground, phase, size, spin, ...p } of places) {
      const at = new THREE.Vector3(x, y, z), tone = C(p.color, 0.8), peak = Math.max(tone.r, tone.g, tone.b);
      for (const k of ['r', 'g', 'b']) tone[k] = Math.max(tone[k], peak * 0.04);
      tone.multiplyScalar(Math.min(1, 0.34 / (tone.r * 0.25 + tone.g * 0.6 + tone.b * 0.15))); // pale ones must not dazzle
      const body = seedBody(at, phase > 3.1 ? 1 : -1, spin, size * 0.6, ground);
      this.list[slot] = { ...p, originPos: at, position: body.at, body, state: this.gathered.has(p.id) && !p.always ? 'collected' : 'idle', tone, size, phase };
    }
  }

  /** The seeds of a region that is closed go with it. */
  clear({ first, count }) { for (let i = first; i < first + count; i++) { if (this.list[i]?.body.loose) this.onHome?.(i); delete this.list[i]; } }

  /**
   * On foot a finger is laid on the view, at (x, y) from -1 to 1. Returns the seed there and how many metres off it stands,
   * or null; if it is within reach it lets go and comes.
   */
  touch(x, y, camera, most = 0.1) {
    let found = null, least = Infinity; const wide = camera.aspect, tall = camera.projectionMatrix.elements[5];
    this.list.forEach((s) => {
      if (s.state !== 'idle' || s.body.taken) return;
      point.copy(s.position).applyMatrix4(camera.matrixWorldInverse); const deep = -point.z; if (deep < 0.5) return;
      const off = Math.hypot((point.x * tall) / deep - x * wide, (point.y * tall) / deep - y), away = point.length();
      if (off < Math.max(most, (s.size * this.sized * 0.55 * tall) / deep) && away < least) { least = away; found = s; }
    });
    if (!found) return null;
    const away = Math.hypot(found.position.x - this.eye.position.x, found.position.z - this.eye.position.z), near = away <= TOUCH;
    if (near) release(found.body, this.#craft(), this.#air(this.time ?? 0));
    return { seed: found, away, near };
  }

  /** Metres to the nearest seed waiting to be touched. */
  nearest() { let least = Infinity; this.list.forEach((s) => { if (s.state === 'idle' && !s.body.taken) least = Math.min(least, Math.hypot(s.position.x - this.eye.position.x, s.position.z - this.eye.position.z)); }); return least; }

  /** Size of the seeds, by how the visitor travels. */
  get sized() { return lerp(1, AFOOT, smoothstep(0, 1, this.small)); }

  #craft() { const { eye } = this; return { from: eye.from, eye: eye.position, ahead: eye.ahead, up: eye.up, going, span: eye.span, sight: eye.sight, afoot: this.afoot }; }
  #air(time) { return { time, around: this.around, wind: shared.uWind.value, floor: this.surface }; }

  /** Light each waiting seed sheds on the ground after dark, for GlowField. */
  pools() { return Array.from({ length: SLOTS }, (_, i) => { const s = this.list[i]; return s ? { x: s.originPos.x, z: s.originPos.z, reach: 24, color: s.tone, phase: s.phase / 6.283, period: s.breath, strength: s.state === 'idle' ? 0.5 : 0 } : { x: 0, z: 0, reach: 24, color: PEARL, phase: 0, period: 5, strength: 0 }; }); }

  update(dt, time, camera) {
    const { eye, motes, pods } = this, ripple = shared.uRipple.value;
    ripple.w = Math.min(1, ripple.w + dt / RIPPLE);
    if (!this.visible) return;
    this.small = clamp(this.small + (this.afoot ? dt : -dt) / 1.2); const { small, sized } = this;
    eye.from.copy(eye.position);
    if (dt > 0) going.setFromMatrixPosition(camera.matrixWorld).sub(eye.position).divideScalar(dt);
    eye.position.setFromMatrixPosition(camera.matrixWorld);
    if (going.length() > 400) { going.set(0, 0, 0); eye.from.copy(eye.position); } // set down elsewhere, not flown there
    camera.matrixWorld.extractBasis(eye.right, eye.up, eye.ahead); eye.ahead.negate(); eye.span = 1 / camera.projectionMatrix.elements[0]; eye.sight = Math.max(eye.span, 1 / camera.projectionMatrix.elements[5]); // an upright phone sees farther up than aside
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    if (dt > 0) {
      this.list.forEach((s) => { s.body.girth = s.size * 0.6 * sized; });
      this.list.forEach(({ state, body }) => { if (state === 'attracting' && !body.led && (body.look = (body.look ?? 0) - dt) <= 0) { body.look = 0.5; body.trees = this.around(body.at, 90); } });
      stepSeeds(this.list.filter((s) => s.state !== 'collected' && !s.body.led).map((s) => s.body), dt, this.#craft(), this.#air(this.time = time));
    }
    pole.copy(eye.position).addScaledVector(eye.ahead, NOSE);
    motes.begin();
    const { aTone, aLife } = pods.geometry.attributes, night = shared.uGlow.value;
    let n = 0;
    this.list.forEach((s, i) => {
      if (s.state === 'collected') return;
      const { body } = s, away = s.position.distanceTo(eye.position), close = body.led ? body.close : s.position.distanceTo(pole); // led: on its way to another visitor (src/company/)
      if (body.loose !== (s.state === 'attracting')) { // it has torn loose, or was left behind and drifts home
        s.state = body.loose ? 'attracting' : 'idle'; body.look = 0;
        if (!body.led && !body.taken) (body.loose ? this.onLoose : this.onHome)?.(i);
      }
      if (body.caught) { this.onMove?.(i, s.position, 0); this.#gather(s, i); return; }
      if (s.sprout < 1) s.sprout = Math.min(1, s.sprout + dt / 5);
      const size = s.size * sized * smoothstep(0, 1, s.sprout ?? 1) * (this.afoot ? lerp(1, clamp((close - 0.5) / 7) ** 0.6, body.free) : clamp((close - 0.5) / 7) ** 0.6), calm = 1 - body.free; // it keeps its size, so it looms as it comes, and is taken in only at the last
      const light = lerp(0.8 + 0.25 * Math.sin((time / s.breath) * 6.283 + s.phase) + (this.afoot && away < TOUCH + 4 ? 0.45 + 0.35 * Math.sin(time * 4.2) : 0), 1.7, body.free * smoothstep(0.1, 1, body.near));
      const thread = calm * smoothstep(lerp(BEAM.from, 14, small), lerp(BEAM.from + 90, 45, small), away) * smoothstep(BEAM.to, BEAM.to * 0.7, away);
      if (thread > 0.01) motes.put(point.copy(s.position).setY(s.position.y + s.size * sized * 0.8), 0.12 * sized, s.tone, thread * lerp(1, 0.6, night), lerp(BEAM.tall, 26, small) * (0.2 + 0.8 * calm));
      ball.center.copy(s.position); ball.radius = away < 160 ? 40 : 6; // one out of view may still cast its shadow into it
      if (body.loose || body.free > 0.01) this.onMove?.(i, s.position, Math.max(0, 0.5 + 0.5 * body.free)); // its light on the ground goes with it
      if (away < SHADE.to) this.#shade(s.position, size, away, night);
      if (away > FAR || !frustum.intersectsSphere(ball)) return;
      pods.setMatrixAt(n, matrix.compose(s.position, body.facing, scale.setScalar(size)));
      s.tone.toArray(aTone.array, n * 3); aLife.array.set([s.phase, body.free * (0.5 + 0.5 * body.near), light], n * 3); n++;
      motes.put(s.position, size * 1.25, s.tone, Math.min(light, 1.15) * 0.5 * Math.max(night, 0.6 * smoothstep(lerp(150, 40, small), lerp(500, 160, small), away)) * lerp(0.35, 1, calm)); // a glow in the dark, or far off; by day and near there is only the thing itself
    });
    n = this.#fall(dt, time, n);
    pods.count = n; pods.visible = n > 0;
    pods.instanceMatrix.needsUpdate = aTone.needsUpdate = aLife.needsUpdate = n > 0;

    let kept = 0;
    for (const o of this.sparks) {
      if ((o.age += dt) >= o.life) continue;
      this.sparks[kept++] = o;
      if (o.age < 0) continue;
      const t = o.age / o.life, out = 1 - Math.exp(-3.4 * o.age); // bursts forth, then hangs
      point.copy(o.at).addScaledVector(o.way, out);
      point.y += 0.4 * o.age * o.age;
      motes.put(point, -o.size * (1 - 0.6 * t), o.tone, smoothstep(0, 0.06, t) * (1 - t) ** 1.4 * (0.75 + 0.25 * Math.sin(o.age * 17 + o.size * 900)));
    }
    this.sparks.length = kept;
    motes.end();
  }

  /** Shoots a seed that is to be sown: it flies as anything thrown does, point first and spinning, with a trail of its light, lands in `time` seconds, and is taken in by the ground. `reach`: metres to which rings of light run out from there. */
  cast({ from, to, time, tone, size, reach }) {
    const h = (a, b) => this.field.heightAt(a, b), going = to.clone().sub(from).divideScalar(time); going.y += 0.5 * FALL * time;
    if (this.thrown.length >= THROWN) this.thrown.shift();
    this.thrown.push({ at: from.clone(), from: from.clone(), start: going.clone(), going, aim: going.clone().normalize(), left: time, age: -time, to, tone, size, reach, slope: [(h(to.x + 2, to.z) - h(to.x - 2, to.z)) / 4, (h(to.x, to.z + 2) - h(to.x, to.z - 2)) / 4] });
  }

  #fall(dt, time, n) {
    const { pods, motes } = this, { aTone, aLife } = pods.geometry.attributes, night = shared.uGlow.value;
    this.thrown = this.thrown.filter((s) => s.age < 4);
    for (const s of this.thrown) {
      const before = s.age; s.age += dt;
      const t = s.age + s.left, puff = t / 0.45; if (puff < 1) motes.put(s.from, -s.size * (0.3 + 0.9 * (1 - (1 - puff) ** 2)), s.tone, 0.8 * (1 - puff) ** 1.5, -1); // a hoop of light where it was let go
      if (s.age < 0.25) for (let k = 1; k <= 10; k++) { // its trail: where it was a moment ago, drawn from the same throw
        const b = Math.min(t, s.left) - k * 0.022, fade = (1 - k / 11) * (1 - clamp(s.age * 4)); if (b <= 0 || fade <= 0) continue;
        motes.put(point.copy(s.from).addScaledVector(s.start, b).setY(s.from.y + s.start.y * b - 0.5 * FALL * b * b), s.size * 0.42 * fade, s.tone, 0.75 * fade);
      }
      if (s.age < 0) { s.at.addScaledVector(s.going, dt); s.at.y -= 0.5 * FALL * dt * dt; s.going.y -= FALL * dt; s.aim.copy(s.going).normalize(); } else if (before < 0) { s.at.copy(s.to); this.#burst({ position: s.at, tone: s.tone }, { right: EAST, up: SOUTH, ahead: SKY }, STILL, Math.min(1, s.reach / 14)); }
      const sinks = clamp(s.age / SINKS), size = s.size * lerp(0.35, 1, smoothstep(-s.left, -s.left + 0.18, s.age)) * (1 - sinks * sinks);
      if (size > 0.01) {
        point.copy(s.at); point.y += s.size * (0.35 - 0.9 * sinks); lunge.copy(s.aim).negate().lerp(SKY, smoothstep(0, 0.35, s.age)).normalize(); facing.setFromUnitVectors(SKY, lunge).multiply(spun.setFromAxisAngle(SKY, s.age * 13)); // its point goes first, and once in the ground it rights itself
        pods.setMatrixAt(n, matrix.compose(point, facing, scale.setScalar(size))); s.tone.toArray(aTone.array, n * 3); aLife.array.set([1, 0.5 * (1 - smoothstep(0, 0.4, s.age)), 1.5], n * 3); n++;
        motes.put(point, size * 1.5, s.tone, 0.5 * Math.max(night, 0.5));
        if (s.age < 0) this.#shade(point, size, point.distanceTo(this.eye.position), night);
      }
      if (s.age > 0) for (let k = 0; k < 3; k++) { // its light runs out over the ground
        const t = (s.age - k * 0.45) / 2.2; if (t <= 0 || t >= 1) continue;
        motes.ring(ground.copy(s.to).setY(s.to.y + 0.06), 0.15 + s.reach * (1 - (1 - t) ** 2.2) * (1 - 0.18 * k), s.tone, 0.95 * (1 - t) ** 1.3, s.slope);
      }
    }
    return n;
  }

  /** The soft shadow right under it, whatever the sun does: it ties the seed to a place on the ground, by which the eye judges how far off it is. */
  #shade({ x, y, z }, size, away, night) {
    const h = (a, b) => this.field.heightAt(a, b), ground = this.surface(x, z, y), built = ground > h(x, z) + 0.5, over = Math.max(0, y - ground);
    if (built) slant.set(0, 1, 0); else slant.set(h(x - 0.8, z) - h(x + 0.8, z), 1.6, h(x, z - 0.8) - h(x, z + 0.8)).normalize();
    this.motes.lay(point.set(x, ground, z), size * 0.62 * (1 + Math.min(0.6, over * 0.03)), slant, smoothstep(SHADE.to, SHADE.to * 0.5, away) * lerp(0.62, 0.3, night) / (1 + over * 0.035));
  }

  /** Trees a loose seed has to go round, within so many metres of a place. */
  around = ({ x, z }, reach) => { return this.trees().filter((t) => Math.hypot(t.position.x - x, t.position.z - z) < t.foot + reach).map((t) => ({ x: t.position.x, z: t.position.z, r: t.foot, top: t.position.y + t.height })); }

  #gather(s, i) {
    s.state = 'collected'; this.gathered.add(s.id); this.#burst(s, this.eye, going);
    const c = tint.set(s.color).convertLinearToSRGB(); shared.uRipple.value.set(c.r, c.g, c.b, 0);
    this.onCollect?.(s, i);
  }

  /** Another visitor has taken it in: the same bloom of sparks, before their craft. */
  taken(i, { at, facing, velocity }) {
    const s = this.list[i], right = new THREE.Vector3(1, 0, 0).applyQuaternion(facing), up = new THREE.Vector3(0, 1, 0).applyQuaternion(facing), ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(facing);
    if (!s || s.state === 'collected') return;
    s.position.copy(at).addScaledVector(ahead, NOSE); this.#burst(s, { right, up, ahead }, velocity, 1.9); this.vanish(i); // larger, as it is seen from outside and from farther off
  }

  /** It is not there: someone has gathered it, perhaps before one came. */
  vanish(i) { const s = this.list[i]; if (!s || s.state === 'collected') return; s.state = 'collected'; this.onMove?.(i, s.originPos, 0); }

  /** A new one swells where one was gathered. */
  grow(i) {
    const s = this.list[i], o = s?.body; if (!s || s.state !== 'collected') return;
    s.body = seedBody(s.originPos, o.charge, o.spin, o.girth, this.field.heightAt(s.originPos.x, s.originPos.z)); s.position = s.body.at;
    s.state = 'idle'; s.sprout = 0; this.gathered.delete(s.id); this.onMove?.(i, s.originPos, 0.5);
  }

  #burst(s, eye, going, big = 1) {
    // Sparks set out in the order of a sunflower's florets.
    for (let k = 0; k < SPARKS; k++) {
      const a = k * GOLDEN, r = Math.sqrt((k + 0.5) / SPARKS), f = (k * 0.618) % 1;
      const way = new THREE.Vector3().addScaledVector(eye.right, Math.cos(a) * r * 7 * big).addScaledVector(eye.up, Math.sin(a) * r * 5 * big).addScaledVector(eye.ahead, 4 + 9 * f).addScaledVector(going, 0.55 + 0.25 * f); // thrown ahead, into the world, where one flies through them
      this.sparks.push({ age: -0.1 * r, life: (0.9 + 0.8 * f) * big ** 0.6, at: s.position.clone(), way, size: (0.03 + 0.07 * ((k * 0.382) % 1)) * big, tone: k % 4 ? s.tone : PEARL });
    }
  }

  dispose() { this.pods.geometry.dispose(); this.pods.material.dispose(); this.pods.dispose(); this.motes.dispose(); }
}
const frustum = new THREE.Frustum(), view = new THREE.Matrix4(), ball = new THREE.Sphere(), matrix = new THREE.Matrix4(), scale = new THREE.Vector3();
const EAST = new THREE.Vector3(1, 0, 0), SOUTH = new THREE.Vector3(0, 0, 1), SKY = new THREE.Vector3(0, 1, 0), STILL = new THREE.Vector3(), ground = new THREE.Vector3(), facing = new THREE.Quaternion(), spun = new THREE.Quaternion(), lunge = new THREE.Vector3();
const going = new THREE.Vector3(), pole = new THREE.Vector3(), point = new THREE.Vector3(), slant = new THREE.Vector3(), PEARL = C('#fff4e6'), tint = new THREE.Color();

/** The seed's own movement within its body, for the drawing and for its shadow. */
const stir = (shader) => shader
  .replace('#include <common>', `#include <common>
    attribute vec2 aPart; attribute vec3 aTone, aLife; attribute float aHoop; uniform float uTime; varying vec3 vTone, vPart, vLocal; // life: phase, how far folded for the journey, light
    // The hoops turn about axes of their own, always crossing each other; on the journey they close round its waist as two belts, a little askew, so that its spin is seen.
    vec3 gimbal(vec3 p){
      float hand = aHoop * 2. - 3., open = 1. - smoothstep(0., .5, aLife.y), a = mix(.16 * hand, mod(uTime * .42 + aLife.x + aHoop * 2.1 + 3.14159, 6.28319) - 3.14159, open), b = mix(.1, (1.15 + .35 * sin(uTime * .3 + aLife.x * 2.)) * hand, open);
      p.xy = mat2(cos(b), sin(b), -sin(b), cos(b)) * p.xy; p.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.yz; return p; }`)
  .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n if (aHoop > .5) objectNormal = gimbal(objectNormal);')
  .replace('#include <begin_vertex>', `#include <begin_vertex>
    vLocal = position * length(instanceMatrix[0].xyz);
    if (aHoop > .5) { float shut = smoothstep(0., .5, aLife.y); transformed = gimbal(transformed * (1. - mix(.6, .52, aHoop - 1.) * shut)); transformed.y += ((aHoop - 1.5) * .26 - .06) * shut; }
    else {
      float shell = step(aPart.x, .9);
      transformed.xz *= 1. + shell * (.13 * sin(uTime * 1.1 + aLife.x) - .16 * aLife.y); // the facets breathe, and close for the journey
      transformed.y *= 1. + .16 * smoothstep(0., .5, aLife.y); // and it draws itself out
    }
    vTone = aTone; vPart = vec3(aPart.xy, aLife.z);`);

function podMaterial() {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    for (const k of ['uTime', 'uGlow', 'uFill']) sh.uniforms[k] = shared[k];
    matt(sh, { wrap: 0.16, sheen: 0.4, round: 0.8 }); sh.vertexShader = stir(sh.vertexShader);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow, uFill; varying vec3 vTone, vPart, vLocal;')
      .replace('#include <color_fragment>', `
        float px = fwidth(vLocal.y) + 1e-4, rib = 1. - smoothstep(.012, .012 + px, abs(fract(vLocal.y / .24) - .5) * .24), seen = smoothstep(.12, .03, px); // fine grooves every 24 cm, a scale for the eye
        diffuseColor.rgb = vPart.y < 0. ? vTone * .55 : mix(vTone, vec3(.62, .57, .54), vPart.y > .99 ? 1. : vPart.y * .45);
        diffuseColor.rgb *= 1. - .24 * rib * seen;`)
      .replace('#include <opaque_fragment>', `
        // By day it is seen by the light of the sun and sky, as everything is, and only its core shines; after dark by its own.
        vec3 own = vPart.y < 0. ? vTone * uGlow : mix(vTone, vec3(1.1, 1., .92), vPart.x * vPart.x * .3);
        outgoingLight += diffuseColor.rgb * .1 * uFill + own * vPart.z * (vPart.x > .9 ? mix(.8, 1.9, uGlow) : vPart.x * mix(.12, 1.5 - .6 * step(.99, vPart.y), uGlow) + .2 * uGlow);
        #include <opaque_fragment>`);
    mist(sh);
  };
  mat.customProgramCacheKey = () => 'seed';
  return mat;
}

function podShadow() {
  const mat = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => { sh.uniforms.uTime = shared.uTime; sh.vertexShader = stir(sh.vertexShader); };
  mat.customProgramCacheKey = () => 'seedShadow';
  return mat;
}
