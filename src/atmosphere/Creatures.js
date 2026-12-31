import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { C } from '../core/color.js';
import { mist } from './mist.js';
import { matt } from '../core/clay.js';
import { shared } from '../core/uniforms.js';

const PODS = 124, POD = 4, HOME = 16; // in the valley; a smaller region has its share
const LENGTH = 5.4;             // of the modelled body, without its tail ribbons
const SIZE = [5.6, 8];          // body length in metres, the size of the visitor's own craft
const SPEED = [12, 26];         // well below the visitor's cruise
const HEIGHT = [12, 110];       // most keep low
const FAR = 2600;                // beyond this a glider is a pixel or two in the haze
const LOW = [9, 42];            // HOME pods keep to the first view of a visit, towards Bukhansan

/** Whale-bodied gliders with ribbon wings, in small pods on closed splines over the valley. At 7 to 8 m they give the trees and ruins their scale. */
export class Creatures extends THREE.InstancedMesh {
  /** @param {(x:number, z:number) => number} surface  top of whatever stands here, ruins included */
  constructor(seed, field, region, surface) {
    const PODS_HERE = region.portion(PODS), HOME_HERE = region.portion(HOME), COUNT = PODS_HERE * POD, rng = new RNG(hashSeed(seed, 'creatures', ...region.salt)), geometry = gliderGeometry(), phase = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) phase[i] = rng.next() * 6.28;
    geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase.slice(), 1));
    super(geometry, gliderMaterial(), COUNT);
    this.name = 'creatures';
    this.frustumCulled = false;
    const ox = region.start.x + region.view.x * 560, oz = region.start.z + region.view.z * 560, roads = field.paths.filter((p) => p.kind === 'road'), close = roads.map((p) => ({ points: p.points.filter((q) => Math.hypot(q.x - ox, q.z - oz) < 330) })).filter((p) => p.points.length), near = close.length ? close : roads;
    this.phases = phase; this.aPhase = geometry.attributes.aPhase;
    this.flights = Array.from({ length: PODS_HERE }, (_, n) => {
      const { curve, length } = route(rng, n < HOME_HERE ? near : roads, surface, n < HOME_HERE ? LOW : HEIGHT, region), speed = rng.range(...SPEED), offset = rng.next(), way = new Float32Array(curve.getSpacedPoints(Math.ceil(length / 6)).flatMap((q) => [q.x, q.y, q.z])); // a point every 6 m: far quicker to look up than the curve
      // The others follow the leader, a little behind and to alternate sides.
      return Array.from({ length: POD }, (_, k) => ({ way, length, speed, offset: offset - (k * rng.range(12, 19)) / length, side: k ? (k % 2 ? 1 : -1) * rng.range(9, 16) : 0, scale: (k ? rng.range(SIZE[0], SIZE[1] * 0.9) : SIZE[1]) / LENGTH }));
    }).flat();
  }

  /** Only gliders that can be seen are drawn; far ones move every sixth frame, which nobody can tell. */
  update(time, camera) {
    this.beat = (this.beat ?? -1) + 1;
    this.flights.forEach((f, i) => {
      f.matrix ??= new THREE.Matrix4();
      if (f.last && (this.beat + i) % 6 && f.last.distanceTo(camera.position) > 1100) return;
      const at = (d) => (((f.offset + (time * f.speed + d) / f.length) % 1) + 1) % 1;
      along(f.way, at(0), p); along(f.way, at(9), ahead); along(f.way, at(36), far);
      // Bank into the turn.
      const h1 = Math.atan2(ahead.x - p.x, ahead.z - p.z), h2 = Math.atan2(far.x - ahead.x, far.z - ahead.z), turn = Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1));
      beside.set(Math.cos(h1), 0, -Math.sin(h1)).multiplyScalar(f.side);
      dummy.position.copy(p).add(beside); (f.last ??= new THREE.Vector3()).copy(p); dummy.up.set(0, 1, 0); dummy.lookAt(ahead.add(beside));
      dummy.rotateZ(THREE.MathUtils.clamp(-turn * 1.6, -0.9, 0.9));
      dummy.scale.setScalar(f.scale); dummy.updateMatrix();
      f.matrix.copy(dummy.matrix);
    });
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let n = 0;
    this.flights.forEach((f, i) => {
      ball.center.setFromMatrixPosition(f.matrix);
      if (ball.center.distanceTo(camera.position) > FAR || !frustum.intersectsSphere(ball)) return;
      this.setMatrixAt(n, f.matrix); this.aPhase.array[n++] = this.phases[i];
    });
    this.count = n; this.aPhase.needsUpdate = true;
    this.instanceMatrix.needsUpdate = true;
  }

  dispose() { this.geometry.dispose(); this.material.dispose(); super.dispose(); }
}
const frustum = new THREE.Frustum(), view = new THREE.Matrix4(), ball = new THREE.Sphere(new THREE.Vector3(), 9);
const dummy = new THREE.Object3D(), p = new THREE.Vector3(), ahead = new THREE.Vector3(), far = new THREE.Vector3(), beside = new THREE.Vector3();

