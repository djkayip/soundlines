import * as THREE from 'three';
import { quality } from './quality.js';
import { shared } from './uniforms.js';
import { GLSL_SNOWED } from '../weather/lying.js';

/**
 * Everything solid is matt: fired clay, plaster, soft plastic. No gloss anywhere, or it looks like an old game.
 * Phones leave out the last few hundredths of light that a rough surface mirrors, which cost much and show little;
 * light from all round (Ambience), the wrap and the nap below are the same on both.
 */
export const clay = ({ roughness, ...rest }) => (quality.mirror ? new THREE.MeshStandardMaterial({ metalness: 0, roughness, ...rest }) : new THREE.MeshLambertMaterial(rest));

/** float grain(vec3 metres, float px): the finest unevenness of clay, 0..1 round .5, only for whoever stands close. */
export const GLSL_GRAIN = /* glsl */`
float grHash(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float grNoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec2 e = vec2(0., 1.);
  return mix(mix(mix(grHash(i), grHash(i + e.yxx), f.x), mix(grHash(i + e.xyx), grHash(i + e.yyx), f.x), f.y), mix(mix(grHash(i + e.xxy), grHash(i + e.yxy), f.x), mix(grHash(i + e.xyy), grHash(i + e.yyy), f.x), f.y), f.z); }
float grain(vec3 p, float px){
  if (px > .03) return .5;
  float g = .5 + (grNoise(p * 24.) - .5) * .5 * (1. - smoothstep(.01, .03, px));
  if (px < .006) g += (grNoise(p * 130.) - .5) * .5 * (1. - smoothstep(.002, .006, px));
  return g;
}`;

/**
 * What hands leave on clay: broad swells, the hollows of palm and thumb, and a nap as of felt, each at its true size and gone
 * before it is smaller than a pixel. They turn the light (`normal`) and let the pigment lie unevenly, thicker in the hollows,
 * in a deeper colour of its own and never a greyer one, or it looks stained. Sizes too small to be seen are not worked out.
 */
const RELIEF = (at, much) => /* glsl */`{
  vec3 body = ${at}, eyeX = dFdx(-vViewPosition), eyeY = dFdy(-vViewPosition); float wide = max(length(eyeX), length(eyeY));
  if (wide < 1.) {
    float high = pressed, lies = 0., k = 1. - smoothstep(.35, 1., wide), a = grNoise(body * .28 + 3.7) - .5; high += a * .42 * k; lies += a * .9 * k;
    if (wide < .16) { k = 1. - smoothstep(.05, .16, wide); a = grNoise(body * vec3(1.1, 1.9, 1.1)) - .5; high += a * .045 * k; lies += a * .22 * k; }
    if (wide < .035) { k = 1. - smoothstep(.012, .035, wide); a = grNoise(body * 9.) - .5; high += a * .006 * k; lies += a * .16 * k; }
    if (wide < .006) { k = 1. - smoothstep(.002, .006, wide); a = grNoise(body * vec3(70., 46., 70.)) - .5; high += a * .0016 * k; lies += a * .3 * k; }
    vec3 one = cross(eyeY, normal), two = cross(normal, eyeX); float det = dot(eyeX, one);
    vec3 lean = sign(det) * (dFdx(high) * one + dFdy(high) * two), turned = abs(det) * normal - lean * ${much}; float l = dot(turned, turned);
    if (l > 1e-20) normal = turned / sqrt(l);
    vec3 laid = max(diffuseColor.rgb, 0.); float full = max(laid.r, max(laid.g, laid.b)) + .02;
    diffuseColor.rgb = laid * mix(vec3(1.), laid / full, clamp(-lies * 1.3, 0., .5)) * (1. + lies * .26);
  }
}`;

/** To follow the roughness; `grit` must have been set. */
const ROUGH = '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (grit - .5) * .12, .7, 1.);';

/**
 * Light as it lies on chalk, added before `#include <opaque_fragment>`.
 * `wrap`: it reaches softly round the edge of the lit side. `nap`: edges turned away from the eye are paler, as on
 * velvet or plaster dust, by as much light as there is, so that nothing shines in the dark.
 */
const nap = (wrap, sheen) => /* glsl */`{
  // In the golden hour a sun behind things draws their edges with light.
  vec3 pigment = max(diffuseColor.rgb, 0.); float away = 1. - abs(dot(normal, normalize(vViewPosition)));
  vec3 round = irradiance * RECIPROCAL_PI;
  #if NUM_DIR_LIGHTS > 0
    float facing = dot(normal, directionalLights[0].direction); vec3 beam = directionalLights[0].color * RECIPROCAL_PI;
    // Where light goes over into shade it has passed through a little of the stuff, and comes out in its deepest colour.
    vec3 steeped = pigment * pigment / (max(pigment.r, max(pigment.g, pigment.b)) + .04);
    outgoingLight += steeped * beam * .3 * smoothstep(-.45, .02, facing) * (1. - smoothstep(.05, .6, facing));
    outgoingLight += pigment * beam * ${wrap.toFixed(3)} * smoothstep(-.6, 0., facing) * (1. - smoothstep(0., .6, facing));
    if (uRimmed > .003) outgoingLight += (pigment + .12) * beam * uRimmed * 1.5 * away * away * smoothstep(.1, 1., dot(normalize(-vViewPosition), directionalLights[0].direction));
    round += beam * .35 * smoothstep(-.5, .9, facing);
  #endif
  outgoingLight += (pigment * .8 + .1 * dot(pigment, vec3(.3, .55, .15)) + .02) * round * away * away * away * ${sheen.toFixed(3)};
  outgoingLight = max(outgoingLight, 0.); // on slivers colours may run past their ends
}`;

