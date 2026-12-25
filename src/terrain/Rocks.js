import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { C } from '../core/color.js';
import { shared } from '../core/uniforms.js';
import { beyond } from '../core/math.js';
import { CORE } from '../config.js';
import { GLSL_GLOW } from '../atmosphere/GlowField.js';
import { mist } from '../atmosphere/mist.js';

const FORMS = 4, TILE = 300, VIEW = 520, GROUPS = 12500; // groups of stones: a larger one and what broke off it
const TONES = ['#e6d8b8', '#d3c3a0', '#bdb49c', '#efe7d4', '#a9a48f']; // dry sand and bone: neither the plum of the hills nor the coral of the plants

/** Low-poly stones of 10 cm to 2.5 m lying about the valley floor, thickest under the hills, by the streams and around the ruins. */
export class Rocks extends THREE.Group {
  constructor(field, seed, ruins) {
    super();
    this.name = 'rocks';
    const rng = new RNG(hashSeed(seed, 'rocks')), forms = Array.from({ length: FORMS }, (_, i) => stone(new RNG(hashSeed(seed, 'stone', i)))), tones = TONES.map((h) => C(h, 0.8));
    const water = field.paths.filter((p) => p.kind === 'water');
    this.material = new THREE.MeshLambertMaterial({ flatShading: true });
    this.material.onBeforeCompile = (sh) => {
      pickForm(sh); mist(sh);
      for (const k of ['uFill', 'uGlow', 'uGlowMap']) sh.uniforms[k] = shared[k];
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace;').replace('#include <project_vertex>', 'vPlace = (instanceMatrix * vec4(transformed, 1.)).xyz;\n#include <project_vertex>');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uFill, uGlow; varying vec3 vPlace; ${GLSL_GLOW}`).replace('#include <opaque_fragment>', `
        outgoingLight += diffuseColor.rgb * .07 * uFill;
        if (uGlow > .003) outgoingLight += (max(diffuseColor.rgb, 0.) + .05) * glowLight(vPlace, inverseTransformDirection(normal, viewMatrix)) * uGlow;
        #include <opaque_fragment>`);
    };
    this.depthMaterial = new THREE.MeshDepthMaterial();
    this.depthMaterial.onBeforeCompile = pickForm;
    this.depthMaterial.customProgramCacheKey = () => 'rock-depth';

    const tiles = new Map(), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), scale = new THREE.Vector3(), at = new THREE.Vector3();
    const put = (x, z, s, tone) => {
      if (beyond(x, z, CORE) > -10 || field.distToTrack(x, z) < 8 + s || field.distToWater(x, z) < 5 || field.isMountain(x, z) || ruins.blocked(x, z)) return;
      e.set(rng.bell() * 0.35, rng.next() * 6.28, rng.bell() * 0.35);
      M.compose(at.set(x, field.heightAt(x, z) - s * 0.08, z), q.setFromEuler(e), scale.set(s * rng.range(0.8, 1.35), s * rng.range(0.5, 0.95), s));
      const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`, v = rng.range(0.88, 1.08);
      if (!tiles.has(key)) tiles.set(key, { matrix: [], color: [], form: [] });
      const t = tiles.get(key); t.matrix.push(...M.elements); t.color.push(tone.r * v, tone.g * v, tone.b * v); t.form.push(rng.int(0, FORMS - 1));
    };
    for (let i = 0; i < GROUPS; i++) {
      const where = rng.next(), a = rng.next() * 6.28;
      let x = rng.range(-CORE.x, CORE.x), z = rng.range(-CORE.z, CORE.z);
      if (where < 0.2 && water.length) { const p = rng.pick(rng.pick(water).points), d = 7 + 26 * rng.next() ** 1.5; x = p.x + Math.cos(a) * d; z = p.z + Math.sin(a) * d; }
      else if (where < 0.42 && ruins.list.length) { const r = rng.pick(ruins.list), d = r.reach * rng.range(0.6, 1.7); x = r.x + Math.cos(a) * d; z = r.z + Math.sin(a) * d; }
      else if (where < 0.8) { // scree: only where a hill rises close by
        let foot = false;
        for (let k = 0; k < 6 && !foot; k++) foot = field.isMountain(x + Math.cos(k * 1.047) * 28, z + Math.sin(k * 1.047) * 28);
        if (!foot && rng.chance(0.75)) continue;
      }
      const large = 0.18 + 1.15 * rng.next() ** 3, tone = rng.pick(tones);
      put(x, z, large, tone);
      for (let n = rng.int(3, 11); n > 0; n--) { const d = large + 0.3 + rng.next() ** 1.6 * (3 + large * 5), b = rng.next() * 6.28; put(x + Math.cos(b) * d, z + Math.sin(b) * d, large * rng.range(0.1, 0.5) + 0.04, rng.chance(0.7) ? tone : rng.pick(tones)); }
    }
    this.total = 0;
    this.tiles = [...tiles].map(([key, items]) => {
      const [tx, tz] = key.split(',').map(Number), g = new THREE.BufferGeometry();
      forms.forEach((f, i) => g.setAttribute(i ? `aForm${i}` : 'position', f));
      g.setAttribute('aForm', new THREE.InstancedBufferAttribute(new Float32Array(items.form), 1));
      const mesh = new THREE.InstancedMesh(g, this.material, items.form.length);
      mesh.instanceMatrix.array.set(items.matrix);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(items.color), 3);
      mesh.computeBoundingSphere();
      mesh.receiveShadow = true; mesh.customDepthMaterial = this.depthMaterial;
      mesh.userData.center = new THREE.Vector3((tx + 0.5) * TILE, mesh.boundingSphere.center.y, (tz + 0.5) * TILE);
      this.total += items.form.length; this.add(mesh);
      return mesh;
    });
  }

  update(camera) {
    for (const m of this.tiles) {
      const d = Math.hypot(m.userData.center.x - camera.position.x, m.userData.center.z - camera.position.z);
      m.visible = Math.hypot(d, camera.position.y - m.userData.center.y) < VIEW + TILE * 0.71; m.castShadow = d < TILE;
    }
  }

  dispose() { this.material.dispose(); this.depthMaterial.dispose(); this.tiles.forEach((m) => { m.geometry.dispose(); m.dispose(); }); }
}

/** Every tile carries all forms; each stone picks one, and shrinks away before its tile goes. */
const pickForm = (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 aForm1, aForm2, aForm3; attribute float aForm;')
    .replace('#include <begin_vertex>', `vec3 transformed = aForm < .5 ? position : aForm < 1.5 ? aForm1 : aForm < 2.5 ? aForm2 : aForm3;
      { vec3 o = instanceMatrix[3].xyz; float reach = clamp(length(instanceMatrix[0].xyz) * 900., 140., ${VIEW.toFixed(1)}); transformed *= 1. - smoothstep(reach * .75, reach, distance(cameraPosition, o)); }`);
};

/** An icosahedron knocked out of shape and cut flat on a few sides: twenty large facets. */
function stone(rng) {
  const g = new THREE.IcosahedronGeometry(1, 0), p = g.attributes.position, moved = new Map(), v = new THREE.Vector3();
  const cuts = Array.from({ length: 3 }, () => ({ n: new THREE.Vector3(rng.bell(), rng.range(0.1, 1), rng.bell()).normalize(), d: rng.range(0.55, 0.8) }));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    if (!moved.has(key)) { const w = v.clone().multiplyScalar(rng.range(0.78, 1.22)); for (const { n, d } of cuts) { const over = w.dot(n) - d; if (over > 0) w.addScaledVector(n, -over); } moved.set(key, w); }
    p.setXYZ(i, ...moved.get(key).toArray());
  }
  return new THREE.Float32BufferAttribute(p.array.slice(), 3);
}
