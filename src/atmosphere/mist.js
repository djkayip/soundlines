import { shared } from '../core/uniforms.js';
import { ACROSS } from './GlowField.js';

/**
 * Morning mist, and real fog, lying in the valley: denser near the floor, thinning with height, so far
 * ridges float above it. Seen from above, fog is a sea with long swells, out of which giants and Bukhansan rise;
 * at night it takes the colours of the trees that glow in it. It is integrated along the view ray, cyan-grey in the shade and
 * rose-gold toward the rising sun. Sky, land and lines share it, so the horizon has no seam.
 */
export const MIST_UNIFORMS = { uMist: shared.uMist, uMistCool: shared.uMistCool, uMistWarm: shared.uMistWarm, uMistTall: shared.uMistTall, uMistSun: shared.uSunDir, uMistDrift: shared.uDrift, uMistGlow: shared.uGlow, uMistMap: shared.uGlowMap, uMistAt: shared.uGlowAt, uAirNear: shared.uAirNear, uAirSun: shared.uAirSun, uAirGold: shared.uGold };
export const GLSL_MIST = /* glsl */`
uniform sampler2D uMistMap; uniform vec2 uMistAt; uniform float uMistGlow; uniform float uMist, uMistTall, uMistDrift; uniform vec3 uMistCool, uMistWarm, uMistSun;
uniform vec3 uAirNear, uAirSun; uniform float uAirGold;
/** How much the air this way is lit by a sun behind it: broad, strongest low down. */
float airSun(vec3 way){ float s = max(dot(way, uMistSun), 0.); return s * s * s * (.22 + .6 * uAirGold) * smoothstep(-.12, .05, uMistSun.y); }
/** The colour of the air: cool some hundred metres off, that of the horizon far away, and golden towards a low sun. */
vec3 airTone(vec3 haze, vec3 ray){ float d = length(ray); return mix(mix(uAirNear, haze, smoothstep(350., 2600., d)), uAirSun, airSun(ray / max(d, .001))); }
float miHash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float miNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(miHash(i), miHash(i + vec2(1., 0.)), f.x), mix(miHash(i + vec2(0., 1.)), miHash(i + vec2(1., 1.)), f.x), f.y); }
vec3 mistGlow(vec3 p){ vec2 uv = (p.xz - uMistAt) / ${ACROSS.toFixed(1)} + .5, rim = 1. - smoothstep(.42, .5, abs(uv - .5)); return texture2D(uMistMap, uv).rgb * rim.x * rim.y * exp(-max(p.y, 0.) / 62.); }
vec4 mistAlong(vec3 ray, float eye){
  float dist = length(ray), H = uMistTall, rise = ray.y / H, start = exp(-max(eye, 0.) / H);
  float mean = abs(rise) < .001 ? start : start * (1. - exp(-clamp(rise, -8., 60.))) / rise; // average density on the way
  float thick = uMist * .0036 * mean * max(dist - 45., 0.), sun = max(dot(ray / max(dist, .001), uMistSun), 0.), swell = .5;
  float crest = H * 1.25, down = (eye - crest) / max(-ray.y, .001); // where the view goes in through the top of it
  if (uMist > 1.02 && eye > crest && ray.y < 0. && down < 1.) {
    vec2 q = (cameraPosition.xz + ray.xz * down) * .0023 + uMistDrift * vec2(.0052, -.002), e = q + (vec2(miNoise(q * .8), miNoise(q * .8 + 7.)) - .5) * 1.6;
    float far = (1. - smoothstep(1500., 6000., dist * down)) * smoothstep(1., 1.5, uMist); swell = mix(.5, miNoise(e) * .62 + (.5 + .5 * sin(e.x * 5. + e.y * 2.2)) * .22 + miNoise(e * 3.1) * .16, far * smoothstep(0., 90., eye - crest));
    thick *= .6 + 1.1 * swell;
  }
  vec3 c = mix(uMistCool, uMistWarm, clamp(.18 + .82 * sun * sun + (swell - .5) * 2.4 + smoothstep(1., 1.6, uMist) * .55 * smoothstep(-.04, .4, ray.y / max(dist, .001)), 0., 1.)) * (.78 + .44 * swell);
  if (uMistGlow > .003 && uMist > .3) { // trees shine into it
    vec3 way = ray / max(dist, .001); float reach = min(dist, 520.); vec3 a = cameraPosition + way * reach * .3, b = cameraPosition + way * reach * .85;
    c += (mistGlow(a) * .55 + mistGlow(b) * .8) * uMistGlow * smoothstep(.3, 1.6, uMist);
  }
  return vec4(c, 1. - exp(-thick));
}`;

/**
 * Haze lies in the valley and thins with height, so whatever is tall enough stands clear
 * of it: the crowns of giant trees, and Bukhansan, 9 km from Wonheung. Colours begin to pale
 * from about 160 m, most of all near the ground, so that feet are lost before crowns, and a thin layer hangs at the waist of the giants, 70 m up.
 */
export const GLSL_HAZE = /* glsl */`
float hazeAt(float density, float dist, float y){
  float f = density * dist, air = f * f + density * (.36 + .55 * exp(-max(y, 0.) / 38.)) * max(dist - 160., 0.), waist = (y - 70.) / 26.;
  return (1. - exp(-air - .26 * exp(-waist * waist) * smoothstep(250., 900., dist))) * mix(1., .36, smoothstep(60., 760., y)); }`;

/** Add haze and mist to a built-in lit material, in place of its fog. Call from onBeforeCompile. */
export function mist(sh) {
  Object.assign(sh.uniforms, MIST_UNIFORMS);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>\n${GLSL_MIST}${GLSL_HAZE}`)
    .replace('#include <fog_fragment>', `vec3 sight = (vec4(-vViewPosition, 0.) * viewMatrix).xyz;
      gl_FragColor.rgb = mix(gl_FragColor.rgb, airTone(fogColor, sight), hazeAt(fogDensity, length(sight), cameraPosition.y + sight.y));
      if (uMist > .002) { vec4 veil = mistAlong(sight, cameraPosition.y); gl_FragColor.rgb = mix(gl_FragColor.rgb, veil.rgb, veil.a); }`);
}
