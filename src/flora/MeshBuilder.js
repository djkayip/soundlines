import * as THREE from 'three';

const T = new THREE.Vector3(), N = new THREE.Vector3(), W = new THREE.Vector3(), P = new THREE.Vector3();
const RIGID = [0, 0, 0, 0];
export const PRESSED = 0.25; // in the place of a tier, which starts at 1

/** How far the lighter drawings of a tree may stray from its full mesh, as shares of its size. */
const STRAY = [1 / 420, 1 / 150, 1 / 60, 1 / 26];
const ROUND = 0.22; // share of that by which the outline of anything round may stray: the eye finds the corners of a circle long before those of a leaf
const PROFILE = 0.45; // and its profile from foot to top
const HOOP = 0.35; // and a ring that is a band
const SOLID = 0.88; // no sheet may lose more of its area than this leaves, or distant crowns would thin out

/**
 * Accumulates coloured sheets, lathes and strings into one BufferGeometry with the
 * attributes the flora shader needs: aFront/aBack colours for the two sides of a
 * surface, aSt brush coordinates, aFlex = (height 0..1, tip flexibility 0..1) and
 * aHinge = (pivot xyz, tier + tilt in radians) for parts that rock on a joint,
 * (swelling, sinking, winding, PRESSED) for a body that sinks into itself, or
 * (way to where a band draws shut, -(1 + number of the band + 0.8 if it folds in)) for a lattice; for drops see swell.js, for rings running.js, for cells CellLantern.js.
 * A grid with `skin` is left out of drawings too coarse to show it, one with `far` is drawn only in those.
 */
export class MeshBuilder {
  constructor() {
    this.pos = []; this.nor = []; this.front = []; this.back = []; this.st = []; this.tip = []; this.idx = []; this.hinges = [];
    this.grids = []; this.barbs = []; // what the mesh is made of: sheets of rows x columns, and single pointed barbs
    this.hinge = RIGID;
  }
  /** Everything added next rocks about `pivot`; tier 1 and up also breathes. Call with no arguments to stop. */
  rock(pivot, tier, tilt = 0) { this.hinge = pivot ? [pivot.x, pivot.y, pivot.z, tier + tilt] : RIGID; }

  /** Sheets added next sink and swell: `row(i)` gives the swelling of row i (share of its radius), the share of height lost and the radians wound up. */
  press(row) { this.pressed = row ?? null; if (!row) this.hinge = RIGID; }

  get count() { return this.pos.length / 3; }

