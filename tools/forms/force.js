/*
 * Forms found by forces. Force densities (Schek 1974), thrust networks (Block 2009, Vouga and others 2012).
 * At every free node the pushes of its edges carry the weight: sum w (v_j - v_i) + load = 0, all w >= 0: nothing is pulled, as in masonry.
 */

/** Conjugate gradients for a symmetric positive system given as a function; `diag`, its diagonal, makes uneven systems (stiff beside hollow) settle far sooner. */
export function cg(mul, b, x = new Float64Array(b.length), { most = 2000, eps = 1e-9, diag } = {}) {
  const n = b.length, r = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n), z = diag ? new Float64Array(n) : r; mul(x, q); let rz = 0, rr = 0, bb = 0;
  for (let i = 0; i < n; i++) { r[i] = b[i] - q[i]; if (diag) z[i] = r[i] / diag[i]; p[i] = z[i]; rz += r[i] * z[i]; rr += r[i] * r[i]; bb += b[i] * b[i]; }
  for (let k = 0; k < most && rr > eps * eps * (bb || 1); k++) {
    mul(p, q); let pq = 0; for (let i = 0; i < n; i++) pq += p[i] * q[i];
    const a = rz / pq; let next = 0; rr = 0; for (let i = 0; i < n; i++) { x[i] += a * p[i]; r[i] -= a * q[i]; if (diag) z[i] = r[i] / diag[i]; next += r[i] * z[i]; rr += r[i] * r[i]; }
    const g = next / rz; rz = next; for (let i = 0; i < n; i++) p[i] = z[i] + g * p[i];
  }
  return x;
}

/**
 * Where the nodes come to rest. Linear, so solved at once.
 * @param at flat x, y, z (fixed nodes keep theirs)  @param edges flat pairs  @param w one force density an edge  @param load upward is negative: weight of each node
 */
export function settle(at, edges, w, fixed, load) {
  const n = fixed.length, out = Float64Array.from(at), m = edges.length / 2;
  const mul = (x, y) => { y.fill(0); for (let e = 0; e < m; e++) { const i = edges[e * 2], j = edges[e * 2 + 1], f = w[e] * ((fixed[i] ? 0 : x[i]) - (fixed[j] ? 0 : x[j])); if (!fixed[i]) y[i] += f; if (!fixed[j]) y[j] -= f; } for (let i = 0; i < n; i++) if (fixed[i]) y[i] = x[i]; };
  for (let a = 0; a < 3; a++) {
    const b = new Float64Array(n), x = new Float64Array(n); for (let i = 0; i < n; i++) { x[i] = at[i * 3 + a]; if (!fixed[i] && a === 1) b[i] = load[i]; if (fixed[i]) b[i] = x[i]; }
    for (let e = 0; e < m; e++) { const i = edges[e * 2], j = edges[e * 2 + 1]; if (fixed[j] && !fixed[i]) b[i] += w[e] * x[j]; if (fixed[i] && !fixed[j]) b[j] += w[e] * x[i]; }
    cg(mul, b, x); for (let i = 0; i < n; i++) out[i * 3 + a] = x[i];
  }
  return out;
}

/** How far each node is from rest, as a share of its weight: 0 = it stands. */
export function unrest(at, edges, w, fixed, load) {
  const n = fixed.length, r = new Float64Array(n * 3); for (let i = 0; i < n; i++) r[i * 3 + 1] = -load[i];
  for (let e = 0; e < w.length; e++) { const i = edges[e * 2], j = edges[e * 2 + 1]; for (let a = 0; a < 3; a++) { const f = w[e] * (at[i * 3 + a] - at[j * 3 + a]); r[i * 3 + a] += f; r[j * 3 + a] -= f; } } // a pushed bar drives its ends apart
  return Float64Array.from({ length: n }, (_, i) => (fixed[i] ? 0 : Math.hypot(r[i * 3], r[i * 3 + 1], r[i * 3 + 2]) / (load[i] || 1)));
}

/**
 * A vault over any plan: `held(x, z)` says where it meets the ground (or a height to stand on), `taut(x, z, along)` how much force each thread draws to itself
 * (1 = plain; more makes a crease that stays low, less lets the surface swell), `open(x, z)` leaves holes. Its own weight is worked out from the surface it takes, a few times over.
 */
