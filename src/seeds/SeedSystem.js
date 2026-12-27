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
import { pulled, seedFlight } from './seedFlight.js';
import { seedGeometry } from './seedGeometry.js';

const FAR = 2400;               // metres beyond which a seed is lost in the haze
const BEAM = { tall: 95, from: 60, to: 1700 };          // the thread of light above a waiting seed: its height, and from how far to how far it shows
const SPARKS = Math.round(120 * quality.streaks), RIPPLE = 1.7; // sparks when a seed is taken in, and seconds the light takes to run out to the edge of the view
const GOLDEN = 2.39996;
const NEEDLE = { pull: 62, drag: 5 }, SWAY = 2.6; // how a seed turns into its way, and how much more the sideways part of it counts

/**
 * Seeds hovering beside the trees that bore them. Come near one and it swings
 * its tip round like the needle of a compass and is drawn in, ever faster; then it is gathered, in a small bloom of sparks. Two draw calls in all: the
 * seeds, and their halos, sparks and threads of light.
 *
 * @typedef {Object} Seed
 * @property {string} id           world seed and number, the same on every visit
 * @property {string} speciesId    what it would grow into
 * @property {string} color        its parent's signature colour, as seen on screen
 * @property {{seed:number, genes:object, x:number, z:number}} parent  the genome it inherits
 * @property {THREE.Vector3} originPos  where it hovers
 * @property {THREE.Vector3} position   where it is now
 * @property {'idle'|'attracting'|'collected'} state
 */
