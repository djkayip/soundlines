/*
 * Adaptive dual contouring. An octree closes in on the surface; each leaf places one
 * vertex where the planes crossing it meet, so corners stay sharp; cells whose surface is
 * flat enough are merged, so a plain wall costs a handful of triangles.
 */
const EDGE = [[0, 4], [1, 5], [2, 6], [3, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 1], [2, 3], [4, 5], [6, 7]];
const CELL_FACE = [[0, 4, 0], [1, 5, 0], [2, 6, 0], [3, 7, 0], [0, 2, 1], [4, 6, 1], [1, 3, 1], [5, 7, 1], [0, 1, 2], [2, 3, 2], [4, 5, 2], [6, 7, 2]];
const CELL_EDGE = [[0, 1, 2, 3, 0], [4, 5, 6, 7, 0], [0, 4, 1, 5, 1], [2, 6, 3, 7, 1], [0, 2, 4, 6, 2], [1, 3, 5, 7, 2]];
const FACE_FACE = [[[4, 0], [5, 1], [6, 2], [7, 3]], [[2, 0], [6, 4], [3, 1], [7, 5]], [[1, 0], [3, 2], [5, 4], [7, 6]]];
const FACE_EDGE = [
  [[1, 4, 0, 5, 1, 1], [1, 6, 2, 7, 3, 1], [0, 4, 6, 0, 2, 2], [0, 5, 7, 1, 3, 2]],
  [[0, 2, 3, 0, 1, 0], [0, 6, 7, 4, 5, 0], [1, 2, 0, 6, 4, 2], [1, 3, 1, 7, 5, 2]],
  [[1, 1, 0, 3, 2, 0], [1, 5, 4, 7, 6, 0], [0, 1, 5, 0, 4, 1], [0, 3, 7, 2, 6, 1]],
];
const EDGE_EDGE = [[[3, 2, 1, 0], [7, 6, 5, 4]], [[5, 1, 4, 0], [7, 3, 6, 2]], [[6, 4, 2, 0], [7, 5, 3, 1]]];
const EDGE_OF = [[3, 2, 1, 0], [7, 5, 6, 4], [11, 10, 9, 8]];
const ORDER = [[0, 0, 1, 1], [0, 1, 0, 1]];
/** Midpoints that must agree with a corner before eight cells may become one. */
const MID_FACES = [[0, 3, 1, 2], [4, 7, 5, 6], [0, 5, 1, 4], [2, 7, 3, 6], [0, 6, 2, 4], [1, 7, 3, 5]];

/** A cell's sums. Plain numbers in a plain array: tens of thousands of tiny typed arrays are slow to make and long to be given back. */
const nought = () => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const EMPTY = { mask: 0 }, FULL = { mask: 255 };
const STEEPEST = 1.55; // no field here changes faster than this per unit

class Cell {
  constructor(size, mask, list) { this.size = size; this.mask = mask; this.list = list; this.kids = null; this.v = -1; this.q = null; this.p = null; }
}
const drawable = (c) => c instanceof Cell;

/**
 * @param {import('./solids.js').Field} field
 * @param {{min:number[], max:number[]}} box
 * @param {{voxel:number, tolerance:number, coarsest?:number}} o  coarsest: largest merged cell, in voxels
 * @returns {{cells: Cell[], tris: number[]}}
 */
