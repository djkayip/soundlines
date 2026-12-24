import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { clamp } from '../core/math.js';
import { shared } from '../core/uniforms.js';
import { CORE_HALF, WIND_DIR } from '../config.js';

const STREAMS = 40, FLOCKS = 34, PER = 460, POLLEN = 1400;
const TRAVEL = 1100; // how far a flock flies before it dissolves and starts again

/**
 * Luminous streaks animated entirely on the GPU. Streams are flow tubes that pinch
 * and swirl through canopies; flocks are the same tubes, let loose to cross the valley low over
 * the tracks; pollen is a box of motes that wraps around the camera.
 */
export class WindStreams extends THREE.Mesh {
  /** @param {(x:number, z:number) => number} surface  top of whatever stands here */
  constructor(seed, trees, field, surface) {
    const rng = new RNG(hashSeed(seed, 'wind')), n = (STREAMS + FLOCKS) * PER + POLLEN;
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
      const q = rng.pick(rng.pick(tracks).points), x = clamp(q.x, -CORE_HALF, CORE_HALF), z = clamp(q.z, -CORE_HALF, CORE_HALF), phase = rng.next() * 6.28;
      // Clear of most of what stands along the way, yet low enough to pass at eye level.
      const tops = Array.from({ length: 23 }, (_, i) => surface(x + WIND_DIR[0] * (i / 22 - 0.5) * TRAVEL, z + WIND_DIR[1] * (i / 22 - 0.5) * TRAVEL)).sort((a, b) => a - b);
      const y = tops[17] + rng.range(14, 46);
      for (let i = 0; i < PER; i++, k++) { origin.set([x, y, z, phase + 11], k * 4); rand.set([rng.next(), rng.next(), Math.sqrt(rng.next()), rng.next()], k * 4); }
    }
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
      uniforms: { uTime: shared.uTime, uWind: shared.uWind, uWindDir: shared.uWindDir, uPhase: { value: 0 }, uFill: shared.uFill, uGlow: shared.uGlow },
      vertexShader: /* glsl */`
        attribute vec4 aOrigin, aRand; uniform float uTime, uWind, uPhase; uniform vec2 uWindDir;
        varying vec2 vQ; varying float vA;
        float roam = 0.; // how far along its way a flock is
        vec3 stream(float t){
          float ph = aOrigin.w; vec3 dir = vec3(uWindDir.x, 0., uWindDir.y), side = vec3(-uWindDir.y, 0., uWindDir.x);
          float a = aRand.y * 6.2832 + t * 5. + ph, r = aRand.z * (3.5 + 34. * pow(abs(t - .42), 1.25));
          return aOrigin.xyz + dir * ((t - .5) * 190. + roam)
            + side * (sin(t * 5.5 + ph) * 16. + cos(a) * r * 1.15) + vec3(0., 1., 0.) * (sin(t * 4.2 + ph * 1.7) * 11. + sin(a) * r * .75);
        }
        void main(){
          vec3 a, b; float width, fade;
          if (aOrigin.w > .5) {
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
          vQ = vec2(position.x * 2. - 1., position.y); vA = fade * smoothstep(1600., 500., -va.z);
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
  dispose() { this.geometry.dispose(); this.material.dispose(); }
}
