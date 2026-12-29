import * as THREE from 'three';

const BLADES = 5, HOOPS = [[0.72, 0.03], [0.58, 0.024]], SIDES = 28; // hoops: radius, half thickness

/**
 * A seed as a small piece of sculpture, about one unit tall: five folded facets stand twisted
 * round a luminous core without touching it. Two hoops of many straight pieces turn about it like the rings
 * of a gyroscope. aPart = (light of its own, paleness or -1 for deep colour), aHoop = 0, or 1 and 2 for the hoops.
 */
export function seedGeometry() {
  const pos = [], nor = [], part = [], hoop = [], A = new THREE.Vector3(), B = new THREE.Vector3();
  const at = (angle, r, y) => new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r);
  const face = (p, q, r, lights, pale) => {
    const n = A.subVectors(q, p).cross(B.subVectors(r, p)).normalize();
    [p, q, r].forEach((v, i) => { pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); part.push(lights[i], pale); });
  };
  const gem = (centre, r, h, light) => { // a stretched octahedron
    const ring = [0, 1, 2, 3].map((i) => at((i * Math.PI) / 2, r, 0).add(centre)), top = centre.clone().setY(centre.y + h), foot = centre.clone().setY(centre.y - h);
    ring.forEach((p, i) => { const q = ring[(i + 1) % 4]; face(p, top, q, [light, light, light], 0.35); face(p, q, foot, [light, light, light], 0.35); });
  };
  gem(new THREE.Vector3(0, -0.06, 0), 0.105, 0.24, 1);
  for (let i = 0; i < BLADES; i++) {
    const t = (i / BLADES) * Math.PI * 2, foot = at(t, 0.012, -0.5), ridge = at(t + 0.22, 0.285, -0.1), left = at(t - 0.2, 0.2, -0.07), right = at(t + 0.62, 0.2, -0.13), tip = at(t + 0.95, 0.075, 0.33);
    face(foot, ridge, left, [0.34, 0.05, 0.16], 0.1); face(foot, right, ridge, [0.34, 0.16, 0.05], 0.3);
    face(left, ridge, tip, [0.16, 0.05, 0.4], 0.2); face(ridge, right, tip, [0.05, 0.16, 0.4], 0.45);
  }
  while (hoop.length < pos.length / 3) hoop.push(0);
  HOOPS.forEach(([radius, thick], h) => {
    const out = (a, b) => new THREE.Vector3(Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)), edge = (i, k) => { const a = (i / SIDES) * Math.PI * 2; return at(a, radius, 0).addScaledVector(out(a, (k / 4) * Math.PI * 2 + 0.785), thick * 1.41); };
    for (let i = 0; i < SIDES; i++) for (let k = 0; k < 4; k++) { // square bars with flat faces, which catch the light each differently
      const a = edge(i, k), b = edge(i + 1, k), c = edge(i + 1, k + 1), d = edge(i, k + 1), n = out(((i + 0.5) / SIDES) * Math.PI * 2, ((k + 1) / 4) * Math.PI * 2);
      for (const v of [a, b, c, a, c, d]) { pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); part.push(0.5, h ? -1 : 1); hoop.push(h + 1); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 2));
  g.setAttribute('aHoop', new THREE.Float32BufferAttribute(hoop, 1));
  return g;
}
