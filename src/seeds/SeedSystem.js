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
import { drawnIn, seedFlight } from './seedFlight.js';
import { seedGeometry } from './seedGeometry.js';

const FAR = 2400;               // metres beyond which a seed is lost in the haze
const SHED = 0.06;              // seconds between two sparks left behind in flight
const SPARKS = Math.round(120 * quality.streaks), RIPPLE = 1.7; // sparks when a seed is taken in, and seconds the light takes to run out to the edge of the view
const GOLDEN = 2.39996;

/**
 * Seeds hovering beside the trees that bore them. Come near one and it floats in, weaving
 * as the flocks on the wind do; then it is gathered, in a small bloom of sparks. Two draw calls in all: the
 * seeds, and their halos and sparks.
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
    this.motes = new Motes(n + 420);
    this.sparks = []; // those in the air: { age, life, space, at, way, size, tone }
    this.eye = { position: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(), ahead: new THREE.Vector3(), span: 1 };
    this.add(this.pods, this.motes);
  }

  /** Some within the first view from Wonheung, the others spread over the valley, each species with its share. */
  #scatter(seed, trees, ruins) {
    const rng = new RNG(hashSeed(seed, 'seeds')), [ox, oz] = lonLatToWorld(START.lon, START.lat), [sx, sz] = lonLatToWorld(SUMMIT.lon, SUMMIT.lat), aim = Math.atan2(sz - oz, sx - ox);
    const hosts = trees.filter((t) => !t.inRuin && !t.species.arcade && t.height > 14 && t.height < 220 && beyond(t.site.x, t.site.z, CORE) < -60);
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
      return {
        id, speciesId: t.species.id, color, parent: { seed: t.genome.seed, genes: t.genome.genes, x: t.site.x, z: t.site.z }, originPos: at, position: at.clone(),
        state: this.gathered.has(id) ? 'collected' : 'idle',
        tone, size: rng.range(3, 4.2), phase: rng.next() * 6.283, spin: rng.range(0.25, 0.5) * rng.sign(), breath: t.period, turn: new THREE.Quaternion(), fold: 0, trip: null,
      };
    });
  }

  /** Open air next to a tree's foot, clear of its neighbours and of masonry. */
  #beside(tree, trees, ruins, rng) {
    const f = this.field, { x: tx, z: tz } = tree.site;
    for (let tries = 0; tries < 14; tries++) {
      const angle = rng.next() * 6.283, away = tree.foot + rng.range(4, 13), x = tx + Math.cos(angle) * away, z = tz + Math.sin(angle) * away;
      if (f.distToTrack(x, z) < 3 || ruins.blocked(x, z, 5) || ruins.roofed(x, z, 14, 3) || trees.some((t) => { const dx = t.position.x - x, dz = t.position.z - z, r = t.foot + 2.5; return dx * dx + dz * dz < r * r; })) continue;
      const ground = Math.max(f.heightAt(x, z), f.heightAt(x + 4, z), f.heightAt(x - 4, z), f.heightAt(x, z + 4), f.heightAt(x, z - 4));
      return new THREE.Vector3(x, ground + rng.range(4.6, 7.2), z);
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
    motes.begin();
    const { aTone, aLife } = pods.geometry.attributes, night = shared.uGlow.value;
    let n = 0;
    this.list.forEach((s, i) => {
      if (s.state === 'collected') return;
      if (s.state === 'idle') {
        s.position.copy(s.originPos); // bobs and drifts, all from the clock
        s.position.x += Math.sin(time * 0.31 + s.phase * 2) * 0.5; s.position.z += Math.cos(time * 0.27 + s.phase * 3) * 0.5; s.position.y += Math.sin(time * 0.7 + s.phase) * 0.55;
        if (dt > 0 && s.position.distanceToSquared(eye.position) < SEEDS.reach ** 2) this.#attract(s, i);
      }
      s.turn.setFromEuler(euler.set(0.16 * Math.sin(time * 0.5 + s.phase), time * s.spin + s.phase, 0.16 * Math.cos(time * 0.43 + s.phase)));
      let size = s.size, light = 0.8 + 0.25 * Math.sin((time / s.breath) * 6.283 + s.phase);
      if (s.trip) {
        if (!this.#fly(s, dt)) return;
        const u = s.trip.age / SEEDS.flight, e = drawnIn(u);
        size *= lerp(1, 0.15, smoothstep(0.55, 1, e)); light = lerp(light, 1.7, smoothstep(0, 0.3, u)); s.fold = smoothstep(0.05, 0.45, u);
        if (s.trip.way.lengthSq() > 1e-8) s.turn.slerp(bend.setFromUnitVectors(DOWN, way.copy(s.trip.way).normalize()), 0.5 * smoothstep(0, 0.3, u) * smoothstep(1, 0.8, u)); // leans into its way, the threads trailing, and still shows its side
      }
      ball.center.copy(s.position); ball.radius = 4;
      if (s.position.distanceTo(eye.position) > FAR || !frustum.intersectsSphere(ball)) return;
      pods.setMatrixAt(n, matrix.compose(s.position, s.turn, scale.setScalar(size)));
      s.tone.toArray(aTone.array, n * 3); aLife.array.set([s.phase, s.fold, light], n * 3); n++;
      const near = s.trip ? smoothstep(0, 0.3, s.trip.age / SEEDS.flight) : 0; // the closer it is, the less its glow may hide its form
      motes.put(s.position, size * lerp(1.7, 2, night) * (1 - 0.25 * near), s.tone, Math.min(light, 1.15) * lerp(0.85, 0.66, night) * (1 - 0.5 * near));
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
    const { eye } = this, side = way.subVectors(s.position, eye.position).dot(eye.right);
    s.state = 'attracting';
    s.trip = this.#clearest({ from: s.position.clone(), eye: eye.position.clone(), hand: side < 0 ? -1 : 1, phase: s.phase, age: 0, way: new THREE.Vector3() });
    this.onLeave?.(i);
  }

  /**
   * Of a few ways in, both hands and several places in the wave to start from: the one that trees
   * hide least from a visitor who flies on as now, and that has no sharp corner in the view.
   */
  #clearest(trip) {
    const { eye } = this, near = this.trees.filter((t) => t.sphere.center.distanceTo(eye.position) < t.sphere.radius + 90), here = eye.position.clone();
    let best = null;
    for (let i = 0; i < 16; i++) {
      const way = { ...trip, hand: i % 2 ? -trip.hand : trip.hand, phase: trip.phase + (i >> 1) * 0.785 };
      let hidden = 0, corner = 0, x = 0, y = 0, dx = 0, dy = 0;
      for (let u = 0.05; u < 0.93; u += 0.04) {
        eye.position.copy(here).addScaledVector(going, u * SEEDS.flight); seedFlight(point, way, u, eye);
        aside.subVectors(point, eye.position); const depth = Math.max(1, aside.dot(eye.ahead)), nx = aside.dot(eye.right) / depth, ny = aside.dot(eye.up) / depth, ex = nx - x, ey = ny - y;
        if (u > 0.12) corner = Math.max(corner, Math.abs(Math.atan2(dx * ey - dy * ex, dx * ex + dy * ey)));
        x = nx; y = ny; dx = ex; dy = ey;
        sight.set(eye.position, point); sight.start.y = sight.end.y = 0; // seen from above: how close the line of sight passes to a tree's middle
        for (const { sphere: { center, radius } } of near) { sight.closestPointToPoint(flat.set(center.x, 0, center.z), true, aside); hidden += 0.4 * Math.max(0, 1 - aside.distanceTo(flat) / (radius * 0.6)); }
      }
      const cost = hidden + corner * 1.5;
      if (!best || cost < best.cost) best = Object.assign(way, { cost });
    }
    eye.position.copy(here);
    return best;
  }

  /** One step of the way in; false once it has arrived. */
  #fly(s, dt) {
    const { trip } = s, { eye } = this, before = trip.age;
    trip.age += dt;
    for (let k = Math.floor(before / SHED) + 1; k * SHED <= Math.min(trip.age, SEEDS.flight * 0.96); k++) {
      const a = k * GOLDEN;
      this.sparks.push({ age: trip.age - k * SHED, life: 0.9 + 0.5 * ((k * 0.618) % 1), at: this.#place(new THREE.Vector3(), trip, (k * SHED) / SEEDS.flight), way: new THREE.Vector3(Math.cos(a) * 0.5, 0.25, Math.sin(a) * 0.5), size: 0.05 + 0.06 * ((k * 0.382) % 1), tone: s.tone });
    }
    if (trip.age >= SEEDS.flight) { this.#gather(s); return false; }
    const u = trip.age / SEEDS.flight;
    this.#place(s.position, trip, u);
    trip.way.subVectors(this.#place(point, trip, Math.min(1, u + 0.02)), s.position);
    return true;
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
const going = new THREE.Vector3(), aside = new THREE.Vector3(), flat = new THREE.Vector3(), sight = new THREE.Line3(), point = new THREE.Vector3(), way = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0), PEARL = C('#fff4e6'), tint = new THREE.Color();

function podMaterial() {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    for (const k of ['uTime', 'uGlow', 'uFill']) sh.uniforms[k] = shared[k];
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aPart, aTone, aLife; uniform float uTime; varying vec3 vTone; varying vec3 vPart; // life: phase, how far folded, light`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float shell = step(aPart.z, .5) * step(aPart.x, .9);
        transformed.xz *= 1. + shell * (.13 * sin(uTime * 1.1 + aLife.x) - .3 * aLife.y); // the facets breathe, and close for the journey
        transformed.xz *= 1. - aPart.z * (.72 * aLife.y + .1 * sin(uTime * .9 + aLife.x + position.x * 9.)); transformed.y += aPart.z * .55 * aLife.y;
        vTone = aTone; vPart = vec3(aPart.xy, aLife.z);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow, uFill; varying vec3 vTone, vPart;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = mix(vTone, vec3(.95, .88, .84), vPart.y);')
      .replace('#include <opaque_fragment>', `
        vec3 own = mix(vTone, vec3(1.1, 1., .92), vPart.x * vPart.x * .3);
        outgoingLight += diffuseColor.rgb * .22 * uFill + own * vPart.z * (vPart.x * mix(1.1, 2.6, uGlow) + .22 * uGlow);
        #include <opaque_fragment>`);
    mist(sh);
  };
  mat.customProgramCacheKey = () => 'seed';
  return mat;
}
