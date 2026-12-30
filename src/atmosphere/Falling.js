import * as THREE from 'three';
import { quality } from '../core/quality.js';
import { RNG } from '../core/prng.js';
import { shared } from '../core/uniforms.js';
import { GLSL_GLOW } from './GlowField.js';

const MOST = 14000, NEAR = [38, 28, 38], FAR = 2.6; // drops and flakes; the box round the eye they fall in, and how much wider the box of every third is
const RAIN = 9, SNOW = 1.5;                         // m/s, as in life

/**
 * Rain and snow round the visitor. Rain is drawn as taut threads of light, all parallel, like the soundlines stood on end;
 * snow as small six-sided plates that tumble as they sink. Both hang in a box that goes along with the eye and wraps
 * round. Threads and flakes stretch along the way they pass the *moving* eye, so one flies into them; near glowing
 * trees they take their colour. One draw call for each, and none in dry weather.
 */
export class Falling extends THREE.Group {
  constructor() {
    super();
    this.name = 'falling'; this.shown = true;
    const rng = new RNG(2017), most = Math.round(MOST * quality.sprouts), rand = new Float32Array(most * 4).map(() => rng.next());
    const make = (snow) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
      g.setAttribute('aRand', new THREE.InstancedBufferAttribute(rand, 4)); g.instanceCount = 0;
      const mesh = new THREE.Mesh(g, material(snow)); mesh.frustumCulled = false; mesh.renderOrder = 12; mesh.visible = false;
      mesh.most = most; this.add(mesh); return mesh;
    };
    this.rain = make(false); this.snow = make(true); this.last = null; this.speed = new THREE.Vector3();
  }

  update(dt, camera) {
    if (this.last && dt > 0) { way.copy(camera.position).sub(this.last).divideScalar(dt); if (way.lengthSq() < 260 ** 2) this.speed.lerp(way, 1 - Math.exp(-dt * 9)); }
    (this.last ??= new THREE.Vector3()).copy(camera.position);
    const wind = shared.uWind.value, [wx, wz] = shared.uWindDir.value;
    for (const [mesh, share, fall, push] of [[this.rain, shared.uRain.value, RAIN, 2.6], [this.snow, shared.uSnow.value, SNOW, 1.3]]) {
      mesh.visible = this.shown && share > 0.01; if (!mesh.visible) continue;
      const u = mesh.material.uniforms; mesh.geometry.instanceCount = Math.ceil(mesh.most * Math.min(1, 0.12 + 0.88 * share));
      const v = u.uWay.value.set(wx * wind * push, -fall, wz * wind * push);
      for (const k of ['x', 'y', 'z']) u.uGone.value[k] = (u.uGone.value[k] + v[k] * dt) % (NEAR[k === 'y' ? 1 : 0] * FAR * 5); // both boxes repeat evenly in that
      u.uEye.value.copy(this.speed); u.uShare.value = Math.min(1, share * 3);
    }
  }
}
const way = new THREE.Vector3();