/** A closed path near a road that stays clear of ridges and ruins. */
function route(rng, roads, surface, height, region) {
  let best = null;
  for (let tries = 0; tries < 16; tries++) {
    const pts = rng.pick(roads).points, c = pts[rng.int(0, pts.length - 1)];
    const near = region.into(c.x, c.z, 160), cx = near[0] + rng.bell() * 90, cz = near[1] + rng.bell() * 90;
    const n = rng.int(5, 8), R = rng.range(110, 340), way = rng.sign(), a0 = rng.next() * 6.28;
    const knots = Array.from({ length: n }, (_, i) => {
      const a = a0 + (way * i / n) * Math.PI * 2, r = R * rng.range(0.6, 1.3), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      return new THREE.Vector3(x, surface(x, z) + height[0] + (height[1] - height[0]) * rng.next() ** 1.7, z);
    });
    const curve = new THREE.CatmullRomCurve3(knots, true, 'centripetal'), length = curve.getLength();
    let room = Infinity;
    for (let i = 0; i < 90; i++) { const q = curve.getPoint(i / 90); for (const [dx, dz] of [[0, 0], [14, 0], [-14, 0], [0, 14], [0, -14]]) room = Math.min(room, q.y - surface(q.x + dx, q.z + dz)); }
    if (!best || room > best.room) best = { curve, length, room };
    if (room > 8) break;
  }
  return best;
}

function gliderGeometry() {
  const pos = [], col = [], flex = [], idx = [];
  const navy = C('#17607f'), dark = C('#0c3a5c'), white = C('#f6f4f8'), ice = C('#bcd6ee'), tmp = new THREE.Color();
  // Body along +z (forward). flex = (wing weight, tail weight).
  const rings = [[2.6, 0.02], [2.45, 0.42], [2.0, 0.72], [1.2, 0.88], [0.2, 0.8], [-0.9, 0.55], [-1.9, 0.3], [-2.8, 0.12]], S = 9;
  rings.forEach(([z, r]) => { for (let s = 0; s <= S; s++) {
    const a = (s / S) * Math.PI * 2, y = Math.sin(a) * r * 0.82;
    pos.push(Math.cos(a) * r, y, z); (y < -r * 0.25 ? tmp.copy(white) : tmp.copy(z > 1.4 ? dark : navy)).toArray(col, col.length); flex.push(0, Math.max(0, -z) / 7);
  } });
  for (let i = 0; i < rings.length - 1; i++) for (let s = 0; s < S; s++) { const a = i * (S + 1) + s, c = a + S + 1; idx.push(a, a + 1, c, a + 1, c + 1, c); }
  /** Sheet from a grid of points. */
  const sheet = (rows, cols, at) => {
    const b = pos.length / 3;
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) { const [x, y, z, c, w, t] = at(i / rows, j / cols); pos.push(x, y, z); c.toArray(col, col.length); flex.push(w, t); }
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const a = b + i * (cols + 1) + j, c = a + cols + 1; idx.push(a, c, a + 1, a + 1, c, c + 1); }
  };
  for (const side of [-1, 1]) {
    // Broad swept wing curling up at the tip.
    sheet(8, 3, (u, v) => {
      const chord = 1.7 * (1 - u * 0.62) + 0.35 * Math.sin(u * 3);
      return [side * (0.6 + 4.3 * Math.sin(u * 1.35)), 0.15 + u * u * 1.5, 1.1 - u * 1.9 - (v - 0.2) * chord, tmp.clone().lerpColors(white, ice, v), u, 0];
    });
    // Trailing tail ribbon.
    sheet(10, 1, (u, v) => [side * (0.1 + u * 1.1) + (v - 0.5) * 0.7 * (1 - u * 0.7) * side, 0.1 + 0.5 * Math.sin(u * 3) + (v - 0.5) * 0.25, -2.4 - u * 5, tmp.clone().lerpColors(ice, white, u), 0, 0.35 + u * 0.65]);
  }
  sheet(5, 1, (u, v) => [0, 0.6 + u * 1.3 * v, -0.2 - u * 1.4 - v * 0.5, white, 0, 0.05]); // dorsal fin
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aFlex', new THREE.Float32BufferAttribute(flex, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function gliderMaterial() {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    mist(sh); matt(sh, { wrap: 0.12, sheen: 0.4, round: 0.8 });
    sh.uniforms.uTime = shared.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aFlex; attribute float aPhase; uniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        // Beat for a while, then glide.
        float beat = smoothstep(-.35, .6, sin(uTime * .45 + aPhase * 3.));
        transformed.y += sin(uTime * 3.6 + aPhase - aFlex.x * 1.5) * aFlex.x * aFlex.x * mix(.35, 2.1, beat);
        transformed.x += sin(uTime * 2.4 + aPhase + position.z * .7) * aFlex.y * aFlex.y * 1.1;
        transformed.y += cos(uTime * 2. + aPhase + position.z * .6) * aFlex.y * aFlex.y * .8;`);
  };
  return mat;
}

/** The place a share `u` of the way round. */
function along(way, u, out) {
  const at = u * (way.length / 3 - 1), i = Math.min(Math.floor(at), way.length / 3 - 2) * 3, k = at - i / 3;
  return out.set(way[i] + (way[i + 3] - way[i]) * k, way[i + 1] + (way[i + 4] - way[i + 1]) * k, way[i + 2] + (way[i + 5] - way[i + 2]) * k);
}
