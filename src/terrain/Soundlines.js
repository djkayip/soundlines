import * as THREE from 'three';
import { GLSL_MIST, MIST_UNIFORMS } from '../atmosphere/mist.js';
import { addLevels, drawList, sealed } from '../core/drawList.js';
import { shared } from '../core/uniforms.js';
import { GLSL_NOISE } from '../core/noise.js';
import { GLSL_DROPS } from '../weather/lying.js';
import { GLSL_GLOW } from '../atmosphere/GlowField.js';
import { C, glslVec3 } from '../core/color.js';

const TINT = { road: '#ffffff', rail: '#fff3ea' };
const LOST = 2.8; // share of haze (distance x density) that hides a line

/**
 * Roads and rail of one region drawn as bundles of luminous parallel strands; a road's bundle is as wide as the road.
 * Streams are something else: a glassy surface that holds the sky, crossed by ripples. One draw call for each kind.
 */
export class Soundlines extends THREE.Group {
  /** @param {object} parts  from lineParts.js */
  constructor(parts) {
    super();
    this.name = 'soundlines';
    this.kinds = {}; this.fog = 0;
    for (const [kind, list] of Object.entries(parts)) {
      if (!list.length) continue;
      const sum = (f) => list.reduce((n, p) => n + f(p), 0), mesh = (this.kinds[kind] = new THREE.BatchedMesh(list.length, sum((p) => p.run.length), sum((p) => p.idx.length), (materials[kind] ??= kind === 'water' ? createWaterMaterial() : createLineMaterial(TINT[kind]))));
      const items = list.map((p) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(p.pos, 3));
        g.setAttribute('aSide', new THREE.BufferAttribute(p.side, 4, true)); g.setAttribute('aRun', new THREE.BufferAttribute(p.run, 1)); g.setAttribute('aData', new THREE.BufferAttribute(p.data, 2, true));
        g.setIndex(new THREE.BufferAttribute(p.idx, 1)); g.userData.levels = p.levels;
        const sphere = new THREE.Box3().setFromArray(p.pos).expandByScalar(4).getBoundingSphere(new THREE.Sphere()), { geometryId, levels } = addLevels(mesh, g);
        return { id: mesh.addInstance(geometryId), levels, sphere };
      });
      sealed(mesh).renderOrder = 3;
      mesh.onBeforeRender = (renderer, scene, camera) => drawList(mesh, items, renderer, camera, { skip: ({ sphere }, away) => (away - sphere.radius) * this.fog > LOST });
      this.add(mesh);
    }
  }

  dispose() { for (const mesh of Object.values(this.kinds)) mesh.dispose(); }
}
const materials = {}; // the same for all regions

function createLineMaterial(tint) {
  return new THREE.ShaderMaterial({
    transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: { uTint: { value: new THREE.Color(tint) }, uTime: shared.uTime, uHaze: shared.uHaze, uFogDensity: shared.uFogDensity, uLine: shared.uLine, uWhite: shared.uWhite, ...MIST_UNIFORMS },
    vertexShader: /* glsl */`
      attribute vec4 aSide; attribute float aRun; attribute vec2 aData; // direction, half width and place across; metres along; seed, fade
      varying vec4 vData; varying float vFade, vFog, vCore; varying vec3 vRay; uniform float uFogDensity;
      void main(){
        vec4 mv = viewMatrix * vec4(position, 1.);
        // Hold a minimum on-screen width; trade the difference for opacity.
        float want = aSide.z, w = max(want, -mv.z * .0017);
        vFade = clamp(want / w, .4, 1.);
        // Light spreads about a metre from each strand, and a few pixels at any distance.
        float reach = w + .9 + min(-mv.z, 900.) * .003; vCore = w / reach;
        vec3 p = position + vec3(aSide.x, 0., aSide.y) * reach;
        p.y += clamp(-mv.z * .0035, 0., 5.); // keeps distant strands clear of the ground, both being drawn from fewer points there
        mv = viewMatrix * vec4(p, 1.);
        float f = uFogDensity * .75 * length(mv.xyz); vFog = 1. - exp(-f * f);
        vRay = p - cameraPosition;
        vData = vec4(aRun, aSide.w, aData);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying vec4 vData; varying float vFade, vFog, vCore; varying vec3 vRay; uniform float uTime, uWhite; uniform vec3 uTint, uHaze, uLine; ${GLSL_MIST}
      void main(){
        float s = vData.x, seed = vData.z, e = abs(vData.y);
        if (seed < 0.) { // the light around the bundle, breathing slowly along it
          float lit = 1. - smoothstep(-seed * .35, 1., e), breath = .8 + .3 * sin(s * .009 - uTime * .7);
          vec3 glow = mix(uTint * uLine * vec3(.2, .95, 1.05), airTone(uHaze, vRay), vFog);
          if (uMist > .002) { vec4 veil = mistAlong(vRay, cameraPosition.y); glow = mix(glow, veil.rgb, veil.a * mix(.85, 1., smoothstep(1.1, 2., uMist))); }
          float a = lit * lit * .17 * breath * vData.w * (1. - .4 * vFog);
          gl_FragColor = vec4(glow * a, a * .35); // mostly added to the ground, as light is, and hardly covering it return;
        }
        float rim = max(fwidth(vData.y) * 1.5, vCore * .12), edge = 1. - smoothstep(vCore - rim, vCore, e), spill = max(0., 1. - (e - vCore) / (1. - vCore)); spill *= spill * spill;
        // Pulses travel along each strand at its own tempo: the "sound" in soundline.
        float pulse = pow(.5 + .5 * sin(s * .021 - uTime * (1.3 + seed) + seed * 40.), 10.);
        float hum = .82 + .18 * sin(s * .11 + seed * 90. + vData.y * 2. - uTime * 2.);
        vec3 col = uTint * uLine * mix(vec3(1.), ${glslVec3(C('#1fc4d2'))}, smoothstep(.12, .6, uWhite)) * (.98 + pulse * .95); // white on white would be lost: on snow they are the turquoise of the ground, thawed free
        col = mix(col, airTone(uHaze, vRay) * 1.25, vFog);
        if (uMist > .002) { vec4 veil = mistAlong(vRay, cameraPosition.y); col = mix(col, veil.rgb * 1.12, veil.a * mix(.85, 1., smoothstep(1.1, 2., uMist))); } // the lines stay readable
        float a = vFade * hum * vData.w * (.8 + .2 * pulse), halo = spill * (1. - edge) * a * (.25 + .3 * pulse);
        gl_FragColor = vec4(col * a * edge + col * vec3(.55, 1., 1.05) * halo, a * edge + halo * .3);
      }`,
  });
}