/**
 * The form, modelled as on a figure of soft vinyl: nothing is drawn on it, and yet it is round. From the lit side to the shaded
 * one the colour glides without a step, white into lavender and every other hue into a deeper one of its own, never into grey;
 * lowest down the light of the ground comes back; and all along the outline lies a soft seam of light. Laid over the finished
 * light, so that it holds in cast shadow and against any fill. `much`: 0 to 1. After dark things shine by themselves, and it fades.
 */
const form = (much) => /* glsl */`{
  vec3 paint = max(diffuseColor.rgb, 0.); float most = max(paint.r, max(paint.g, paint.b)) + .01, least = min(paint.r, min(paint.g, paint.b)), day = ${much.toFixed(2)} * (1. - .8 * uDusk);
  vec3 eye = normalize(vViewPosition), sky = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz); float over = dot(normal, sky), away = 1. - clamp(abs(dot(normal, eye)), 0., 1.), turn = over;
  #if NUM_DIR_LIGHTS > 0
    turn = dot(normal, normalize(directionalLights[0].direction + sky * .45));
  #endif
  float white = smoothstep(.45, .85, (least + .01) / most), dim = smoothstep(.95, -.5, turn), low = smoothstep(-.15, -.95, over);
  vec3 own = pow(paint / most, vec3(.7)) * vec3(.82, .62, .74), deep = mix(own, vec3(.52, .46, .82), white);
  vec3 lit = gl_FragColor.rgb; float light = dot(lit, vec3(.3, .55, .15));
  lit *= mix(vec3(1.), deep, dim * day) * (1. - .16 * white * day); // white keeps a little back, or it has no room to glide in
  lit += light * mix(paint / most, vec3(1.), .35) * vec3(.34, .62, .42) * low * .5 * day;
  lit += (light * .55 + .03) * mix(paint / most, vec3(.86, .8, 1.12), .6) * pow(away, 3.2) * .9 * day * (1. - smoothstep(.45, 1.3, light));
  gl_FragColor.rgb = lit;
}`;

/** vec3 facet(vec3 p): which way the face at p looks. A face smaller than a pixel has no direction; it is taken to look at the eye, or it would be drawn black. */
const FACET = /* glsl */`
vec3 facet(vec3 p){ vec3 f = cross(dFdx(p), dFdy(p)); float l = dot(f, f); return l > 1e-22 ? f / sqrt(l) : vec3(0., 0., 1.); }`;

/**
 * Call from onBeforeCompile, before other changes. With `grit` the shader must set `grit` from grain(). With `out`, for whatever
 * stands still under the sky, snow comes to lie on it and rain darkens it. `relief`: GLSL for the place on the body, in metres,
 * that moves with it, for the marks of hands; `much`: how strongly they turn the light.
 * A shader may set `pressed` before, metres by which its own marks stand out. `round`: how much of form() is laid over it.
 */
export function matt(sh, { wrap = 0.14, sheen = 0.5, grit = false, out = false, relief = null, much = 1, round = 0 } = {}) {
  if (out) { sh.uniforms.uLain = shared.uWhite; sh.uniforms.uDamp = shared.uWet; sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nlyingOn(normal, vViewPosition, diffuseColor.rgb);').replace('#include <common>', `#include <common>\n${GLSL_SNOWED}`); }
  if (relief) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${RELIEF(relief, much.toFixed(2))}`);
  if (round) { sh.uniforms.uDusk = shared.uGlow; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uDusk;').replace('#include <tonemapping_fragment>', `${form(round)}\n#include <tonemapping_fragment>`); }
  sh.uniforms.uRimmed = shared.uGold;
  sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `${nap(wrap, sheen)}\n#include <opaque_fragment>`);
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uRimmed;${FACET}`).replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
    #ifdef FLAT_SHADED
      normal = facet(vViewPosition);
    #else
      if (dot(vNormal, vNormal) < 1e-8) normal = vec3(0., 0., 1.); // asked before the division: 0/0 answers no to every question
    #endif`);
  if (grit || relief) sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nfloat grit = .5, pressed = 0.; ${GLSL_GRAIN}`);
  if (grit) sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', ROUGH);
}
