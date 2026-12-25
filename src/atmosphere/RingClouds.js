import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { C } from '../core/color.js';
import { mist } from './mist.js';

const VARIANTS = 6;

/** Translucent white annular slabs, stacked and slowly counter-rotating high overhead. */
export class RingClouds extends THREE.Group {
  constructor(seed, field) {
    super();
    this.name = 'ringClouds';
    const rng = new RNG(hashSeed(seed, 'rings'));
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.72, side: THREE.DoubleSide, emissive: C('#dfe8f6'), emissiveIntensity: 0.3 });
    this.material.onBeforeCompile = mist;
    this.items = [];
    const roads = field.paths.filter((p) => p.kind === 'road');
    const per = Array.from({ length: VARIANTS }, () => []);
    for (let i = 0; i < 64; i++) {
      const pts = rng.pick(roads).points, a = pts[rng.int(0, pts.length - 1)];
      const x = a.x + rng.sign() * rng.range(200, 1100), z = a.z + rng.sign() * rng.range(200, 1100), y = rng.range(330, 780), R = rng.range(80, 230);
      for (let k = 0, n = rng.int(2, 5); k < n; k++) {
        per[rng.int(0, VARIANTS - 1)].push({ x: x + rng.bell() * 30, y: y + k * R * 0.17, z: z + rng.bell() * 30, r: R * (1 - k * 0.15) * rng.range(0.85, 1.1), yaw: rng.next() * 6.28, spin: rng.range(0.015, 0.06) * rng.sign(), tx: rng.bell() * 0.12, tz: rng.bell() * 0.12, phase: rng.next() * 6.28 });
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
    for (const { mesh, items } of this.items) {
      let n = 0;
      items.forEach((o) => {
        ball.center.set(o.x, o.y, o.z); ball.radius = o.r + 10;
        if (camera && !frustum.intersectsSphere(ball)) return;
        dummy.position.set(o.x, o.y + Math.sin(time * 0.18 + o.phase) * 8, o.z);
        dummy.rotation.set(o.tx, o.yaw + time * o.spin, o.tz);
        dummy.scale.setScalar(o.r);
        dummy.updateMatrix();
        mesh.setMatrixAt(n++, dummy.matrix);
      });
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() { this.material.dispose(); for (const { mesh } of this.items) { mesh.geometry.dispose(); mesh.dispose(); } }
}
const dummy = new THREE.Object3D(), frustum = new THREE.Frustum(), vp = new THREE.Matrix4(), ball = new THREE.Sphere();

function arcSlab(rng, v) {
  const sweep = v === 0 ? Math.PI * 2 : rng.range(1.6, 5.2), seg = Math.ceil(sweep * 9), inner = rng.range(0.35, 0.72);
  const profile = [[inner, 0], [inner + 0.03, 0.07], [0.97, 0.1], [1, 0.04], [0.9, -0.05], [inner + 0.08, -0.035], [inner, 0]];
  const top = C('#e6e4ea', 0.7), low = C('#b8c6e6', 0.7), pos = [], col = [], idx = [];
  for (let s = 0; s <= seg; s++) {
    const a = (s / seg) * sweep;
    const taper = v === 0 ? 1 : Math.min(1, Math.min(s, seg - s) / 3 + 0.35);
    profile.forEach(([r, y]) => {
      const rr = 1 - (1 - r) * taper;
      pos.push(Math.cos(a) * rr, y * taper, Math.sin(a) * rr);
      (y > 0.02 ? top : low).toArray(col, col.length);
    });
    if (s < seg) for (let k = 0; k < profile.length - 1; k++) { const b = s * profile.length + k, d = b + profile.length; idx.push(b, d, b + 1, b + 1, d, d + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