export function vault({ wide, deep, step = 4, held, taut = () => 1, open = () => false, rise, turns = 6 }) {
  const nx = Math.round(wide / step) + 1, nz = Math.round(deep / step) + 1, id = new Int32Array(nx * nz).fill(-1), at = [], fixed = [], edges = [], w = [], X = (i) => (i / (nx - 1) - 0.5) * wide, Z = (k) => (k / (nz - 1) - 0.5) * deep;
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const x = X(i), z = Z(k); if (open(x, z)) continue; const y = held(x, z); id[k * nx + i] = fixed.length; at.push(x, y === false ? 0 : +y, z); fixed.push(y === false ? 0 : 1); }
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const a = id[k * nx + i]; if (a < 0) continue; for (const [di, dk] of [[1, 0], [0, 1]]) { if (i + di >= nx || k + dk >= nz) continue; const b = id[(k + dk) * nx + i + di]; if (b < 0) continue; edges.push(a, b); w.push(Math.max(1e-4, taut(X(i) + (di * step) / 2, Z(k) + (dk * step) / 2, di ? 'x' : 'z'))); } }
  const faces = []; for (let k = 0; k < nz - 1; k++) for (let i = 0; i < nx - 1; i++) { const q = [id[k * nx + i], id[k * nx + i + 1], id[(k + 1) * nx + i + 1], id[(k + 1) * nx + i]]; if (Math.min(...q) >= 0) faces.push(q); }
  const W = Float64Array.from(w); let P = Float64Array.from(at), load, scale = 1;
  for (let t = 0; t < turns; t++) {
    load = new Float64Array(fixed.length); for (const q of faces) { const [a, b, c, d] = q.map((v) => v * 3), u = [0, 1, 2].map((m) => P[c + m] - P[a + m]), v = [0, 1, 2].map((m) => P[d + m] - P[b + m]), area = 0.5 * Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]); for (const v0 of q) load[v0] += area / 4; }
    P = settle(at, edges, W.map((v) => v * scale), fixed, load); let top = 0; for (let i = 1; i < P.length; i += 3) top = Math.max(top, P[i]);
    scale *= top / rise; // all forces together only decide how high it stands
  }
  W.forEach((v, i) => { W[i] = v * scale; }); P = settle(at, edges, W, fixed, load);
  return { at: P, edges, w: W, fixed, load, faces, nx, nz, id };
}

/**
 * Which stones still stand once some are gone. For the shape as it is, forces are sought that carry every stone: pushes without limit, and besides them
 * what the joint itself can hold in any direction (shear, a little pull), at most `bond` times the weight of a stone (a number, or a function of the two stones).
 * Where nothing is left to carry a stone it falls, the most helpless first, and it is asked again, until all that remains stands. Turning moments are left out.
 */
export function standing({ at, edges, w: first, fixed, load }, lost, { bond = 3, give = 0.12, sweeps = 2500, rounds = 80 } = {}) {
  const n = fixed.length, m = edges.length / 2, gone = Uint8Array.from({ length: n }, (_, i) => (lost(i) ? 1 : 0)), w = Float64Array.from(first), G = new Float64Array(m * 3), D = new Float64Array(m * 3), cap = new Float64Array(m), fell = [], r = new Float64Array(n * 3);
  for (let e = 0; e < m; e++) { const i = edges[e * 2], j = edges[e * 2 + 1]; for (let a = 0; a < 3; a++) D[e * 3 + a] = at[i * 3 + a] - at[j * 3 + a]; cap[e] = (typeof bond === 'number' ? bond : bond(i, j)) * Math.max(load[i], load[j]); }
  for (let round = 0; round <= rounds; round++) {
    r.fill(0); for (let i = 0; i < n; i++) r[i * 3 + 1] = -load[i];
    for (let e = 0; e < m; e++) { const i = edges[e * 2], j = edges[e * 2 + 1]; if (gone[i] || gone[j]) { w[e] = 0; G.fill(0, e * 3, e * 3 + 3); } for (let a = 0; a < 3; a++) { const f = w[e] * D[e * 3 + a] + G[e * 3 + a]; r[i * 3 + a] += f; r[j * 3 + a] -= f; } }
    for (let s = 0; s < sweeps; s++) { let moved = 0;
      for (let q = 0; q < m; q++) { // one joint after another is set to what suits both its stones best
        const e = s & 1 ? m - 1 - q : q, i = edges[e * 2], j = edges[e * 2 + 1], I = i * 3, J = j * 3, E = e * 3; if (gone[i] || gone[j] || (fixed[i] && fixed[j])) continue;
        const ci = fixed[i] ? 0 : 1, cj = fixed[j] ? 0 : 1, k = 1 / (ci + cj), x = D[E], y = D[E + 1], z = D[E + 2]; let u = (cj * r[J] - ci * r[I]) * k, v = (cj * r[J + 1] - ci * r[I + 1]) * k, t = (cj * r[J + 2] - ci * r[I + 2]) * k; // the force that would even out both
        const push = Math.max(0, w[e] + (u * x + v * y + t * z) / (x * x + y * y + z * z)), d = push - w[e]; w[e] = push; let gx = G[E] + u - d * x, gy = G[E + 1] + v - d * y, gz = G[E + 2] + t - d * z; const l = Math.sqrt(gx * gx + gy * gy + gz * gz), c = l > cap[e] ? cap[e] / l : 1; gx *= c; gy *= c; gz *= c;
        u = d * x + gx - G[E]; v = d * y + gy - G[E + 1]; t = d * z + gz - G[E + 2]; G[E] = gx; G[E + 1] = gy; G[E + 2] = gz; r[I] += u; r[I + 1] += v; r[I + 2] += t; r[J] -= u; r[J + 1] -= v; r[J + 2] -= t; moved = Math.max(moved, (Math.abs(u) + Math.abs(v) + Math.abs(t)) / (load[i] || 1)); }
      if (moved < 2e-3) break; }
    const off = []; let worst = 0; for (let i = 0; i < n; i++) if (!gone[i] && !fixed[i]) { const u = Math.hypot(r[i * 3], r[i * 3 + 1], r[i * 3 + 2]) / (load[i] || 1); off.push([u, i]); worst = Math.max(worst, u); }
    if (worst <= give) return { gone, w, fell, round };
    for (const [u, i] of off) if (u > Math.max(give, worst * 0.6)) { gone[i] = 1; fell.push([round, i]); }
  }
  return { gone, w, fell, round: rounds };
}
