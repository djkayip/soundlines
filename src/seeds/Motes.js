import * as THREE from 'three';
import { GLSL_HAZE } from '../atmosphere/mist.js';
import { shared } from '../core/uniforms.js';

/** Soft halos, fine diamond sparks, taut upright threads of light and hoops that run outward (`tall` below 0), listed anew each frame and drawn in one call; also soft shadows laid on the ground. */
export class Motes extends THREE.Mesh {
  constructor(room) {
    const g = new THREE.InstancedBufferGeometry(), list = (n) => new THREE.InstancedBufferAttribute(new Float32Array(room * n), n).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aSpot', list(4)); g.setAttribute('aInk', list(4)); g.setAttribute('aTall', list(1)); g.instanceCount = 0;
    super(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uGlow: shared.uGlow, uTime: shared.uTime, uFogDensity: shared.uFogDensity },
      vertexShader: /* glsl */`
        attribute float aTall; attribute vec4 aSpot, aInk; // middle and radius, negative for a spark; colour and strength
        uniform float uFogDensity; varying vec2 vQ; varying vec4 vInk; varying float vSpark, vTall;
        ${GLSL_HAZE}
        void main(){
          vec4 p = viewMatrix * vec4(aSpot.xyz, 1.); float away = max(-p.z, .01), r = abs(aSpot.w);
          vSpark = step(aSpot.w, 0.);
          float sight = min(1., 2.06 / projectionMatrix[1][1]), least = away * sight * mix(.0058, .0016, vSpark), shown = max(r, least); // from afar a seed stays a point of light
          p.xyz *= 1. + (1. - vSpark) * step(0., aTall) * r * .3 / away; // a halo stands behind its seed, whose edges stay crisp
          p.xy += position.xy * shown; vQ = position.xy;
          vInk = aInk; vInk.a *= mix(1., r / shown, .5) * smoothstep(1.1, 2.2, away) * (1. - .85 * hazeAt(uFogDensity, away, aSpot.y));
          vTall = step(.01, aTall) * (1. + step(.25, r)) - step(aTall, -.01); // 1 a seed's thread, 2 a craft's, in its full colour; -1 a hoop
          if (vTall > .5) { // a thread as tall as aTall, never thinner than can be seen
            float t = position.y * .5 + .5; p = viewMatrix * vec4(aSpot.xyz + vec3(0., aTall * t, 0.), 1.); away = max(-p.z, .01);
            float w = max(r, away * sight * .0027); p.x += position.x * w; vQ = vec2(position.x, t);
            vInk.a = aInk.a * mix(1., r / w, .25) * (1. - .55 * hazeAt(uFogDensity, away, aSpot.y + aTall * t));
          }
          if (aTall < -5.) { // a shadow, flat on ground that slopes as the normal in aInk says; drawn a little towards the eye, or the ground would cut into it
            vec3 n = aInk.xyz; float ring = -20. - aTall; if (ring > -1.) n = normalize(vec3(1. - floor(ring / 64. + .001) / 31., 1., 1. - mod(ring + .01, 64.) / 31.)); vec3 u = normalize(cross(n, vec3(0., 0., 1.))), w = cross(n, u);
            p = viewMatrix * vec4(aSpot.xyz + (u * position.x + w * position.y) * aSpot.w, 1.); away = max(-p.z, .01); p.xyz *= 1. - min(.03, .3 / away);
            vTall = ring > -1. ? -1. : -2.; vInk.a = aInk.a * (1. - hazeAt(uFogDensity, away, aSpot.y));
          }
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */`
        uniform float uGlow, uTime; varying vec2 vQ; varying vec4 vInk; varying float vSpark, vTall;
        void main(){
          float d = length(vQ), soft = max(1. - d, 0.), a, pale = 0.;
          if (vTall < -1.5) { a = smoothstep(1., .15, d) * vInk.a; if (a < .003) discard; gl_FragColor = vec4(vec3(.012, .004, .05) * a, a); return; }
          if (vTall < -.5) { float w = max(.03, 1.6 * fwidth(d)); a = 1.5 * (1. - smoothstep(w * .45, w, abs(d - 1. + w))); }
          else if (vTall > .5) { // pale at the foot, where trees and ground lie behind it, in the seed's colour above, against the sky; on a craft's, beads of light climb
            float climb = fract(vQ.y * 2.5 - uTime * .22 + vInk.r), bead = smoothstep(.86, .97, climb) * smoothstep(1., .985, climb), core = 1. - smoothstep(.25, 1., abs(vQ.x)); if (vTall < 1.5) bead = 0.;
            a = core * mix(.95, .5 + .9 * bead, uGlow) * smoothstep(1., .75, vQ.y) * smoothstep(0., .03, vQ.y); pale = vTall > 1.5 ? 0. : mix(.95, .1, smoothstep(.12, .5, vQ.y)) + bead;
          } else if (vSpark > .5) { float edge = abs(vQ.x) * 1.5 + abs(vQ.y); a = smoothstep(.62, .4, edge) + .4 * soft * soft; } else {
            a = soft * soft * (.55 + 1.1 * soft * soft); pale = .5 * soft * soft * (1. - .75 * uGlow);
          }
          a = min(a, 1.) * vInk.a;
          if (a < .003) discard;
          vec3 ink = abs(vTall) > .5 ? vInk.rgb * mix(vTall > .5 && vTall < 1.5 ? .2 : .62, 1., uGlow) : vInk.rgb; // by day a thread stands dark and deep before the pale sky
          gl_FragColor = vec4(mix(ink, vec3(1.25, 1.15, 1.05), clamp(pale, 0., 1.)) * a * mix(1.15, 1.7, uGlow), a * mix(abs(vTall) > .5 ? 1. : .7, .12, uGlow)); // by day it covers a little, by night it only adds light
        }`,
    }));
    this.room = room; this.frustumCulled = false; this.renderOrder = 4; this.n = 0;
  }
  begin() { this.n = 0; }
  put({ x, y, z }, radius, tone, strength, tall = 0) {
    if (this.n >= this.room || strength < 0.004) return;
    const { aSpot, aInk, aTall } = this.geometry.attributes, i = this.n * 4;
    aTall.array[this.n++] = tall;
    aSpot.array[i] = x; aSpot.array[i + 1] = y; aSpot.array[i + 2] = z; aSpot.array[i + 3] = radius;
    aInk.array[i] = tone.r; aInk.array[i + 1] = tone.g; aInk.array[i + 2] = tone.b; aInk.array[i + 3] = strength;
  }
  /** A ring of light lying on ground that rises by `slope` a metre, east and south. */
  ring(at, radius, tone, strength, [e, s] = [0, 0]) { const q = (v) => Math.round((Math.max(-1, Math.min(1, v)) + 1) * 31); this.put(at, radius, tone, strength, -20 - (q(e) * 64 + q(s))); }
  /** A soft shadow on ground of that slope. */
  lay(at, radius, { x, y, z }, strength) { this.put(at, radius, { r: x, g: y, b: z }, strength, -9); }
  end() {
    this.geometry.instanceCount = this.n; this.visible = this.n > 0;
    if (this.n) for (const k of ['aSpot', 'aInk', 'aTall']) { const a = this.geometry.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; }
  }
  dispose() { this.geometry.dispose(); this.material.dispose(); }
}
