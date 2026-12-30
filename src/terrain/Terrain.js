import * as THREE from 'three';
import { GLSL_GROUND, GLSL_LIT, GROUND_UNIFORMS } from './groundShade.js';
import { GLSL_NOISE } from '../core/noise.js';
import { clamp } from '../core/math.js';
import { quality } from '../core/quality.js';
import { clay, matt } from '../core/clay.js';
import { shared } from '../core/uniforms.js';
import { GLSL_GLOW } from '../atmosphere/GlowField.js';
import { addLevels, drawList, drop, sealed } from '../core/drawList.js';
import { mist } from '../atmosphere/mist.js';
import { FAR_HALF } from '../config.js';
import { tileShape } from './terrainParts.js';

const HUG = 0.35;    // metres by which ground drawn coarsely from afar may miss the true ground, plus what the tracks rise with distance

/** The ground and hills of one region. */
export class Terrain extends THREE.Group {
  /** @param {{ground:object[], hills:object[]}} parts  from terrainParts.js */
  constructor({ ground, hills }) {
    super();
    this.name = 'terrain';
    this.ground = new THREE.Group();
    const tile = ({ w, pos, nor, levels, parts }) => {
      if (!shapes.has(w)) shapes.set(w, new THREE.BufferAttribute(tileShape(w).index, 1));
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.computeBoundingSphere(); g.setIndex(shapes.get(w)); g.userData.levels = levels;
      for (const a of Object.values(g.attributes)) a.onUpload(drop); // the graphics card's copy is enough
      const mesh = new THREE.Mesh(g, groundMaterial());
      mesh.receiveShadow = true;
      this.ground.add(mesh);
      mesh.userData.parts = parts?.map(tile);
      return mesh;
    };
    this.tiles = ground.map(tile);
    this.mountains = massif(hills);
    this.add(this.ground, this.mountains);
  }

  /** Tiles far off are drawn from fewer of their own points, as long as nobody can tell and no track sinks in. */
  update(camera) {
    const perMetre = innerHeight * quality.ratio / 2 / Math.tan((camera.fov * Math.PI) / 360);
    const fit = (mesh) => {
      const g = mesh.geometry, { levels } = g.userData, { parts } = mesh.userData;
      const away = Math.max(1, g.boundingSphere.center.distanceTo(camera.position) - g.boundingSphere.radius), miss = Math.min((quality.stray * 1.5 * away) / perMetre, HUG + Math.min(away * 0.0035, 1.6) * 0.7);
      let k = levels.length - 1;
      while (k && levels[k].miss > miss) k--;
      mesh.visible = !parts || levels[k].miss <= miss; // near by its four parts are drawn instead, each as finely as it needs
      parts?.forEach((p) => { if (mesh.visible) p.visible = false; else fit(p); });
      if (mesh.visible) g.setDrawRange(levels[k].start, levels[k].count);
    };
    this.tiles.forEach(fit);
  }

  dispose() { for (const { geometry } of this.ground.children) { geometry.index = null; geometry.dispose(); } this.mountains.dispose(); } // the index is shared
}
const shapes = new Map(); // index buffers, shared by all tiles with the same number of vertices

/** The land around the regions, out to where haze takes over completely, and in the place of those that are not open. */
export class Horizon extends THREE.Group {
  constructor(far, tiles) {
    super();
    this.name = 'horizon'; this.far = far;
    this.mountains = massif(tiles); this.floor = new THREE.Mesh(new THREE.BufferGeometry(), groundMaterial());
    this.floor.receiveShadow = false;
    this.add(this.floor, this.mountains); this.around([]);
  }

  /** Makes room for the regions that are open now. */
  around(open) {
    const ids = new Set(open.map((r) => r.id)), { n, step, y } = this.far.floor, at = (i) => i * step - FAR_HALF, out = (x, z) => open.reduce((m, r) => Math.min(m, r.land(x, z)), Infinity);
    for (const item of this.mountains.items) item.shown = !item.under || item.under.split('+').some((id) => !ids.has(id));
    // Open in the middle, and tucked under the edge of the fine tiles.
    const pos = new Float32Array(n * n * 3), idx = [], off = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) off[j * n + i] = out(at(i), at(j));
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = j * n + i;
      pos.set([at(i), y[a] - 9 * clamp(1 - off[a] / step), at(j)], a * 3);
      if (i === n - 1 || j === n - 1 || Math.max(off[a], off[a + 1], off[a + n], off[a + n + 1]) < -5) continue;
      idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    this.floor.geometry.dispose(); this.floor.geometry = g;
  }
}

/** Hills in tiles, so that those out of view are not drawn; one draw call for all. */
function massif(tiles) {
  const count = tiles.reduce((n, { pos }) => n + pos.length / 3, 0), mesh = new THREE.BatchedMesh(tiles.length, count, count, mountainMaterial());
  mesh.items = tiles.map(({ pos, nor, col, under }) => {
    const g = new THREE.BufferGeometry(), n = pos.length / 3;
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeBoundingSphere();
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: n }, (_, i) => i), 1));
    g.userData.levels = [{ start: 0, count: n, stray: 0 }];
    const { geometryId, levels } = addLevels(mesh, g);
    return { id: mesh.addInstance(geometryId), levels, sphere: g.boundingSphere, under };
  });
  sealed(mesh).receiveShadow = true;
  mesh.onBeforeRender = (renderer, scene, camera) => drawList(mesh, mesh.items, renderer, camera);
  mesh.name = 'mountains';
  return mesh;
}

/** One material for all regions: nothing in it belongs to any of them. */
const once = (make) => { let made; return () => (made ??= make()); };
const groundMaterial = once(() => {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.onBeforeCompile = (sh) => {
    for (const k of GROUND_UNIFORMS) sh.uniforms[k] = shared[k];
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.)).xyz; vWN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld; varying vec3 vWN; uniform float uFill, uGlow; ${GLSL_GLOW} ${GLSL_NOISE} ${GLSL_GROUND}`)
      .replace('#include <opaque_fragment>', `outgoingLight = groundShade(vWorld, vWN, ${GLSL_LIT}, max(length(dFdx(vWorld.xz)), length(dFdy(vWorld.xz))));\n#include <opaque_fragment>`);
    mist(sh);
  };
  return mat;
});

/** Painted facets. After dark their planes show only where trees nearby light them. */
const mountainMaterial = once(() => {
  const mat = clay({ roughness: 0.9, vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    matt(sh, { wrap: 0.12, sheen: 0.4, out: true });
    sh.uniforms.uGlow = shared.uGlow; sh.uniforms.uGlowMap = shared.uGlowMap; sh.uniforms.uGlowAt = shared.uGlowAt;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position; vWN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld; varying vec3 vWN; uniform float uGlow; ${GLSL_GLOW}`)
      .replace('#include <opaque_fragment>', 'if (uGlow > .003) outgoingLight += (max(diffuseColor.rgb, 0.) * 1.4 + .12) * glowLight(vWorld, vWN) * uGlow;\n#include <opaque_fragment>');
    mist(sh);
  };
  return mat;
});
