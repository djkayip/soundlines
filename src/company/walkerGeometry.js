import * as THREE from 'three';
import { lerp, smoothstep } from '../core/math.js';

/**
 * A visitor on foot: an upright form 2.1 m tall that hovers over the ground, laid up of bundles of parallel ribs, as the tracks of
 * this world are bundles of lines. Every rib stands proud, runs up one side, over the top and down the other, and keeps its distance
 * from the next. The innermost bundle is the hood; two pairs lie against its sides, each pair lower and turned further outward.
 * A drop of dark glass bulges from the hood; under its point the ribs close and run on down to the foot. Nothing else is on it.
 * It looks along -z; its foot is at the origin.
 *
 * aPart  what it is (0 rib, 1 drop), then for a rib: 0 on its crest to 1 down in the groove, and metres along it;
 *        for the drop: height in it, 0 to 1, and how far to its edge
 * aFlex  which way it gives when the form breathes (-1 left, 1 right), and how far out it lies: 0 hood to 2, and its rib as a fraction
 */
export const TALL = 2.1;
const PROUD = 0.026; // metres a rib stands out of its groove

/** The bundles. `turn`: which way their ribs are stacked, 0 to the side, 90° to the front; `deep`: half the length of the stack; `wide`: half the width of its largest rib; `from`: the share of the way over it, from the inner end, that is hidden and left out. */
const BUNDLES = [
  { side: 0, tier: 0, x: 0, z: 0.0, turn: 90, deep: 0.25, wide: 0.235, low: 0.07, top: 2.1, ribs: 19, from: 0 },
  ...[-1, 1].flatMap((side) => [
    { side, tier: 1, x: 0.185, z: 0.0, turn: 50, deep: 0.165, wide: 0.2, low: 0.09, top: 1.72, ribs: 12, from: 0.15 },
    { side, tier: 2, x: 0.3, z: 0.035, turn: 14, deep: 0.125, wide: 0.18, low: 0.16, top: 1.43, ribs: 10, from: 0.2 },
  ]),
];

export function walkerGeometry() {
  const pos = [], part = [], flex = [], idx = [];
  /** All drawn together toward the foot, and the head bowed a little. */
  const put = (x, y, z, p, f) => { const k = lerp(0.7, 1, smoothstep(0, 1.5, y)); pos.push(x * k, y, z * k - 0.05 * smoothstep(1.4, 2.1, y)); part.push(...p); flex.push(...f); return pos.length / 3 - 1; };

  /** One closed line of a rib: two uprights joined by arcs above and below. `inset` metres inside the largest. */
  const loop = (b, inset) => {
    const r = Math.max(0.001, b.wide - inset), low = b.low + inset + r, top = b.top - inset - r, out = [];
    for (let i = 0; i <= 9; i++) { const a = Math.PI * (i / 9); out.push([Math.cos(a) * r, top + Math.sin(a) * r]); }
    for (const t of [0.33, 0.67]) out.push([-r, lerp(top, low, t)]);
    for (let i = 0; i <= 7; i++) { const a = Math.PI * (1 + i / 7); out.push([Math.cos(a) * r, low + Math.sin(a) * r]); }
    for (const t of [0.33, 0.67]) out.push([r, lerp(low, top, t)]);
    out.push(out[0]);
    return out;
  };
  for (const b of BUNDLES) {
    const a = (b.turn * Math.PI) / 180, out = b.side || 1, ax = Math.cos(a) * out, az = -Math.sin(a), tx = -az, tz = ax; // the stack goes outward and to the front
    const cx = b.x * b.side, way = []; let far = 0; // the way over the bundle from its inner end to its outer one, so that all ribs are equally broad
    for (let i = 0; i <= 200; i++) {
      const q = (i / 200 - 0.5) * Math.PI, s = Math.sign(q) * Math.abs(Math.sin(q)) ** 0.84 * b.deep, w = Math.max(0, Math.cos(q)) ** 0.84 * b.wide, last = way.at(-1);
      if (last) far += Math.hypot(s - last.s, w - last.w); way.push({ s, w, far });
    }
    const line = (u, sunk) => {
      const i = Math.min(199, Math.max(1, way.findIndex((p) => p.far >= u * far))), p = u >= 1 ? way[200] : way[i], ds = way[i + 1].s - way[i - 1].s, dw = way[i + 1].w - way[i - 1].w, l = Math.hypot(ds, dw);
      const s = p.s + (dw / l) * sunk, w = p.w - (ds / l) * sunk; // a groove goes straight in, whichever way the bundle faces there
      return loop(b, b.wide - w).map(([q, y]) => [cx + ax * s + tx * q, y, b.z + az * s + tz * q]);
    };
    for (let k = 0; k < b.ribs; k++) {
      const s = (t) => lerp(b.from, 1, (k + t) / b.ribs), rows = [[s(0), PROUD, 1], [s(0.26), 0, 0], [s(0.74), 0, 0], [s(1), PROUD, 1]].map(([at, sunk, groove]) => [line(at, sunk), groove]);
      for (let j = 0; j < 3; j++) { // each band has corners of its own, so that the ribs keep hard edges
        const from = pos.length / 3, n = rows[0][0].length; let along = 0;
        for (let i = 0; i < n; i++) {
          if (i) along += Math.hypot(...[0, 1, 2].map((c) => rows[1][0][i][c] - rows[1][0][i - 1][c]));
          for (const [pts, groove] of [rows[j], rows[j + 1]]) put(...pts[i], [0, groove, along], [b.side, b.tier + (k + 0.5) / b.ribs * 0.9]);
        }
        for (let i = 0; i < n - 1; i++) { const q = from + i * 2; idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
      }
    }
  }
  const face = (kind, f, ...v) => { const from = pos.length / 3; for (const [x, y, z, a, b] of v) put(x, y, z, [kind, a, b], f); for (let k = 1; k < v.length - 1; k++) idx.push(from, from + k, from + k + 1); };
  { // the drop: long facets that meet in a point below; it bulges furthest in its upper third
    const SIDES = 12, rows = [[1.99, 0.045, 0.02], [1.93, 0.115, 0.075], [1.82, 0.152, 0.115], [1.68, 0.145, 0.12], [1.5, 0.092, 0.095], [1.34, 0.036, 0.06], [1.22, 0.002, 0.03]];
    const at = (r, k) => { const [y, w, d] = rows[r], a = (k / SIDES) * Math.PI; return [-Math.cos(a) * w, y, -0.225 - Math.sin(a) * d, (y - 1.22) / 0.77, Math.abs(Math.cos(a))]; };
    for (let k = 0; k < SIDES; k++) for (let r = 0; r < rows.length - 1; r++) face(1, [0, 0], at(r, k), at(r, k + 1), at(r + 1, k + 1), at(r + 1, k));
    face(1, [0, 0], ...Array.from({ length: SIDES + 1 }, (_, k) => at(0, SIDES - k)));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 3)); g.setAttribute('aFlex', new THREE.Float32BufferAttribute(flex, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
