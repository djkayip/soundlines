import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { matt } from '../core/clay.js';
import { C } from '../core/color.js';
import { mist } from './mist.js';

const VARIANTS = 6;

/**
 * Translucent white annular slabs high overhead. The slabs of a stack share one axis and turn
 * about it, each the other way from the one below, while the axis itself leans round slowly
 * like that of a gyroscope and the gaps breathe. As they stay parallel, they never cut
 * through each other.
 */
export class RingClouds extends THREE.Group {
  constructor(seed, field, region) {
    super();
    this.name = 'ringClouds';
    const rng = new RNG(hashSeed(seed, 'rings', ...region.salt));
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.72, side: THREE.DoubleSide, emissive: C('#dfe8f6'), emissiveIntensity: 0.3 });
    this.material.onBeforeCompile = (sh) => { mist(sh); matt(sh, { wrap: 0.2, sheen: 0.3 }); };
    this.items = []; this.stacks = [];
    const roads = field.paths.filter((p) => p.kind === 'road');
    const per = Array.from({ length: VARIANTS }, () => []);
    for (let i = 0; i < region.portion(64) && roads.length; i++) {
      const pts = rng.pick(roads).points, a = pts[rng.int(0, pts.length - 1)];
      const x = a.x + rng.sign() * rng.range(200, 1100), z = a.z + rng.sign() * rng.range(200, 1100), y = rng.range(330, 780), R = rng.range(80, 230);
      const stack = { x, y, z, R, pos: new THREE.Vector3(), axis: new THREE.Quaternion(), gap: 0, seen: true }; this.stacks.push(stack);
      for (let k = 0, n = rng.int(2, 5); k < n; k++) {
        const slab = { stack, k, ox: rng.bell() * 30, oz: rng.bell() * 30, r: R * (1 - k * 0.15) * rng.range(0.85, 1.1) };
        per[rng.int(0, VARIANTS - 1)].push(slab);
        slab.yaw = rng.next() * 6.28; slab.spin = rng.range(0.05, 0.17) * Math.sqrt(150 / slab.r); // a turn takes half a minute to two minutes, the largest slowest
        const way = rng.sign(), lean = Math.hypot(rng.bell(), rng.bell()) * 0.1, phase = rng.next() * 6.28;
        if (!k) Object.assign(stack, { way, lean: 0.07 + lean, phase });
        slab.spin *= stack.way * (k % 2 ? -1 : 1);
      }
    }
    per.forEach((items, v) => {
      if (!items.length) return;
      const mesh = new THREE.InstancedMesh(arcSlab(rng, v), this.material, items.length);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      this.add(mesh);
      this.items.push({ mesh, items });
    });
    this.update(0);
  }

  /** Turns the slabs and lists the ones in view. */
  update(time, camera) {
    if (camera) frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const o of this.stacks) {
      ball.center.set(o.x, o.y + o.R * 0.4, o.z); ball.radius = o.R * 1.4 + 50;
      if (!(o.seen = !camera || frustum.intersectsSphere(ball))) continue;
      const round = time * 0.11 * o.way + o.phase, lean = o.lean * (1 + 0.3 * Math.sin(time * 0.23 + o.phase * 2));
      o.axis.setFromAxisAngle(side.set(Math.cos(round), 0, Math.sin(round)), lean);
      o.pos.set(o.x, o.y + Math.sin(time * 0.18 + o.phase) * 8, o.z);
      o.gap = o.R * (0.21 + 0.035 * Math.sin(time * 0.31 + o.phase)); // never less than a slab is thick
    }
    for (const { mesh, items } of this.items) {
      let n = 0;
      for (const { stack, k, ox, oz, r, yaw, spin } of items) {
        if (!stack.seen) continue;
        at.set(ox, k * stack.gap, oz).applyQuaternion(stack.axis).add(stack.pos);
        turn.setFromAxisAngle(UP, yaw + time * spin).premultiply(stack.axis);
        mesh.setMatrixAt(n++, matrix.compose(at, turn, size.setScalar(r)));
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() { this.material.dispose(); for (const { mesh } of this.items) { mesh.geometry.dispose(); mesh.dispose(); } }
}
const UP = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), side = new THREE.Vector3(), size = new THREE.Vector3(), turn = new THREE.Quaternion(), matrix = new THREE.Matrix4();
const frustum = new THREE.Frustum(), vp = new THREE.Matrix4(), ball = new THREE.Sphere();

/** Part of a ring, or a whole one whose hole lies off its middle: a perfectly even ring would not be seen to turn. */
function arcSlab(rng, v) {
  const sweep = v === 0 ? Math.PI * 2 : rng.range(1.6, 5.2), seg = Math.ceil(sweep * 9), inner = rng.range(0.35, 0.72);
  const profile = [[inner, 0], [inner + 0.03, 0.07], [0.97, 0.1], [1, 0.04], [0.9, -0.05], [inner + 0.08, -0.035], [inner, 0]];
  const top = C('#e6e4ea', 0.7), low = C('#b8c6e6', 0.7), pos = [], col = [], idx = [];
  for (let s = 0; s <= seg; s++) {
    const a = (s / seg) * sweep;
    const taper = v === 0 ? 0.8 + 0.42 * Math.cos(a) : Math.min(1, Math.min(s, seg - s) / 3 + 0.35);
    profile.forEach(([r, y]) => {
      const rr = 1 - (1 - r) * taper;
      pos.push(Math.cos(a) * rr, y * Math.min(1, taper), Math.sin(a) * rr);
      (y > 0.02 ? top : low).toArray(col, col.length);
    });
    if (s < seg) for (let k = 0; k < profile.length - 1; k++) { const b = s * profile.length + k, d = b + profile.length; idx.push(b, d, b + 1, b + 1, d, d + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  if (v === 0) { // no crease where the ring closes
    const N = g.attributes.normal, n = new THREE.Vector3(), m = new THREE.Vector3(), last = seg * profile.length;
    for (let k = 0; k < profile.length; k++) { n.fromBufferAttribute(N, k).add(m.fromBufferAttribute(N, last + k)).normalize(); for (const i of [k, last + k]) N.setXYZ(i, n.x, n.y, n.z); }
  }
  return g;
}