/**
 * Water holds the sky: pink and gold low down, aqua from above. Bow-shaped ripples of 7 m, 2.2 m
 * and 60 cm run down it, each left out before it is smaller than a pixel, and its banks wander.
 */
function createWaterMaterial() {
  const uniforms = { uRain: shared.uRain, uTime: shared.uTime, uHaze: shared.uHaze, uFogDensity: shared.uFogDensity, uLine: shared.uLine, uFill: shared.uFill, uSky: shared.uSky, uGlow: shared.uGlow, uGlowMap: shared.uGlowMap, uGlowAt: shared.uGlowAt, ...MIST_UNIFORMS };
  return new THREE.ShaderMaterial({
    transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, uniforms,
    vertexShader: /* glsl */`
      attribute vec4 aSide; attribute float aRun; attribute vec2 aData; // downstream direction, place across; metres along; half width / 40, fade
      varying vec4 vData; varying vec2 vDown; varying vec3 vAt;
      void main(){
        vec3 p = position; p.y += clamp(length(p - cameraPosition) * .0035, 0., 5.);
        vData = vec4(aRun, aSide.w, aData.x * 40., aData.y); vDown = aSide.xy; vAt = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: /* glsl */`
      varying vec4 vData; varying vec2 vDown; varying vec3 vAt;
      uniform float uTime, uFogDensity, uFill, uGlow, uRain; uniform vec3 uHaze, uLine, uSky[6]; ${GLSL_NOISE} ${GLSL_DROPS} ${GLSL_GLOW} ${GLSL_MIST}
      /** x = crest, y = slope of a train of bow-shaped ripples "size" metres apart; broken into short arcs. */
      vec2 train(vec2 q, float size, float speed, float px) {
        float seen = 1. - smoothstep(.18, .5, px / size); if (seen < .01) return vec2(0.);
        float w = (q.x - uTime * speed + q.y * q.y / (size * 3.) + slNoise(q / size * vec2(.3, .8)) * size * 2.4) * 6.2832 / size;
        float broken = smoothstep(.5, .74, slNoise(vec2((q.x - uTime * speed * .6) * .5, q.y * 1.5) / size + size));
        return vec2(pow(.5 + .5 * sin(w), 14.) * broken, cos(w) * (.3 + .7 * broken)) * seen;
      }
      void main(){
        float s = vData.x, half_ = vData.z, u = vData.y, e = abs(u), side = sign(u) * 31.;
        float bank = (.5 + .5 * slNoise(vec2(s * .04, side)) - .1 * slNoise(vec2(s * .31, side + 9.))) * smoothstep(0., .7, vData.w);
        float soft = max(fwidth(u) * 1.2, .5 / half_), inside = 1. - smoothstep(bank - soft, bank, e);
        if (inside < .004) discard;
        vec3 ray = vAt - cameraPosition; float dist = length(ray), px = max(fwidth(s), fwidth(u) * half_); vec3 V = -ray / dist;
        vec2 q = vec2(s, u * half_), a = train(q, 7., 1.7, px), b = train(q + 40., 2.2, 1.1, px), c = train(q + 90., .6, .6, px);
        float tilt = a.y * .1 + b.y * .09 + c.y * .06, struck = uRain > .01 ? drops(vAt.xz, px, uTime, uRain) : 0.; tilt += struck * .3;
        vec3 n = normalize(vec3(vDown.x * tilt, 1., vDown.y * tilt)), R = reflect(-V, n);
        float up = clamp(R.y, 0., 1.) * 4.99, facing = max(dot(V, n), 0.); int k = int(up);
        vec3 sky = mix(uSky[k], uSky[k + 1], fract(up)), deep = ${glslVec3(C('#22b9d2'))} * (.04 + .96 * uFill);
        vec3 col = mix(deep, sky, .16 + .74 * pow(1. - facing, 2.6));
        col += glowLight(vAt, vec3(0., 1., 0.)) * .5;
        float calm = 1. - smoothstep(.45, .95, e / bank), crest = (a.x * .7 + b.x * .55 + c.x * .4) * calm, brim = (.25 + .75 * slNoise(vec2(s * .05, side + 50.))) * smoothstep(bank - soft - max(.35, px * 1.2) / half_, bank - soft, e);
        col += uLine * ${glslVec3(C('#aef3ff'))} * (crest * .9 + max(struck, 0.) * .8 + brim * .38 + .16 * uGlow * (1. - e * e));
        float f = uFogDensity * .75 * dist; col = mix(col, airTone(uHaze, ray), 1. - exp(-f * f));
        if (uMist > .002) { vec4 veil = mistAlong(ray, cameraPosition.y); col = mix(col, veil.rgb, veil.a); }
        float cover = inside * (.8 + .2 * min(1., crest + brim));
        gl_FragColor = vec4(col * cover, cover);
      }`,
  });
}
