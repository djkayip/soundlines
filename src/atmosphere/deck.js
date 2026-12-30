import { quality } from '../core/quality.js';

const SHEETS = quality.mirror ? 5 : 4;

/**
 * The clouds that hide the sky, as if laid up of sheets of paper: each sheet has a clean edge, stands a little
 * below the one before and throws a soft shadow on it. All are cut from one field, combed into long rolls across the wind,
 * so their edges run beside each other like contour lines. How much is covered follows the real sky. Needs GLSL_NOISE.
 * The field is asked for twice only, here and a step towards the light, whatever the number of sheets.
 */
export const GLSL_DECK = /* glsl */`
uniform float uDeck, uDrift; uniform vec3 uDeckTone[3]; uniform vec4 uFlash;
float dkFbm(vec2 p){ float s = 0., a = .54; for (int i = 0; i < 4; i++) { s += a * slNoise(p); p = mat2(1.6,1.2,-1.2,1.6) * p + 7.3; a *= .5; } return s; }
float dkField(vec2 q){
  vec2 w = vec2(slNoise(q * .7 + 3.1), slNoise(q * .7 + 11.7)) - .5; q += w * .6;
  float big = dkFbm(q * vec2(.95, .5)), roll = .5 + .5 * sin(q.x * 7.5 + q.y * 1.3 + w.y * 5. + big * 4.);
  return big * .84 + (roll * .13 + .03) * smoothstep(.22, .55, big);
}
/** rgb and cover. @param d  the way one looks  @param q  the same on the plane of the clouds, along and across the wind  @param sunward  towards the light on that plane */
vec4 deck(vec3 d, vec2 q, vec2 sunward, vec3 light, float beam){
  float here = dkField(q), there = dkField(q + sunward * .11), open = mix(.72, .2, uDeck), step_ = mix(.07, .095, uDeck), soft = clamp(fwidth(here) * 1.3, .004, .05);
  float whole = 0.; vec3 c = uDeckTone[1]; float near = max(dot(d, light), 0.), glare = pow(near, 7.) * beam;
  for (int i = 0; i < ${SHEETS}; i++) {
    float k = float(i) / ${(SHEETS - 1).toFixed(1)}, at = open + step_ * float(i), on = smoothstep(at - soft, at + soft, here); if (on < .002) break;
    vec3 sheet = mix(mix(uDeckTone[2], uDeckTone[1], smoothstep(0., .5, k)), uDeckTone[0], smoothstep(.3, 1., k) * mix(.7, 1., uDeck));
    float up = clamp((here - at) / step_, 0., 1.);                                     // from its edge to where the next begins
    sheet *= .86 + .22 * (1. - up);                                                    // paper curves up a little at its edge
    sheet += uDeckTone[2] * .42 * (1. - smoothstep(0., .14, up)) * smoothstep(-.02, .06, here - there); // which catches the light on that side
    sheet *= 1. - .4 * smoothstep(at + step_ - .04, at + step_ + .02, there) * (1. - up * .5) * step(float(i), ${(SHEETS - 1.5).toFixed(1)}); // shadow of the next
    sheet += light.y > -.1 ? uDeckTone[2] * glare * (1. - k) * (.5 + .9 * (1. - up)) : vec3(0.); // thin edges before the sun or the moon light up
    c = i == 0 ? sheet : mix(c, sheet, on); whole = max(whole, on * (i == 0 ? mix(.86, .97, uDeck) : 1.));
  }
  if (uFlash.w > .004) c += vec3(.36, .33, .56) * uFlash.w * pow(max(dot(d, uFlash.xyz), 0.), 5.) * (.35 + 1.5 * smoothstep(.3, .8, here));
  return vec4(c, whole);
}`;
