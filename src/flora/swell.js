import { Vector3 } from 'three';

/**
 * How a chain of drops breathes, once for the shader and once for whoever builds it. Every drop swells
 * about its own point and swings on it, each a beat (`LAG`) behind the one it grew from, so that a breath
 * climbs the chain. Each is carried along by all those under it. As every beat is the same slow wave, only
 * later, all that carrying adds up to one part that goes with its sine and one with its cosine: `carry`
 * works both out beforehand, `pack` puts them into aBack, whose colour no closed form ever shows.
 * aHinge = (point of the drop, -(DROP + its number + how much it swells)), aSt = its axis (x, z).
 */
const DROP = 100, LAG = 0.95, SWING = 0.14, ALONG = 0.5, AFTER = 0.9, THEN = 1.2, STEP = 128;
const f = (v) => v.toFixed(3), axis = (k) => new Vector3(Math.cos(k * 2.4), 0, Math.sin(k * 2.4));

export const dropHinge = (at, k, swell) => [at.x, at.y, at.z, -(DROP + k + swell)];

/** What a point `d` away from the point of drop `k` is moved by: added to `on`, a pair of vectors for sine and cosine. */
export function carry(on, d, k, swell, up) {
  const along = up.clone().multiplyScalar(d.dot(up)), out = on.map((v) => v.clone());
  for (const [part, size, late] of [[d.clone().sub(along), swell, 0], [along, swell * ALONG, AFTER], [axis(k).cross(d), SWING, THEN]]) {
    const beat = k * LAG + late;
    out[0].addScaledVector(part, size * Math.cos(beat)); out[1].addScaledVector(part, -size * Math.sin(beat));
  }
  return out;
}

/** Two numbers in one float, 12 bits each: exact enough, as all of a drop moves by the same. */
const whole = (v) => Math.max(0, Math.min(4095, Math.round(v * STEP + 2048)));
export const pack = ([s, c]) => ['x', 'y', 'z'].map((k) => whole(s[k]) * 4096 + whole(c[k]));

export const GLSL_SWELL = /* glsl */`
bool isDrop(){ return aHinge.w < -50. && aHinge.w > -500.; }
vec3 dropTurn(vec3 v, bool isNormal){
  float k = floor(-aHinge.w) - ${f(DROP)}, swell = fract(-aHinge.w), beat = now() + aGene.z - k * ${f(LAG)};
  vec3 up = vec3(aSt.x, sqrt(max(0., 1. - dot(aSt, aSt))), aSt.y), pin = vec3(cos(k * 2.4), 0., sin(k * 2.4));
  float wide = 1. + swell * sin(beat), tall = 1. + swell * ${f(ALONG)} * sin(beat - ${f(AFTER)}), a = ${f(SWING)} * sin(beat - ${f(THEN)});
  if (isNormal) { wide = 1. / wide; tall = 1. / tall; }
  v = v * wide + up * (dot(v, up) * (tall - wide));
  return v * cos(a) + cross(pin, v) * sin(a) + pin * (dot(pin, v) * (1. - cos(a)));
}
vec3 dropPlace(vec3 p){
  vec3 s = floor(aBack / 4096.), c = aBack - s * 4096.; float t = now() + aGene.z;
  return aHinge.xyz + ((s - 2048.) * sin(t) + (c - 2048.) * cos(t)) / ${f(STEP)} + dropTurn(p - aHinge.xyz, false)
  #ifdef SOWN
    * sownBud(floor(-aHinge.w) - ${f(DROP)})
  #endif
  ;
}`;