export class SeedSystem extends THREE.Group {
  /** @param {Set<string>} gathered  ids already collected in this world; added to here */
  constructor({ seed, trees, field, ruins, gathered = new Set() }) {
    super();
    this.name = 'seeds'; this.field = field; this.trees = trees; this.gathered = gathered;
    /** @type {Seed[]} */
    this.list = this.#scatter(seed, trees, ruins);
    const g = seedGeometry(), n = Math.max(1, this.list.length), each = (size) => new THREE.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aTone', each(3)); g.setAttribute('aLife', each(3));
    this.pods = new THREE.InstancedMesh(g, podMaterial(), n);
    this.pods.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.pods.frustumCulled = false; this.pods.count = 0;
    this.motes = new Motes(n * 2 + 420);
    this.sparks = []; // those in the air: { age, life, space, at, way, size, tone }
    this.eye = { position: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(), ahead: new THREE.Vector3(), span: 1 };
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
      return {
        id, speciesId: t.species.id, color, parent: { seed: t.genome.seed, genes: t.genome.genes, x: t.site.x, z: t.site.z }, originPos: at, position: at.clone(),
        state: this.gathered.has(id) ? 'collected' : 'idle',
        tone, size: rng.range(5, 6.4), phase: rng.next() * 6.283, spin: rng.range(0.25, 0.5) * rng.sign(), breath: t.period, turn: new THREE.Quaternion(), fold: 0, trip: null,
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
    if (dt > 0) going.setFromMatrixPosition(camera.matrixWorld).sub(eye.position).divideScalar(dt); // the visitor's own speed, to see ahead by
    if (going.length() > 400) going.set(0, 0, 0);
    eye.position.setFromMatrixPosition(camera.matrixWorld);
    camera.matrixWorld.extractBasis(eye.right, eye.up, eye.ahead); eye.ahead.negate(); eye.span = 1 / camera.projectionMatrix.elements[0];
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const reach = SEEDS.reach + Math.min(60, going.length() * 0.35); // the faster one flies, the farther it is felt
    motes.begin();
    const { aTone, aLife } = pods.geometry.attributes, night = shared.uGlow.value;
    let n = 0;
    this.list.forEach((s, i) => {
      if (s.state === 'collected') return;
      if (s.state === 'idle') {
        s.position.copy(s.originPos); // bobs and drifts, all from the clock
        s.position.x += Math.sin(time * 0.31 + s.phase * 2) * 0.5; s.position.z += Math.cos(time * 0.27 + s.phase * 3) * 0.5; s.position.y += Math.sin(time * 0.7 + s.phase) * 0.55;
        if (dt > 0 && s.position.distanceToSquared(eye.position) < reach ** 2) this.#attract(s, i);
      }
      s.turn.setFromEuler(euler.set(0.16 * Math.sin(time * 0.5 + s.phase), time * s.spin + s.phase, 0.16 * Math.cos(time * 0.43 + s.phase)));
      let size = s.size, light = 0.8 + 0.25 * Math.sin((time / s.breath) * 6.283 + s.phase);
      const away = s.position.distanceTo(eye.position);
      let calm = 1;
      if (s.trip) {
        if (!this.#fly(s, dt)) return;
        const u = s.trip.age / SEEDS.flight;
        size *= clamp((s.position.distanceTo(eye.position) - 1.4) / 8) ** 0.75; // it keeps its size, so it looms as it comes, and is taken in only at the last
        light = lerp(light, 1.7, pulled(u)); s.fold = smoothstep(0, 1, u); calm = 1 - smoothstep(0, 0.22, u);
        s.turn.copy(s.trip.facing).multiply(roll.setFromAxisAngle(UP, s.spin * 26 * pulled(u) + s.spin * 5 * u));
      }
      const thread = calm * smoothstep(BEAM.from, BEAM.from + 90, away) * smoothstep(BEAM.to, BEAM.to * 0.7, away);
      if (thread > 0.01) motes.put(point.copy(s.position).setY(s.position.y + s.size * 0.8), 0.12, s.tone, thread * lerp(1, 0.6, night), BEAM.tall * (0.2 + 0.8 * calm));
      ball.center.copy(s.position); ball.radius = 6;
      if (away > FAR || !frustum.intersectsSphere(ball)) return;
      pods.setMatrixAt(n, matrix.compose(s.position, s.turn, scale.setScalar(size)));
      s.tone.toArray(aTone.array, n * 3); aLife.array.set([s.phase, s.fold, light], n * 3); n++;
      motes.put(s.position, size * lerp(0.95, 1.25, night), s.tone, Math.min(light, 1.15) * lerp(0.6, 0.5, night) * lerp(0.2, 1, calm)); // faint enough for its form to be read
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
      if (o.mine) { // travels with the visitor: x and y across the view, z ahead
        const swirl = o.mine * out * 0.9, c = Math.cos(swirl), k = Math.sin(swirl), { x, y, z } = point;
        point.copy(eye.position).addScaledVector(eye.right, x * c - y * k).addScaledVector(eye.up, x * k + y * c + 0.16 * o.age * o.age).addScaledVector(eye.ahead, z);
      } else point.y += 0.5 * o.age;
      motes.put(point, -o.size * (1 - 0.6 * t), o.tone, smoothstep(0, 0.06, t) * (1 - t) ** 1.4 * (0.75 + 0.25 * Math.sin(o.age * 17 + o.size * 900)));
    }
    this.sparks.length = kept;
    motes.end();
  }

  #attract(s, i) {
    const { eye } = this;
    s.state = 'attracting';
    s.trip = this.#clearest({ from: s.position.clone(), eye: eye.position.clone(), going: going.clone().multiplyScalar(SEEDS.flight), phase: s.phase, hand: 1, turns: 0.8 + 0.3 * ((s.phase * 1.618) % 1), age: 0, way: new THREE.Vector3(), facing: s.turn.clone(), whirl: new THREE.Vector3() });
    this.onLeave?.(i);
  }

  /** Of coils begun at five points and wound either way: the one that trees hide least from a visitor who flies on as now, and that stays within the view. */
  #clearest(trip) {
    const { eye } = this, near = this.trees.filter((t) => t.sphere.center.distanceTo(eye.position) < t.sphere.radius + 110), here = eye.position.clone();
    let best = null;
    for (let i = 0; i < 10; i++) {
      const way = { ...trip, phase: trip.phase + (i >> 1) * 1.257, hand: (i & 1) === (trip.phase > 3.1 ? 1 : 0) ? 1 : -1 };
      let cost = i * 0.02;
      for (let u = 0.1; u < 0.96; u += 0.06) {
        eye.position.copy(here).addScaledVector(going, u * SEEDS.flight); this.#place(point, way, u);
        aside.subVectors(point, eye.position); const depth = Math.max(1, aside.dot(eye.ahead));
        if (u > 0.4) cost += Math.max(0, Math.abs(aside.dot(eye.right)) / depth / eye.span - 0.8) + Math.max(0, Math.abs(aside.dot(eye.up)) / depth - 0.4);
        sight.set(eye.position, point); sight.start.y = sight.end.y = 0; // seen from above: how close the line of sight passes to a tree's middle
        for (const { sphere: { center, radius } } of near) { sight.closestPointToPoint(flat.set(center.x, 0, center.z), true, aside); cost += 0.6 * Math.max(0, 1 - aside.distanceTo(flat) / (radius * 0.6)); }
      }
      if (!best || cost < best.cost) best = Object.assign(way, { cost });
    }
    eye.position.copy(here);
    return best;
  }

  /** One step of the way in; false once it has arrived. */
  #fly(s, dt) {
    const { trip } = s;
    trip.age += dt;
    if (trip.age >= SEEDS.flight) { this.#gather(s); return false; }
    const u = trip.age / SEEDS.flight;
    this.#place(s.position, trip, u);
    trip.way.subVectors(this.#place(point, trip, Math.min(1, u + 0.02)), s.position);
    this.#steer(trip, s.position, dt);
    return true;
  }

  /**
   * Turns the long axis of a seed into its way, tip first, as a needle on a spring: it lags in a
   * bend, swings past and settles, and the pull on it sets in gently. What is seen of the bend is
   * sideways to the line of sight, so that part counts for more; or it would only ever point at
   * the visitor.
   */
  #steer(trip, at, dt) {
    const { facing, whirl } = trip, pull = NEEDLE.pull * smoothstep(0, 0.45, trip.age / SEEDS.flight), steps = Math.ceil(dt * 120), h = dt / steps;
    ray.subVectors(this.eye.position, at).normalize(); aim.copy(trip.way).normalize();
    const along = aim.dot(ray); aim.addScaledVector(ray, -along).multiplyScalar(SWAY).addScaledVector(ray, along).normalize();
    for (let i = 0; i < steps; i++) {
      tip.copy(DOWN).applyQuaternion(facing); axis.crossVectors(tip, aim);
      const sine = axis.length(), angle = Math.atan2(sine, tip.dot(aim));
      if (sine > 1e-5) whirl.addScaledVector(axis, (angle / sine) * pull * h);
      whirl.multiplyScalar(Math.exp(-NEEDLE.drag * h));
      const speed = whirl.length(); if (speed > 1e-5) facing.premultiply(bend.setFromAxisAngle(axis.copy(whirl).divideScalar(speed), speed * h));
    }
    facing.normalize();
  }

  #place(out, trip, u) {
    seedFlight(out, trip, u, this.eye);
    const floor = this.field.heightAt(out.x, out.z) + 0.8, over = out.y - floor;
    out.y = floor + (over + Math.sqrt(over * over + 0.5)) / 2; // eased, so that it skims the ground without a kink
    return out;
  }

