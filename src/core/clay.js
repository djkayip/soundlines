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
    outgoingLight += pigment * beam * ${wrap.toFixed(3)} * smoothstep(-.6, 0., facing) * (1. - smoothstep(0., .6, facing));
    if (uRimmed > .003) outgoingLight += (pigment + .12) * beam * uRimmed * 1.5 * away * away * smoothstep(.1, 1., dot(normalize(-vViewPosition), directionalLights[0].direction));
    round += beam * .35 * smoothstep(-.5, .9, facing);
  #endif
  outgoingLight += (pigment * .8 + .1 * dot(pigment, vec3(.3, .55, .15)) + .02) * round * away * away * away * ${sheen.toFixed(3)};
  outgoingLight = max(outgoingLight, 0.); // on slivers colours may run past their ends
}`;

/** vec3 facet(vec3 p): which way the face at p looks. A face smaller than a pixel has no direction; it is taken to look at the eye, or it would be drawn black. */
const FACET = /* glsl */`
vec3 facet(vec3 p){ vec3 f = cross(dFdx(p), dFdy(p)); float l = dot(f, f); return l > 1e-22 ? f / sqrt(l) : vec3(0., 0., 1.); }`;

/**
 * Call from onBeforeCompile, before other changes. With `grit` the shader must set `grit` from grain(). With `out`, for whatever
 * stands still under the sky, snow comes to lie on it and rain darkens it.
 */
export function matt(sh, { wrap = 0.14, sheen = 0.5, grit = false, out = false } = {}) {
  if (out) { sh.uniforms.uLain = shared.uWhite; sh.uniforms.uDamp = shared.uWet; sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nlyingOn(normal, vViewPosition, diffuseColor.rgb);').replace('#include <common>', `#include <common>\n${GLSL_SNOWED}`); }
  sh.uniforms.uRimmed = shared.uGold;
  sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `${nap(wrap, sheen)}\n#include <opaque_fragment>`);
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uRimmed;${FACET}`).replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
    #ifdef FLAT_SHADED
      normal = facet(vViewPosition);
    #else
      if (dot(vNormal, vNormal) < 1e-8) normal = vec3(0., 0., 1.); // asked before the division: 0/0 answers no to every question
    #endif`);
  if (grit) sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nfloat grit = .5; ${GLSL_GRAIN}`).replace('#include <roughnessmap_fragment>', ROUGH);
}
