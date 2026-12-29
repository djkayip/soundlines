import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { Turns } from '../core/drawList.js';
import { quality } from '../core/quality.js';
import { shared } from '../core/uniforms.js';
import { WIND_DIR } from '../config.js';

const STREAMS = 72, CLIMBERS = 32, FLOCKS = 116, PER = 460, POLLEN = 1400;
const RUNNERS = 330, RUN = 300, HOME = 18;     // low flocks, streaks in each, and how many start near the first view
const ON_TRACKS = 164;                          // so many follow the tracks, the rest wander over open ground
const KNOTS = 64, STRIDE = 3;                  // their way: this many knots, 15 m apart, every third point of a track
const SOAR = [40, 80];                         // metres that every third low flock rises on its way, before it comes down again
const CROSS = [20, 350], SWING = [14, 60];     // height over the ground of those that cross the valley, and how far they rise and sink meanwhile
const PAIRS = 10, GIANT = 150;                             // trees taller than this have flocks winding round them to the top
const TRAVEL = 1100; // how far a flock flies before it dissolves and starts again
const WAVE = 6.2832 / 760; // of a flock's rise and fall, one in 760 m
const SIGHT = 1600;  // where flocks have faded away

/**
 * Luminous streaks animated entirely on the GPU. Streams are flow tubes that pinch
 * and swirl through canopies; flocks are the same tubes, let loose to cross the valley at every height,
 * rising and sinking; runners keep to a track or the open ground, at the height of a low flight, and every third
 * soars once on its way; climbers wind up round the giants. The way of these two is read from a small texture,
 * whose fourth number says how much wider the flock is there. Pollen is a box of motes that wraps around the camera. Each frame lists the
 * flocks that can be seen, and only their streaks are drawn.
 */
