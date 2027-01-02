/* Forms made in space itself: any two can be mixed, any number may depend on any field (Bernhard 2021; distance functions after Quilez). All return true bounds: no faster than one per metre. */
const TAU = Math.PI * 2;
/** Walls `thick` metres through that part space into two halves without an end. `size(x, y, z)` may change the cell slowly. */
export const gyroid = (size, thick) => (x, y, z) => { const k = TAU / (typeof size === 'number' ? size : size(x, y, z)), a = x * k, b = y * k, c = z * k, v = Math.sin(a) * Math.cos(b) + Math.sin(b) * Math.cos(c) + Math.sin(c) * Math.cos(a); return (Math.abs(v) / (k * 1.5) - (typeof thick === 'number' ? thick : thick(x, y, z)) / 2) * 0.86; };
export const shell = (d, t) => (x, y, z) => Math.abs(d(x, y, z)) - t / 2;
export const morph = (a, b, t) => (x, y, z) => { const k = typeof t === 'number' ? t : t(x, y, z); return a(x, y, z) * (1 - k) + b(x, y, z) * k; };
/** Turned by `rate` radians a metre of height; `reach` = its widest radius, which decides how much slower the distance must run. */
export const twist = (d, rate, reach) => { const s = 1 / Math.sqrt(1 + (rate * reach) ** 2); return (x, y, z) => { const a = y * rate, c = Math.cos(a), n = Math.sin(a); return d(x * c + z * n, y, z * c - x * n) * s; }; };
/** The steepest a field gets, tried at many places: must not pass 1, or the mesher skips surface. */
export const steepest = (d, box, rng, n = 20000) => { let m = 0; for (let i = 0; i < n; i++) { const p = [0, 1, 2].map((k) => box.min[k] + rng.next() * (box.max[k] - box.min[k])), e = 0.05, g = Math.hypot(...[0, 1, 2].map((k) => { const q = [...p], r = [...p]; q[k] += e; r[k] -= e; return (d(...q) - d(...r)) / (2 * e); })); m = Math.max(m, g); } return m; };
