import * as THREE from 'three';

const BLADES = 5, THREADS = 7, HOOPS = [[0.8, 0.026], [0.62, 0.02]], SIDES = 30; // hoops: radius, half thickness

/**
 * A seed as a small piece of sculpture, about one unit tall: five folded facets stand twisted
 * round a luminous core without touching it, and taut straight threads fan out above, each
 * with a point of light at its end. Two hoops of many straight pieces turn about it like the rings
 * of a gyroscope. aPart = (light of its own, paleness or -1 for deep colour, 1 for threads), aHoop = 0, or 1 and 2 for the hoops.
 */
export function seedGeometry() {
  const pos = [], nor = [], part = [], hoop = [], A = new THREE.Vector3(), B = new THREE.Vector3();
  const at = (angle, r, y) => new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r);
  const face = (p, q, r, lights, pale, fold = [0, 0, 0]) => {
    const n = A.subVectors(q, p).cross(B.subVectors(r, p)).normalize();
    [p, q, r].forEach((v, i) => { pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); part.push(lights[i], pale, fold[i]); });
  };
  const gem = (centre, r, h, light, fold) => { // a stretched octahedron
    const ring = [0, 1, 2, 3].map((i) => at((i * Math.PI) / 2, r, 0).add(centre)), top = centre.clone().setY(centre.y + h), foot = centre.clone().setY(centre.y - h);
    ring.forEach((p, i) => { const q = ring[(i + 1) % 4], f = [fold, fold, fold]; face(p, top, q, [light, light, light], 0.35, f); face(p, q, foot, [light, light, light], 0.35, f); });
  };
  gem(new THREE.Vector3(0, -0.06, 0), 0.105, 0.24, 1, 0);
  for (let i = 0; i < BLADES; i++) {
    const t = (i / BLADES) * Math.PI * 2, foot = at(t, 0.012, -0.5), ridge = at(t + 0.22, 0.285, -0.1), left = at(t - 0.2, 0.2, -0.07), right = at(t + 0.62, 0.2, -0.13), tip = at(t + 0.95, 0.075, 0.33);
    face(foot, ridge, left, [0.34, 0.05, 0.16], 0.1); face(foot, right, ridge, [0.34, 0.16, 0.05], 0.3);
    face(left, ridge, tip, [0.16, 0.05, 0.4], 0.2); face(ridge, right, tip, [0.05, 0.16, 0.4], 0.45);
  }
  for (let i = 0; i < THREADS; i++) {
    const t = (i / THREADS) * Math.PI * 2 + 0.3, r = i % 2 ? 0.34 : 0.22, y = i % 2 ? 0.68 : 0.82, end = at(t, r, y), root = at(t, 0.03, 0.2), side = at(t + Math.PI / 2, 0.007, 0);
    face(root.clone().add(side), end, root.clone().sub(side), [0.35, 0.7, 0.35], 0.7, [0, 1, 0]);
    face(root.clone().setY(0.186), end, root.clone().setY(0.214), [0.35, 0.7, 0.35], 0.7, [0, 1, 0]);
    gem(end, 0.02, 0.042, 1, 1);
  }
  while (hoop.length < pos.length / 3) hoop.push(0);
  HOOPS.forEach(([radius, thick], h) => {
    const edge = (i, k) => { const a = (i / SIDES) * Math.PI * 2, b = (k / 3) * Math.PI * 2, n = new THREE.Vector3(Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)); return { n, p: at(a, radius, 0).addScaledVector(n, thick) }; };
    for (let i = 0; i < SIDES; i++) for (let k = 0; k < 3; k++) {
      const a = edge(i, k), b = edge(i + 1, k), c = edge(i + 1, k + 1), d = edge(i, k + 1);
      for (const v of [a, b, c, a, c, d]) { pos.push(v.p.x, v.p.y, v.p.z); nor.push(v.n.x, v.n.y, v.n.z); part.push(0.5, h ? -1 : 1, 0); hoop.push(h + 1); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 3));
  g.setAttribute('aHoop', new THREE.Float32BufferAttribute(hoop, 1));
  return g;
}
