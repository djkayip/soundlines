// Draws a mesh as a model in clay, without a browser: light of the sun, and light of the sky from 72 sides.
import zlib from 'node:zlib'; import fs from 'node:fs'; import { contour } from '../../src/ruins/contour.js';
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], X = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
/** A field as triangles; what stands nowhere on the ground is kept, or a fault in a method would be hidden. */
export function mesh(field, { voxel = 1, tolerance = 0.06, pad = 2, floor = -1 } = {}) {
  const t0 = performance.now(), b = field.box, { cells, tris } = contour(field, { min: [b.min[0] - pad, Math.min(floor, b.min[1]), b.min[2] - pad], max: b.max.map((v) => v + pad) }, { voxel, tolerance });
  const position = new Float32Array(cells.length * 3); cells.forEach(({ p }, i) => position.set(p, i * 3)); return { position, index: Uint32Array.from(tris), ms: Math.round(performance.now() - t0), tris: tris.length / 3 };
}
function raster(P, I, M, w, h, D, hit) { // M: [ux uy uz u0, vx.., wz..] in pixels, larger w = nearer
  for (let t = 0; t < I.length; t += 3) {
    const q = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let c = 0; c < 3; c++) { const o = I[t + c] * 3, x = P[o], y = P[o + 1], z = P[o + 2]; let k = 1; if (M[3]) k = 1 / Math.max(1e-3, M[3][0] * x + M[3][1] * y + M[3][2] * z + M[3][3]); for (let r = 0; r < 3; r++) { const m = M[r], v = m[0] * x + m[1] * y + m[2] * z + m[3]; q[c * 3 + r] = r < 2 || M[3] ? v * k : v; } if (M[3]) q[c * 3 + 2] = k; }
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = q, area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(area) < 1e-9) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), x1 = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)), y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), y1 = Math.min(h - 1, Math.floor(Math.max(ay, by, cy) - 0.5)), e = 1 / area;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5, a = ((bx - px) * (cy - py) - (by - py) * (cx - px)) * e, b = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) * e, c = 1 - a - b; if (a < -1e-5 || b < -1e-5 || c < -1e-5) continue;
      const z = a * az + b * bz + c * cz, i = y * w + x; if (z > D[i]) { D[i] = z; if (hit) hit[i] = t / 3; }
    }
  }
}
/** @param m {position,index}  o: { from: direction to the eye, at: point looked at, wide: metres across, width, height, eye?: distance (perspective), sun, hue(x,y,z,n,tri) → [r,g,b]|null, ground } */
export function draw(m, file, { from = [0.75, 0.5, 0.9], at, wide, width = 640, height = 440, eye = 0, sun = [-0.5, 0.75, 0.55], hue, ground = true, sky = 72, line = 1, cut = null, paper = [243, 233, 229], soft = 0.9, fill = 0 }) {
  let { position: P, index: I } = m; const S = 2, w = width * S, h = height * S, W = unit(from), U = unit(X(Math.abs(W[1]) > 0.99 ? [0, 0, -1] : [0, 1, 0], W)), V = X(W, U), k = w / wide;
  if (cut) { const keep = []; for (let t = 0; t < I.length; t += 3) { const o = [0, 1, 2].map((c) => I[t + c] * 3); if (o.every((q) => cut(P[q], P[q + 1], P[q + 2]))) keep.push(I[t], I[t + 1], I[t + 2]); } I = Uint32Array.from(keep); }
  const E = at.map((v, i) => v + W[i] * eye), D = new Float32Array(w * h).fill(-1e9), T = new Int32Array(w * h).fill(-1), f = k * eye;
  const M = eye ? [[...U.map((v, i) => v * f - (W[i] * w) / 2), 0], [...V.map((v, i) => -v * f - (W[i] * h) / 2), 0], [...W, 0], [...W.map((v) => -v), dot(W, E)]] : [[...U.map((v) => v * k), w / 2 - dot(U, at) * k], [...V.map((v) => -v * k), h / 2 + dot(V, at) * k], [...W, -dot(W, at)]];
  if (eye) { M[0][3] = -dot(U, E) * f + (dot(W, E) * w) / 2; M[1][3] = dot(V, E) * f + (dot(W, E) * h) / 2; }
  raster(P, I, M, w, h, D, T);
  const nt = I.length / 3, F = new Float32Array(nt * 3), box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], N = new Float32Array(P.length), C3 = new Float32Array(nt * 9);
  for (let t = 0; t < nt; t++) { const [a, b, c] = [0, 1, 2].map((j) => I[t * 3 + j] * 3), n = X([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]); F.set(n, t * 3); for (const o of [a, b, c]) for (let j = 0; j < 3; j++) { N[o + j] += n[j]; box[j] = Math.min(box[j], P[o + j]); box[j + 3] = Math.max(box[j + 3], P[o + j]); } }
  const round = Array.from({ length: P.length / 3 }, () => []); for (let t = 0; t < nt; t++) for (let j = 0; j < 3; j++) round[I[t * 3 + j]].push(t); // at each corner only faces that go on nearly as this one does are taken together
  for (let t = 0; t < nt; t++) { const f = unit([F[t * 3], F[t * 3 + 1], F[t * 3 + 2]]); for (let j = 0; j < 3; j++) { const s = [0, 0, 0]; for (const q of round[I[t * 3 + j]]) { const g = [F[q * 3], F[q * 3 + 1], F[q * 3 + 2]], l = Math.hypot(...g) || 1; if (dot(f, g) > soft * l) for (let e = 0; e < 3; e++) s[e] += g[e]; } C3.set(unit(s), t * 9 + j * 3); } }
  const mid = [0, 1, 2].map((j) => (box[j] + box[j + 3]) / 2), R = Math.hypot(...[0, 1, 2].map((j) => (box[j + 3] - box[j]) / 2)) * 1.02, n = w * h, Q = new Float32Array(n * 3), G = new Float32Array(n * 3), on = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { // where each pixel is, and which way it faces
    const i = y * w + x; let p, g;
    if (D[i] > -1e8) { const a = (x + 0.5 - w / 2) / k, b = (h / 2 - y - 0.5) / k; if (eye) { const z = 1 / D[i]; p = E.map((v, j) => v + ((U[j] * a + V[j] * b) / eye - W[j]) * z); } else p = at.map((v, j) => v + U[j] * a + V[j] * b + W[j] * D[i]);
      const t = T[i], fn = unit([F[t * 3], F[t * 3 + 1], F[t * 3 + 2]]); let s = [0, 0, 0]; const [A, B, C] = [0, 1, 2].map((j) => I[t * 3 + j] * 3), pa = [P[A], P[A + 1], P[A + 2]], e1 = sub([P[B], P[B + 1], P[B + 2]], pa), e2 = sub([P[C], P[C + 1], P[C + 2]], pa), e0 = sub(p, pa), d00 = dot(e1, e1), d01 = dot(e1, e2), d11 = dot(e2, e2), d20 = dot(e0, e1), d21 = dot(e0, e2), dn = d00 * d11 - d01 * d01 || 1, bb = (d11 * d20 - d01 * d21) / dn, cc = (d00 * d21 - d01 * d20) / dn;
      [1 - bb - cc, bb, cc].forEach((q, e) => { for (let j = 0; j < 3; j++) s[j] += C3[t * 9 + e * 3 + j] * q; });
      g = unit(s); on[i] = 1; if (dot(g, W) < 0 && !eye) g = g.map((v) => -v);
    } else if (ground) { const a = (x + 0.5 - w / 2) / k, b = (h / 2 - y - 0.5) / k, o = eye ? E : at.map((v, j) => v + U[j] * a + V[j] * b), d = eye ? [0, 1, 2].map((j) => (U[j] * a + V[j] * b) / eye - W[j]) : W.map((v) => -v), t = -o[1] / d[1]; if (d[1] < -1e-3 && t > (eye ? 0 : -1e9)) { p = o.map((v, j) => v + d[j] * t); g = [0, 1, 0]; on[i] = 2; } }
    if (p) { Q.set(p, i * 3); G.set(g, i * 3); }
  }
  const light = (dir, size, each) => { const d = unit(dir), u = unit(X(Math.abs(d[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0], d)), v = X(d, u), s = size / (2 * R), Z = new Float32Array(size * size).fill(-1e9); raster(P, I, [[...u.map((c) => c * s), size / 2 - dot(u, mid) * s], [...v.map((c) => c * s), size / 2 - dot(v, mid) * s], [...d, 0]], size, size, Z);
    const see = (i, off) => { const px = Q[i * 3] + G[i * 3] * off, py = Q[i * 3 + 1] + G[i * 3 + 1] * off, pz = Q[i * 3 + 2] + G[i * 3 + 2] * off, a = Math.floor((px * u[0] + py * u[1] + pz * u[2] - dot(u, mid)) * s + size / 2), b = Math.floor((px * v[0] + py * v[1] + pz * v[2] - dot(v, mid)) * s + size / 2); return a < 0 || b < 0 || a >= size || b >= size ? 1 : Z[b * size + a] > px * d[0] + py * d[1] + pz * d[2] + off * 0.6 ? 0 : 1; }; each(d, see); };
  const sunlit = new Float32Array(n), open = new Float32Array(n), most = new Float32Array(n);
  light(sun, 2400, (d, see) => { const off = (2 * R) / 2400 * 2.2; for (let i = 0; i < n; i++) if (on[i]) { const l = G[i * 3] * d[0] + G[i * 3 + 1] * d[1] + G[i * 3 + 2] * d[2]; sunlit[i] = l > 0 ? l * see(i, off) : 0; } });
  for (let q = 0; q < sky; q++) { const z = (q + 0.5) / sky, a = q * 2.399963, r = Math.sqrt(1 - z * z); light([Math.cos(a) * r, z, Math.sin(a) * r], 420, (d, see) => { const off = (2 * R) / 420 * 1.6; for (let i = 0; i < n; i++) if (on[i]) { const l = Math.max(0, G[i * 3] * d[0] + G[i * 3 + 1] * d[1] + G[i * 3 + 2] * d[2]); if (l > 0) open[i] += l * see(i, off); } }); }
  const out = Buffer.alloc(width * height * 3), full = sky / 2, C = new Float32Array(n * 3), mix = (a, b, t) => a + (b - a) * t;
  for (let i = 0; i < n; i++) {
    let c = paper;
    if (on[i] === 2) { const o = Math.min(1, open[i] / full), s = Math.min(1, sunlit[i] / 0.7); c = paper.map((v, j) => v * mix([0.72, 0.7, 0.83][j], 1, Math.min(1, 0.55 * s + 0.45 * o))); }
    if (on[i] === 1) { const o = Math.min(1, open[i] / full + fill + 0.16 * Math.max(0, -G[i * 3 + 1])), s = sunlit[i], g = [G[i * 3], G[i * 3 + 1], G[i * 3 + 2]], own = hue?.(Q[i * 3], Q[i * 3 + 1], Q[i * 3 + 2], g, T[i]) ?? [236, 233, 238]; c = own.map((v, j) => Math.min(255, v * (([0.27, 0.25, 0.36][j]) + o * [0.3, 0.3, 0.34][j] + s * [0.62, 0.58, 0.47][j]))); }
    C.set(c, i * 3);
  }
  if (line) for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (on[i] !== 1) continue; let e = 0; for (const j of [i + 1, i + w, i - 1, i - w]) { if (on[j] !== 1) { e = Math.max(e, 0.75); continue; } const z = Math.abs((Q[j * 3] - Q[i * 3]) * G[i * 3] + (Q[j * 3 + 1] - Q[i * 3 + 1]) * G[i * 3 + 1] + (Q[j * 3 + 2] - Q[i * 3 + 2]) * G[i * 3 + 2]), a = G[i * 3] * G[j * 3] + G[i * 3 + 1] * G[j * 3 + 1] + G[i * 3 + 2] * G[j * 3 + 2]; if (z * k > 7) e = Math.max(e, 0.62); else if (a < 0.8) e = Math.max(e, 0.3); } if (e) { e *= line; for (let j = 0; j < 3; j++) C[i * 3 + j] = mix(C[i * 3 + j], [52, 45, 88][j], e); } }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let j = 0; j < 3; j++) { let s = 0; for (let a = 0; a < S; a++) for (let b = 0; b < S; b++) s += C[((y * S + a) * w + x * S + b) * 3 + j]; out[(y * width + x) * 3 + j] = s / (S * S); }
  png(file, out, width, height);
}
export function png(file, rgb, w, h) {
  const table = png.t ??= Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }), crc = (b) => { let c = 0xffffffff; for (const v of b) c = table[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(data.length); b.copy(o, 4); o.writeUInt32BE(crc(b), b.length + 4); return o; }, head = Buffer.alloc(13), raw = Buffer.alloc(h * (w * 3 + 1));
  head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2; for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]));
}
