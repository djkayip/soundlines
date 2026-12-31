import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { quality } from '../core/quality.js';
import { GLSL_TONE } from '../core/color.js';
import { Contact } from './Contact.js';
import { shared } from '../core/uniforms.js';

const BLOOM = 0.22;

/** Bloom that keeps to its own small targets: adding it to the scene is left to the last pass, which spares phones a second trip through the large one. */
class Bloom extends UnrealBloomPass {
  constructor() {
    super(new THREE.Vector2(4, 4), BLOOM, 0.8, 2);
    this.quad = new FullScreenQuad();
    // A single stray pixel must not flare up into a star.
    const bright = this.materialHighPassFilter; bright.fragmentShader = bright.fragmentShader.replace('texture2D( tDiffuse, vUv )', 'min( texture2D( tDiffuse, vUv ), vec4( 6. ) )');
    // So few pixels are blurred on a phone that both ways are done at once: the same sum, in 7 passes instead of 12.
    this.once = quality.bloom < 1;
    if (this.once) for (const blur of this.separableBlurMaterials) blur.fragmentShader = blur.fragmentShader.replace(/void main\(\) \{[^]*/, `
      vec3 row(vec2 p){
        vec3 sum = texture2D(colorTexture, p).rgb * centerWeight;
        for (int i = 0; i < KERNEL_PAIRS; i++) { vec2 o = vec2(invSize.x * gaussianOffsets[i], 0.); sum += (texture2D(colorTexture, p + o).rgb + texture2D(colorTexture, p - o).rgb) * gaussianWeights[i]; }
        return sum;
      }
      void main(){
        vec3 sum = row(vUv) * centerWeight;
        for (int i = 0; i < KERNEL_PAIRS; i++) { vec2 o = vec2(0., invSize.y * gaussianOffsets[i]); sum += (row(vUv + o) + row(vUv - o)) * gaussianWeights[i]; }
        gl_FragColor = vec4(sum, 1.);
      }`);
  }
  get texture() { return this.renderTargetsHorizontal[0].texture; }

  /** Bright parts of `scene`, blurred at five sizes and summed into `texture`. */
  from(renderer, scene) {
    const { highPassUniforms: bright, compositeMaterial: sum } = this, draw = (material, target) => { this.quad.material = material; renderer.setRenderTarget(target); this.quad.render(renderer); };
    bright.tDiffuse.value = scene; bright.luminosityThreshold.value = this.threshold;
    draw(this.materialHighPassFilter, this.renderTargetBright);
    let from = this.renderTargetBright;
    this.separableBlurMaterials.forEach((blur, i) => {
      const both = [this.renderTargetsVertical[i], UnrealBloomPass.BlurDirectionY];
      for (const [target, way] of this.once ? [both] : [[this.renderTargetsHorizontal[i], UnrealBloomPass.BlurDirectionX], both]) {
        blur.uniforms.colorTexture.value = from.texture; blur.uniforms.direction.value = way;
        draw(blur, target); from = target;
      }
    });
    sum.uniforms.bloomStrength.value = this.strength; sum.uniforms.bloomRadius.value = this.radius; sum.uniforms.bloomTintColors.value = this.bloomTintColors;
    draw(sum, this.renderTargetsHorizontal[0]);
  }
}

/** Scene > bloom > one last pass: shade where things meet, AgX tone mapping, a light print-like grade and a fine grain that keeps skies from banding. */
export class PostFX {
  constructor(renderer, scene, camera) {
    Object.assign(this, { renderer, scene, camera });
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: quality.samples });
    this.bloom = new Bloom(); this.contact = quality.contact;
    this.grade = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
      uniforms: { tScene: { value: this.target.texture }, tBloom: { value: this.bloom.texture }, uExposure: shared.uExposure, tContact: { value: null }, uContact: { value: 0 }, uTime: { value: 0 }, uFade: { value: 0 }, uAspect: { value: 1 }, uRipple: shared.uRipple, uBoost: { value: 0 }, uVeil: shared.uVeil, uFill: shared.uFill },
      vertexShader: 'in vec3 position; in vec2 uv; out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: /* glsl */`
        precision highp float; precision highp sampler2D;
        in vec2 vUv; out vec4 colour; uniform sampler2D tScene, tBloom;
        uniform sampler2D tContact; uniform float uContact, uExposure; ${GLSL_TONE}
        #include <colorspace_pars_fragment>
        vec3 seen(vec2 p){
          vec3 c = texture(tScene, p).rgb;
          if (uContact > 0.) { float found = texture(tContact, p).r * 2., dull = uContact * (1. - smoothstep(.9, 2.2, dot(c, vec3(.3, .55, .15)))), open = 1. - (1. - min(found, 1.)) * dull; c *= mix(vec3(.16, .13, .26), vec3(1.), open) * (1. + .45 * max(found - 1., 0.) * dull); } // what shines is not shaded; shade keeps some colour
          return sRGBTransferOETF(vec4(tone((c + texture(tBloom, p).rgb) * uExposure), 1.)).rgb;
        }
        uniform float uTime, uFade, uAspect, uBoost, uFill; uniform vec3 uVeil; uniform vec4 uRipple;
        float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        void main(){
          vec2 c = vUv - .5; float r2 = dot(c * vec2(uAspect * .72, 1.), c * vec2(uAspect * .72, 1.));
          float rim = smoothstep(.05, .42, r2) * uBoost;
          vec2 p = vUv; vec3 light = vec3(0.);
          if (uRipple.w < 1.) { // a seed has been taken in: rings of its light run out to the edge, bending the view a little
            vec2 e = abs(c) * 2.; e *= e; float d = sqrt(sqrt(dot(e, e))), t = uRipple.w, front = .42 + .9 * (1. - (1. - t) * (1. - t)), ebb = smoothstep(0., .07, t) * (1. - t) * (1. - t * .5);
            float a = (d - front) / .085, b = (d - front + .2) / .05, ring = exp(-a * a), wake = exp(-b * b);
            p -= c * (ring * .022 - wake * .01) * ebb; light = uRipple.rgb * (ring * .22 + wake * .1 + .3 * smoothstep(.62, 1.2, d) * (1. - t)) * ebb;
          }
          vec2 o = c * (r2 * .004 + rim * .0055); // lens fringe, zero at centre, wider in turbo
          vec3 col = vec3(seen(p - o).r, seen(p).g, seen(p + o).b);
          if (rim > .004) { // radial smear, edges only
            float j = h(gl_FragCoord.xy) - .5; vec3 sum = col;
            for (int i = 1; i < 6; i++) sum += seen(vUv - c * rim * .017 * (float(i) + j));
            col = mix(col, sum / 6., .85);
            // Pearly sheen: cyan high, coral low.
            col += mix(vec3(.10, .035, .02), vec3(.015, .09, .11), smoothstep(-.35, .35, c.y)) * rim * (.3 + .45 * uFill);
          }
          col = 1. - (1. - col) * (1. - light);
          float l = dot(col, vec3(.2126, .7152, .0722));
          col = mix(vec3(l), col, 1.07);
          col = mix(col, col * vec3(.80, .86, .94), smoothstep(.16, .62, r2));
          col = mix(col, uVeil, uFade);
          // Fine grain, most in the middle tones, and under it noise of one step of the screen's 256, by which no gradient shows bands.
          vec2 g = gl_FragCoord.xy + fract(uTime) * 61.; float n = h(g) + h(g + 17.3) - 1.;
          col += n * (1. / 255. + .007 * smoothstep(0., .25, l) * (1. - .6 * l));
          colour = vec4(col, 1.);
        }`,
    });
    this.quad = new FullScreenQuad(this.grade);
  }
  resize(w, h, ratio) {
    const W = Math.floor(w * ratio), H = Math.floor(h * ratio);
    this.target.setSize(W, H); this.shade?.resize(W, H); this.size = [W, H]; this.bloom.setSize(W * quality.bloom, H * quality.bloom);
    this.grade.uniforms.uAspect.value = w / h;
  }
  /** The depth of the picture is kept only while something is made of it. */
  #shading(on) {
    if (on === !!this.target.depthTexture) return;
    this.target.dispose();
    if (!on) { this.target.depthTexture.dispose(); this.target.depthTexture = null; return; }
    this.target.depthTexture = new THREE.DepthTexture(...this.size, THREE.UnsignedIntType);
    this.shade ??= new Contact(); this.shade.resize(...this.size); this.grade.uniforms.tContact.value = this.shade.texture;
  }
  /** @param {number} boost  0..1 turbo amount */
  render(time, fade, boost = 0) {
    const glow = shared.uGlow.value;
    this.bloom.strength = BLOOM * (1 + 0.65 * boost + 1.5 * glow);
    // At night the threshold drops, with a soft knee, so every glowing tree earns a halo.
    this.bloom.threshold = 2 - 1.55 * glow; this.bloom.highPassUniforms.smoothWidth.value = 0.01 + 0.6 * glow;
    this.grade.uniforms.uBoost.value = boost;
    this.grade.uniforms.uTime.value = time; this.grade.uniforms.uFade.value = fade;
    const { renderer } = this;
    this.#shading(this.contact);
    renderer.setRenderTarget(this.target); renderer.render(this.scene, this.camera);
    if (this.contact) this.shade.from(renderer, this.target.depthTexture, this.camera);
    this.grade.uniforms.uContact.value = this.contact ? 0.9 - 0.35 * glow : 0;
    this.bloom.from(renderer, this.target.texture);
    renderer.toneMappingExposure = shared.uExposure.value;
    renderer.setRenderTarget(null); this.quad.render(renderer);
    this.after?.();
  }
}