  #gather(s) {
    s.state = 'collected'; s.trip = null; this.gathered.add(s.id);
    // Sparks set out in the order of a sunflower's florets.
    for (let k = 0; k < SPARKS; k++) {
      const a = k * GOLDEN, r = Math.sqrt((k + 0.5) / SPARKS), f = (k * 0.618) % 1;
      this.sparks.push({ age: -0.12 * r, life: 0.9 + 0.8 * f, mine: s.phase > 3.1 ? 1 : -1, at: new THREE.Vector3(Math.cos(a) * 0.08, -0.18 + Math.sin(a) * 0.08, 3), way: new THREE.Vector3(Math.cos(a) * r * 2.5, Math.sin(a) * r * 1.55, 0.9 * f), size: 0.016 + 0.034 * ((k * 0.382) % 1), tone: k % 4 ? s.tone : PEARL });
    }
    const c = tint.set(s.color).convertLinearToSRGB(); shared.uRipple.value.set(c.r, c.g, c.b, 0);
    this.onCollect?.(s);
  }

  dispose() { this.pods.geometry.dispose(); this.pods.material.dispose(); this.pods.dispose(); this.motes.dispose(); }
}
const frustum = new THREE.Frustum(), view = new THREE.Matrix4(), ball = new THREE.Sphere(), matrix = new THREE.Matrix4(), scale = new THREE.Vector3(), euler = new THREE.Euler(), bend = new THREE.Quaternion();
const going = new THREE.Vector3(), aside = new THREE.Vector3(), flat = new THREE.Vector3(), sight = new THREE.Line3(), roll = new THREE.Quaternion(), ray = new THREE.Vector3(), aim = new THREE.Vector3(), tip = new THREE.Vector3(), axis = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), point = new THREE.Vector3(), way = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0), PEARL = C('#fff4e6'), tint = new THREE.Color();

