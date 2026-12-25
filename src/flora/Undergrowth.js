import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { Noise2D } from '../core/noise.js';
import { C } from '../core/color.js';
import { quality } from '../core/quality.js';
import { shared } from '../core/uniforms.js';
import { beyond, smoothstep } from '../core/math.js';
import { CORE } from '../config.js';
import { GLSL_GLOW } from '../atmosphere/GlowField.js';
import { mist } from '../atmosphere/mist.js';

const FORMS = 5, TILE = 400, FIELD_COUNT = 78000, VIEW = 820;
const PLAIN = 560; // from here on a tile of shards wears the forms with half the facets
const SPROUTS = 370000, NURSERY = 200, NEAR = 230; // plants of 10 cm to 1 m: how many, size of their tiles, and the distance by which they have shrunk away

/**
 * Tens of thousands of coral buds and pale shards. All five shard forms travel in one
 * geometry and each instance picks its own, so a tile costs a single draw call. Among them
 * grow far more sprouts, a hand to a hip high, drawn only close by.
 */
export class Undergrowth extends THREE.Group {
  constructor(field, trees, seed, ruins) {
    super();
    this.name = 'undergrowth';
    this.field = field;
    const rng = new RNG(hashSeed(seed, 'under')), patch = new Noise2D(hashSeed(seed, 'patch'));
    this.variants = Array.from({ length: FORMS }, (_, i) => shard(new RNG(hashSeed(seed, 'shard', i)), i));
    this.small = Array.from({ length: FORMS }, (_, i) => shard(new RNG(hashSeed(seed, 'shard', i)), i, 4, 4)); // sprouts: the same, with half the facets
    this.material = new THREE.MeshLambertMaterial({ flatShading: true, side: THREE.DoubleSide });
    this.material.onBeforeCompile = (sh) => {
      pickForm(sh);
      for (const k of ['uFill', 'uGlow', 'uGlowMap']) sh.uniforms[k] = shared[k];
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace; varying float vSeed;').replace('#include <project_vertex>', 'vColor.rgb *= mix(vec3(.78, .6, .62), vec3(1.12, 1.3, 1.35), min(1., shardForm.y / 1.1));\nvPlace = (instanceMatrix * vec4(transformed, 1.)).xyz; vSeed = shardSeed;\n#include <project_vertex>');
      // Same pigment bounce as the trees.
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uFill, uGlow, uTime; varying vec3 vPlace; varying float vSeed; ${GLSL_GLOW}`).replace('#include <opaque_fragment>', `
        outgoingLight += diffuseColor.rgb * .3 * uFill;
        // Each shard smoulders to its own rhythm and catches the trees' light.
        if (uGlow > .003) {
          vec3 pig = max(diffuseColor.rgb, 0.);
          outgoingLight += uGlow * (pig * .15 * glowBeat(uTime, vSeed * 7.3, 4. + 6. * vSeed) + (pig + .05) * glowLight(vPlace, vec3(0., 1., 0.)) * .8);
        }
        #include <opaque_fragment>`);
      mist(sh);
    };
    this.depthMaterial = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    this.depthMaterial.onBeforeCompile = pickForm;
    this.depthMaterial.customProgramCacheKey = () => 'shard-depth';
    this.terraces = new THREE.Group(); // shards standing on ruins; hidden along with them
    this.add(this.terraces);

    const colors = [['#f2542f', 5], ['#ff7a50', 4], ['#d92b3a', 3], ['#ffab86', 2.4], ['#f7ece6', 1.8], ['#a81c34', 1]].map(([h, w]) => [C(h, 0.72), w]);
    const totalW = colors.reduce((s, c) => s + c[1], 0);
    const tiles = new Map(), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), S = new THREE.Vector3(), P = new THREE.Vector3();
    this.total = 0;

