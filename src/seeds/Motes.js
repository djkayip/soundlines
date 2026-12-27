import * as THREE from 'three';
import { GLSL_HAZE } from '../atmosphere/mist.js';
import { shared } from '../core/uniforms.js';

/** Soft halos and fine diamond sparks, listed anew each frame and drawn in one call. */
export class Motes extends THREE.Mesh {
  constructor(room) {
    const g = new THREE.InstancedBufferGeometry(), list = (n) => new THREE.InstancedBufferAttribute(new Float32Array(room * n), n).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aSpot', list(4)); g.setAttribute('aInk', list(4)); g.instanceCount = 0;
    super(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uGlow: shared.uGlow, uTime: shared.uTime, uFogDensity: shared.uFogDensity },
      vertexShader: /* glsl */`
        attribute vec4 aSpot, aInk; // middle and radius, negative for a spark; colour and strength
        uniform float uFogDensity; varying vec2 vQ; varying vec4 vInk; varying float vSpark;
        ${GLSL_HAZE}
        void main(){
          vec4 p = viewMatrix * vec4(aSpot.xyz, 1.); float away = max(-p.z, .01), r = abs(aSpot.w);
          vSpark = step(aSpot.w, 0.);
          float least = away * mix(.0058, .0016, vSpark), shown = max(r, least); // from afar a seed stays a point of light
          p.xyz *= 1. + (1. - vSpark) * r * .3 / away; // a halo stands behind its seed, whose edges stay crisp
          p.xy += position.xy * shown; vQ = position.xy;
          vInk = aInk; vInk.a *= mix(1., r / shown, .5) * smoothstep(1.1, 2.2, away) * (1. - .85 * hazeAt(uFogDensity, away, aSpot.y));
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */`
        uniform float uGlow, uTime; varying vec2 vQ; varying vec4 vInk; varying float vSpark;
        void main(){
          float d = length(vQ), soft = max(1. - d, 0.), a, pale = 0.;
          if (vSpark > .5) { float edge = abs(vQ.x) * 1.5 + abs(vQ.y); a = smoothstep(.62, .4, edge) + .4 * soft * soft; } else {
            // A pearly heart, and one hairline circle after another widening from it: by day this tells a seed from the shards on the ground.
            float beat = fract(uTime * .24 + dot(vInk.rgb, vec3(3.1, 1.7, 2.3))), line = max(fwidth(d) * .7, .004);
            float ring = (1. - smoothstep(line, line * 2.2, abs(d - .3 - .62 * beat))) * beat * (1. - beat) * 1.9;
            float heart = soft * soft * (.55 + 1.1 * soft * soft);
            a = heart + ring; pale = (.62 * soft * soft + ring * .8) * (1. - .75 * uGlow);
          }
          a = min(a, 1.) * vInk.a;
          if (a < .003) discard;
          gl_FragColor = vec4(mix(vInk.rgb, vec3(1.25, 1.15, 1.05), min(pale, 1.)) * a * mix(1.15, 1.7, uGlow), a * mix(.7, .12, uGlow)); // by day it covers a little, by night it only adds light
        }`,
    }));
    this.room = room; this.frustumCulled = false; this.renderOrder = 4; this.n = 0;
  }
  begin() { this.n = 0; }
  put({ x, y, z }, radius, tone, strength) {
    if (this.n >= this.room || strength < 0.004) return;
    const { aSpot, aInk } = this.geometry.attributes, i = this.n++ * 4;
    aSpot.array[i] = x; aSpot.array[i + 1] = y; aSpot.array[i + 2] = z; aSpot.array[i + 3] = radius;
    aInk.array[i] = tone.r; aInk.array[i + 1] = tone.g; aInk.array[i + 2] = tone.b; aInk.array[i + 3] = strength;
  }
  end() {
    this.geometry.instanceCount = this.n; this.visible = this.n > 0;
    if (this.n) for (const k of ['aSpot', 'aInk']) { const a = this.geometry.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4); a.needsUpdate = true; }
  }
  dispose() { this.geometry.dispose(); this.material.dispose(); }
}