export function contour(field, box, { voxel, tolerance, coarsest = 8 }) {
  const N = [0, 1, 2].map((i) => Math.max(1, Math.ceil((box.max[i] - box.min[i]) / voxel))), O = box.min;
  let size = 1; while (size < Math.max(...N)) size *= 2;
  const sx = N[0] + 1, sy = N[1] + 1, corner = new Float32Array(sx * sy * (N[2] + 1)).fill(NaN), crossings = new Map(), H = [];
  const value = (i, j, k, list) => {
    const at = i + sx * (j + sy * k); let v = corner[at];
    if (v !== v) { v = field.at(O[0] + i * voxel, O[1] + j * voxel, O[2] + k * voxel, list) || 1e-7; corner[at] = v; }
    return v;
  };

  /** Where the surface crosses a unit edge, and which way it faces there. Shared by the four cells around it. */
  const crossing = (i, j, k, axis, list) => {
    const key = (i + sx * (j + sy * k)) * 3 + axis; let at = crossings.get(key);
    if (at !== undefined) return at;
    const p = [O[0] + i * voxel, O[1] + j * voxel, O[2] + k * voxel], from = p[axis];
    let a = 0, b = 1, fa = value(i, j, k, list), fb = value(i + (axis === 0), j + (axis === 1), k + (axis === 2), list), t = 0.5;
    for (let n = 0; n < 4; n++) { // false position, kept off the ends
      t = a + (b - a) * Math.min(0.92, Math.max(0.08, fa / (fa - fb)));
      p[axis] = from + t * voxel;
      const f = field.at(p[0], p[1], p[2], list);
      if (Math.abs(f) < 0.004) break;
      if (f < 0 === fa < 0) { a = t; fa = f; } else { b = t; fb = f; }
    }
    const e = 0.06, [x, y, z] = p;
    const f0 = field.at(x + e, y - e, z - e, list), f1 = field.at(x - e, y - e, z + e, list), f2 = field.at(x - e, y + e, z - e, list), f3 = field.at(x + e, y + e, z + e, list);
    let nx = f0 - f1 - f2 + f3, ny = -f0 - f1 + f2 + f3, nz = -f0 + f1 - f2 + f3; const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    at = H.length; H.push(x, y, z, nx, ny, nz); crossings.set(key, at);
    return at;
  };

  const leaf = (x, y, z, list) => {
    let mask = 0;
    for (let c = 0; c < 8; c++) if (value(x + (c >> 2), y + ((c >> 1) & 1), z + (c & 1), list) < 0) mask |= 1 << c;
    if (mask === 0) return EMPTY;
    if (mask === 255) return FULL;
    const cell = new Cell(1, mask, list), q = (cell.q = nought()); // ATA(6) ATb(3) bb, point(3), n, normal(3)
    for (let e = 0; e < 12; e++) {
      const [a, b] = EDGE[e];
      if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
      const h = crossing(x + (a >> 2), y + ((a >> 1) & 1), z + (a & 1), e >> 2, list), px = H[h], py = H[h + 1], pz = H[h + 2], nx = H[h + 3], ny = H[h + 4], nz = H[h + 5], d = nx * px + ny * py + nz * pz;
      q[0] += nx * nx; q[1] += nx * ny; q[2] += nx * nz; q[3] += ny * ny; q[4] += ny * nz; q[5] += nz * nz;
      q[6] += nx * d; q[7] += ny * d; q[8] += nz * d; q[9] += d * d; q[10] += px; q[11] += py; q[12] += pz; q[13]++; q[14] += nx; q[15] += ny; q[16] += nz;
    }
    cell.p = settle(q, x, y, z, 1).p;
    return cell;
  };

  /** Best vertex for a cell and its mean squared distance to the planes it has to meet. */
  const settle = (q, x, y, z, s) => {
    const n = q[13], m = [q[10] / n, q[11] / n, q[12] / n];
    const r = [q[6] - q[0] * m[0] - q[1] * m[1] - q[2] * m[2], q[7] - q[1] * m[0] - q[3] * m[1] - q[4] * m[2], q[8] - q[2] * m[0] - q[4] * m[1] - q[5] * m[2]];
    const o = solve(q, r, 0.08 * n / 4), p = [m[0] + o[0], m[1] + o[1], m[2] + o[2]], lo = [x, y, z];
    let out = false;
    for (let i = 0; i < 3; i++) { const a = O[i] + (lo[i] - 0.02) * voxel, b = O[i] + (lo[i] + s + 0.02) * voxel; if (p[i] < a || p[i] > b) { out = true; p[i] = Math.min(b, Math.max(a, p[i])); } }
    const err = p[0] * (q[0] * p[0] + 2 * (q[1] * p[1] + q[2] * p[2] - q[6])) + p[1] * (q[3] * p[1] + 2 * (q[4] * p[2] - q[7])) + p[2] * (q[5] * p[2] - 2 * q[8]) + q[9];
    return { p, out, err: Math.max(0, err) / n };
  };

  const build = (x, y, z, s, list) => {
    if (x >= N[0] || y >= N[1] || z >= N[2]) return EMPTY;
    const half = (s * voxel) / 2, reach = half * 1.7321 * STEEPEST;
    const seen = field.probe(O[0] + x * voxel + half, O[1] + y * voxel + half, O[2] + z * voxel + half, reach, list);
    if (seen.lo > reach) return EMPTY;
    if (seen.hi < -reach) return FULL;
    if (s === 1) return leaf(x, y, z, seen.list);
    const h = s / 2, kids = [];
    let any = false, flat = s <= coarsest;
    for (let c = 0; c < 8; c++) { const k = build(x + (c >> 2) * h, y + ((c >> 1) & 1) * h, z + (c & 1) * h, h, seen.list); kids.push(k); if (drawable(k)) { any = true; if (k.kids) flat = false; } }
    if (!any) { if (kids.every((k) => k === EMPTY)) return EMPTY; if (kids.every((k) => k === FULL)) return FULL; }
    const cell = new Cell(s, 0, seen.list);
    cell.kids = kids;
    return any && flat ? merge(cell, x, y, z) : cell;
  };

  const merge = (cell, x, y, z) => {
    const { kids } = cell, sign = (k, c) => (kids[k].mask >> c) & 1;
    let mask = 0;
    for (let c = 0; c < 8; c++) mask |= sign(c, c) << c;
    if (mask === 0 || mask === 255) return cell;
    const at = (c) => (mask >> c) & 1;
    for (const [a, b] of EDGE) { const m = sign(a, b); if (m !== at(a) && m !== at(b)) return cell; }
    for (const [a, b, c, d] of MID_FACES) { const m = sign(a, b); if (m !== at(a) && m !== at(b) && m !== at(c) && m !== at(d)) return cell; }
    const q = nought();
    for (const k of kids) if (drawable(k)) for (let i = 0; i < 17; i++) q[i] += k.q[i];
    const r = settle(q, x, y, z, cell.size);
    if (r.out || r.err > tolerance * tolerance) return cell;
    for (const k of kids) if (drawable(k)) { // the merged vertex must keep near every one it replaces, along that one's own face
      const n = Math.hypot(k.q[14], k.q[15], k.q[16]) || 1, off = ((r.p[0] - k.p[0]) * k.q[14] + (r.p[1] - k.p[1]) * k.q[15] + (r.p[2] - k.p[2]) * k.q[16]) / n;
      if (n > k.q[13] * 0.97 && Math.abs(off) > tolerance * 5) return cell;
    }
    cell.kids = null; cell.mask = mask; cell.q = q; cell.p = r.p;
    return cell;
  };

  const top = build(0, 0, 0, size, field.root), cells = [], tris = [];
  if (!drawable(top)) return { cells, tris };
  (function number(c) { if (!drawable(c)) return; if (c.kids) c.kids.forEach(number); else { c.v = cells.length; cells.push(c); } })(top);

  const edge = (n, dir) => {
    if (!drawable(n[0]) || !drawable(n[1]) || !drawable(n[2]) || !drawable(n[3])) return;
    if (!n[0].kids && !n[1].kids && !n[2].kids && !n[3].kids) {
      let least = Infinity, flip = false, change = false;
      for (let i = 0; i < 4; i++) { const [a, b] = EDGE[EDGE_OF[dir][i]], m = (n[i].mask >> a) & 1, o = (n[i].mask >> b) & 1; if (n[i].size < least) { least = n[i].size; flip = m === 1; change = m !== o; } }
      if (!change) return;
      const [a, b, c, d] = n.map((k) => k.v), put = (i, j, k) => { if (i !== j && j !== k && k !== i) tris.push(i, j, k); };
      if (flip) { put(a, d, b); put(a, c, d); } else { put(a, b, d); put(a, d, c); }
      return;
    }
    for (const m of EDGE_EDGE[dir]) edge([0, 1, 2, 3].map((j) => (n[j].kids ? n[j].kids[m[j]] : n[j])), dir);
  };
  const face = (n, dir) => {
    if (!drawable(n[0]) || !drawable(n[1]) || (!n[0].kids && !n[1].kids)) return;
    for (const m of FACE_FACE[dir]) face([0, 1].map((j) => (n[j].kids ? n[j].kids[m[j]] : n[j])), dir);
    for (const m of FACE_EDGE[dir]) edge(ORDER[m[0]].map((o, j) => (n[o].kids ? n[o].kids[m[j + 1]] : n[o])), m[5]);
  };
  (function cell(n) {
    if (!drawable(n) || !n.kids) return;
    n.kids.forEach(cell);
    for (const [a, b, d] of CELL_FACE) face([n.kids[a], n.kids[b]], d);
    for (const m of CELL_EDGE) edge([0, 1, 2, 3].map((j) => n.kids[m[j]]), m[4]);
  })(top);
  return { cells, tris };
}

