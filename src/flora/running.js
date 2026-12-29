/**
 * A shape that runs round a ring while the ring itself stands still: its broad flank, its tilt and the
 * places where it is joined to its neighbours travel along the rim, so that it seems to turn. The builder
 * makes the ring at a few moments of one round; what every point does in between is kept as two waves,
 * one a round and one of half its length, which is all that such smooth shapes contain. As joined rims
 * are moved by the same waves, they stay joined.
 *
 * aHinge.xyz and aBack hold the waves (two numbers of 12 bits in a float), aHinge.w = -(RING + the colour
 * of the inner side, 7 bits each), and every part of the normal its three numbers of 8 bits: at rest, and how it sways.
 */
const RING = 1000, MOMENTS = 8, FINE = 256, NORMAL = 100, BRIGHT = 4;
const RATE = 0.8; // radians a second, for a tree of 60 m

const clamp = (v, n) => Math.max(0, Math.min(n, Math.round(v)));
const pair = (a, b) => clamp(a * FINE + 2048, 4095) * 4096 + clamp(b * FINE + 2048, 4095);

/** Calls `make(mb, angle)` for the ring as it is, and again on spare builders from `spare()` as its shape goes round. */
export function run(mb, spare, make) {
  const start = mb.count, others = [];
  make(mb, 0);
  if (mb.planning) return;
  for (let j = 1; j < MOMENTS; j++) { const o = spare(); make(o, (j / MOMENTS) * Math.PI * 2); others.push(o); }
  const waves = Array.from({ length: MOMENTS }, (_, j) => [1, 2].flatMap((m) => [Math.cos, Math.sin].map((f) => (2 / MOMENTS) * f((m * j * Math.PI * 2) / MOMENTS))));
  const wave = (list, i, w) => { let sum = mb[list][start * 3 + i] * waves[0][w]; for (let j = 1; j < MOMENTS; j++) sum += others[j - 1][list][i] * waves[j][w]; return sum; };
  for (let v = 0; v < mb.count - start; v++) {
    const at = start + v, tone = [0, 1, 2].map((c) => clamp(Math.sqrt(Math.max(0, mb.back[at * 3 + c]) / BRIGHT) * 127, 127));
    for (let c = 0; c < 3; c++) {
      const i = v * 3 + c;
      mb.hinges[at * 4 + c] = pair(wave('pos', i, 0), wave('pos', i, 1));
      mb.back[at * 3 + c] = pair(wave('pos', i, 2), wave('pos', i, 3));
    }
    const sway = [0, 1, 2].map((c) => [mb.nor[at * 3 + c], wave('nor', v * 3 + c, 0), wave('nor', v * 3 + c, 1)]);
    sway.forEach((n, c) => { mb.nor[at * 3 + c] = n.reduce((sum, x) => sum * 256 + clamp(x * NORMAL + 128, 255), 0); });
    mb.hinges[at * 4 + 3] = -(RING + tone[0] + tone[1] * 128 + tone[2] * 16384);
  }
}

export const GLSL_RUNNING = /* glsl */`
bool isRing(){ return aHinge.w < -500. && aHinge.w > -3e6; }
vec3 ringPlace(vec3 p){
  float a = now() * ${RATE.toFixed(3)} + aGene.z, c = cos(a), s = sin(a);
  vec3 c1 = floor(aHinge.xyz / 4096.), s1 = aHinge.xyz - c1 * 4096., c2 = floor(aBack / 4096.), s2 = aBack - c2 * 4096.;
  return p + ((c1 - 2048.) * (c - 1.) + (s1 - 2048.) * s + (c2 - 2048.) * (c * c - s * s - 1.) + (s2 - 2048.) * 2. * s * c) / ${FINE.toFixed(1)};
}
vec3 ringNormal(vec3 n){
  float a = now() * ${RATE.toFixed(3)} + aGene.z;
  vec3 r = floor(n / 65536.), c = floor((n - r * 65536.) / 256.), s = n - r * 65536. - c * 256.;
  return normalize((r - 128.) + (c - 128.) * (cos(a) - 1.) + (s - 128.) * sin(a));
}
vec3 ringLining(){
  float v = -aHinge.w - ${RING.toFixed(1)}, b = floor(v / 16384.), g = floor((v - b * 16384.) / 128.);
  vec3 q = vec3(v - b * 16384. - g * 128., g, b) / 127.; return q * q * ${BRIGHT.toFixed(1)};
}`;
