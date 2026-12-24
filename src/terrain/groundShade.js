import { C, glslVec3 } from '../core/color.js';

const STOPS = [
  [0.0, '#9fe3cd'], [0.045, '#c4dfba'], [0.085, '#7fdcc0'], [0.13, '#1fd2c4'],
  [0.19, '#00bcc8'], [0.27, '#0592c6'], [0.36, '#0a66b8'], [0.52, '#0a48a4'], [0.8, '#083a90'],
].map(([t, h]) => [t, glslVec3(C(h))]);
const RAMP = STOPS.slice(1).map(([t, c], i) => `c = mix(c, ${c}, smoothstep(${STOPS[i][0].toFixed(3)}, ${t.toFixed(3)}, s));`).join('\n');

/** Shared uniforms the function below reads. */
export const GROUND_UNIFORMS = ['uLightDir', 'uKeyed', 'uGround', 'uShade', 'uFill', 'uGlow', 'uGlowMap'];

/**
 * The colour of the valley floor, for the terrain and for the earth drifted against ruins.
 * It is set by how steeply we look at it: cobalt underfoot, turquoise in the middle
 * distance, mint and cream at grazing angles. From the air, that is cross-faded to a
 * map-like gradient driven by height and noise. `lit` is the sunlight reaching the point,
 * shadow included: it tints rather than darkens. Needs GLSL_NOISE and GLSL_GLOW.
 */
export const GLSL_GROUND = /* glsl */`
uniform float uKeyed; uniform vec3 uLightDir, uGround, uShade;
vec3 groundRamp(float s){ vec3 c = ${STOPS[0][1]}; ${RAMP} return c; }
vec3 groundShade(vec3 at, vec3 n, float lit) {
  vec3 V = cameraPosition - at; float dist = length(V); V /= dist;
  float broad = slFbm(at.xz * .006), silk = slFbm(vec2(at.x * .012 + at.z * .03, at.z * .16 - at.x * .05));
  // View-angle term, nudged by surface tilt so undulations catch the gradient.
  float s = dot(V, normalize(mix(vec3(0,1,0), n, .75)));
  s = max(s, 0.) * (1. + (broad - .5) * .7) + (broad - .5) * .05 * smoothstep(.02, .15, s);
  // Aerial term: low ground is deep, rises turn turquoise.
  float air = clamp(.40 - at.y * .0036 + (broad - .5) * .62, .07, .7);
  s = mix(s, air, smoothstep(35., 190., cameraPosition.y - at.y) * smoothstep(.05, .3, V.y));
  vec3 grad = groundRamp(s) * (.93 + .14 * silk);
  float k = mix(1., smoothstep(.05, .85, lit), uKeyed);
  vec3 c = grad * uGround * mix(uShade, vec3(1.), k);
  // Soft moving sheen, strongest at grazing angles.
  vec3 H = normalize(V + uLightDir);
  float sheen = pow(max(dot(normalize(n + vec3(silk - .5, 0., broad - .5) * .35), H), 0.), 42.);
  c += vec3(.35, .5, .5) * sheen * k * .5 * (.3 + .7 * uFill) * uKeyed; // gone while sun and moon change over
  // Light spilled by glowing trees, broken up by the silk of the surface.
  if (uGlow > .003) c += glowLight(at, normalize(n * vec3(2.2, 1., 2.2))) * uGlow * (.5 + .8 * silk);
  return c;
}`;

/** Sunlight at this fragment, recovered from a finished Lambert pass. */
export const GLSL_LIT = 'reflectedLight.directDiffuse.g / max(max(diffuseColor.g, 1e-3) * directionalLights[0].color.g * RECIPROCAL_PI * max(uLightDir.y, .15) * 1.13, 1e-5)';
