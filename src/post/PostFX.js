import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { shared } from '../core/uniforms.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const BLOOM = 0.22;

/** Render > bloom > ACES output > light print-like grade. */
export class PostFX {
  constructor(renderer, scene, camera) {
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), BLOOM, 0.7, 1.2);
    this.grade = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uFade: { value: 0 }, uAspect: { value: 1 }, uBoost: { value: 0 }, uVeil: shared.uVeil, uFill: shared.uFill },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: /* glsl */`
        varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uTime, uFade, uAspect, uBoost, uFill; uniform vec3 uVeil;
        float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        void main(){
          vec2 c = vUv - .5; float r2 = dot(c * vec2(uAspect * .72, 1.), c * vec2(uAspect * .72, 1.));
          float rim = smoothstep(.05, .42, r2) * uBoost;
          vec2 o = c * (r2 * .004 + rim * .0055); // lens fringe, zero at centre, wider in turbo
          vec3 col = vec3(texture2D(tDiffuse, vUv - o).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + o).b);
          if (rim > .004) { // radial smear, edges only
            float j = h(gl_FragCoord.xy) - .5; vec3 sum = col;
            for (int i = 1; i < 6; i++) sum += texture2D(tDiffuse, vUv - c * rim * .017 * (float(i) + j)).rgb;
            col = mix(col, sum / 6., .85);
            // Pearly sheen: cyan high, coral low.
            col += mix(vec3(.10, .035, .02), vec3(.015, .09, .11), smoothstep(-.35, .35, c.y)) * rim * (.3 + .45 * uFill);
          }
          float l = dot(col, vec3(.2126, .7152, .0722));
          col = mix(vec3(l), col, 1.07);
          col = mix(col, col * vec3(.80, .86, .94), smoothstep(.16, .62, r2));
          col += (h(gl_FragCoord.xy + fract(uTime) * 61.) - .5) * .022;
          col = mix(col, uVeil, uFade);
          gl_FragColor = vec4(col, 1.);
        }`,
    });
    for (const p of [new RenderPass(scene, camera), this.bloom, new OutputPass(), this.grade]) this.composer.addPass(p);
  }
  resize(w, h, ratio) {
    this.composer.setPixelRatio(ratio); this.composer.setSize(w, h);
    this.grade.uniforms.uAspect.value = w / h;
  }
  /** @param {number} boost  0..1 turbo amount */
  render(time, fade, boost = 0) {
    const glow = shared.uGlow.value;
    this.bloom.strength = BLOOM * (1 + 0.65 * boost + 1.5 * glow);
    // At night the threshold drops, with a soft knee, so every glowing tree earns a halo.
    this.bloom.threshold = 1.2 - 0.82 * glow; this.bloom.highPassUniforms.smoothWidth.value = 0.01 + 0.6 * glow;
    this.grade.uniforms.uBoost.value = boost;
    this.grade.uniforms.uTime.value = time; this.grade.uniforms.uFade.value = fade;
    this.composer.render();
  }
}
