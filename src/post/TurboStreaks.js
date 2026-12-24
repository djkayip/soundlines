import * as THREE from 'three';
import { RNG } from '../core/prng.js';
import { C } from '../core/color.js';

const COUNT = 340, DEPTH = 210, RUSH = 4; // the streaks run faster than the craft, or the tunnel would crawl

/**
 * Ribbons of light that rush past the edges of the view during turbo. One instanced
 * draw call, laid out in camera space and moved entirely in the vertex shader; it is
 * not drawn at all while the boost is off.
 */
export class TurboStreaks extends THREE.Mesh {
  constructor() {
    const rng = new RNG(4471), seed = new Float32Array(COUNT * 4), tint = new Float32Array(COUNT * 3);
    const tones = [['#ffffff', 5], ['#bdf6ff', 4], ['#5fe3ea', 3], ['#ff9a72', 1.6]].map(([h, w]) => [C(h), w]), total = tones.reduce((s, t) => s + t[1], 0);
    for (let i = 0; i < COUNT; i++) {
      seed.set([rng.next() * Math.PI * 2, rng.next(), rng.next(), rng.next()], i * 4);
      let w = rng.next() * total, k = 0;
      while ((w -= tones[k][1]) > 0) k++;
      tones[k][0].toArray(tint, i * 3);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    g.setAttribute('aTone', new THREE.InstancedBufferAttribute(tint, 3));
    g.instanceCount = COUNT;
    super(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uBoost: { value: 0 }, uTravel: { value: 0 }, uRoll: { value: 0 }, uTurn: { value: 0 }, uAspect: { value: 1 } },
      vertexShader: /* glsl */`
        attribute vec4 aSeed; attribute vec3 aTone;
        uniform float uBoost, uTravel, uRoll, uTurn, uAspect;
        varying vec2 vQ; varying vec3 vTone; varying float vA;
        vec3 at(float z, float r, float a){
          // Bend with the turn, so the tunnel leads where the aircraft is heading.
          float k = z / ${DEPTH.toFixed(1)};
          return vec3(cos(a) * r * mix(1., uAspect, .45) + uTurn * k * k * 60., sin(a) * r, -z);
        }
        void main(){
          float a = aSeed.x - uRoll, r = 9. + 30. * pow(aSeed.y, .75);
          float z = ${DEPTH.toFixed(1)} * (1. - fract(aSeed.z + uTravel * (.8 + .5 * aSeed.w)));
          float len = (5. + 46. * aSeed.w * aSeed.w) * uBoost;
          vec3 p0 = at(max(z, 1.2), r, a), p1 = at(z + len + 1.2, r, a);
          vec4 c0 = projectionMatrix * vec4(p0, 1.), c1 = projectionMatrix * vec4(p1, 1.);
          vec2 d = (c1.xy / c1.w - c0.xy / c0.w) * vec2(uAspect, 1.); d /= max(length(d), 1e-5);
          vec4 c = mix(c0, c1, position.x);
          float px = mix(.0011, .0036, aSeed.w * aSeed.w) * mix(1., .35, position.x);
          c.xy += vec2(-d.y / uAspect, d.x) * position.y * px * c.w;
          // Empty towards the vanishing point: the way ahead stays clear.
          vec2 ndc = c.xy / c.w;
          vA = smoothstep(.34, .95, length(ndc)) * smoothstep(1., .72, z / ${DEPTH.toFixed(1)}) * uBoost * uBoost * (.35 + .65 * aSeed.w);
          vQ = position.xy; vTone = aTone;
          gl_Position = c;
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vQ; varying vec3 vTone; varying float vA;
        void main(){
          float body = (1. - smoothstep(.2, 1., abs(vQ.y))) * smoothstep(0., .12, vQ.x) * (1. - smoothstep(.3, 1., vQ.x));
          gl_FragColor = vec4(vTone * 1.5, body * vA * .8);
        }`,
    }));
    this.name = 'turboStreaks';
    this.frustumCulled = false; this.renderOrder = 6; this.visible = false;
  }

  update(dt, { boost, speed, roll, turn }, aspect) {
    const u = this.material.uniforms;
    this.visible = boost > 0.015;
    u.uTravel.value = (u.uTravel.value + (dt * speed * RUSH) / DEPTH) % 4096;
    u.uBoost.value = boost; u.uRoll.value = roll; u.uTurn.value = turn; u.uAspect.value = aspect;
  }
}
