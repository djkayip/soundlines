import * as THREE from 'three';
import { GLSL_HAZE } from '../atmosphere/mist.js';
import { shared } from '../core/uniforms.js';

const KNOTS = 26, EVERY = 0.075;       // places remembered of each fin tip, and seconds between them: two seconds in all
const PER = KNOTS * 2;                 // vertices a thread

/** Two taut threads of light drawn by the fin tips of every craft, in one call. They tell from afar who flew where. */
export class Wakes extends THREE.Mesh {
  constructor(crafts) {
    const threads = crafts * 2, n = threads * PER, g = new THREE.BufferGeometry(), list = (size) => new THREE.BufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage), idx = [];
    g.setAttribute('position', list(3)); g.setAttribute('aNext', list(3)); g.setAttribute('aInk', list(4));
    for (let t = 0; t < threads; t++) for (let k = 0; k < KNOTS - 1; k++) { const a = t * PER + k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx); g.setAttribute('aSide', new THREE.BufferAttribute(Float32Array.from({ length: n }, (_, i) => (i % 2 ? 1 : -1)), 1));
    super(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uGlow: shared.uGlow, uFogDensity: shared.uFogDensity },
      vertexShader: /* glsl */`
        attribute vec3 aNext; attribute vec4 aInk; attribute float aSide; uniform float uFogDensity; varying vec4 vInk; varying float vSide;
        ${GLSL_HAZE}
        void main(){
          vec3 way = aNext - position, sight = position - cameraPosition; float away = max(length(sight), .01), wide = max(.035, away * .0011);
          vec3 side = cross(way, sight); side *= wide / max(length(side), 1e-5);
          vInk = aInk; vInk.a *= mix(1., .035 / wide, .35) * (1. - hazeAt(uFogDensity, away, position.y)) * smoothstep(3., 12., away); vSide = aSide;
          gl_Position = projectionMatrix * viewMatrix * vec4(position + side * aSide, 1.);
        }`,
      fragmentShader: /* glsl */`
        uniform float uGlow; varying vec4 vInk; varying float vSide;
        void main(){ float a = vInk.a * (1. - smoothstep(.3, 1., abs(vSide))); if (a < .003) discard;
          gl_FragColor = vec4(mix(mix(vInk.rgb, vec3(1.), .45), vInk.rgb * 1.8, uGlow) * a, a * mix(.8, .1, uGlow)); }`,
    }));
    this.frustumCulled = false; this.renderOrder = 4; this.n = 0;
  }

  static memory = () => ({ past: [], age: 0 });
  begin() { this.n = 0; }

  /** @param {{past:THREE.Vector3[], age:number}} memory  of one fin tip  @param {THREE.Vector3} tip  where it is now */
  put(memory, tip, dt, tone, strength) {
    const { past } = memory;
    if (past.length && past[0].distanceTo(tip) > 120) past.length = 0;
    if (!past.length || (memory.age += dt) >= EVERY) { memory.age %= EVERY; const p = past.length >= KNOTS - 1 ? past.pop() : new THREE.Vector3(); past.unshift(p.copy(tip)); }
    if (strength < 0.01) return;
    const { position: P, aNext: Q, aInk: I } = this.geometry.attributes;
    for (let k = 0; k < KNOTS; k++) {
      const here = k ? past[Math.min(k - 1, past.length - 1)] : tip, next = past[Math.min(k, past.length - 1)], from = k ? (k - 1) * EVERY + memory.age : 0, fade = strength * Math.max(0, 1 - from / ((KNOTS - 2) * EVERY)) ** 1.6 * (k ? 1 : 0.3);
      const back = next === here || next.distanceToSquared(here) < 1e-6 ? (k ? (k > 1 ? past[Math.min(k - 2, past.length - 1)] : tip) : here) : null; // at the end it looks back the way it came
      for (let s = 0; s < 2; s++) {
        const i = this.n + k * 2 + s;
        P.setXYZ(i, here.x, here.y, here.z); if (back) Q.setXYZ(i, 2 * here.x - back.x, 2 * here.y - back.y, 2 * here.z - back.z); else Q.setXYZ(i, next.x, next.y, next.z);
        I.setXYZW(i, tone.r, tone.g, tone.b, k >= past.length ? 0 : fade);
      }
    }
    this.n += PER;
  }
  end() {
    this.visible = this.n > 0; this.geometry.setDrawRange(0, (this.n / PER) * (KNOTS - 1) * 6);
    if (this.n) for (const k of ['position', 'aNext', 'aInk']) { const a = this.geometry.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; }
  }
}
