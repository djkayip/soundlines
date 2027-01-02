/* Where the sun stands, what it reaches, and how high one may build without taking it from a neighbour (solar envelope, Knowles). */
/** Direction to the sun: x east, z south (as in the world). `tilt`: declination, -23.4 at midwinter. */
export function sunAt(hour, tilt = -23.4, lat = 37.65) { const r = Math.PI / 180, h = (hour - 12) * 15 * r, d = tilt * r, f = lat * r; return [-Math.cos(d) * Math.sin(h), Math.sin(f) * Math.sin(d) + Math.cos(f) * Math.cos(d) * Math.cos(h), Math.sin(f) * Math.cos(d) * Math.cos(h) - Math.cos(f) * Math.sin(d)]; }
/**
 * Highest roof at (x, z) whose shadow never falls on a line that must see the sun (`keep`: [[x, z], [x, z]] pieces: the far side of a street, the edges of a court; `eye` above the ground).
 * Every hour and every piece gives one slanting plane. Beside the strip that the sun sweeps at that hour the roof may climb, by `flank` metres a metre, so that
 * between two hours a ridge is left instead of a needle: few hours, few clear facets.
 */
export function envelope(keep, suns, { eye = 0, most = 200, flank = 1.5 } = {}) {
  const P = []; for (const [[ax, az], [bx, bz]] of keep) for (const [x, y, z] of suns) { if (y < 0.02) continue; const l = Math.hypot(x, z), u = x / l, v = z / l, ex = bx - ax, ez = bz - az, det = u * ez - v * ex; if (Math.abs(det) > 1e-6 * Math.hypot(ex, ez)) P.push([(ez / det) * (y / l), (-ex / det) * (y / l), ax, az, -v, u, Math.min(0, ez * u - ex * v), Math.max(0, ez * u - ex * v)]); }
  return (x, z) => { let h = most; for (const [a, b, px, pz, nx, nz, lo, hi] of P) { const X = x - px, Z = z - pz, d = X * a + Z * b; if (d <= 0) continue; const o = X * nx + Z * nz, t = eye + d + flank * Math.max(0, lo - o, o - hi); if (t < h) h = t; } return h; };
}
