export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, x) => clamp((x - a) / (b - a));
export const smoothstep = (a, b, x) => { const t = invLerp(a, b, x); return t * t * (3 - 2 * t); };
/** Rises from 0 at a to 1 at b, holds to c, falls to 0 at d. */
export const plateau = (a, b, c, d, x) => smoothstep(a, b, x) * (1 - smoothstep(c, d, x));

/** Whole number between `lo` and `hi` for a mesh detail of 0..1. */
export const grade = (lo, hi, detail) => Math.round(lerp(lo, hi, detail));
/** Distance outside a rectangle about the origin with half-sizes `half`; negative inside it. */
export const beyond = (x, z, half) => Math.max(Math.abs(x) - half.x, Math.abs(z) - half.z);
