import { C, glslVec3 } from '../core/color.js';

const STOPS = [
  [0.0, '#9fe3cd'], [0.045, '#c4dfba'], [0.085, '#7fdcc0'], [0.13, '#1fd2c4'],
  [0.19, '#00bcc8'], [0.27, '#0592c6'], [0.36, '#0a66b8'], [0.52, '#0a48a4'], [0.8, '#083a90'],
].map(([t, h]) => [t, glslVec3(C(h))]);
const RAMP = STOPS.slice(1).map(([t, c], i) => `c = mix(c, ${c}, smoothstep(${STOPS[i][0].toFixed(3)}, ${t.toFixed(3)}, s));`).join('\n');

/** Shared uniforms the function below reads. */
export const GROUND_UNIFORMS = ['uLightDir', 'uKeyed', 'uGround', 'uShade', 'uFill', 'uGlow', 'uGlowMap', 'uGlowAt'];

/**
 * The colour of the valley floor, for the terrain and for the earth drifted against ruins.
 * It is set by how steeply we look at it: cobalt underfoot, turquoise in the middle
 * distance, mint and cream at grazing angles. From the air, that is cross-faded to a
 * map-like gradient driven by height and noise. `lit` is the sunlight reaching the point,
 * shadow included: it tints rather than darkens. Needs GLSL_NOISE and GLSL_GLOW.
 *
 * Marks of known size tell the eye how large the land is: folds tens of metres wide, dunes
 * of 14 m, cracked plates of 13 and 2.4 m, wind ripples of 2 m and 45 cm, pebbles of 1 to 9 cm. Each fades before it
 * is smaller than `px`, the metres one pixel covers, so a new one appears as you come closer.
 */
