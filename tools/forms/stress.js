/*
 * Where forces run in a wall or a floor, and matter laid only there.
 * Topology optimisation after Sigmund's 99 lines (2001); ribs along principal moments as in Nervi's floors (isostatic lines, Arcangeli 1949).
 */
import { cg } from './force.js';

const KE = (() => { const u = 0.3, k = [1 / 2 - u / 6, 1 / 8 + u / 8, -1 / 4 - u / 12, -1 / 8 + (3 * u) / 8, -1 / 4 + u / 12, -1 / 8 - u / 8, u / 6, 1 / 8 - (3 * u) / 8], o = ['12345678', '21876543', '38167452', '47618325', '56781234', '65432187', '74523816', '83254761']; return o.flatMap((r) => [...r].map((c) => k[c - 1] / (1 - u * u))); })();

/** A wall of nx by ny square pieces, each with a share of matter; `held(i, j)` → [x?, y?] and `push(i, j)` → [fx, fy] for the (nx+1)(ny+1) corners, j counted downward. */
export function wall(nx, ny, held, push) {
  const N = (nx + 1) * (ny + 1), id = (i, j) => i * (ny + 1) + j, F = new Float64Array(N * 2), fix = new Uint8Array(N * 2), dofs = new Int32Array(nx * ny * 8);
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { const q = id(i, j), h = held(i, j) || [0, 0], p = push(i, j) || [0, 0]; fix[q * 2] = h[0]; fix[q * 2 + 1] = h[1]; F[q * 2] = h[0] ? 0 : p[0]; F[q * 2 + 1] = h[1] ? 0 : p[1]; }
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const a = id(i, j), b = id(i + 1, j); dofs.set([a * 2, a * 2 + 1, b * 2, b * 2 + 1, b * 2 + 2, b * 2 + 3, a * 2 + 2, a * 2 + 3], (i * ny + j) * 8); }
  const U = new Float64Array(N * 2);
  /** How the corners move; starts from the last answer. */
  const bend = (stiff, eps = 1e-5) => { const diag = new Float64Array(N * 2); for (let e = 0; e < nx * ny; e++) for (let r = 0; r < 8; r++) diag[dofs[e * 8 + r]] += stiff[e] * KE[r * 9]; for (let d = 0; d < N * 2; d++) if (fix[d] || !diag[d]) diag[d] = 1; return cg((x, y) => { y.fill(0); for (let e = 0; e < nx * ny; e++) { const s = stiff[e], o = e * 8; for (let r = 0; r < 8; r++) { const dr = dofs[o + r]; if (fix[dr]) continue; let v = 0; for (let c = 0; c < 8; c++) { const dc = dofs[o + c]; if (!fix[dc]) v += KE[r * 8 + c] * x[dc]; } y[dr] += s * v; } } for (let d = 0; d < N * 2; d++) if (fix[d]) y[d] = x[d]; }, F, U, { eps, most: 900, diag }); };
  const energy = (e) => { let v = 0; for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) v += U[dofs[e * 8 + r]] * KE[r * 8 + c] * U[dofs[e * 8 + c]]; return v; };
  /** Stress in the middle of a piece: [along x, along y, shear]. */
  const stress = (e) => { const u = Array.from({ length: 8 }, (_, r) => U[dofs[e * 8 + r]]), ex = (u[2] + u[4] - u[0] - u[6]) / 2, ey = (u[5] + u[7] - u[1] - u[3]) / 2, g = (u[4] + u[6] - u[0] - u[2]) / 2 + (u[3] + u[5] - u[1] - u[7]) / 2, c = 1 / 0.91; return [c * (ex + 0.3 * ey), c * (ey + 0.3 * ex), c * 0.35 * g]; };
  return { bend, energy, stress, U, nx, ny };
}

