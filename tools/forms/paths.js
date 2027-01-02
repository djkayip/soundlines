/*
 * Ways drawn together into bundles, after Frei Otto's threads in water (the model behind Kartal-Pendik): each way may be a little longer than the straight one,
 * and for that all of them together grow much shorter. Forces as in force-directed edge bundling (Holten and van Wijk 2009).
 */
/** @param ways [[[x, z], [x, z]], ...] ends stay put  @param slack how much longer a way may become (0.06 = 6 %)  @param reach from how far threads draw each other */
export function bundle(ways, { slack = 0.08, reach = 40, points = 48, turns = 260, pull = 0.5 } = {}) {
  const L = ways.map(([a, b]) => Array.from({ length: points + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / points, a[1] + ((b[1] - a[1]) * i) / points])), dir = ways.map(([a, b]) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, l]; });
  const length = (p) => { let s = 0; for (let i = 1; i < p.length; i++) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return s; };
  for (let t = 0; t < turns; t++) {
    const heat = pull * (1 - t / turns) + 0.06, next = L.map((p) => p.map((q) => [...q]));
    L.forEach((p, a) => { for (let i = 1; i < points; i++) {
      let sx = 0, sz = 0, sum = 0; const [x, z] = p[i];
      L.forEach((q, b) => { if (b === a) return; const along = Math.abs(dir[a][0] * dir[b][0] + dir[a][1] * dir[b][1]); if (along < 0.5) return; // only what goes much the same way is drawn together
        let best = Infinity, n; for (const r of q) { const d = (r[0] - x) ** 2 + (r[1] - z) ** 2; if (d < best) { best = d; n = r; } } const w = along * Math.exp(-best / (reach * reach)); sx += w * (n[0] - x); sz += w * (n[1] - z); sum += w; });
      const mx = (p[i - 1][0] + p[i + 1][0]) / 2 - x, mz = (p[i - 1][1] + p[i + 1][1]) / 2 - z; next[a][i] = [x + (sum ? (heat * sx) / (sum + 0.3) : 0) + 0.45 * mx, z + (sum ? (heat * sz) / (sum + 0.3) : 0) + 0.45 * mz]; } });
    next.forEach((p, a) => { for (let k = 0; k < 60 && length(p) > dir[a][2] * (1 + slack); k++) for (let i = 1; i < points; i++) for (const c of [0, 1]) p[i][c] += 0.5 * ((p[i - 1][c] + p[i + 1][c]) / 2 - p[i][c]); L[a] = p; }); // a thread that has become too long is pulled tighter
  }
  const cell = 3, used = new Set(), own = L.reduce((s, p) => s + length(p), 0); for (const p of L) for (let i = 1; i < p.length; i++) for (let k = 0; k < 12; k++) { const u = k / 12; used.add(`${Math.round((p[i - 1][0] + (p[i][0] - p[i - 1][0]) * u) / cell)},${Math.round((p[i - 1][1] + (p[i][1] - p[i - 1][1]) * u) / cell)}`); }
  return { lines: L, detour: L.map((p, a) => length(p) / dir[a][2]), walked: own, built: used.size * cell * 0.8 };
}