export const GLSL_GROUND = /* glsl */`
uniform float uKeyed; uniform vec3 uLightDir, uGround, uShade;
vec3 groundRamp(float s){ vec3 c = ${STOPS[0][1]}; ${RAMP} return c; }
float slSeen(float size, float px) { return 1. - smoothstep(.16, .5, px / size); }
/** x = distance to the crack between two plates, y = which plate. */
vec2 slPlates(vec2 p) {
  vec2 i = floor(p), f = p - i; float a = 9., b = 9., id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y); float h = slHash(i + g); vec2 r = g + .1 + .8 * vec2(h, fract(h * 47.3)) - f; float d = dot(r, r);
    if (d < a) { b = a; a = d; id = fract(h * 91.7); } else if (d < b) b = d;
  }
  return vec2(sqrt(b) - sqrt(a), id);
}
/** xy = how the surface tilts, z = how much lighter or darker it is. */
vec3 groundMarks(vec2 p, float px) {
  vec3 m = vec3(0.);
  float zone = slNoise(p * .011 + 3.1), bend = slNoise(p * .05) * 6.;
  float fold = slNoise(p * vec2(.021, .034) + bend * .05), e = 2.;
  m.xy += (fold - vec2(slNoise((p + vec2(e, 0.)) * vec2(.021, .034) + bend * .05), slNoise((p + vec2(0., e)) * vec2(.021, .034) + bend * .05))) * 3.2;
  m.z += (fold - .5) * .34;
  // Ripples lie across the wind and come and go in fields.
  float sand = smoothstep(.35, .62, zone), along = dot(p, vec2(.86, .51)) + bend, big = slSeen(2.1, px) * sand, fine = slSeen(.45, px);
  float dune = slSeen(14., px) * sand;
  if (dune > .01) { float w = along * .449 + slNoise(p * .06) * 5.; m.xy += vec2(.86, .51) * cos(w) * .2 * dune; m.z += sin(w) * .1 * dune; }
  if (big > .01) { float w = along * 2.99 + slNoise(p * .4) * 2.4; m.xy += vec2(.86, .51) * cos(w) * .3 * big; m.z += sin(w) * .08 * big; }
  if (fine > .01) { float w = along * 13.96 + slNoise(p * 1.3) * 3.; m.xy += vec2(.86, .51) * cos(w) * .14 * fine * (.35 + .65 * sand); m.z += (slNoise(p * 5.) - .5) * .12 * fine; }
  // Dry plates, only between the fields of sand.
  float bare = 1. - smoothstep(.4, .54, zone), dry = bare * slSeen(1., px), wide = bare * slSeen(5., px);
  if (wide > .01) { vec2 c = slPlates(p / 13. + slNoise(p * .16) * .4); float w = .014 + px / 13.; m.z -= (1. - smoothstep(0., w, c.x)) * .34 * wide * min(1., .02 / w); m.z += (c.y - .5) * .07 * wide; }
  if (dry > .01) { vec2 c = slPlates(p / 2.4 + slNoise(p * .75) * .35); m.z -= (1. - smoothstep(.0, .035 + px / 2.4, c.x)) * .3 * dry * min(1., .035 / (px / 2.4 + .02)); m.z += (c.y - .5) * .07 * dry; }
  // Pebbles: long facetted stones, lit on one side and throwing a short shadow.
  float near = slSeen(.17, px);
  if (near > .01) for (int k = 0; k < 2; k++) {
    float size = k == 0 ? .46 : .15; vec2 q = p / size + float(k) * 5.7, i = floor(q); float h = slHash(i + 17.);
    if (h < .7) continue;
    float r = .05 + .13 * fract(h * 13.3) * fract(h * 7.1), a = h * 90.; mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
    vec2 d = q - i - .3 - .4 * vec2(fract(h * 31.1), fract(h * 77.7)), e = turn * d, s = turn * (d + uLightDir.xz * r * .8);
    float soft = px / size, in1 = max(abs(e.x) * .62, abs(e.x) * .36 + abs(e.y)), in2 = max(abs(s.x) * .62, abs(s.x) * .36 + abs(s.y));
    float on = (1. - smoothstep(r - soft, r + soft, in1)) * near;
    m.z -= .3 * (1. - on) * (1. - smoothstep(r * .75, r * 1.25 + soft, in2)) * near;
    m.xy = mix(m.xy, d / r * .5, on); m.z = mix(m.z, (fract(h * 53.) - .5) * .22, on);
  }
  return m;
}
vec3 groundShade(vec3 at, vec3 n, float lit, float px) {
  vec3 V = cameraPosition - at; float dist = length(V); V /= dist;
  vec3 marks = groundMarks(at.xz, px); marks.xy *= .08 + .92 * smoothstep(.03, .45, V.y); // calmer toward the horizon
  n = normalize(n + vec3(marks.x, 0., marks.y) * .5);
  float broad = slFbm(at.xz * .006), silk = slFbm(vec2(at.x * .012 + at.z * .03, at.z * .16 - at.x * .05));
  // View-angle term, nudged by surface tilt so undulations catch the gradient.
  float s = dot(V, normalize(mix(vec3(0,1,0), n, .75)));
  s = max(s, 0.) * (1. + (broad - .5) * .7) + (broad - .5) * .05 * smoothstep(.02, .15, s);
  // Aerial term: low ground is deep, rises turn turquoise.
  float air = clamp(.40 - at.y * .0036 + (broad - .5) * .62, .07, .7);
  s = mix(s, air, smoothstep(35., 190., cameraPosition.y - at.y) * smoothstep(.05, .3, V.y));
  vec3 grad = groundRamp(s) * (.93 + .14 * silk);
  float k = mix(1., smoothstep(.05, .85, lit), uKeyed);
  float facing = dot(vec3(marks.x, 0., marks.y), uLightDir); // relief shows where the sun rakes across it
  vec3 c = grad * uGround * mix(uShade, vec3(1.), k) * max(.4, 1. + marks.z + facing * .55 * k * uKeyed);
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