function podMaterial() {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    for (const k of ['uTime', 'uGlow', 'uFill']) sh.uniforms[k] = shared[k];
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aPart, aTone, aLife; attribute float aHoop; uniform float uTime; varying vec3 vTone; varying vec3 vPart; // life: phase, how far folded for the journey, light
        // The hoops turn about axes of their own, always crossing each other, and whirl on the journey: seen from any side they have depth.
        vec3 gimbal(vec3 p){
          float a = uTime * .42 + aLife.x + aHoop * 2.1 + aLife.y * (aHoop * 2. - 3.) * 5., b = (1.15 + .35 * sin(uTime * .3 + aLife.x * 2.)) * (aHoop * 2. - 3.) + aLife.y * 2.4;
          p.xy = mat2(cos(b), sin(b), -sin(b), cos(b)) * p.xy; p.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.yz; return p; }`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n if (aHoop > .5) objectNormal = gimbal(objectNormal);')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if (aHoop > .5) {
          float size = max(length(instanceMatrix[0].xyz), .01), away = distance(instanceMatrix[3].xyz, cameraPosition);
          transformed *= 1. - .22 * aLife.y;
          transformed = gimbal(transformed + normal * max(0., away * .0014 / size - .02)); // never thinner than can be seen
        } else {
          float shell = step(aPart.z, .5) * step(aPart.x, .9);
          transformed.xz *= 1. + shell * (.13 * sin(uTime * 1.1 + aLife.x) - .22 * aLife.y); // the facets breathe, and close for the journey
          transformed.xz *= 1. - aPart.z * .1 * sin(uTime * .9 + aLife.x + position.x * 9.);
          transformed = mix(transformed, vec3(0., .1, 0.), aPart.z * smoothstep(0., .6, aLife.y)); // the threads are drawn in
        }
        vTone = aTone; vPart = vec3(aPart.xy, aLife.z);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow, uFill; varying vec3 vTone, vPart;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vPart.y < 0. ? vTone * mix(.3, 1., uGlow) : mix(vTone, vec3(.95, .88, .84), vPart.y);')
      .replace('#include <opaque_fragment>', `
        vec3 own = vPart.y < 0. ? vTone * uGlow : mix(vTone, vec3(1.1, 1., .92), max(vPart.x * vPart.x * .3, .6 * step(.99, vPart.y)));
        outgoingLight += diffuseColor.rgb * .22 * uFill + own * vPart.z * (vPart.x * mix(1.1, 1.9 - .75 * step(.99, vPart.y), uGlow) + .22 * uGlow);
        #include <opaque_fragment>`);
    mist(sh);
  };
  mat.customProgramCacheKey = () => 'seed';
  return mat;
}