    const put = (x, z, scale, y = null, sprout = false) => {
      if (y === null) {
        if (beyond(x, z, CORE) > -10 || field.distToTrack(x, z) < (sprout ? 6.5 : 14) || field.distToWater(x, z) < (sprout ? 8 : 11) || field.isMountain(x, z) || ruins.blocked(x, z)) return false;
      }
      const size = sprout ? NURSERY : TILE, key = `${Math.floor(x / size)},${Math.floor(z / size)},${sprout ? 2 : y === null ? 0 : 1}`;
      const s = sprout ? 0.08 + 0.55 * rng.next() ** 2.2 : scale * (0.3 + 1.9 * rng.next() ** 2.5); // many small, few large
      e.set(rng.bell() * 0.3, rng.next() * 6.28, rng.bell() * 0.3);
      M.compose(P.set(x, (y ?? field.heightAt(x, z)) - 0.15 * s, z), q.setFromEuler(e), S.set(s * rng.range(0.8, 1.3), s * rng.range(0.6, 1.25), s));
      let w = rng.next() * totalW, c = 0;
      while ((w -= colors[c][1]) > 0) c++;
      if (!tiles.has(key)) tiles.set(key, { matrix: [], color: [], form: [] });
      const tile = tiles.get(key), v = rng.range(0.85, 1.12), { r, g, b } = colors[c][0];
      tile.matrix.push(...M.elements); tile.color.push(r * v, g * v, b * v); tile.form.push(rng.int(0, FORMS - 1) + (sprout ? 8 : 0));
      this.total++;
      return true;
    };
    const skirt = (x, z, n, r0, reach, scale = 1.25) => { for (let i = 0; i < n; i++) { const a = rng.next() * 6.28, r = r0 + rng.next() ** 1.6 * reach; put(x + Math.cos(a) * r, z + Math.sin(a) * r, scale); } };

    // Skirts around every tree, and drifts gathered against the ruins.
    for (const t of trees) {
      const { x, z } = t.position;
      if (t.stage === 'sapling') skirt(x, z, rng.int(1, 4), 0.6 + t.foot * 0.5, 5, 0.7);
      else skirt(x, z, Math.round(rng.range(6, 18) * Math.max(1, t.foot / 14)), Math.min(4 + t.sphere.radius * 0.25, t.foot * 0.8 + 3), 26 + t.foot * 0.4);
    }
    for (const r of ruins.list) skirt(r.x, r.z, rng.int(60, 110), r.reach * 0.35, r.reach * 1.1);
    for (const s of ruins.sockets) {
      if (s.kind === 'crevice') skirt(s.x, s.z, 14, 1, 14);
      else for (let i = 0; i < 7; i++) put(s.x + rng.bell() * 6, s.z + rng.bell() * 6, 1.2, s.y);
    }
    // Drifts across open ground, thickest along noise ridges.
    for (let i = 0, tries = 0; i < FIELD_COUNT && tries < FIELD_COUNT * 8; tries++) {
      const x = rng.range(-CORE.x, CORE.x), z = rng.range(-CORE.z, CORE.z);
      const d = smoothstep(0.52, 0.86, patch.ridged(x / 170, z / 170, 3)) * (field.distToTrack(x, z) < 400 ? 1 : 0.35);
      if (!rng.chance(d)) continue;
      put(x, z, 1.05); i++;
    }
    // Sprouts come up in beds: at the feet of trees, along the tracks and in the open.
    const tracks = field.paths.filter((p) => p.kind !== 'water'), feet = trees.filter((t) => beyond(t.position.x, t.position.z, CORE) < 0);
    const sprouts = SPROUTS * quality.sprouts;
    for (let i = 0, tries = 0; i < sprouts && tries < sprouts; tries++) {
      const where = rng.next(), a = rng.next() * 6.28;
      let x = rng.range(-CORE.x, CORE.x), z = rng.range(-CORE.z, CORE.z);
      if (where < 0.62 && tracks.length) { const q = rng.pick(rng.pick(tracks).points), d = q.half + 2 + 62 * rng.next() ** 1.5; x = q.x + Math.cos(a) * d; z = q.z + Math.sin(a) * d; }
      else if (where < 0.76 && feet.length) { const t = rng.pick(feet), d = t.foot + rng.range(1, 14); x = t.position.x + Math.cos(a) * d; z = t.position.z + Math.sin(a) * d; }
      if (beyond(x, z, CORE) > 0) continue;
      const spread = rng.range(1.5, 9);
      for (let n = rng.int(6, 26); n > 0; n--) { const r = spread * rng.next() ** 0.8, b = rng.next() * 6.28; if (put(x + Math.cos(b) * r, z + Math.sin(b) * r, 1, null, true)) i++; }
    }