const material = (snow) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, defines: snow ? { SNOW: 1 } : {},
  uniforms: { uTime: shared.uTime, uGone: { value: new THREE.Vector3() }, uWay: { value: new THREE.Vector3() }, uEye: { value: new THREE.Vector3() }, uShare: { value: 1 }, uTop: shared.uTop, uKey: shared.uKey, uSky: shared.uSky, uHaze: shared.uHaze, uGlow: shared.uGlow, uGlowMap: shared.uGlowMap, uGlowAt: shared.uGlowAt, uMist: shared.uMist, uFill: shared.uFill },
  vertexShader: /* glsl */`
    attribute vec4 aRand; uniform float uTime, uGlow, uShare, uMist, uFill; uniform vec3 uGone, uWay, uEye, uTop, uKey, uSky[6], uHaze; ${GLSL_GLOW}
    varying vec2 vQ; varying vec4 vTone; varying vec3 vTurn;
    void main(){
      float wide = mod(float(gl_InstanceID), 3.) < .5 ? ${FAR.toFixed(1)} : 1.; vec3 box = vec3(${NEAR.map((v) => v.toFixed(1)).join(', ')}) * wide;
      float own = .8 + .4 * aRand.w; vec3 p = aRand.xyz * box + uGone * vec3(1., 1., 1.);
      #ifdef SNOW
        float a = uTime * (.5 + aRand.y) + aRand.x * 40.; p += vec3(sin(a) * .7 + sin(a * .37 + 2.) * 1.1, cos(a * .8) * .25, cos(a * .9 + aRand.z * 9.) * .7);
      #endif
      vec3 low = cameraPosition - box * .5; p = low + mod(p - low, box);
      vec3 pass = uWay * own - uEye; float haste = length(pass);
      #ifdef SNOW
        float size = mix(.014, .036, aRand.w * aRand.w) * (wide > 1. ? 1.9 : 1.), far = min(max(0., haste * .009 - size), 1.1);
      #else
        float size = mix(.0035, .007, aRand.w), far = min(haste * .1, 3.6) * (.6 + .8 * aRand.x) * (wide > 1. ? 1.7 : 1.);
      #endif
      vec4 va = viewMatrix * vec4(p, 1.), vb = viewMatrix * vec4(p + pass / max(haste, .01) * far, 1.);
      float deep = -va.z; vec2 way2 = vb.xy / max(-vb.z, .05) - va.xy / max(-va.z, .05); float long2 = length(way2); way2 = long2 > 1e-5 ? way2 / long2 : vec2(0., 1.);
      float slim = 1. / (1. + far * ${snow ? '3.2' : '.12'}); // what rushes past is drawn out into a finer thread
      size *= slim; float w = max(size, deep * ${snow ? '.0017' : '.00085'}), thin = size / w;
      vec4 at = mix(va, vb, position.x); at.xy += vec2(-way2.y, way2.x) * position.y * w + way2 * (position.x * 2. - 1.) * w;
      vQ = vec2(position.x * 2. - 1., position.y); vTurn = vec3(aRand.x * 6.28 + uTime * (aRand.y - .5) * 5., far / w, uTime * (1. + 3. * aRand.z) + aRand.y * 40.);
      float reach = box.x * .5, seen = mix(1., slim, .45) * smoothstep(.35, 1.6, deep) * (1. - smoothstep(reach * .55, reach * .98, length(p - cameraPosition)));
      #ifdef SNOW
        vec3 tone = uTop * 1.05 + uKey * .35 + uHaze * .1; float a0 = min(1., thin * 1.6 + .25) * .95;
      #else
        vec3 tone = (mix(uSky[1], uSky[2], .5) * 1.35 + uKey * .15) * (1. + .2 * aRand.x); float a0 = min(1., thin * 1.4 + .25) * .62;
      #endif
      tone += glowLight(p, vec3(0., 1., 0.)) * uGlow * ${snow ? '1.3' : '1.7'};
      vTone = vec4(tone, a0 * seen * uShare * step(.3, deep));
      gl_Position = vTone.a < .004 ? vec4(2., 2., 2., 1.) : projectionMatrix * at;
    }`,
  fragmentShader: snow ? /* glsl */`
    varying vec2 vQ; varying vec4 vTone; varying vec3 vTurn;
    void main(){
      // A plate with six sides and six spokes, turning and tumbling; drawn out it becomes a thread.
      float stretch = 1. + vTurn.y * .5; vec2 q = vec2(vQ.x * stretch, vQ.y); q.x = sign(q.x) * max(0., abs(q.x) - (stretch - 1.)); 
      float c = cos(vTurn.x), s = sin(vTurn.x); vec2 e = mat2(c, s, -s, c) * q; float tip = .42 + .58 * abs(cos(vTurn.z)); if (vTurn.y < 1.) e.y /= tip;
      float r = length(e), a = atan(e.y, e.x), six = cos(mod(a + .5236, 1.0472) - .5236) * r, soft = max(fwidth(six), .02);
      float plate = 1. - smoothstep(.84 - soft, .84 + soft, six); if (plate < .01) discard;
      float spoke = abs(sin(mod(a, 1.0472))) * r, detail = 1. - smoothstep(.05, .22, soft);
      float drawn = mix(.92, .62 + .38 * max(1. - smoothstep(.05, .05 + soft * 1.5, min(spoke, abs(.866 * r - spoke))), smoothstep(.6, .72, six)), detail);
      gl_FragColor = vec4(vTone.rgb * (.8 + .35 * tip) * (.85 + .15 * drawn), vTone.a * plate * drawn);
    }` : /* glsl */`
    varying vec2 vQ; varying vec4 vTone;
    void main(){ float a = (1. - smoothstep(.2, 1., abs(vQ.y))) * smoothstep(-1., -.2, vQ.x) * (1. - smoothstep(.75, 1., vQ.x)); gl_FragColor = vec4(vTone.rgb * (1. + .5 * smoothstep(.4, .9, vQ.x)), vTone.a * a); }`,
});
