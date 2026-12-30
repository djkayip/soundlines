import { C, glslVec3 } from '../core/color.js';

/** Snow as it lies: not quite white, so that its shaded side can turn blue. */
export const SNOW = C('#e9eef8', 0.78);

/**
 * float drops(vec2 metres, float px, float time, float rain): rings that raindrops leave on the ground and on water, each its own
 * moment and place, as wide as a hand; -1..1 across a ring. Gone before they are smaller than a pixel.
 */
export const GLSL_DROPS = /* glsl */`
float drHash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float drops(vec2 p, float px, float time, float rain){
  float seen = 1. - smoothstep(.02, .07, px), sum = 0.; if (seen < .01) return 0.;
  for (int i = 0; i < 2; i++) {
    vec2 q = p / .46 + float(i) * vec2(3.7, 8.3), id = floor(q); float h = drHash(id), beat = time * (1.1 + .5 * h) + h * 17., n = floor(beat), t = beat - n;
    vec2 at = vec2(drHash(id + n * 1.7), drHash(id + n * 2.9 + 4.)) * .44 + .28; if (drHash(id + n * .73 + 9.) > .25 + .75 * rain) continue;
    float d = length(q - id - at), r = t * .27, w = .02 + px * 1.6; sum += sin(clamp((d - r) / w, -3.14, 3.14)) * (1. - t) * (1. - t) * smoothstep(0., .06, t);
  }
  return sum * seen;
}`;

/** void lyingOn(...): snow on whatever faces the sky, thickest where it is level, and stone, wood and leaf darkened by rain. `beneath` keeps the bare colour. */
export const GLSL_SNOWED = /* glsl */`
uniform float uLain, uDamp; vec3 beneath = vec3(0.);
float lyHash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float lyNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(lyHash(i), lyHash(i + vec2(1., 0.)), f.x), mix(lyHash(i + vec2(0., 1.)), lyHash(i + vec2(1., 1.)), f.x), f.y); }
void lyingOn(vec3 facing, vec3 view, inout vec3 pigment){
  beneath = pigment;
  if (uLain > .004) {
    float level = dot(facing, (viewMatrix * vec4(0., 1., 0., 0.)).xyz);
    if (level > .2) {
      vec3 at = cameraPosition - (vec4(view, 0.) * viewMatrix).xyz; float rag = lyNoise(at.xz * .16 + at.y * .1) * .75 + lyNoise(at.xz * .7 + at.y * .3) * .25;
      pigment = mix(pigment, ${glslVec3(SNOW)}, smoothstep(.0, .07, level - mix(1.02, .5, pow(uLain, .6)) + (rag - .5) * .3) * .95);
    }
  }
  pigment *= mix(vec3(1.), vec3(.76, .79, .85), uDamp * .75);
}`;