    this.tiles = [...tiles].map(([key, items]) => {
      const [tx, tz, kind] = key.split(',').map(Number), sprout = kind === 2, geometry = this.#stack(items.form, sprout ? this.small : this.variants), size = sprout ? NURSERY : TILE;
      const mesh = new THREE.InstancedMesh(geometry, this.material, items.form.length);
      mesh.instanceMatrix.array.set(items.matrix);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(items.color), 3);
      mesh.computeBoundingSphere();
      for (const a of [mesh.instanceMatrix, mesh.instanceColor]) a.onUpload(function () { this.array = null; }); // nothing moves here: the graphics card's copy is enough
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = this.depthMaterial;
      mesh.userData.center = new THREE.Vector3((tx + 0.5) * size, 0, (tz + 0.5) * size);
      if (!sprout) { const far = this.#stack([], this.small); far.setAttribute('aForm', geometry.attributes.aForm); mesh.userData.forms = [geometry, far]; }
      mesh.userData.sprout = sprout;
      (kind === 1 ? this.terraces : this).add(mesh);
      return mesh;
    });
  }

  /** Form 0 is `position`; the others ride along as extra attributes shared by every tile. */
  #stack(form, variants) {
    const g = new THREE.BufferGeometry();
    variants.forEach((v, i) => g.setAttribute(i ? `aForm${i}` : 'position', v));
    g.setAttribute('aForm', new THREE.InstancedBufferAttribute(new Float32Array(form), 1));
    return g;
  }

  update(camera) {
    const above = camera.position.y - this.field.heightAt(camera.position.x, camera.position.z);
    for (const m of this.tiles) {
      const d = Math.hypot(m.userData.center.x - camera.position.x, m.userData.center.z - camera.position.z);
      if (m.userData.sprout) { m.visible = Math.hypot(d, above) < NEAR + NURSERY * 0.71; continue; }
      m.visible = Math.hypot(d, above) < Math.min(quality.dust, VIEW + Math.max(0, camera.position.y) * 1.5);
      m.castShadow = d < 360; m.geometry = m.userData.forms[Math.hypot(d, above) > PLAIN ? 1 : 0];
    }
  }

  dispose() { this.material.dispose(); this.depthMaterial.dispose(); this.tiles.forEach((m) => { for (const g of m.userData.forms ?? [m.geometry]) g.dispose(); m.dispose(); }); }
}

/** Choose the shard's form, then let it live: it leans with the gusts, nods and curls about its root. */
const pickForm = (sh) => {
  for (const k of ['uTime', 'uWind', 'uWindDir']) sh.uniforms[k] = shared[k];
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 aForm1, aForm2, aForm3, aForm4; attribute float aForm;\nuniform float uTime, uWind; uniform vec2 uWindDir;')
    .replace('#include <begin_vertex>', `float kind = mod(aForm + .5, 8.); vec3 transformed = kind < 1. ? position : kind < 2. ? aForm1 : kind < 3. ? aForm2 : kind < 4. ? aForm3 : aForm4;
      if (aForm > 7.5) transformed *= 1. - smoothstep(${(NEAR * 0.6).toFixed(1)}, ${NEAR.toFixed(1)}, distance(cameraPosition, instanceMatrix[3].xyz)); // sprouts shrink away before their tile goes
      vec3 shardForm = transformed;
      vec2 shardAt = instanceMatrix[3].xz; float shardSeed = fract(sin(dot(shardAt, vec2(12.9898, 78.233))) * 43758.5453), sp = shardSeed * 6.2832;
      float up = max(transformed.y, 0.), gust = .5 + .5 * sin(uTime * .7 - dot(shardAt, uWindDir) * .012), rate = 1.3 + 1.4 * shardSeed;
      float nod = (.16 + .3 * gust) * (.4 + .6 * uWind) * sin(uTime * rate + sp) + .22 * uWind * gust;
      float roll = .2 * (.4 + .6 * uWind) * sin(uTime * rate * .73 + sp * 2.1);
      transformed.x += up * nod + up * up * .12 * sin(uTime * rate * 1.6 + sp); // the tip curls
      transformed.z += up * roll; transformed.y -= up * (nod * nod + roll * roll) * .4;`);
};

/** A curled fin: lens-shaped sections stacked along a bending spine. */
function shard(rng, kind, sides = 6, levels = 5) {
  const curl = rng.range(0.8, 1.7), thick = rng.range(0.32, 0.6), rings = [];
  const pos = [];
  for (let l = 0; l < levels; l++) {
    const t = l / (levels - 1), w = (1 - t ** 1.7) * (1 + 0.25 * Math.sin(t * 5 + kind)), cx = curl * t * t, y = t * rng.range(1.25, 1.6);
    rings.push(Array.from({ length: sides }, (_, s) => {
      const a = (s / sides) * Math.PI * 2, j = 1 + rng.range(-0.14, 0.14);
      return new THREE.Vector3(cx + Math.cos(a) * w * 0.85 * j, y + rng.range(-0.05, 0.05), Math.sin(a) * w * thick * j);
    }));
  }
  const tri = (...v) => v.forEach((p) => pos.push(p.x, p.y, p.z));
  for (let l = 0; l < levels - 1; l++) for (let s = 0; s < sides; s++) {
    const a = rings[l][s], b = rings[l][(s + 1) % sides], d = rings[l + 1][s], e = rings[l + 1][(s + 1) % sides];
    tri(a, d, b); if (l < levels - 2) tri(b, d, e);
  }
  return new THREE.Float32BufferAttribute(pos, 3);
}
