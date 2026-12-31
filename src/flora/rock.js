/**
 * How hinged parts rock, once for the shader and once for whoever builds a tree and must
 * know that nothing will collide. A wave climbs the stack: each tier runs a little behind
 * the one below, by LAG (radians, for the four beats of the two axes). Small lags keep
 * neighbours leaning alike, so that they can lean far without touching.
 */
export const LAG = [0.34, 0.5, 0.28, 0.42];
const f = (v) => v.toFixed(3);

export const GLSL_ROCK = /* glsl */`
mat3 floraRock(){
  float tier = floor(aHinge.w), amp = fract(aHinge.w) * windy();
  float a = amp * (sin(now() * .83 - tier * ${f(LAG[0])} + aGene.z) + .35 * sin(now() * 1.61 - tier * ${f(LAG[1])} + aGene.z * 2.3));
  float b = amp * (.8 * cos(now() * .67 - tier * ${f(LAG[2])} + aGene.z * 1.4) + .3 * sin(now() * 1.27 - tier * ${f(LAG[3])} + aGene.z));
  float ca = cos(a), sa = sin(a), cb = cos(b), sb = sin(b);
  return mat3(cb, 0., -sb, sa * sb, ca, sa * cb, ca * sb, -sa, ca * cb);
}`;

/** Wind at its strongest, as windy() in floraMaterial.js. */
export const GALE = 0.45 + 0.55 * 1.8;

/** Moments spread evenly over everything the four beats can do together. */
const MOMENTS = Array.from({ length: 220 }, (_, i) => [0.8566749, 0.7338919, 0.6287068, 0.5385973].map((k) => ((i + 0.5) * k % 1) * Math.PI * 2));

/** Slopes [dy/dx, dy/dz] that a plane with unit normal `n` on tier `tier` takes on, one pair after another, rocked by `amp` in a gale. */
export function slopes(n, tier, amp) {
  const out = new Float32Array(MOMENTS.length * 2);
  MOMENTS.forEach(([p, q, r, s], i) => {
    const a = amp * GALE * (Math.sin(p - tier * LAG[0]) + 0.35 * Math.sin(q - tier * LAG[1])), b = amp * GALE * (0.8 * Math.cos(r - tier * LAG[2]) + 0.3 * Math.sin(s - tier * LAG[3]));
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    const x = cb * n.x + sa * sb * n.y + ca * sb * n.z, y = Math.max(0.05, ca * n.y - sa * n.z), z = -sb * n.x + sa * cb * n.y + ca * cb * n.z;
    out[i * 2] = -x / y; out[i * 2 + 1] = -z / y;
  });
  return out;
}