/** Pseudo-inverse of the 3 x 3 normal matrix times `r`; weak directions are left alone, which keeps flat cells tidy. */
function solve(q, r, floor) {
  const a = [q[0], q[1], q[2], q[3], q[4], q[5]], V = [1, 0, 0, 0, 1, 0, 0, 0, 1], id = (i, j) => (i > j ? id(j, i) : i === 0 ? j : i + j + 1);
  for (let sweep = 0; sweep < 5; sweep++) for (const [i, j, k] of [[0, 1, 2], [0, 2, 1], [1, 2, 0]]) { // Jacobi rotations
    const o = a[id(i, j)];
    if (Math.abs(o) < 1e-12) continue;
    const ii = a[id(i, i)], jj = a[id(j, j)], th = (jj - ii) / (2 * o), t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
    const ik = a[id(i, k)], jk = a[id(j, k)];
    a[id(i, i)] = ii - t * o; a[id(j, j)] = jj + t * o; a[id(i, j)] = 0; a[id(i, k)] = c * ik - s * jk; a[id(j, k)] = s * ik + c * jk;
    for (let m = 0; m < 3; m++) { const u = V[m * 3 + i], v = V[m * 3 + j]; V[m * 3 + i] = c * u - s * v; V[m * 3 + j] = s * u + c * v; }
  }
  const out = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const w = a[id(i, i)];
    if (w < floor) continue;
    const k = (V[i] * r[0] + V[3 + i] * r[1] + V[6 + i] * r[2]) / w;
    out[0] += V[i] * k; out[1] += V[3 + i] * k; out[2] += V[6 + i] * k;
  }
  return out;
}
