import * as THREE from 'three';
import { CORE, SEEDS, START, SUMMIT } from '../config.js';
import { RNG, hashSeed } from '../core/prng.js';
import { beyond, clamp, lerp, smoothstep } from '../core/math.js';
import { C } from '../core/color.js';
import { quality } from '../core/quality.js';
import { shared } from '../core/uniforms.js';
import { mist } from '../atmosphere/mist.js';
import { lonLatToWorld } from '../data/projection.js';
import { signature } from '../flora/Forest.js';
import { Motes } from './Motes.js';
import { seedGeometry } from './seedGeometry.js';
import { NOSE, seedBody, stepSeeds } from './seedPhysics.js';

const FAR = 2400;               // metres beyond which a seed is lost in the haze
const BEAM = { tall: 95, from: 60, to: 1700 };          // the thread of light above a waiting seed: its height, and from how far to how far it shows
const SPARKS = Math.round(120 * quality.streaks), RIPPLE = 1.7; // sparks when a seed is taken in, and seconds the light takes to run out to the edge of the view
const GOLDEN = 2.39996;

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
   * @param {Set<string>} gathered  ids already collected in this world; added to here
   */
  constructor({ seed, trees, field, ruins, surface, gathered = new Set() }) {
    super();
    this.name = 'seeds'; this.field = field; this.trees = trees; this.surface = surface ?? ((x, z) => field.heightAt(x, z)); this.gathered = gathered;
    /** @type {Seed[]} */
    this.list = this.#scatter(seed, trees, ruins);
    const g = seedGeometry(), n = Math.max(1, this.list.length), each = (size) => new THREE.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aTone', each(3)); g.setAttribute('aLife', each(3));
    this.pods = new THREE.InstancedMesh(g, podMaterial(), n);
    this.pods.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.pods.frustumCulled = false; this.pods.count = 0;
    this.pods.castShadow = this.pods.receiveShadow = true; this.pods.customDepthMaterial = podShadow();
    this.motes = new Motes(n * 2 + 900);
    this.sparks = []; // those in the air: { age, life, space, at, way, size, tone }
    this.eye = { position: new THREE.Vector3(), from: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(), ahead: new THREE.Vector3(), span: 1 };
    this.add(this.pods, this.motes);
  }

  /** Some within the first view from Wonheung, the others spread over the valley, each species with its share. */
  #scatter(seed, trees, ruins) {
    const rng = new RNG(hashSeed(seed, 'seeds')), [ox, oz] = lonLatToWorld(START.lon, START.lat), [sx, sz] = lonLatToWorld(SUMMIT.lon, SUMMIT.lat), aim = Math.atan2(sz - oz, sx - ox);
    const hosts = trees.filter((t) => !t.inRuin && !t.species.arcade && t.height > 14 && t.height < 220 && t.site.track < 75 && beyond(t.site.x, t.site.z, CORE) < -60);
    for (let i = hosts.length - 1; i > 0; i--) { const k = rng.int(0, i); [hosts[i], hosts[k]] = [hosts[k], hosts[i]]; }
    const near = hosts.filter(({ site: s }) => { const d = Math.hypot(s.x - ox, s.z - oz), off = Math.atan2(s.z - oz, s.x - ox) - aim; return d > 110 && d < 900 && Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.75; });
    const found = [], kinds = new Map(), kindsMost = Math.ceil(SEEDS.count / new Set(hosts.map((t) => t.species.id)).size * 1.4);
    const sow = (from, until, gap) => { for (const t of from) {
      if (found.length >= until) return;
      const kind = t.species.id;
      if ((kinds.get(kind) ?? 0) >= kindsMost || found.some((s) => s.tree === t || Math.hypot(s.at.x - t.site.x, s.at.z - t.site.z) < gap)) continue;
      const at = this.#beside(t, trees, ruins, rng);
      if (at) { found.push({ tree: t, at }); kinds.set(kind, (kinds.get(kind) ?? 0) + 1); }
    } };
    sow(near, SEEDS.home, 120);
    for (const gap of [520, 420, 320, 200]) sow(hosts, SEEDS.count, gap);
    return found.map(({ tree: t, at }, i) => {
      const id = `${seed}-${i}`, color = signature(t), tone = C(color, 0.8), peak = Math.max(tone.r, tone.g, tone.b);
      for (const k of ['r', 'g', 'b']) tone[k] = Math.max(tone[k], peak * 0.04);
      tone.multiplyScalar(Math.min(1, 0.34 / (tone.r * 0.25 + tone.g * 0.6 + tone.b * 0.15))); // pale ones must not dazzle
      const phase = rng.next() * 6.283, size = rng.range(5, 6.4), spin = rng.range(0.25, 0.5) * rng.sign(), body = seedBody(at, phase > 3.1 ? 1 : -1, spin, size * 0.6, this.field.heightAt(at.x, at.z));
      return {
        id, speciesId: t.species.id, color, parent: { seed: t.genome.seed, genes: t.genome.genes, x: t.site.x, z: t.site.z }, originPos: at, position: body.at, body,
        state: this.gathered.has(id) ? 'collected' : 'idle',
        tone, size, phase, breath: t.period,
      };
    });
  }

  /** An open spot near a tree and within sight of a track, clear of crowns and masonry. */
  #beside(tree, trees, ruins, rng) {
    const f = this.field, { x: tx, z: tz } = tree.site;
    for (let tries = 0; tries < 40; tries++) {
      const angle = rng.next() * 6.283, away = tree.foot + rng.range(8, 30), x = tx + Math.cos(angle) * away, z = tz + Math.sin(angle) * away, track = f.distToTrack(x, z);
      if (track < 6 || track > 60 + tries || ruins.blocked(x, z, 9) || ruins.roofed(x, z, 18, 5)) continue;
      if (trees.some((t) => { const dx = t.position.x - x, dz = t.position.z - z, r = Math.max(t.foot + 6, Math.min(24, t.sphere.radius * 0.6)); return dx * dx + dz * dz < r * r; })) continue;
      const ground = Math.max(f.heightAt(x, z), f.heightAt(x + 4, z), f.heightAt(x - 4, z), f.heightAt(x, z + 4), f.heightAt(x, z - 4));
      return new THREE.Vector3(x, ground + rng.range(7, 9.5), z);
    }
    return null;
  }

  /** Light each waiting seed sheds on the ground after dark, for GlowField. */
  pools() { return this.list.map((s) => ({ x: s.originPos.x, z: s.originPos.z, reach: 24, color: s.tone, phase: s.phase / 6.283, period: s.breath, strength: s.state === 'idle' ? 0.5 : 0 })); }

  update(dt, time, camera) {
    const { eye, motes, pods } = this, ripple = shared.uRipple.value;
    ripple.w = Math.min(1, ripple.w + dt / RIPPLE);
    if (!this.visible) return;
    eye.from.copy(eye.position);
    if (dt > 0) going.setFromMatrixPosition(camera.matrixWorld).sub(eye.position).divideScalar(dt);
    eye.position.setFromMatrixPosition(camera.matrixWorld);
    if (going.length() > 400) { going.set(0, 0, 0); eye.from.copy(eye.position); } // set down elsewhere, not flown there
    camera.matrixWorld.extractBasis(eye.right, eye.up, eye.ahead); eye.ahead.negate(); eye.span = 1 / camera.projectionMatrix.elements[0]; eye.sight = Math.max(eye.span, 1 / camera.projectionMatrix.elements[5]); // an upright phone sees farther up than aside
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    if (dt > 0) {
      for (const { state, body } of this.list) if (state === 'attracting' && !body.led && (body.look = (body.look ?? 0) - dt) <= 0) { body.look = 0.5; body.trees = this.around(body.at, 90); }
      stepSeeds(this.list.filter((s) => s.state !== 'collected' && !s.body.led).map((s) => s.body), dt, { from: eye.from, eye: eye.position, ahead: eye.ahead, up: eye.up, going, span: eye.span, sight: eye.sight }, { time, around: this.around, wind: shared.uWind.value, floor: this.surface });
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
      const size = s.size * smoothstep(0, 1, s.sprout ?? 1) * clamp((close - 0.5) / 7) ** 0.6, calm = 1 - body.free; // it keeps its size, so it looms as it comes, and is taken in only at the last
      const light = lerp(0.8 + 0.25 * Math.sin((time / s.breath) * 6.283 + s.phase), 1.7, body.free * smoothstep(0.1, 1, body.near));
      const thread = calm * smoothstep(BEAM.from, BEAM.from + 90, away) * smoothstep(BEAM.to, BEAM.to * 0.7, away);
      if (thread > 0.01) motes.put(point.copy(s.position).setY(s.position.y + s.size * 0.8), 0.12, s.tone, thread * lerp(1, 0.6, night), BEAM.tall * (0.2 + 0.8 * calm));
      ball.center.copy(s.position); ball.radius = away < 160 ? 40 : 6; // one out of view may still cast its shadow into it
      if (body.loose || body.free > 0.01) this.onMove?.(i, s.position, Math.max(0, 0.5 + 0.5 * body.free)); // its light on the ground goes with it
      if (away > FAR || !frustum.intersectsSphere(ball)) return;
      pods.setMatrixAt(n, matrix.compose(s.position, body.facing, scale.setScalar(size)));
      s.tone.toArray(aTone.array, n * 3); aLife.array.set([s.phase, body.free * (0.5 + 0.5 * body.near), light], n * 3); n++;
      motes.put(s.position, size * 1.25, s.tone, Math.min(light, 1.15) * 0.5 * Math.max(night, 0.6 * smoothstep(150, 500, away)) * lerp(0.35, 1, calm)); // a glow in the dark, or far off; by day and near there is only the thing itself
    });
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

  /** Trees a loose seed has to go round, within so many metres of a place. */
  around = ({ x, z }, reach) => { return this.trees.filter((t) => Math.hypot(t.position.x - x, t.position.z - z) < t.foot + reach).map((t) => ({ x: t.position.x, z: t.position.z, r: t.foot, top: t.position.y + t.height })); }

  #gather(s, i) {
    s.state = 'collected'; this.gathered.add(s.id); this.#burst(s, this.eye, going);
    const c = tint.set(s.color).convertLinearToSRGB(); shared.uRipple.value.set(c.r, c.g, c.b, 0);
    this.onCollect?.(s, i);
  }

  /** Another visitor has taken it in: the same bloom of sparks, before their craft. */
  taken(i, { at, facing, velocity }) {
    const s = this.list[i], right = new THREE.Vector3(1, 0, 0).applyQuaternion(facing), up = new THREE.Vector3(0, 1, 0).applyQuaternion(facing), ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(facing);
    if (s.state === 'collected') return;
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
const going = new THREE.Vector3(), pole = new THREE.Vector3(), point = new THREE.Vector3(), PEARL = C('#fff4e6'), tint = new THREE.Color();

/** The seed's own movement within its body, for the drawing and for its shadow. */
const stir = (shader) => shader
  .replace('#include <common>', `#include <common>
    attribute vec3 aPart, aTone, aLife; attribute float aHoop; uniform float uTime; varying vec3 vTone, vPart, vLocal; // life: phase, how far folded for the journey, light
    // The hoops turn about axes of their own, always crossing each other; on the journey they close round its waist as two belts, a little askew, so that its spin is seen.
    vec3 gimbal(vec3 p){
      float hand = aHoop * 2. - 3., open = 1. - smoothstep(0., .5, aLife.y), a = mix(.16 * hand, mod(uTime * .42 + aLife.x + aHoop * 2.1 + 3.14159, 6.28319) - 3.14159, open), b = mix(.1, (1.15 + .35 * sin(uTime * .3 + aLife.x * 2.)) * hand, open);
      p.xy = mat2(cos(b), sin(b), -sin(b), cos(b)) * p.xy; p.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.yz; return p; }`)
  .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n if (aHoop > .5) objectNormal = gimbal(objectNormal);')
  .replace('#include <begin_vertex>', `#include <begin_vertex>
    vLocal = position * length(instanceMatrix[0].xyz);
    if (aHoop > .5) { float shut = smoothstep(0., .5, aLife.y); transformed = gimbal(transformed * (1. - mix(.6, .52, aHoop - 1.) * shut)); transformed.y += ((aHoop - 1.5) * .26 - .06) * shut; }
    else {
      float shell = step(aPart.z, .5) * step(aPart.x, .9);
      transformed.xz *= 1. + shell * (.13 * sin(uTime * 1.1 + aLife.x) - .16 * aLife.y); // the facets breathe, and close for the journey
      transformed.xz *= 1. - aPart.z * .1 * sin(uTime * .9 + aLife.x + position.x * 9.);
      transformed.y *= 1. + .16 * smoothstep(0., .5, aLife.y); // and it draws itself out
      transformed = mix(transformed, vec3(0., .1, 0.), aPart.z * smoothstep(0., .6, aLife.y)); // the threads are drawn in
    }
    vTone = aTone; vPart = vec3(aPart.xy, aLife.z);`);

function podMaterial() {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    for (const k of ['uTime', 'uGlow', 'uFill']) sh.uniforms[k] = shared[k];
    sh.vertexShader = stir(sh.vertexShader);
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
