import * as THREE from 'three';

const T = new THREE.Vector3(), N = new THREE.Vector3(), W = new THREE.Vector3(), P = new THREE.Vector3();
const RIGID = [0, 0, 0, 0];

/**
 * Accumulates coloured sheets, lathes and strings into one BufferGeometry with the
 * attributes the flora shader needs: aFront/aBack colours for the two sides of a
 * surface, aSt brush coordinates, aFlex = (height 0..1, tip flexibility 0..1) and
 * aHinge = (pivot xyz, tier + tilt in radians) for parts that rock on a joint.
 */
export class MeshBuilder {
  constructor() {
    this.pos = []; this.nor = []; this.front = []; this.back = []; this.st = []; this.tip = []; this.idx = []; this.hinges = [];
    this.hinge = RIGID;
  }
  /** Everything added next rocks about `pivot`; tier 1 and up also breathes. Call with no arguments to stop. */
  rock(pivot, tier, tilt = 0) { this.hinge = pivot ? [pivot.x, pivot.y, pivot.z, tier + tilt] : RIGID; }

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
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < across; k++) {
      const a = start + i * row + k, b = a + 1, c = a + row, d = c + 1;
      this.idx.push(a, c, b, b, c, d);
    }
    if (o.teeth) this.#fray(start + (n - 1) * row, across, o, T.clone(), N.clone(), paint);
    return this;
  }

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
      this.idx.push(ia, it, ib);
    }
  }

  /**
   * Revolve [radius, y] rings, painted per ring, placed by `matrix`.
   * `shape(theta, ring)` may return a radius multiplier for lobed forms.
   */
  lathe(rings, segments, matrix, { shape, tip = 0 } = {}) {
    const start = this.count, normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix), row = segments + 1;
    for (let i = 0; i < rings.length; i++) {
      const [r, y, col, back] = rings[i];
      const a = rings[Math.max(0, i - 1)], b = rings[Math.min(rings.length - 1, i + 1)];
      const nr = b[1] - a[1], ny = -(b[0] - a[0]);
      for (let s = 0; s <= segments; s++) {
        const th = (s / segments) * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th), k = shape ? shape(th, i) : 1;
        P.set(c * r * k, y, sn * r * k).applyMatrix4(matrix);
        N.set(c * nr, ny, sn * nr);
        if (N.lengthSq() < 1e-10) N.set(0, 1, 0);
        N.applyMatrix3(normalMatrix).normalize();
        this.vertex(P, N, col, back ?? col, th * 6, r * 14, tip);
      }
    }
    for (let i = 0; i < rings.length - 1; i++) for (let s = 0; s < segments; s++) {
      const a = start + i * row + s, b = a + 1, c = a + row, d = c + 1;
      this.idx.push(a, c, b, b, c, d);
    }
    return this;
  }

  build() {
    let top = 1e-3;
    for (let i = 1; i < this.pos.length; i += 3) top = Math.max(top, this.pos[i]);
    const flex = new Float32Array(this.count * 2);
    let radius = 0;
    for (let i = 0; i < this.count; i++) {
      flex[i * 2] = Math.max(0, this.pos[i * 3 + 1] / top); flex[i * 2 + 1] = this.tip[i];
      radius = Math.max(radius, Math.hypot(this.pos[i * 3], this.pos[i * 3 + 2]));
    }
    const g = new THREE.BufferGeometry();
    const set = (name, arr, size) => g.setAttribute(name, new THREE.Float32BufferAttribute(arr, size));
    set('position', this.pos, 3); set('normal', this.nor, 3); set('aFront', this.front, 3); set('aBack', this.back, 3);
    set('aSt', this.st, 2); set('aFlex', flex, 2); set('aHinge', this.hinges, 4);
    g.setIndex(this.idx);
    g.userData = { height: top, radius };
    return g;
  }
}
