import * as THREE from 'three';
import { smoothstep } from '../core/math.js';

/**
 * A visitor's craft: a whale 7.3 m long, built and not grown. The hull is laid in long strips that meet in
 * hard edges from snout to tail, the fins are blades with a ridge, and a square hoop, kin to those of the
 * seeds, hangs free round the tail. It looks along -z, as cameras do, with the visitor's eye at the origin.
 *
 * aPart  what it is (0 hull, 1 blade, 2 hoop), then for the hull: share of the length, and turns round it from
 *        the belly, -0.5 to 0.5; for a blade: from root to tip, and across it from -1, its front edge, to 1
 * aFlex  how far it goes with the beat of the fins, and of the tail
 */
export const FIN_TIP = new THREE.Vector3(3.55, -0.1, 1.55);
const STRIPS = 12, RINGS = 20;
// Along the hull: place, half its width, height above and depth below the middle line, and how high that line lies.
const LINES = [[-3.4, 0.2, 0.12, 0.14, -0.2], [-3.05, 0.62, 0.42, 0.5, -0.12], [-2.3, 0.94, 0.66, 0.88, -0.03], [-1.3, 1.08, 0.8, 1.02, 0], [-0.2, 1.02, 0.8, 0.9, 0.02], [0.9, 0.74, 0.6, 0.54, 0.1], [1.8, 0.42, 0.38, 0.27, 0.16], [2.5, 0.24, 0.24, 0.17, 0.19], [3, 0.14, 0.12, 0.1, 0.2]];

export function whaleGeometry() {
  const pos = [], part = [], flex = [], idx = [];
  const put = (x, y, z, p, wing = 0) => { pos.push(x, y, z); part.push(...p); flex.push(wing, Math.max(0, (z - 0.1) / 3.6)); return pos.length / 3 - 1; };
  const spine = new THREE.CatmullRomCurve3(LINES.map(([z, w, up]) => new THREE.Vector3(z, w, up))), depth = new THREE.CatmullRomCurve3(LINES.map(([z, , , down, y]) => new THREE.Vector3(z, down, y)));
  const ring = Array.from({ length: RINGS }, (_, i) => { const t = i / (RINGS - 1), a = spine.getPoint(t), b = depth.getPoint(t); return { t, z: a.x, w: a.y, up: a.z, down: b.y, y: b.z }; });
  const at = (r, turn) => { const a = turn * Math.PI * 2, s = Math.sin(a), c = -Math.cos(a), sq = 1 / (Math.abs(s) ** 2.5 + Math.abs(c) ** 2.5) ** 0.4; return [s * sq * r.w, r.y + c * sq * (c > 0 ? r.up : r.down), r.z]; };
  for (let k = 0; k < STRIPS; k++) { // each strip has corners of its own, so that it stays crisp against its neighbours
    const from = pos.length / 3, a = k / STRIPS - 0.5, b = (k + 1) / STRIPS - 0.5;
    for (const r of ring) { put(...at(r, a), [0, r.t, a]); put(...at(r, b), [0, r.t, b]); }
    for (let i = 0; i < RINGS - 1; i++) { const q = from + i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  }
  { const r = ring[0], from = put(0, r.y, r.z - 0.05, [0, 0, 0]); for (let k = 0; k <= STRIPS; k++) put(...at(r, k / STRIPS - 0.5), [0, 0, k / STRIPS - 0.5]); for (let k = 0; k < STRIPS; k++) idx.push(from, from + k + 2, from + k + 1); }
  /** A blade: `edge(u)` gives its front and its rear, the ridge between them stands out by `thick(u)` on both faces. */
  const blade = (n, side, edge, thick, wing) => {
    for (const face of [1, -1]) for (const [p, q] of [[0, 1], [1, 2]]) {
      const from = pos.length / 3;
      for (let i = 0; i <= n; i++) {
        const u = i / n, [front, rear, up] = edge(u), ridge = front.clone().lerp(rear, 0.36).addScaledVector(up, thick(u) * face), row = [front, ridge, rear];
        for (const j of [p, q]) put(row[j].x * side, row[j].y, row[j].z, [1, u, [-1, -0.28, 1][j]], wing * u);
      }
      for (let i = 0; i < n; i++) { const a = from + i * 2, turned = side * face > 0; idx.push(...(turned ? [a, a + 1, a + 2, a + 1, a + 3, a + 2] : [a, a + 2, a + 1, a + 1, a + 2, a + 3])); }
    }
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), OUT = V(1, 0, 0);
  for (const side of [-1, 1]) {
    blade(8, side, (u) => [V(0.85, -0.42, -1.55).lerp(FIN_TIP, u).add(V(0, 0.16 * Math.sin(u * 3.1), -0.62 * Math.sin(u * Math.PI) * (1 - u * 0.5))), V(0.8, -0.42, -0.2).lerp(FIN_TIP, u).add(V(0, 0.16 * Math.sin(u * 3.1), 0.14 * Math.sin(u * Math.PI))), UP], (u) => 0.12 * (1 - u) + 0.01, 1);
    blade(5, side, (u) => [V(0.02, 0.2, 2.45).lerp(V(1.75, 0.24, 3.85), u ** 0.92), V(0.02, 0.2, 3.3).lerp(V(1.75, 0.24, 3.85), u).add(V(0, 0, 0.1 * Math.sin(u * Math.PI))), UP], (u) => 0.08 * (1 - u) + 0.008, 0);
  }
  blade(3, 1, (u) => [V(0, 0.7, 0.35).lerp(V(0, 1.3, 1.55), u), V(0, 0.42, 1.5).lerp(V(0, 1.3, 1.55), u), OUT], (u) => 0.07 * (1 - u) + 0.006, 0);
  { // the hoop
    const n = 40, R = 0.86, z = 1.95, y = 0.17, wide = 0.055;
    const corner = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
    for (let e = 0; e < 4; e++) {
      const from = pos.length / 3;
      for (let i = 0; i <= n; i++) for (const c of [corner[e], corner[(e + 1) % 4]]) { const a = (i / n) * Math.PI * 2, r = R + c[0] * wide * 0.6; put(Math.cos(a) * r, y + Math.sin(a) * r, z + c[1] * wide, [2, i / n, 0]); }
      for (let i = 0; i < n; i++) { const a = from + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 3)); g.setAttribute('aFlex', new THREE.Float32BufferAttribute(flex.map((v) => smoothstep(0, 1, v)), 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
