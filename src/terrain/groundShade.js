import { C, glslVec3 } from '../core/color.js';
import { GLSL_DROPS } from '../weather/lying.js';

const STOPS = [
  [0.0, '#9fe3cd'], [0.045, '#c4dfba'], [0.085, '#7fdcc0'], [0.13, '#1fd2c4'],
  [0.19, '#00bcc8'], [0.27, '#0f98c6'], [0.36, '#1c78be'], [0.52, '#2160b0'], [0.8, '#22529f'],
].map(([t, h]) => [t, glslVec3(C(h))]);
const RAMP = STOPS.slice(1).map(([t, c], i) => `c = mix(c, ${c}, smoothstep(${STOPS[i][0].toFixed(3)}, ${t.toFixed(3)}, s));`).join('\n');

/** Shared uniforms the function below reads. */
export const GROUND_UNIFORMS = ['uLightDir', 'uKeyed', 'uGround', 'uShade', 'uFill', 'uGlow', 'uGlowMap', 'uGlowAt', 'uTime', 'uRain', 'uWet', 'uWhite', 'uDeck', 'uDrift', 'uSky', 'uWindDir', 'uGold', 'uKey'];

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
 *
 * With the real weather: shadows of clouds drift over it, rain darkens it and leaves shallow pools that hold the sky, with a ring
 * for every drop, and snow lies in drifts across the wind, the turquoise showing between them until it is deep.
 */
export const GLSL_GROUND = /* glsl */`
uniform float uGold, uKeyed, uTime, uRain, uWet, uWhite, uDeck, uDrift; uniform vec3 uKey, uLightDir, uGround, uShade, uSky[6]; uniform vec2 uWindDir; ${GLSL_DROPS}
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
  if (wide > .01) { vec2 c = slPlates(p / 13. + slNoise(p * .16) * .4); float w = .014 + px / 13.; m.z -= (1. - smoothstep(0., w, c.x)) * .22 * wide * min(1., .02 / w); m.z += (c.y - .5) * .07 * wide; }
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
  float white = 0., pool = 0., shadow = 1.;
  if (uDeck > .04 && uDeck < .97) { // shadows of clouds, some hundred metres wide
    vec2 q = (at.xz - uLightDir.xz * 900. + uWindDir * -uDrift * 9.) / 620.; float cloud = slNoise(q) * .66 + slNoise(q * 2.3 + 5.) * .34;
    shadow = 1. - .8 * smoothstep(.0, .16, cloud - mix(.78, .3, uDeck)) * (1. - uDeck * uDeck);
  }
  if (uWhite > .004) {
    float lie = slNoise(vec2(dot(at.xz, uWindDir) * .05, dot(at.xz, vec2(-uWindDir.y, uWindDir.x)) * .021) + broad * 3.) * .6 + silk * .4;
    if (px < 1.) lie += (slNoise(at.xz * 1.7) - .5) * .16 * slSeen(1.2, px);
    white = smoothstep(-.035, .035, lie - mix(.86, .06, pow(uWhite, .7))) * smoothstep(.35, .7, n.y);
    vec3 snow = mix(mix(${glslVec3(C('#f1e9f1', 0.74))}, ${glslVec3(C('#cfe0f3'))}, smoothstep(.03, .22, s)), ${glslVec3(C('#8fb9e6'))}, smoothstep(.2, .75, s)); // like the ground, palest where one looks along it
    grad = mix(grad, snow * (.9 + .2 * silk) * (1. + (lie - .5) * .3), white * .97); marks.z *= 1. - .6 * white;
  }
  if (uWet > .004) {
    float hollow = smoothstep(.6, .68, slNoise(at.xz * vec2(.17, .11) + 21.) * .62 + slNoise(at.xz * .47) * .3 + slNoise(at.xz * 1.9) * .08) * smoothstep(.975, .995, n.y);
    pool = hollow * uWet * (1. - white) * smoothstep(.2, 1., uWet); grad *= mix(vec3(1.), vec3(.66, .74, .82), uWet * (1. - white));
    marks *= 1. - .85 * pool;
  }
  float struck = uRain > .01 && px < .08 ? drops(at.xz, px, uTime, uRain) : 0.; marks.z += struck * mix(.3, .5, pool) * (1. - white);
  float k = mix(1., smoothstep(.05, .85, lit) * shadow, max(uKeyed, .55 * (1. - shadow)));
  float facing = dot(vec3(marks.x, 0., marks.y), uLightDir); // relief shows where the sun rakes across it
  vec3 c = grad * uGround * mix(uShade, vec3(1.), k) * max(.4, 1. + marks.z + facing * .55 * k * uKeyed);
  if (uGold > .003) { // the low sun rakes over it: gold on whatever faces it, more so where one looks towards the sun
    float toSun = max(dot(-V, uLightDir), 0.), sunny = k * uKeyed * uGold * clamp(.55 + facing * 1.6 + (n.y < .999 ? dot(n - vec3(0., 1., 0.), uLightDir) * 1.4 : 0.), 0., 1.6);
    float share = clamp(sunny * (.42 + .3 * silk + .3 * toSun * toSun), 0., .86); // laid over the blue, not added to it, or the two would make grey
    c = mix(c, uKey * vec3(.5, .38, .2) * (.66 + .4 * silk + .5 * marks.z + .35 * toSun), share);
  }
  if (pool > .01) { // shallow water: the sky, softly
    vec3 R = reflect(-V, normalize(vec3(struck * .05, 1., struck * .04))); float up = clamp(R.y, 0., 1.) * 4.99; int i = int(up);
    c = mix(c, mix(uSky[i], uSky[i + 1], fract(up)) * .92, pool * (.2 + .75 * pow(1. - max(V.y, 0.), 3.)));
  }
  // Nap of clay: folds turned from the eye are paler, broadly, with no point of light anywhere.
  float away = 1. - max(dot(V, n), 0.);
  c += (grad * .5 + .06) * uGround * away * away * away * .16 * mix(uShade, vec3(1.), k);
  // Light spilled by glowing trees, broken up by the silk of the surface.
  if (uGlow > .003) c += glowLight(at, normalize(n * vec3(2.2, 1., 2.2))) * uGlow * (.5 + .8 * silk);
  return c;
}`;

/** Sunlight at this fragment, recovered from a finished Lambert pass. */
export const GLSL_LIT = 'reflectedLight.directDiffuse.g / max(max(diffuseColor.g, 1e-3) * directionalLights[0].color.g * RECIPROCAL_PI * max(uLightDir.y, .15) * 1.13, 1e-5)';
