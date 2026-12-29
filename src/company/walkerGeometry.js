import * as THREE from 'three';
import { lerp, smoothstep } from '../core/math.js';

/**
 * A visitor on foot: an upright, sealed form 2.1 m tall that hovers over the ground. It is laid up of closed loops, one behind the
 * other: from the back they widen to the outline with its shoulders, close to a hood, and from there go down in terraces
 * to a long narrow channel, in which a faceted drop of light hangs where a face would be. It looks along -z; its foot is at the origin.
 *
 * aPart  what it is (0 shell, 1 terrace, 2 floor of the channel, 3 drop), then its height as a share of the whole, and what stands
 *        upright between two terraces (1) or how far a point is from the middle of the floor
 */
export const TALL = 2.1;
const HALF = 30; // points up one side of a loop

/** One side of the outline from foot to crown, `u` from 0 to 1: half its width and its height. */
const cos = (a) => Math.max(0, Math.cos(a)); // a hair below zero it has no root
const outline = (u) => {
  if (u < 0.3) { const a = (u / 0.3) * Math.PI * 0.5; return [0.3 * Math.sin(a) ** 0.8, 0.34 * (1 - Math.cos(a))]; }
  if (u < 0.55) { const t = (u - 0.3) / 0.25; return [lerp(0.3, 0.37, t), lerp(0.34, 1.46, t)]; }
  if (u < 0.7) { const a = ((u - 0.55) / 0.15) * Math.PI * 0.5; return [0.235 + 0.135 * cos(a) ** 0.6, 1.46 + 0.13 * Math.sin(a)]; }
  const a = ((u - 0.7) / 0.3) * Math.PI * 0.5; return [0.235 * cos(a) ** 0.85, 1.59 + 0.51 * Math.sin(a)];
};
const channel = (u) => { // without shoulders
  if (u < 0.3) { const a = (u / 0.3) * Math.PI * 0.5; return [0.135 * Math.sin(a), 0.2 + 0.17 * (1 - Math.cos(a))]; }
  if (u < 0.7) { const t = (u - 0.3) / 0.4; return [lerp(0.135, 0.15, t), lerp(0.37, 1.68, t)]; }
  const a = ((u - 0.7) / 0.3) * Math.PI * 0.5; return [0.15 * cos(a), 1.68 + 0.26 * Math.sin(a)];
};
/** The loops: how far in from the outline (1 is the channel, 2 its middle line), how far forward, and what lies between it and the next. */
const LOOPS = [[2, 0.2, 0, 0], [1, 0.195, 0, 0], [0.45, 0.165, 0, 0], [0.14, 0.09, 0, 0], [0, 0, 0, 0], [0.05, -0.09, 0, 0], [0.2, -0.165, 0, 0]];
for (let k = 0; k < 6; k++) { const s = 0.34 + k * 0.11, z = -0.2 + k * 0.024; LOOPS.push([s, z, 1, 0], [s + 0.09, z - 0.004, 1, 1]); }
LOOPS.push([1, -0.045, 2, 0], [2, -0.03, 2, 0]);

export function walkerGeometry() {
  const pos = [], part = [], idx = [];
  const point = (s, z, i) => {
    const side = i <= HALF ? 1 : -1, u = (i <= HALF ? i : 2 * HALF - i) / HALF, a = outline(u), b = channel(u);
    let w, y; if (s <= 1) { w = lerp(a[0], b[0], s); y = lerp(a[1], b[1], s); } else { w = b[0] * (2 - s); y = b[1]; }
    return [w * side, y, z * lerp(0.86, 1.06, smoothstep(0.2, 1.4, y)) - 0.075 * smoothstep(1.45, 2, y)]; // the head bows forward a little
  };
  for (let l = 0; l < LOOPS.length - 1; l++) { // each band has corners of its own, so that the terraces keep hard edges
    const [s, z, kind, up] = LOOPS[l], [s2, z2] = LOOPS[l + 1], from = pos.length / 3, n = 2 * HALF;
    for (let i = 0; i <= n; i++) for (const [a, b, inner] of [[s, z, 0], [s2, z2, 1]]) { const p = point(a, b, i % n); pos.push(...p); part.push(kind, p[1] / TALL, kind === 2 ? 1 - inner : up); }
    for (let i = 0; i < n; i++) { const q = from + i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  }
  { // the drop: six facets round, blunt above, drawn out to a point below
    const mid = [0, 1.66, -0.175], ring = (r, y, deep) => Array.from({ length: 6 }, (_, k) => { const a = ((k + 0.5) / 6) * Math.PI * 2; return [Math.cos(a) * r, y, mid[2] + Math.sin(a) * r * deep]; });
    const rows = [ring(0.034, 1.84, 0.7), ring(0.086, 1.73, 0.8), ring(0.07, 1.58, 0.8), ring(0.002, 1.24, 0.8)], face = (...v) => { const from = pos.length / 3; for (const p of v) { pos.push(...p); part.push(3, p[1] / TALL, smoothstep(1.24, 1.7, p[1])); } for (let k = 1; k < v.length - 1; k++) idx.push(from, from + k + 1, from + k); };
    face(...[...rows[0]].reverse());
    for (let r = 0; r < 3; r++) for (let k = 0; k < 6; k++) face(rows[r][k], rows[r + 1][k], rows[r + 1][(k + 1) % 6], rows[r][(k + 1) % 6]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
