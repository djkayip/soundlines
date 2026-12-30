import * as THREE from 'three';
import { quality } from '../core/quality.js';
import { shared } from '../core/uniforms.js';

export const ACROSS = 7800;        // metres that the map covers around the visitor: beyond its rim the haze has taken everything
const SIZE = 1248;          // texels of 6.25 m, or coarser on small devices

/** One breath of light: `phase` in cycles, `period` in seconds. Trees and the light they cast share it. */
const GLSL_BEAT = /* glsl */`
float glowBeat(float t, float phase, float period){ float b = .5 - .5 * cos(6.28319 * (t / period + phase)); return .1 + 1.25 * b * b * (1.6 - .6 * b); }`;

/**
 * For any material that should catch light from the trees (uniforms uGlowMap and uGlowAt, its middle). The map
 * says how much light arrives at a spot; its slope says from which side, so hollows and
 * rises show their shape.
 */
export const GLSL_GLOW = /* glsl */`
uniform sampler2D uGlowMap; uniform vec2 uGlowAt;
${GLSL_BEAT}
vec3 glowLight(vec3 p, vec3 n){
  vec2 uv = (p.xz - uGlowAt) / ${ACROSS.toFixed(1)} + .5; const vec2 e = vec2(${(9 / ACROSS).toFixed(6)}); const vec3 k = vec3(.4, .4, .2);
  vec2 rim = 1. - smoothstep(.42, .5, abs(uv - .5)); // it fades towards the rim, and there is none beyond
  vec3 c = texture2D(uGlowMap, uv).rgb * rim.x * rim.y;
  float here = dot(c, k);
  if (here < .0005) return vec3(0.);
  vec2 g = vec2(dot(texture2D(uGlowMap, uv + vec2(e.x, 0.)).rgb - texture2D(uGlowMap, uv - vec2(e.x, 0.)).rgb, k), dot(texture2D(uGlowMap, uv + vec2(0., e.y)).rgb - texture2D(uGlowMap, uv - vec2(0., e.y)).rgb, k));
  vec3 toward = normalize(vec3(g.x, 0., g.y) * (2.2 / here) + vec3(0., .8, 0.));
  return c * clamp(dot(n, toward) * .85 + .15, 0., 1.);
}`;

/**
 * Light cast by the glowing trees, without a single light source: once per frame every
 * tree adds a soft pool of its own colour, at its current brightness, to a map of the
 * valley. One instanced draw call, whatever the number of trees.
 */
export class GlowField {
  constructor() {
    this.target = new THREE.WebGLRenderTarget(SIZE * quality.glow, SIZE * quality.glow, { type: THREE.HalfFloatType, depthBuffer: false });
    shared.uGlowMap.value = this.target.texture;
    this.scene = new THREE.Scene(); this.camera = new THREE.Camera();
    this.material = new THREE.ShaderMaterial({
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
      depthTest: false, depthWrite: false, transparent: true, uniforms: { uTime: shared.uTime, uGlowAt: shared.uGlowAt },
      vertexShader: /* glsl */`
        attribute vec4 aPool, aLight; attribute float aPeriod; varying vec2 vP; varying vec3 vC; uniform float uTime; uniform vec2 uGlowAt; ${GLSL_BEAT}
        void main(){ vP = position.xy; vC = aLight.rgb * glowBeat(uTime, aLight.w - .07, aPeriod) * aPool.w;
          gl_Position = vec4((aPool.xy - uGlowAt + position.xy * aPool.z) / ${(ACROSS / 2).toFixed(1)}, 0., 1.); }`,
      fragmentShader: /* glsl */`
        varying vec2 vP; varying vec3 vC;
        void main(){ float d2 = dot(vP, vP); if (d2 > 1.) discard; float edge = 1. - d2; gl_FragColor = vec4(vC * edge * edge * (.16 + .84 / (1. + 14. * d2)), 1.); }`,
    });
  }

  /** Moves one pool, by its number in the list last given to setPools(); strength 0 puts it out. */
  move(i, x, z, strength) { const a = this.mesh.geometry.attributes.aPool, k = i * 4; a.array[k] = x; a.array[k + 1] = z; a.array[k + 3] = strength; a.clearUpdateRanges(); a.addUpdateRange(this.first, this.moving); a.needsUpdate = true; }
  /** Says which pools may move, so that only their part is written anew. */
  loosen(first, count) { this.first = first * 4; this.moving = count * 4; }

  /** @param {{x:number, z:number, reach:number, color:THREE.Color, phase:number, period:number, strength:number}[]} pools */
  setPools(pools) {
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); }
    const g = new THREE.InstancedBufferGeometry(), put = (name, n, f) => g.setAttribute(name, new THREE.InstancedBufferAttribute(Float32Array.from(pools.flatMap(f)), n));
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    put('aPool', 4, (p) => [p.x, p.z, p.reach, p.strength]); put('aLight', 4, (p) => [p.color.r, p.color.g, p.color.b, p.phase]); put('aPeriod', 1, (p) => [p.period]);
    g.instanceCount = pools.length;
    this.mesh = new THREE.Mesh(g, this.material); this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  /** Call once per frame, before the scene is drawn, with the visitor's place. Free by day. */
  render(renderer, { x, z }) {
    if (!this.mesh || shared.uGlow.value <= 0.003) return;
    const step = ACROSS / this.target.width; shared.uGlowAt.value.set(Math.round(x / step) * step, Math.round(z / step) * step); // whole texels, or the light would shimmer
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target); renderer.clear(); renderer.render(this.scene, this.camera); renderer.setRenderTarget(before);
  }
}
