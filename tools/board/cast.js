// The parts of morph.js as a mesh, with the paint and joints of StackedDisc.js. A trial, not part of the app.
import { Matrix4, Quaternion, Vector3 } from 'three'; import { grade } from '../../src/core/math.js'; import { lift, slot, spot, turnOf, SLOTS, FOLDS } from './morph.js';
const BUTTON = [[0.185, 0.126, 'body'], [0.18, 0.127, 'deep'], [0.165, 0.16, 'body'], [0.15, 0.168, 'rim'], [0.1, 0.17, 'band'], [0.092, 0.148, 'deep'], [0.066, 0.148, 'deep'], [0.056, 0.17, 'body'], [0, 0.176, 'band']];
const UNDER = [[0.1, -0.24, 'deep'], [0.3, -0.15, 'under'], [0.42, -0.12, 'body'], [0.55, -0.095, 'body'], [0.56, -0.094, 'band'], [0.68, -0.07, 'band'], [0.69, -0.069, 'under'], [0.84, -0.045, 'under'], [0.97, -0.025, 'under'], [1, 0, 'rim'], [0.975, 0.022, 'rim']];
/** A sheet of rings and spokes bent by `put`, with normals taken from the shape itself. */
function sheet(mb, rings, spokes, put, p) {
  const start = mb.count, row = spokes.length, at = rings.map(([r, y]) => spokes.map((q) => put(r, y, q))), n = new Vector3(), a = new Vector3(), b = new Vector3();
  rings.forEach(([r, , tone], i) => spokes.forEach((q, s) => {
    a.subVectors(at[Math.min(rings.length - 1, i + 1)][s], at[Math.max(0, i - 1)][s]); const l = at[i], e = 2 * Math.PI, z = s === 0 ? row - 2 : s - 1, w = s === row - 1 ? 1 : s + 1; b.subVectors(l[w], l[z]);
    if (b.lengthSq() < 1e-9) b.set(-Math.sin(q), 0, Math.cos(q)); n.crossVectors(a, b); if (n.lengthSq() < 1e-12) n.set(0, i > rings.length / 2 ? 1 : -1, 0); n.normalize(); const c = p[tone]; mb.vertex(l[s], n, c, c, q * 6, r * 14);
  }));
  mb.grids.push({ start, rows: rings.length, row, round: true }); for (let i = 0; i < rings.length - 1; i++) for (let s = 0; s < row - 1; s++) { const v = start + i * row + s; mb.idx.push(v, v + row, v + 1, v + 1, v + row, v + row + 1); }
}
export function cast({ foot, dishes, stems, W }, p, detail, mb) {
  const seg = grade(24, 56, detail), M = new Matrix4(), S = new Vector3(), V = (a) => new Vector3(...a), Y = new Vector3(0, 1, 0), still = new Quaternion(), turns = dishes.map((d) => new Quaternion(...turnOf(d.lean)));
  M.compose(new Vector3(0, 0.2, 0), still, S.set(foot, foot * 0.6, foot));
  mb.lathe([[1, -0.12, p.under], [1, 0.02, p.rim], [0.86, 0.045, p.body], [0.85, 0.045, p.deep], [0.72, 0.06, p.deep], [0.71, 0.06, p.band], [0.5, 0.085, p.body], [0.3, 0.16, p.deep], [0.16, 0.3, p.body], [0.1, 0.5, p.body]], seg, M);
  for (const s of stems) {
    const lo = dishes[s.from], hi = dishes[s.to], from = lo ? V(lo.at) : V(s.root), to = V(hi.at); if (lo?.body) from.y += lo.body * 0.8; if (s.root && lo) from.copy(V(s.root)); const w = s.w, way = to.clone().sub(from), len = way.length(), rise = new Quaternion().setFromUnitVectors(Y, way.normalize()), level = rise.clone().invert();
    const a = Math.min(w * 1.9, lo ? lo.R * 0.36 : 99), b = Math.min(w * 2.4, hi.R * 0.4), root = (lo ? turns[s.from] : still).clone().multiply(level), crown = turns[s.to].clone().multiply(level), pivot = lo ? V(lo.at) : from;
    M.compose(from, rise, S.set(1, len, 1)); const feet = [1, 0.45], neck = [0, 0, 0, 0.12, 0.5, 1];
    mb.lathe([[a, 0, p.deep], [Math.min(a, w * 1.25), 0.16, p.body], [w * 0.72, 0.42, p.band], [w * 0.8, 0.6, p.body], [Math.min(b, w * 1.5), 0.82, p.deep], [b, 1 - (0.02 * hi.thick) / len, p.under]], grade(8, 16, detail), M, { joint: (i) => (i < 2 ? [pivot, lo?.tier ?? 1, (lo?.amp ?? 0) * feet[i], still.clone().slerp(root, feet[i])] : [to, hi.tier, hi.amp * neck[i], still.clone().slerp(crown, neck[i])]) });
  }
  dishes.forEach((d, i) => {
    const at = V(d.at), turn = turns[i]; mb.rock(at, d.tier, d.amp);
    const top = d.top ? BUTTON : [[0.17, 0.15, 'band'], [0.13, 0.2, 'deep'], [0.09, 0.215, 'body'], [0, 0.22, 'band']], b1 = 0.8, b2 = 0.66, b3 = 0.38;
    const rings = d.body ? [[0.1, -0.24, 'deep'], [0.3, -0.16, 'under'], [0.55, -0.1, 'body'], [0.56, -0.098, 'band'], [0.69, -0.07, 'band'], [0.7, -0.068, 'under'], [0.97, -0.02, 'under'], [1, 0, 'rim'], [1, 0.03, 'rim'], [0.985, 0.04, 'deep'], [0.95, 0.06, 'deep'], [0.94, 0.06, 'rim'], [0.8, 0.06, 'body'], [0.79, 0.06, 'band'], [0.62, 0.06, 'band'], [0.61, 0.06, 'body'], [0.4, 0.06, 'deep'], [0.39, 0.06, 'body'], [0.16, 0.1, 'deep'], [0, 0.12, 'band']]
      : [...UNDER, [0.9, 0.034, 'body'], [b1, 0.05, 'body'], [b1 - 0.01, 0.05, 'band'], [b2, 0.066, 'band'], [b2 - 0.01, 0.066, 'body'], [0.52, 0.085, 'body'], [b3, 0.1, 'deep'], [b3 - 0.08, 0.112, 'body'], ...top];
    let spokes = Array.from({ length: seg + 1 }, (_, s) => (s / seg) * Math.PI * 2); const n = d.slots ?? SLOTS;
    if (d.cut >= 0.08) { const wide = 0.12 + (0.42 - 0.12) * d.cut, e = 0.0015; for (let k = 0; k < n; k++) for (const f of [0, wide]) for (const o of [-e, e]) spokes.push((((d.face + ((k + f) / n) * Math.PI * 2 + o) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)); spokes = [...new Set(spokes)].sort((x, y) => x - y); }
    if (Math.abs(d.wave) > 0.05) for (let k = 0; k < FOLDS; k++) for (const f of [0, 0.5]) for (const o of [-0.004, 0.004]) spokes.push((((d.face + ((k + f) / FOLDS) * Math.PI * 2 + o) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)); spokes.sort((x, y) => x - y);
    sheet(mb, rings, spokes, (r, y, q) => { const most = slot(d, q), R = Math.min(r, most), [x, z] = spot(d, R, q); return new Vector3(x, y * d.thick + lift(d, R, q) + (d.body && y > 0.05 ? d.body * (1 - r) : 0), z).applyQuaternion(turn).add(at); }, p);
  });
  mb.rock();
}
