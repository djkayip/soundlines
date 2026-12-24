import { shared } from '../core/uniforms.js';

/**
 * Morning mist lying in the valley: denser near the floor, thinning with height, so far
 * ridges float above it. It is integrated along the view ray, cyan-grey in the shade and
 * rose-gold toward the rising sun. Sky, land and lines share it, so the horizon has no seam.
 */
export const GLSL_MIST = /* glsl */`
uniform float uMist; uniform vec3 uMistCool, uMistWarm, uMistSun;
vec4 mistAlong(vec3 ray, float eye){
  float dist = length(ray), H = 52., rise = ray.y / H, start = exp(-max(eye, 0.) / H);
  float mean = abs(rise) < .001 ? start : start * (1. - exp(-clamp(rise, -8., 60.))) / rise; // average density on the way
  float a = 1. - exp(-uMist * .0036 * mean * max(dist - 45., 0.));
  float sun = max(dot(ray / max(dist, .001), uMistSun), 0.);
  return vec4(mix(uMistCool, uMistWarm, .18 + .82 * sun * sun), a);
}`;

/**
 * Haze lies in the valley and thins with height, so whatever is tall enough stands clear
 * of it: the crowns of giant trees, and Bukhansan, 9 km from Wonheung. Colours begin to pale
 * from about 200 m, and a thin layer hangs at the waist of the giants, 70 m up.
 */
export const GLSL_HAZE = /* glsl */`
float hazeAt(float density, float dist, float y){
  float f = density * dist, air = f * f + density * .3 * max(dist - 200., 0.), waist = (y - 70.) / 26.;
  return (1. - exp(-air - .26 * exp(-waist * waist) * smoothstep(250., 900., dist))) * mix(1., .36, smoothstep(60., 760., y)); }`;

/** Add haze and mist to a built-in lit material, in place of its fog. Call from onBeforeCompile. */
export function mist(sh) {
  for (const k of ['uMist', 'uMistCool', 'uMistWarm']) sh.uniforms[k] = shared[k];
  sh.uniforms.uMistSun = shared.uSunDir;
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>\n${GLSL_MIST}${GLSL_HAZE}`)
    .replace('#include <fog_fragment>', `vec3 sight = (vec4(-vViewPosition, 0.) * viewMatrix).xyz;
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, hazeAt(fogDensity, length(sight), cameraPosition.y + sight.y));
      if (uMist > .002) { vec4 veil = mistAlong(sight, cameraPosition.y); gl_FragColor.rgb = mix(gl_FragColor.rgb, veil.rgb, veil.a); }`);
}