/** Matter goes where it carries most: `share` of all, members no finer than `r` pieces; `keep(i, j)`: 1 always solid, -1 always empty. */
export function grow(w, { share = 0.35, r = 2, power = 3, turns = 60, keep = () => 0, seen } = {}) {
  const { nx, ny } = w, n = nx * ny, K = new Int8Array(n); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) K[i * ny + j] = keep(i, j);
  let x = new Float64Array(n).fill(share), score = []; for (let e = 0; e < n; e++) if (K[e]) x[e] = K[e] > 0 ? 1 : 0.001;
  const free = K.reduce((a, v) => a + (v === 0), 0), dc = new Float64Array(n), R = Math.floor(r);
  for (let t = 0; t < turns; t++) {
    w.bend(x.map((v) => Math.max(1e-4, v ** power)), 1e-4); let c = 0;
    for (let e = 0; e < n; e++) { const u = w.energy(e); c += x[e] ** power * u; dc[e] = -power * x[e] ** (power - 1) * u; }
    const s = new Float64Array(n); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { let a = 0, b = 0; for (let k = Math.max(0, i - R); k <= Math.min(nx - 1, i + R); k++) for (let l = Math.max(0, j - R); l <= Math.min(ny - 1, j + R); l++) { const h = Math.max(0, r - Math.hypot(i - k, j - l)), f = k * ny + l; a += h * x[f] * dc[f]; b += h; } s[i * ny + j] = a / (b * Math.max(0.001, x[i * ny + j])); }
    let lo = 0, hi = 1e9, y; while ((hi - lo) / (hi + lo) > 1e-4) { const m = (lo + hi) / 2; let sum = 0; y = x.map((v, e) => (K[e] ? v : Math.max(0.001, v - 0.2, Math.min(1, v + 0.2, v * Math.sqrt(Math.max(0, -s[e]) / m))))); for (let e = 0; e < n; e++) if (!K[e]) sum += y[e]; if (sum > share * free) lo = m; else hi = m; }
    let change = 0; for (let e = 0; e < n; e++) change = Math.max(change, Math.abs(y[e] - x[e])); x = y; score.push(c); seen?.(t, x, c); if (change < 0.02) break;
  }
  return { x, score };
}

/**
 * One bay of a floor that goes on in all directions, held by a column at each corner (n by n points, mirrored at its edges).
 * Returns the moments [mx, mz, mxz] at each point: their principal directions are where ribs belong.
 */
export function floor(n, head = 0.07) {
  const N = n * n, m = (i) => (i < 0 ? -i : i >= n ? 2 * (n - 1) - i : i), at = (i, k) => m(k) * n + m(i), col = new Uint8Array(N), c = (n - 1) * head, h = 1 / (n - 1);
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) if (Math.hypot(Math.min(i, n - 1 - i), Math.min(k, n - 1 - k)) <= c) col[k * n + i] = 1;
  const half = (i) => (i === 0 || i === n - 1 ? 0.5 : 1), lap = (x, y) => { for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) y[k * n + i] = x[at(i - 1, k)] + x[at(i + 1, k)] + x[at(i, k - 1)] + x[at(i, k + 1)] - 4 * x[k * n + i]; }, a = new Float64Array(N), b = new Float64Array(N), p = new Float64Array(N);
  const mul = (x, y) => { for (let i = 0; i < N; i++) p[i] = col[i] ? 0 : x[i]; lap(p, a); lap(a, b); for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { const q = k * n + i; y[q] = col[q] ? x[q] : b[q] * half(i) * half(k); } }, F = new Float64Array(N); // halves at the mirror keep it symmetric
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) F[k * n + i] = col[k * n + i] ? 0 : h ** 4 * half(i) * half(k);
  const w = cg(mul, F, undefined, { most: 20000, eps: 1e-9 }), W = (i, k) => (col[at(i, k)] ? 0 : w[at(i, k)]), M = new Float64Array(N * 3);
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) { const xx = (W(i + 1, k) - 2 * W(i, k) + W(i - 1, k)) / h ** 2, zz = (W(i, k + 1) - 2 * W(i, k) + W(i, k - 1)) / h ** 2, xz = (W(i + 1, k + 1) - W(i + 1, k - 1) - W(i - 1, k + 1) + W(i - 1, k - 1)) / (4 * h ** 2); M.set([-(xx + 0.2 * zz), -(zz + 0.2 * xx), -0.8 * xz], (k * n + i) * 3); }
  return { n, w, M };
}
