import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { beyond, clamp } from '../core/math.js';
import { shared } from '../core/uniforms.js';
import { CORE, START, WIND_DIR } from '../config.js';
import { lonLatToWorld } from '../data/projection.js';

const STREAMS = 104, FLOCKS = 116, PER = 460, POLLEN = 1400;
const RUNNERS = 330, RUN = 300, HOME = 18;     // low flocks, streaks in each, and how many start near the first view
const ON_TRACKS = 164;                          // so many follow the tracks, the rest wander over open ground
const KNOTS = 64, STRIDE = 3;                  // their way: this many knots, 15 m apart, every third point of a track
const TRAVEL = 1100; // how far a flock flies before it dissolves and starts again

/**
 * Luminous streaks animated entirely on the GPU. Streams are flow tubes that pinch
 * and swirl through canopies; flocks are the same tubes, let loose to cross the valley low over
 * the tracks; runners keep to a track or the open ground, at the height of a low flight, their way read from
 * a small texture; pollen is a box of motes that wraps around the camera.
 */
export class WindStreams extends THREE.Mesh {
  /** @param {(x:number, z:number) => number} surface  top of whatever stands here */
  constructor(seed, trees, field, surface) {
    const rng = new RNG(hashSeed(seed, 'wind')), n = (STREAMS + FLOCKS) * PER + RUNNERS * RUN + POLLEN;
    const origin = new Float32Array(n * 4), rand = new Float32Array(n * 4);
    const hosts = trees.filter((t) => t.site.track < 130 && t.height > 25 && t.height < 130);
    let k = 0;
    for (let s = 0; s < STREAMS; s++) {
      const t = hosts.length ? rng.pick(hosts) : null, phase = rng.next() * 6.28;
      const y = t ? t.position.y + t.sphere.radius * rng.range(0.6, 1.5) : 40;
      for (let i = 0; i < PER; i++, k++) {
        origin.set([t ? t.position.x : 0, y, t ? t.position.z : 0, phase + 1], k * 4);
        rand.set([rng.next(), rng.next(), Math.sqrt(rng.next()), rng.next()], k * 4);
      }
    }
    const tracks = field.paths.filter((p) => p.kind !== 'water');
    for (let s = 0; s < FLOCKS && tracks.length; s++) {
      const q = rng.pick(rng.pick(tracks).points), x = clamp(q.x, -CORE.x, CORE.x), z = clamp(q.z, -CORE.z, CORE.z), phase = rng.next() * 6.28;
      // Clear of most of what stands along the way, yet low enough to pass at eye level.
      const tops = Array.from({ length: 23 }, (_, i) => surface(x + WIND_DIR[0] * (i / 22 - 0.5) * TRAVEL, z + WIND_DIR[1] * (i / 22 - 0.5) * TRAVEL)).sort((a, b) => a - b);
      const y = tops[17] + rng.range(14, 46);
      for (let i = 0; i < PER; i++, k++) { origin.set([x, y, z, phase + 11], k * 4); rand.set([rng.next(), rng.next(), Math.sqrt(rng.next()), rng.next()], k * 4); }
    }
    const ways = new Float32Array(RUNNERS * KNOTS * 4), inside = (q) => beyond(q.x, q.z, CORE) < 160, [ox, oz] = lonLatToWorld(START.lon, START.lat);
    const launch = (s, way) => {
      way.forEach((q, i) => ways.set([q.x, field.heightAt(q.x, q.z), q.z, 0], (s * KNOTS + i) * 4));
      const phase = rng.next(), height = 3 + 11 * rng.next() ** 1.6, aside = rng.sign() * rng.range(2, 13);
      for (let i = 0; i < RUN; i++, k++) { origin.set([aside, height, phase, 100 + s], k * 4); rand.set([rng.next(), rng.next(), Math.sqrt(rng.next()), rng.next()], k * 4); }
    };
    for (let s = 0, tries = 0; s < RUNNERS && tries < 26000; tries++) {
      if (s >= ON_TRACKS || !tracks.length || tries > 13000) {
        let x = rng.range(-CORE.x, CORE.x), z = rng.range(-CORE.z, CORE.z), a = rng.next() * 6.28, bend = rng.bell() * 0.05;
        const line = [];
        for (let i = 0; i < KNOTS; i++) { line.push({ x, z }); x += Math.cos(a) * 15; z += Math.sin(a) * 15; a += bend; }
        if (!line.every((q) => inside(q) && surface(q.x, q.z) < field.heightAt(q.x, q.z) + 2)) continue; // not through a ruin
        launch(s++, line);
        continue;
      }
      const points = rng.pick(tracks).points, span = (KNOTS - 1) * STRIDE, from = rng.int(0, points.length - 1), way = [], back = rng.chance(0.5);
      if (from + span >= points.length) continue;
      const mid = points[from + (span >> 1)];
      if (!inside(mid) || (s < HOME && tries < 3000 && Math.hypot(mid.x - ox - 560, mid.z - oz + 20) > 520)) continue;
      for (let i = 0; i < KNOTS; i++) way.push(points[from + (back ? KNOTS - 1 - i : i) * STRIDE]);
      if (way.some((q, i) => i && q.distanceTo(way[i - 1]) > STRIDE * 5 * 1.6)) continue; // the track left the map and came back
      launch(s++, way);
    }
    const wayMap = new THREE.DataTexture(ways, KNOTS, RUNNERS, THREE.RGBAFormat, THREE.FloatType);
    wayMap.needsUpdate = true;
    for (let i = 0; i < POLLEN; i++, k++) { // w = 0 marks pollen
      origin.set([rng.range(0, 240), rng.range(0, 70), rng.range(0, 240), 0], k * 4);
      rand.set([rng.next(), rng.next(), rng.next(), rng.next()], k * 4);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(origin, 4));
    g.setAttribute('aRand', new THREE.InstancedBufferAttribute(rand, 4));
    g.instanceCount = k;
    super(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.NormalBlending, side: THREE.DoubleSide,
      uniforms: { uWays: { value: wayMap }, uTime: shared.uTime, uWind: shared.uWind, uWindDir: shared.uWindDir, uPhase: { value: 0 }, uFill: shared.uFill, uGlow: shared.uGlow },
      vertexShader: /* glsl */`
        attribute vec4 aOrigin, aRand; uniform highp sampler2D uWays; uniform float uTime, uWind, uPhase; uniform vec2 uWindDir;
        varying vec2 vQ; varying float vA;
        float roam = 0.; // how far along its way a flock is
        vec3 stream(float t){
          float ph = aOrigin.w; vec3 dir = vec3(uWindDir.x, 0., uWindDir.y), side = vec3(-uWindDir.y, 0., uWindDir.x);
          float a = aRand.y * 6.2832 + t * 5. + ph, r = aRand.z * (3.5 + 34. * pow(abs(t - .42), 1.25));
          return aOrigin.xyz + dir * ((t - .5) * 190. + roam)
            + side * (sin(t * 5.5 + ph) * 16. + cos(a) * r * 1.15) + vec3(0., 1., 0.) * (sin(t * 4.2 + ph * 1.7) * 11. + sin(a) * r * .75);
        }
        vec3 way(float u){ // u in knots
          int row = int(aOrigin.w - 99.5), i = int(clamp(u, 0., ${KNOTS - 2}.));
          return mix(texelFetch(uWays, ivec2(i, row), 0).xyz, texelFetch(uWays, ivec2(i + 1, row), 0).xyz, clamp(u - float(i), 0., 1.));
        }
        vec3 runner(float t, float head){
          float u = head + (t - .5) * 7.; vec3 p = way(u), d = way(u + 1.) - way(u - 1.); vec2 side = normalize(vec2(-d.z, d.x) + 1e-5);
          float ph = aOrigin.z * 40., a = aRand.y * 6.2832 + t * 6. + ph, r = aRand.z * (1.2 + 11. * pow(abs(t - .45), 1.2));
          p.xz += side * (aOrigin.x + sin(u * .9 + ph) * 5. + cos(a) * r);
          p.y += max(.7, aOrigin.y + sin(u * .7 + ph * 1.7) * 2. + sin(a) * r * .6);
          return p;
        }
        void main(){
          vec3 a, b; float width, fade;
          if (aOrigin.w > 99.) {
            float go = fract(uPhase * .026 + aOrigin.z), head = 4. + go * ${KNOTS - 9}., t = fract(aRand.x + uPhase * (.05 + .05 * aRand.w));
            a = runner(t, head); b = runner(t + .012 + .014 * aRand.w, head);
            width = mix(.035, .1, aRand.w * aRand.w); fade = smoothstep(0., .14, t) * smoothstep(1., .72, t) * (.55 + .45 * aRand.w) * smoothstep(0., .08, go) * smoothstep(1., .92, go);
          } else if (aOrigin.w > .5) {
            float whole = 1.;
            if (aOrigin.w > 10.) { float way = fract(uPhase * .021 + aOrigin.w * .7); roam = (way - .5) * ${TRAVEL}.; whole = smoothstep(0., .12, way) * smoothstep(1., .88, way); }
            float t = fract(aRand.x + uPhase * (.03 + .03 * aRand.w));
            a = stream(t); b = stream(t + .006 + .008 * aRand.w);
            width = mix(.09, .24, aRand.w * aRand.w); fade = smoothstep(0., .14, t) * smoothstep(1., .72, t) * (.55 + .45 * aRand.w) * whole;
          } else {
            vec3 drift = vec3(uWindDir.x, 0., uWindDir.y) * uPhase * (4. + 5. * aRand.x);
            vec3 p = aOrigin.xyz + drift + vec3(sin(uTime * .7 + aRand.y * 6.) * 2., sin(uTime * .5 + aRand.z * 6.) * 2.5, 0.);
            vec3 c = cameraPosition - vec3(120., 26., 120.);
            a = c + mod(p - c, vec3(240., 70., 240.)); b = a + normalize(drift + .001) * (.12 + .3 * aRand.w * uWind);
            float d = distance(a, cameraPosition);
            width = .05; fade = smoothstep(8., 26., d) * smoothstep(120., 60., d) * .75;
          }
          vec4 va = viewMatrix * vec4(a, 1.), vb = viewMatrix * vec4(b, 1.);
          vec2 dir2 = vb.xy / max(-vb.z, .1) - va.xy / max(-va.z, .1); dir2 = length(dir2) > 1e-6 ? normalize(dir2) : vec2(1., 0.);
          float w = max(width, -va.z * .0011); fade *= width / w * .6 + .4;
          vec4 p = mix(va, vb, position.x); p.xy += vec2(-dir2.y, dir2.x) * position.y * w + dir2 * (position.x * 2. - 1.) * w;
          vQ = vec2(position.x * 2. - 1., position.y); vA = fade * smoothstep(1600., 500., -va.z) * smoothstep(1.5, 9., -va.z);
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vQ; varying float vA; uniform float uFill, uGlow;
        void main(){ float a = (1. - smoothstep(.4, 1., abs(vQ.y))) * (1. - smoothstep(.55, 1., abs(vQ.x))); gl_FragColor = vec4(mix(vec3(1.7, 1.75, 1.8) * (.25 + .75 * uFill), vec3(.13, .5, .56), uGlow), a * vA); }`,
    }));
    this.name = 'windStreams';
    this.frustumCulled = false;
    this.renderOrder = 4;
  }

  // Integrate phase so changing wind speed never makes particles jump.
  update(dt) { this.material.uniforms.uPhase.value += dt * (0.25 + shared.uWind.value * 1.1); }
  dispose() { this.material.uniforms.uWays.value.dispose(); this.geometry.dispose(); this.material.dispose(); }
}