export class WindStreams extends THREE.Group {
  /** @param {(x:number, z:number) => number} surface  top of whatever stands here */
  constructor(seed, trees, field, region, surface) {
    super();
    this.name = 'windStreams';
    const rng = new RNG(hashSeed(seed, 'wind', ...region.salt)), streams = region.portion(STREAMS), flocks = region.portion(FLOCKS), runners = region.portion(RUNNERS), onTracks = region.portion(ON_TRACKS), climbers = region.portion(CLIMBERS), home = region.portion(HOME);
    const drift = { heads: [], rand: [], per: PER }, run = { heads: [], rand: [], per: RUN }; // `heads`: one line per flock; `rand`: four numbers per streak
    const streaks = ({ rand, per }) => { for (let i = 0; i < per; i++) rand.push(rng.next(), rng.next(), Math.sqrt(rng.next()), rng.next()); };
    const hosts = trees.filter((t) => t.track < 130 && t.height > 25 && t.height < 130);
    for (let s = 0; s < streams; s++) {
      const t = hosts.length ? rng.pick(hosts) : null, phase = rng.next() * 6.28;
      const y = t ? t.position.y + t.sphere.radius * rng.range(0.6, 1.5) : 40;
      drift.heads.push([t ? t.position.x : 0, y, t ? t.position.z : 0, phase + 1]); streaks(drift);
    }
    const tracks = field.paths.filter((p) => p.kind !== 'water');
    for (let s = 0; s < flocks && tracks.length; s++) {
      const q = rng.pick(rng.pick(tracks).points), [x, z] = region.into(q.x, q.z), phase = rng.next() * 6.28;
      // Clear of most of what stands along the way.
      const above = CROSS[0] + (CROSS[1] - CROSS[0]) * ((s + rng.next()) / flocks) ** 1.4, swing = Math.min(rng.range(...SWING), above * 0.6); // spread evenly from low to high, a little denser below
      const tops = Array.from({ length: 23 }, (_, i) => { const d = (i / 22 - 0.5) * TRAVEL; return surface(x + WIND_DIR[0] * d, z + WIND_DIR[1] * d) - swing * Math.sin(d * WAVE + phase + 11); }).sort((a, b) => a - b);
      const y = Math.max(field.heightAt(x, z) + above, tops[17] + 14);
      drift.heads.push([x, y, z, phase + 11, swing]); streaks(drift);
    }
    const giants = this.#giants(trees), rows = runners + (giants.length ? climbers : 0), ways = new Float32Array(rows * KNOTS * 4), inside = (q) => region.core(q.x, q.z) < 160, ox = region.start.x + region.view.x * 560, oz = region.start.z + region.view.z * 560;
    const launch = (s, way) => {
      const peak = s % 3 === 1 ? rng.range(...SOAR) : 0, top = rng.range(27, 36);
      way.forEach((q, i) => { const up = 1 - THREE.MathUtils.smoothstep(Math.abs(i - top), 5, 21); ways.set([q.x, field.heightAt(q.x, q.z) + peak * up, q.z, (peak / 60) * up], (s * KNOTS + i) * 4); });
      const phase = rng.next(), height = 3 + 11 * rng.next() ** 1.6, aside = rng.sign() * rng.range(2, 13);
      run.heads.push([aside, height, phase, 100 + s]); streaks(run);
    };
    for (let s = 0, tries = 0; s < runners && tries < 26000; tries++) {
      if (s >= onTracks || !tracks.length || tries > 13000) {
        let [x, z] = region.anywhere(rng), a = rng.next() * 6.28, bend = rng.bell() * 0.05;
        const line = [];
        for (let i = 0; i < KNOTS; i++) { line.push({ x, z }); x += Math.cos(a) * 15; z += Math.sin(a) * 15; a += bend; }
        if (!line.every((q) => inside(q) && surface(q.x, q.z) < field.heightAt(q.x, q.z) + 2)) continue; // not through a ruin
        launch(s++, line);
        continue;
      }
      const points = rng.pick(tracks).points, span = (KNOTS - 1) * STRIDE, from = rng.int(0, points.length - 1), way = [], back = rng.chance(0.5);
      if (from + span >= points.length) continue;
      const mid = points[from + (span >> 1)];
      if (!inside(mid) || (s < home && tries < 3000 && Math.hypot(mid.x - ox, mid.z - oz) > 520)) continue;
      for (let i = 0; i < KNOTS; i++) way.push(points[from + (back ? KNOTS - 1 - i : i) * STRIDE]);
      if (way.some((q, i) => i && q.distanceTo(way[i - 1]) > STRIDE * 5 * 1.6)) continue; // the track left the map and came back
      launch(s++, way);
    }
    let before = null; // round the largest, two wind up opposite each other
    for (let s = runners; s < rows; s++) {
      const n = s - runners, pair = n < PAIRS * 2, { tree: t, wide } = giants[(pair ? n >> 1 : n - PAIRS) % giants.length], second = pair && n % 2, R = wide + (second ? 24 : rng.range(12, 22)), top = t.height * 1.05, turns = Math.min(4, Math.max(1.2, Math.sqrt(Math.max(0, 1150 ** 2 - top ** 2)) / (6.2832 * R)));
      const turn = turns * 6.2832 * (n % 4 < 2 ? 1 : -1), from = second ? before.from + 3.1416 : rng.next() * 6.28, phase = second ? before.phase + 0.5 : rng.next();
      before = { from, phase };
      for (let i = 0; i < KNOTS; i++) {
        const k = i / (KNOTS - 1), a = from + turn * k, x = t.position.x + Math.cos(a) * R, z = t.position.z + Math.sin(a) * R;
        ways.set([x, Math.max(t.position.y + top * (0.04 + 0.96 * k), surface(x, z) + 8), z, 2], (s * KNOTS + i) * 4);
      }
      run.heads.push([0, 0, phase % 1, 100 + s]); streaks(run);
    }
    this.ways = ways; this.phase = { value: 0 };
    const wayMap = floats(ways, KNOTS, rows);
    this.flocks = [drift, run].filter((f) => f.heads.length).map(({ heads, rand, per }) => {
      const list = new Float32Array(heads.length * 8), roster = new Turns(list, 2, heads.length, THREE.RGBAFormat, THREE.FloatType); // the flocks in view: where, and which row of `rand`
      const mesh = new THREE.Mesh(card(), streakMaterial('FLOCK', { uPhase: this.phase, uWays: { value: wayMap }, uRoster: { value: roster.next() }, uRand: { value: floats(Float32Array.from(rand), per, heads.length) }, uPer: { value: Math.round(per * quality.streaks) } }));
      return { mesh, heads, list, roster };
    });
    for (const { mesh } of this.flocks) { mesh.frustumCulled = false; mesh.renderOrder = 4; this.add(mesh); }
  }