  vertex(p, n, front, back, s, t, tip = 0) {
    this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z);
    this.front.push(front.r, front.g, front.b); this.back.push(back.r, back.g, back.b);
    this.st.push(s, t); this.tip.push(tip); this.hinges.push(...this.hinge);
    return this.count - 1;
  }

  /**
   * Sweep a sheet along `points`.
   * @param {THREE.Vector3[]} points
   * @param {(i:number,u:number)=>THREE.Vector3} widthDir   direction across the sheet
   * @param {(u:number)=>number} width
   * @param {(u:number,v:number)=>[THREE.Color,THREE.Color]} paint   u along, v across (-1..1)
   * @param {{across?:number, slant?:number, tip?:(u:number)=>number, outward?:(i:number)=>THREE.Vector3, teeth?:number, toothLength?:number, toothJitter?:()=>number, cup?:number}} [o]
   */
  ribbon(points, widthDir, width, paint, o = {}) {
    const n = points.length, across = o.across ?? 1, start = this.count;
    // Pick the winding whose front face points outward, decided once at mid-length.
    let flip = 1;
    if (o.outward) {
      const m = n >> 1;
      T.subVectors(points[Math.min(m + 1, n - 1)], points[Math.max(m - 1, 0)]);
      N.crossVectors(T, widthDir(m, m / (n - 1)));
      if (N.dot(o.outward(m)) < 0) flip = -1;
    }
    let total = 0;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      if (i) total += points[i].distanceTo(points[i - 1]);
      T.subVectors(points[Math.min(i + 1, n - 1)], points[Math.max(i - 1, 0)]).normalize();
      W.copy(widthDir(i, u)).multiplyScalar(flip);
      N.crossVectors(T, W).normalize();
      const w = width(u) / 2;
      if (this.pressed) this.hinge = [...this.pressed(i), PRESSED];
      const end = o.slant ? o.slant * Math.pow(Math.abs(u * 2 - 1), 3) : 0;
      for (let k = 0; k <= across; k++) {
        const v = (k / across) * 2 - 1, vv = v * flip;
        P.copy(points[i]).addScaledVector(W, v * w).addScaledVector(T, vv * end);
        if (o.cup) P.addScaledVector(N, -v * v * w * o.cup);
        const n2 = o.cup ? N.clone().addScaledVector(W, v * o.cup * 1.4).normalize() : N;
        const [f, b] = paint(u, vv);
        this.vertex(P, n2, f, b, total, vv * w, o.tip ? o.tip(u) : 0);
      }
    }
    const row = across + 1;
    this.grids.push({ start, rows: n, row });
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < across; k++) {
      const a = start + i * row + k, b = a + 1, c = a + row, d = c + 1;
      this.idx.push(a, c, b, b, c, d);
    }
    if (o.teeth) this.#fray(start + (n - 1) * row, across, o, T.clone(), N.clone(), paint);
    return this;
  }

  /**
   * A band with a body: two broad faces and two cut edges between them, each a sheet of its own so
   * that the edges stay sharp. From where its thickness can no longer be seen, only the outer face is
   * drawn, whose back wears the colour of the inner one.
   * @param {{p:THREE.Vector3, along:THREE.Vector3, across:THREE.Vector3, out:THREE.Vector3, width:number, thick:number}[]} rows
   *   `p` lies on the inner face, `along`, `across` and `out` are square to each other
   * @param {(u:number,v:number,face:'outer'|'inner'|'edge')=>THREE.Color} paint
   * @param {{columns?:number, crown?:number, tip?:number, from?:number, closed?:boolean}} [o] crown = how far the outer face swells, as a share of the width; closed = a ring, whose last row lies on the first
   */
  band(rows, paint, { columns = 2, crown = 0, tip = 0, from = 0, closed = false } = {}) {
    const n = rows.length, turned = N.crossVectors(rows[n >> 1].along, rows[n >> 1].across).dot(rows[n >> 1].out) < 0, run = [from];
    for (let i = 1; i < n; i++) run.push(run[i - 1] + rows[i].p.distanceTo(rows[i - 1].p));
    const thick = Math.max(...rows.map((q) => q.thick)), normal = new THREE.Vector3(), tones = [new THREE.Color(), new THREE.Color()];
    const sheet = (list, count, flip, put, skin) => {
      const start = this.count, row = count + 1;
      for (const i of list) for (let k = 0; k <= count; k++) put(i, ((flip ? count - k : k) / count) * 2 - 1);
      this.grids.push({ start, rows: list.length, row, skin, hoop: closed, flip, lead: skin === undefined ? undefined : lead });
      for (let i = 0; i < list.length - 1; i++) for (let k = 0; k < count; k++) this.#quad(this.idx, start + i * row + k, start + i * row + k + 1, start + (i + 1) * row + k, start + (i + 1) * row + k + 1, flip);
    };
    const all = rows.map((_, i) => i), lead = this.grids.length;
    const face = (outer) => (i, v) => {
      const { p, across, out, width: w, thick: t } = rows[i], u = i / (n - 1);
      P.copy(p).addScaledVector(across, (v * w) / 2).addScaledVector(out, (outer ? t : 0) + (1 - v * v) * w * crown);
      normal.copy(out).addScaledVector(across, v * crown * 4).normalize().multiplyScalar(outer ? 1 : -1);
      tones[0].copy(paint(u, v, outer ? 'outer' : 'inner')); tones[1].copy(paint(u, v, 'inner'));
      this.vertex(P, normal, tones[0], tones[1], run[i], (v * w) / 2, tip);
    };
    sheet(all, columns, turned, face(true)); sheet(all, columns, !turned, face(false), thick);
    for (const side of [-1, 1]) sheet(all, 1, turned === side > 0, (i, v) => { // from the inner to the outer face
      const { p, across, out, width: w, thick: t } = rows[i], tone = paint(i / (n - 1), side, 'edge');
      P.copy(p).addScaledVector(across, (side * w) / 2).addScaledVector(out, ((v + 1) / 2) * t);
      this.vertex(P, normal.copy(across).multiplyScalar(side), tone, tone, run[i], side * (w / 2 + ((1 - v) / 2) * t), tip);
    }, thick);
    for (const i of closed ? [] : [0, n - 1]) { // the cut ends
      const { p, along, across, out, width: w, thick: t } = rows[i], tone = paint(i / (n - 1), 0, 'edge');
      const start = this.count;
      for (const [a, b] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) this.vertex(P.copy(p).addScaledVector(across, (a * w) / 2).addScaledVector(out, b * t), normal.copy(along).multiplyScalar(i ? 1 : -1), tone, tone, b * t, (a * w) / 2, tip);
      this.grids.push({ start, rows: 2, row: 2, skin: thick });
      this.idx.push(start, start + 2, start + 1, start + 1, start + 2, start + 3);
    }
    return this;
  }

  /** Four corners of a sheet as two triangles. The two faces of a thin twisted band must be cut along the same diagonal, or one would show through the other: `flip` tells which was laid out backwards. */
  #quad(idx, a, b, c, d, flip) { if (flip) idx.push(a, c, d, a, d, b); else idx.push(a, c, b, b, c, d); }

  /** Split the end of a sheet into pointed feather barbs. */
  #fray(first, across, o, dir, normal, paint) {
    const p = (i, t) => t.fromArray(this.pos, i * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Vector3();
    const [f, bk] = paint(1, 0);
    for (let k = 0; k < o.teeth; k++) {
      const v0 = k / o.teeth, v1 = (k + 1) / o.teeth;
      const s0 = Math.min(across - 1, Math.floor(v0 * across)), s1 = Math.min(across - 1, Math.floor(v1 * across - 1e-6));
      p(first + s0, a).lerp(p(first + s0 + 1, q), v0 * across - s0);
      p(first + s1, b).lerp(p(first + s1 + 1, q), v1 * across - s1);
      const ia = this.vertex(a, normal, f, bk, 0, v0 * 4, 0.7), ib = this.vertex(b, normal, f, bk, 0, v1 * 4, 0.7);
      q.copy(a).lerp(b, 0.5).addScaledVector(dir, o.toothLength * (o.toothJitter ? o.toothJitter() : 1));
      const it = this.vertex(q, normal, f, bk, o.toothLength, (v0 + v1) * 2, 1);
      this.idx.push(ia, it, ib); this.barbs.push({ tri: [ia, it, ib], size: Math.min(o.toothLength, a.distanceTo(b)) });
    }
  }

  /**
   * Revolve [radius, y] rings, painted per ring, placed by `matrix`.
   * `shape(theta, ring)` may return a radius multiplier for lobed forms; `joint(ring)` the
   * hinge of a ring, [pivot, tier, tilt, turn], where `turn` is a rotation about it at rest.
   */
  lathe(rings, segments, matrix, { shape, joint, tip = 0 } = {}) {
    const start = this.count, normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix), row = segments + 1;
    for (let i = 0; i < rings.length; i++) {
      const [r, y, col, back] = rings[i];
      const a = rings[Math.max(0, i - 1)], b = rings[Math.min(rings.length - 1, i + 1)];
      const nr = b[1] - a[1], ny = -(b[0] - a[0]), [pivot, tier, tilt, turn] = joint?.(i) ?? [];
      if (pivot) this.rock(pivot, tier, tilt);
      for (let s = 0; s <= segments; s++) {
        const th = (s / segments) * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th), k = shape ? shape(th, i) : 1;
        P.set(c * r * k, y, sn * r * k).applyMatrix4(matrix);
        N.set(c * nr, ny, sn * nr);
        if (N.lengthSq() < 1e-10) N.set(0, 1, 0);
        N.applyMatrix3(normalMatrix).normalize();
        if (turn) { P.sub(pivot).applyQuaternion(turn).add(pivot); N.applyQuaternion(turn); }
        this.vertex(P, N, col, back ?? col, th * 6, r * 14, tip);
      }
    }
    this.grids.push({ start, rows: rings.length, row, round: true });
    for (let i = 0; i < rings.length - 1; i++) for (let s = 0; s < segments; s++) {
      const a = start + i * row + s, b = a + 1, c = a + row, d = c + 1;
      this.idx.push(a, c, b, b, c, d);
    }
    return this;
  }

  /**
   * A closed form that is not round: [r, y, colour] rings over any `angles` (rising, the last one turn on from the first),
   * each point where `put(r, y, angle)` has it. Its normals are taken from the shape itself; two angles close together make an edge.
   */
  shell(rings, angles, put) {
    return this.sheet(rings.map(([r, y, tone]) => ({ at: angles.map((q) => put(r, y, q)), tone, r, angles })));
  }

  /**
   * One closed skin over any number of rows, each a ring of as many points: { at: points, tone, r, angles } and, if the row rocks
   * on a joint of its own, `joint` = [pivot, tier, tilt]. What is one sheet stays whole in every lighter drawing.
   */
  sheet(rows) {
    const start = this.count, row = rows[0].at.length, a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
    rows.forEach(({ at, tone, r, angles, joint }, i) => {
      const under = rows[Math.max(0, i - 1)].at, over = rows[Math.min(rows.length - 1, i + 1)].at;
      if (joint) this.rock(...joint);
      for (let s = 0; s < row; s++) {
        a.subVectors(over[s], under[s]); b.subVectors(at[s === row - 1 ? 1 : s + 1], at[s === 0 ? row - 2 : s - 1]);
        n.crossVectors(a, b); if (n.lengthSq() < 1e-14) n.set(0, i * 2 > rows.length ? 1 : -1, 0);
        this.vertex(at[s], n.normalize(), tone, tone, angles[s] * 6, r * 14);
      }
    });
    this.grids.push({ start, rows: rows.length, row, round: true });
    for (let i = 0; i < rows.length - 1; i++) for (let s = 0; s < row - 1; s++) { const v = start + i * row + s; this.#quad(this.idx, v, v + 1, v + row, v + row + 1); }
    return this;
  }

  /** Where every point is once a pressed body has sunk and wound up as far as it goes: lines straight at rest are bent by then. */
  #sink(top) {
    const { pos: P, hinges: K } = this;
    if (!K.some((v, i) => i % 4 === 3 && v === PRESSED)) return null;
    const out = P.slice();
    for (let i = 0; i < this.count; i++) if (K[i * 4 + 3] === PRESSED) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], a = (K[i * 4 + 2] * Math.max(0, y)) / top, k = 1 + K[i * 4], c = Math.cos(a) * k, s = Math.sin(a) * k;
      out[i * 3] = c * x + s * z; out[i * 3 + 1] = y * (1 - K[i * 4 + 1]); out[i * 3 + 2] = c * z - s * x;
    }
    return out;
  }

  /**
   * The farthest any point between lines `a` and `b` of a sheet lies from the straight run between them, in shape or in paint.
   * `step`: from line to line, `side`: from point to point along one. Asked for tens of thousands of times at the start, so
   * without arrays of its own, and `known` keeps every answer: all lighter drawings of a sheet are found by the same steps.
   */
  #bulge(start, step, side, a, b, along, known) {
    const key = a * 65536 + b, before = known.get(key); if (before) return before;
    const { pos: P, front: F, sunk: D } = this;
    let worst = 0, where = -1;
    for (let i = a + 1; i < b; i++) for (let k = 0; k < along; k++) {
      const p = (start + i * step + k * side) * 3, u = (start + a * step + k * side) * 3, v = (start + b * step + k * side) * 3;
      let dx = P[v] - P[u], dy = P[v + 1] - P[u + 1], dz = P[v + 2] - P[u + 2], ex = P[p] - P[u], ey = P[p + 1] - P[u + 1], ez = P[p + 2] - P[u + 2];
      const t = Math.min(1, Math.max(0, (ex * dx + ey * dy + ez * dz) / (dx * dx + dy * dy + dz * dz + 1e-12)));
      ex -= dx * t; ey -= dy * t; ez -= dz * t; let off = ex * ex + ey * ey + ez * ez;
      if (D) {
        dx = D[v] - D[u]; dy = D[v + 1] - D[u + 1]; dz = D[v + 2] - D[u + 2]; ex = D[p] - D[u]; ey = D[p + 1] - D[u + 1]; ez = D[p + 2] - D[u + 2];
        const w = Math.min(1, Math.max(0, (ex * dx + ey * dy + ez * dz) / (dx * dx + dy * dy + dz * dz + 1e-12)));
        ex -= dx * w; ey -= dy * w; ez -= dz * w; off = Math.max(off, ex * ex + ey * ey + ez * ez);
      }
      // Paint goes wrong as far as the next line on either side: a stripe is lost with either of its edges.
      const f0 = F[u], f1 = F[u + 1], f2 = F[u + 2], tone = Math.max(Math.abs(F[p] - f0 - (F[v] - f0) * t), Math.abs(F[p + 1] - f1 - (F[v + 1] - f1) * t), Math.abs(F[p + 2] - f2 - (F[v + 2] - f2) * t));
      if (tone > 0) {
        const o = p - step * 3, q = p + step * 3; dx = P[p] - P[o]; dy = P[p + 1] - P[o + 1]; dz = P[p + 2] - P[o + 2]; ex = P[p] - P[q]; ey = P[p + 1] - P[q + 1]; ez = P[p + 2] - P[q + 2];
        off = Math.max(off, tone * tone * 0.81 * Math.max(dx * dx + dy * dy + dz * dz, ex * ex + ey * ey + ez * ez));
      }
      if (off > worst) { worst = off; where = i; }
    }
    const found = [Math.sqrt(worst), where]; known.set(key, found); return found;
  }

  /** The lines of a sheet that must stay so that it strays no more than `stray`. */
  #lines({ start, step, side, count, along, known }, stray, least = 1) {
    const bulge = (a, b) => [a, b, ...this.#bulge(start, step, side, a, b, along, known)], keep = [0, count - 1], spans = [bulge(0, count - 1)];
    while (spans.length) {
      let k = 0;
      for (let i = 1; i < spans.length; i++) if (spans[i][2] > spans[k][2]) k = i;
      const [a, b, worst, i] = spans[k];
      if (i < 0 || (worst <= stray && keep.length > least)) break;
      keep.push(i); spans.splice(k, 1, bulge(a, i), bulge(i, b));
    }
    return keep.sort((a, b) => a - b);
  }

  #area(at, rows, cols) {
    const P = this.pos, A = T, B = N;
    let sum = 0;
    for (let i = 1; i < rows.length; i++) for (let k = 1; k < cols.length; k++) {
      const a = at(rows[i - 1], cols[k - 1]) * 3, b = at(rows[i - 1], cols[k]) * 3, c = at(rows[i], cols[k - 1]) * 3, d = at(rows[i], cols[k]) * 3;
      A.set(P[d] - P[a], P[d + 1] - P[a + 1], P[d + 2] - P[a + 2]); B.set(P[c] - P[b], P[c + 1] - P[b + 1], P[c + 2] - P[b + 2]);
      sum += A.cross(B).length() / 2;
    }
    return sum;
  }

  /**
   * The same mesh drawn with fewer of its own vertices: whole rows and columns are left out
   * wherever they lie within `stray` of what remains, so outline, paint and motion stay those of this very tree.
   */
  #lighter(stray) {
    const idx = [], kept = [];
    for (const [g, grid] of this.grids.entries()) {
      const { start, rows, row, round, hoop, skin, flip, lead, far } = grid;
      if (skin < stray * 1.3 || far >= stray * 1.3) continue; // a thickness nobody could see
      const at = (i, k) => start + i * row + k, all = (n) => Array.from({ length: n }, (_, i) => i), R = all(rows), K = all(row);
      if (lead !== undefined && kept[lead]) { // the other faces of a band leave out what its outer one does
        const [r, k] = kept[lead], own = k.length > 2 && row > 2 ? k.map((j) => row - 1 - j).reverse() : [0, row - 1];
        for (let i = 1; i < r.length; i++) for (let j = 1; j < own.length; j++) this.#quad(idx, at(r[i - 1], own[j - 1]), at(r[i - 1], own[j]), at(r[i], own[j - 1]), at(r[i], own[j]), flip);
        continue;
      }
      const whole = grid.area ??= this.#area(at, R, K), down = grid.down ??= { start, step: row, side: 1, count: rows, along: row, known: new Map() }, over = grid.over ??= { start, step: 1, side: row, count: row, along: rows, known: new Map() };
      for (let e = stray, tries = 0; ; e *= 0.5, tries++) {
        const last = tries > 5, r = last ? R : this.#lines(down, hoop ? e * HOOP : round ? e * PROFILE : e, hoop ? 8 : 1), k = last ? K : this.#lines(over, round ? e * ROUND : e, round ? 8 : 1);
        if (!last && this.#area(at, r, k) < whole * SOLID) continue;
        for (let i = 1; i < r.length; i++) for (let j = 1; j < k.length; j++) {
          this.#quad(idx, at(r[i - 1], k[j - 1]), at(r[i - 1], k[j]), at(r[i], k[j - 1]), at(r[i], k[j]), flip);
        }
        kept[g] = [r, k];
        break;
      }
    }
    for (const { tri, size } of this.barbs) if (size > stray) idx.push(...tri);
    return idx;
  }

  /** How large it is, without making a mesh of it. */
  measure() {
    let height = 1e-3, radius = 0;
    for (let i = 0; i < this.count; i++) {
      height = Math.max(height, this.pos[i * 3 + 1]);
      radius = Math.max(radius, Math.hypot(this.pos[i * 3], this.pos[i * 3 + 2]) * (this.hinges[i * 4 + 3] === PRESSED ? 1 + this.hinges[i * 4] : this.hinges[i * 4 + 3] < 0 && this.hinges[i * 4 + 3] > -500 ? (this.hinges[i * 4 + 3] < -50 ? 1.25 : 1.5) : 1)); // at its widest
    }
    return { points: this.pos, hinges: this.hinges, height, radius, stands: Math.max(height, this.headroom ?? 0) }; // stands: the height it is planted by
  }

  /** The index holds the full mesh first, then lighter drawings of it; `levels` tells where each begins and how far it strays. */
  build() {
    const { height: top, radius, stands } = this.measure(), flex = new Float32Array(this.count * 2);
    for (let i = 0; i < this.count; i++) { flex[i * 2] = Math.max(0, this.pos[i * 3 + 1] / top); flex[i * 2 + 1] = this.tip[i]; }
    const g = new THREE.BufferGeometry();
    const set = (name, arr, size) => g.setAttribute(name, new THREE.Float32BufferAttribute(arr, size));
    set('position', this.pos, 3); set('normal', this.nor, 3); set('aFront', this.front, 3); set('aBack', this.back, 3);
    set('aSt', this.st, 2); set('aFlex', flex, 2); set('aHinge', this.hinges, 4);
    this.sunk = this.#sink(top);
    const levels = [{ start: 0, count: this.idx.length, stray: 0 }], index = [this.idx], size = Math.max(top, radius);
    for (const share of STRAY) {
      const idx = this.#lighter(size * share), last = levels.at(-1);
      if (idx.length > last.count * 0.8) continue; // hardly lighter: not worth its place
      levels.push({ start: last.start + last.count, count: idx.length, stray: size * share }); index.push(idx);
    }
    g.setIndex(index.flat());
    g.userData = { height: top, stands, radius, levels };
    return g;
  }
}
