/**
 * Drawn marks for all but the smallest trees, at true sizes in metres whatever the tree's own scale:
 * plates of about 22 m, lanes of 3 m, threads of 35 cm and fibres of 6 cm. Each fades before
 * it is smaller than a pixel, so a giant keeps opening up as one comes closer, while a
 * small tree shows only the finer ones. They are abstract on purpose, one language for all: parallel lines that swell,
 * break off and start again, like the soundlines on the ground. Only their course differs.
 *   1 ribbon: along the stroke   2 frond: barbs off a midrib
 *   3 cap: pleats that split in two as they spread   4 disc: grooves of a record
 * Needs fHash and fNoise.
 */
export const GLSL_MARKS = /* glsl */`
float markSeen(float size, float px){ return 1. - smoothstep(.14, .45, px / size); }
/** One family of lines: x = shade across the lane, y = the line itself, z = what sets this lane apart. */
vec3 markLanes(float x, float y, float period, float px, float seed){
  float q = x / period, i = floor(q), f = q - i, h = fHash(vec2(i, seed)), soft = px / period;
  float swell = fNoise(vec2(y / (period * 5.) + h * 40., i * 3.7 + seed)), w = (.03 + .16 * h * h) * smoothstep(.28, .62, swell);
  float line = (1. - smoothstep(w - soft, w + soft + 1e-4, abs(f - .5))) * step(.001, w) * min(1., 2. * w / (soft + .01));
  return vec3(f - .5, line * (h < .62 ? 1. : -1.), fHash(vec2(i, seed + 9.)) - .5);
}
/** x = lighter or darker, y = how much of a bright line. at is in metres: stroke coordinates for 1 and 2, place on the part for 3 and 4. */
vec2 floraMarks(float kind, vec3 at, float px){
  float x, y, plate, lane = 3.2;
  if (kind < 1.5) { x = at.y + (fNoise(at.xy / vec2(46., 30.)) - .5) * 9.; y = at.x; plate = at.x * .8 + at.y * .7 + fNoise(at.xy / 37.) * 14.; }
  else if (kind < 2.5) { x = at.x - abs(at.y) * 1.15 + (fNoise(at.xy / 21.) - .5) * 3.; y = at.y; plate = at.x + abs(at.y) * .6; }
  else {
    float r = length(at.xz), turn = atan(at.z, at.x) / 6.28318 + .5;
    if (kind < 3.5) {
      float n = 8. * exp2(floor(log2(max(r * 6.28318 / (lane * 8.), 1.)))); // twice as many pleats each time there is room
      x = (turn * n + (fNoise(vec2(r / 13., n)) - .5) * 1.4 + (fNoise(at.xz / 24. + at.y / 31.) - .5) * 1.6) * lane; // they wander on their way out
      y = r + abs(at.y); plate = y + (fNoise(vec2(r / 17., at.y / 17.)) - .5) * 12.;
    } else { x = length(at); y = turn * 6.28318 * r; plate = x; } // true distance from the joint, as discs are tilted
  }
  float big = markSeen(22., px), mid = markSeen(lane, px), thin = markSeen(.35, px), fine = markSeen(.06, px);
  float run = length(vec2(dFdx(x), dFdy(x))) / px, drawn = smoothstep(.12, .45, run); // no lines where the surface hardly crosses them: they would smear
  mid *= drawn; thin *= drawn; big *= drawn;
  if (kind > 1.5 && kind < 2.5) { mid *= .3; big *= .5; } // blades are narrow: broad lanes would chop them into blocks
  vec2 m = vec2(0.);
  if (big > .01) { float p = plate / 22., i = floor(p), f = p - i; m.x += ((fHash(vec2(i, 3.)) - .5) * .3 + (f - .5) * .16 * smoothstep(0., .06 + px / 22., 1. - f)) * big; }
  if (mid > .01) { vec3 l = markLanes(x, y, lane, px, 1.); m += vec2(l.x * .16 + l.z * .15 + min(l.y, 0.) * .34, max(l.y, 0.)) * mid; }
  if (thin > .01) { vec3 l = markLanes(x, y, .35, px, 5.); m += vec2(l.x * .08 + l.z * .1 + min(l.y, 0.) * .2, max(l.y, 0.) * .4) * thin; }
  if (fine > .01) m.x += (fNoise(vec2(x / .06, y / .9)) - .5) * .16 * fine;
  return m;
}`;