  /** Giants that a flock can wind round, the tallest first, with how far they reach out from their middle. */
  #giants(trees) {
    return trees.filter((t) => t.height > GIANT).map((tree) => ({ tree, wide: Math.sqrt(Math.max(0, ((tree.sphere.radius - 4) / 1.15) ** 2 - (tree.height / 2) ** 2)) })) // as ForestPlan made the sphere
      .filter(({ tree, wide }) => wide < Math.min(120, tree.height * 0.45)).sort((a, b) => b.tree.height - a.tree.height);
  }

  /** Where a flock is just now, as its shader has it. */
  #middle([x, y, z, w, swing = 0], out) {
    const t = this.phase.value, fract = (v) => v - Math.floor(v);
    if (w > 99) {
      const k = (Math.round(w - 100) * KNOTS + Math.floor(4 + fract(t * 0.026 + z) * (KNOTS - 9))) * 4;
      return out.fromArray(this.ways, k);
    }
    const roam = w > 10 ? (fract(t * 0.021 + w * 0.7) - 0.5) * TRAVEL : 0;
    return out.set(x + WIND_DIR[0] * roam, y + swing * Math.sin(roam * WAVE + w), z + WIND_DIR[1] * roam);
  }

  // Integrate phase so changing wind speed never makes particles jump.
  update(dt, camera) {
    this.phase.value += dt * (0.25 + shared.uWind.value * 1.1);
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const { mesh, heads, list, roster } of this.flocks) {
      let n = 0;
      heads.forEach((head, row) => {
        this.#middle(head, ball.center);
        if (ball.center.distanceTo(camera.position) - ball.radius > SIGHT || !frustum.intersectsSphere(ball)) return;
        list.set(head, n * 8); list[n * 8 + 4] = row; list[n * 8 + 5] = head[4] ?? 0; n++;
      });
      mesh.material.uniforms.uRoster.value = roster.next();
      mesh.geometry.instanceCount = n * mesh.material.uniforms.uPer.value; mesh.visible = n > 0;
    }
  }

  dispose() {
    for (const { roster } of this.flocks) roster.dispose();
    for (const { mesh: { geometry, material } } of this.flocks) { for (const k of ['uWays', 'uRand']) material.uniforms[k]?.value.dispose(); geometry.dispose(); material.dispose(); }
  }
}

/** A box of motes that wraps around the camera, wherever that is. */
export class Pollen extends THREE.Mesh {
  constructor() {
    const rng = new RNG(1400), origin = new Float32Array(POLLEN * 4), rand = new Float32Array(POLLEN * 4), g = card(), phase = { value: 0 };
    for (let i = 0; i < POLLEN; i++) {
      origin.set([rng.range(0, 240), rng.range(0, 70), rng.range(0, 240), 0], i * 4);
      rand.set([rng.next(), rng.next(), rng.next(), rng.next()], i * 4);
    }
    g.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(origin, 4)); g.setAttribute('aRand', new THREE.InstancedBufferAttribute(rand, 4));
    g.instanceCount = Math.round(POLLEN * quality.streaks);
    super(g, streakMaterial('POLLEN_MOTES', { uPhase: phase }));
    this.name = 'pollen'; this.phase = phase; this.frustumCulled = false; this.renderOrder = 4;
  }
  update(dt) { this.phase.value += dt * (0.25 + shared.uWind.value * 1.1); }
}
const frustum = new THREE.Frustum(), view = new THREE.Matrix4(), ball = new THREE.Sphere(new THREE.Vector3(), 150);

const floats = (data, w, h) => { const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };

/** One streak: a flat card, stretched between two points by the shader. */
function card() {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

function streakMaterial(kind, uniforms) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.NormalBlending, side: THREE.DoubleSide, defines: { [kind]: '' },
    uniforms: { ...uniforms, uTime: shared.uTime, uWind: shared.uWind, uWindDir: shared.uWindDir, uFill: shared.uFill, uGlow: shared.uGlow },
      vertexShader: /* glsl */`
        #ifdef FLOCK
        uniform highp sampler2D uWays, uRoster, uRand; uniform int uPer; vec4 aOrigin, aRand;
        #else
        attribute vec4 aOrigin, aRand;
        #endif
        uniform float uTime, uWind, uPhase; uniform vec2 uWindDir;
        varying vec2 vQ; varying float vA;
        float swing = 0.; // how far it rises and sinks
        float roam = 0.; // how far along its way a flock is
        #ifdef FLOCK
        vec3 stream(float t){
          float ph = aOrigin.w; vec3 dir = vec3(uWindDir.x, 0., uWindDir.y), side = vec3(-uWindDir.y, 0., uWindDir.x);
          float a = aRand.y * 6.2832 + t * 5. + ph, r = aRand.z * (3.5 + 34. * pow(abs(t - .42), 1.25));
          return aOrigin.xyz + dir * ((t - .5) * 190. + roam)
            + side * (sin(t * 5.5 + ph) * 16. + cos(a) * r * 1.15) + vec3(0., 1., 0.) * (sin(t * 4.2 + ph * 1.7) * 11. + sin(a) * r * .75 + swing * sin(((t - .5) * 190. + roam) * ${WAVE.toFixed(6)} + ph));
        }
        vec4 way(float u){ // u in knots
          int row = int(aOrigin.w - 99.5), i = int(clamp(u, 0., ${KNOTS - 2}.));
          return mix(texelFetch(uWays, ivec2(i, row), 0), texelFetch(uWays, ivec2(i + 1, row), 0), clamp(u - float(i), 0., 1.));
        }
        float broad = 1.; // times its usual breadth
        vec3 runner(float t, float head){
          float u = head + (t - .5) * mix(7., 12., step(1.5, way(head).w)); vec4 at = way(u); vec3 p = at.xyz, d = way(u + 1.).xyz - way(u - 1.).xyz; broad = 1. + at.w; vec2 side = normalize(vec2(-d.z, d.x) + 1e-5);
          float ph = aOrigin.z * 40., a = aRand.y * 6.2832 + t * 6. + ph, r = aRand.z * (1.2 + 11. * pow(abs(t - .45), 1.2)) * broad;
          p.xz += side * (aOrigin.x + sin(u * .9 + ph) * 5. + cos(a) * r);
          p.y += max(.7, aOrigin.y + sin(u * .7 + ph * 1.7) * 2. + sin(a) * r * .6);
          return p;
        }
        #endif
        void main(){
          vec3 a, b; float width, fade;
          #ifdef FLOCK
          int flock = gl_InstanceID / uPer;
          aOrigin = texelFetch(uRoster, ivec2(0, flock), 0); vec4 more = texelFetch(uRoster, ivec2(1, flock), 0); swing = more.y;
          aRand = texelFetch(uRand, ivec2(gl_InstanceID - flock * uPer, int(more.x + .5)), 0);
          if (aOrigin.w > 99.) {
            float go = fract(uPhase * .026 + aOrigin.z), head = 4. + go * ${KNOTS - 9}., t = fract(aRand.x + uPhase * (.05 + .05 * aRand.w));
            a = runner(t, head); b = runner(t + .012 + .014 * aRand.w, head);
            width = mix(.035, .1, aRand.w * aRand.w) * broad; fade = smoothstep(0., .14, t) * smoothstep(1., .72, t) * (.55 + .45 * aRand.w) * smoothstep(0., .08, go) * smoothstep(1., .92, go);
          } else {
            float whole = 1.;
            if (aOrigin.w > 10.) { float way = fract(uPhase * .021 + aOrigin.w * .7); roam = (way - .5) * ${TRAVEL}.; whole = smoothstep(0., .12, way) * smoothstep(1., .88, way); }
            float t = fract(aRand.x + uPhase * (.03 + .03 * aRand.w));
            a = stream(t); b = stream(t + .006 + .008 * aRand.w);
            width = mix(.09, .24, aRand.w * aRand.w); fade = smoothstep(0., .14, t) * smoothstep(1., .72, t) * (.55 + .45 * aRand.w) * whole;
          }
          #else
          {
            vec3 drift = vec3(uWindDir.x, 0., uWindDir.y) * uPhase * (4. + 5. * aRand.x);
            vec3 p = aOrigin.xyz + drift + vec3(sin(uTime * .7 + aRand.y * 6.) * 2., sin(uTime * .5 + aRand.z * 6.) * 2.5, 0.);
            vec3 c = cameraPosition - vec3(120., 26., 120.);
            a = c + mod(p - c, vec3(240., 70., 240.)); b = a + normalize(drift + .001) * (.12 + .3 * aRand.w * uWind);
            float d = distance(a, cameraPosition);
            width = .05; fade = smoothstep(8., 26., d) * smoothstep(120., 60., d) * .75;
          }
          #endif
          vec4 va = viewMatrix * vec4(a, 1.), vb = viewMatrix * vec4(b, 1.);
          vec2 dir2 = vb.xy / max(-vb.z, .1) - va.xy / max(-va.z, .1); dir2 = length(dir2) > 1e-6 ? normalize(dir2) : vec2(1., 0.);
          float w = max(width, -va.z * .0011); fade *= width / w * .6 + .4;
          vec4 p = mix(va, vb, position.x); p.xy += vec2(-dir2.y, dir2.x) * position.y * w + dir2 * (position.x * 2. - 1.) * w;
          vQ = vec2(position.x * 2. - 1., position.y); vA = fade * smoothstep(${SIGHT}., 500., -va.z) * smoothstep(1.5, 9., -va.z);
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vQ; varying float vA; uniform float uFill, uGlow;
        void main(){ float a = (1. - smoothstep(.4, 1., abs(vQ.y))) * (1. - smoothstep(.55, 1., abs(vQ.x))); gl_FragColor = vec4(mix(vec3(1.7, 1.75, 1.8) * (.25 + .75 * uFill), vec3(.13, .5, .56), uGlow), a * vA); }`,
  });
}
