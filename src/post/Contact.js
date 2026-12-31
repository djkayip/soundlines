import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const vertexShader = 'in vec3 position; in vec2 uv; out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const PARS = /* glsl */`precision highp float; precision highp sampler2D; in vec2 vUv; out vec4 colour; uniform vec2 uPixel;`;

/**
 * Shade where things meet: under a trunk, in the corner of a wall, between ribs. Found from the depth of the picture at
 * half its size. The reach grows with distance, so that a ruin far off sits on the land as firmly as a pebble near by.
 */
export class Contact {
  constructor() {
    const target = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.UnsignedByteType, format: THREE.RGFormat, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
    this.rough = target(); this.smooth = target(); this.quad = new FullScreenQuad();
    const make = (uniforms, body) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader, uniforms: { uPixel: { value: new THREE.Vector2() }, ...uniforms }, fragmentShader: PARS + body });
    this.find = make({ tDepth: { value: null }, uLens: { value: new THREE.Vector4() } }, /* glsl */`
      uniform sampler2D tDepth; uniform vec4 uLens; // half the width and height of the view at 1 m, near, far
      const float FAR = 900.;
      float deep(vec2 p){ return uLens.z * uLens.w / (uLens.w - texture(tDepth, p).r * (uLens.w - uLens.z)); }
      vec3 spot(vec2 p){ float d = deep(p); return vec3((p * 2. - 1.) * uLens.xy * d, -d); }
      void main(){
        vec3 at = spot(vUv); float dist = -at.z;
        if (dist > FAR) { colour = vec4(.5, 1., 0., 1.); return; }
        // How the surface lies: of the two neighbours on each side the nearer in depth, or edges would curl.
        vec3 r = spot(vUv + vec2(uPixel.x, 0.)) - at, l = at - spot(vUv - vec2(uPixel.x, 0.)), u = spot(vUv + vec2(0., uPixel.y)) - at, d = at - spot(vUv - vec2(0., uPixel.y));
        vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
        float reach = clamp(dist * .07, .5, 16.), span = reach / dist, sum = 0., drop = 0.;
        ivec2 cell = ivec2(gl_FragCoord.xy) & 3; float turn = float((cell.x * 5 + cell.y * 9 + cell.x * cell.y * 3) & 15) / 16.;
        for (int i = 0; i < 12; i++) {
          float k = (float(i) + turn) / 12., a = (float(i) + turn) * 2.39996 + turn * 6.28318; vec2 o = vec2(cos(a), sin(a)) * k * k * span / uLens.xy * .5;
          o += sign(o) * uPixel * .75; vec3 v = spot(clamp(vUv + o, 0.001, .999)) - at; float vv = dot(v, v), fall = max(0., 1. - vv / (reach * reach));
          float h = dot(v, n), far = sqrt(vv + 1e-4); sum += max(0., h - .012 * dist * .1 - .02) / far * fall; drop += max(0., -h / far - .12) * fall;
        }
        float open = clamp(1. - sum / 12. * 2.3, 0., 1.);
        // Red: under a half it is shade, over it the light that a worn edge catches, where all around falls away.
        float edge = clamp(drop / 12. * 2.6 - .12, 0., 1.) * open; colour = vec4(mix(open * .5 + edge * .5, .5, smoothstep(FAR * .4, FAR, dist)), sqrt(min(dist / FAR, 1.)), 0., 1.);
      }`);
    this.blur = make({ tRough: { value: this.rough.texture } }, /* glsl */`
      uniform sampler2D tRough;
      void main(){ // the pattern of 4 by 4 pixels is averaged away, not across edges
        vec2 mid = texture(tRough, vUv).rg; float sum = 0., all = 0.;
        for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) { vec2 s = texture(tRough, vUv + (vec2(x, y) + .5) * uPixel).rg; float w = max(1e-3, 1. - abs(s.g - mid.g) * 30.); sum += s.r * w; all += w; }
        colour = vec4(sum / all, mid.g, 0., 1.);
      }`);
  }
  get texture() { return this.smooth.texture; }
  resize(w, h) { const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1); for (const t of [this.rough, this.smooth]) t.setSize(W, H); for (const m of [this.find, this.blur]) m.uniforms.uPixel.value.set(1 / W, 1 / H); }
  from(renderer, depth, camera) {
    const tall = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom, draw = (material, target) => { this.quad.material = material; renderer.setRenderTarget(target); this.quad.render(renderer); };
    this.find.uniforms.tDepth.value = depth; this.find.uniforms.uLens.value.set(tall * camera.aspect, tall, camera.near, camera.far);
    draw(this.find, this.rough); draw(this.blur, this.smooth);
  }
}
