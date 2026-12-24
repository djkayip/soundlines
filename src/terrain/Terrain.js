import * as THREE from 'three';
import { gradient } from '../core/color.js';
import { GLSL_GROUND, GLSL_LIT, GROUND_UNIFORMS } from './groundShade.js';
import { GLSL_NOISE, Noise2D } from '../core/noise.js';
import { beyond, clamp } from '../core/math.js';
import { shared } from '../core/uniforms.js';
import { GLSL_GLOW } from '../atmosphere/GlowField.js';
import { mist } from '../atmosphere/mist.js';
import { WORLD, CORE, FAR_HALF, CELL, FACET_LINE, SUN_DIR } from '../config.js';

const CHUNK = 65; // raster cells per chunk side

export class Terrain extends THREE.Group {
  constructor(field) {
    super();
    this.name = 'terrain';
    this.ground = new THREE.Group();
    this.mountains = this.#buildMountains(field);
    this.#buildGround(field);
    this.add(this.ground, this.mountains);
  }

  #buildGround(field) {
    const material = createGroundMaterial();
    // Fine tiles in the planted core, a little coarser where no stream cuts into them, one coarse tile per 4 x 4 beyond it.
    const core = (cx, cz) => beyond((cx + 2) * CHUNK * CELL - WORLD.x, (cz + 2) * CHUNK * CELL - WORLD.z, CORE) < 0;
    const tile = (cx, cz, span, step) => {
      const mesh = new THREE.Mesh(groundChunk(field, cx * CHUNK, cz * CHUNK, CHUNK * span, step), material);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.ground.add(mesh);
    };
    for (let z = 0; z < (field.nz - 1) / CHUNK; z += 4) for (let x = 0; x < (field.nx - 1) / CHUNK; x += 4) {
      if (!core(x, z)) { tile(x, z, 4, 5); continue; }
      for (let j = 0; j < 4; j += 2) for (let i = 0; i < 4; i += 2) { const i0 = (x + i) * CHUNK, j0 = (z + j) * CHUNK; tile(x + i, z + j, 2, plain(field, i0, j0, CHUNK * 2) ? 2 : 1); }
    }
    // Coarse land carries the floor out to where haze takes over completely.
    const land = new THREE.Mesh(farFloor(field.far.floor), material);
    land.matrixAutoUpdate = false;
    this.ground.add(land);
  }

  /** Near and far mountains, one mesh. */
  #buildMountains(field) {
    const pos = [], col = [];
    this.#facets(field.facets, pos, col, (x, z) => field.groundAt(x, z)); this.#facets(field.far, pos, col);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, createMountainMaterial());
    mesh.receiveShadow = true;
    mesh.name = 'mountains';
    return mesh;
  }

  #facets({ positions: P, peak, tris }, pos, col, floorAt = () => Infinity) {
    const ramp = gradient([[0, '#6a3a86'], [0.2, '#85429a'], [0.4, '#a64c9c'], [0.6, '#c25a9e'], [0.78, '#e887b4'], [0.9, '#f7b4c4'], [1, '#f8e2c4']], 0.75);
    const noise = new Noise2D(77), sun = new THREE.Vector3(...SUN_DIR).normalize();
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nrm = new THREE.Vector3(), tint = new THREE.Color();
    for (let t = 0; t < tris.length; t += 3) {
      const v = [a, b, c];
      for (let k = 0; k < 3; k++) { v[k].fromArray(P, tris[t + k] * 3); pos.push(v[k].x, v[k].y, v[k].z); }
      nrm.copy(b).sub(a).cross(c.clone().sub(a)).normalize();
      const y = (a.y + b.y + c.y) / 3, x = (a.x + b.x + c.x) / 3, z = (a.z + b.z + c.z) / 3;
      const top = Math.max(peak[tris[t]], FACET_LINE + 75);
      const h = clamp(Math.max((y - FACET_LINE) / (top - FACET_LINE), (y - floorAt(x, z)) / 70)); // outcrops low in the valley show the gradient too
      const s = Math.pow(h, 0.8) * 0.86 + nrm.dot(sun) * 0.34 - 0.03 + noise.at(x / 260, z / 260) * 0.12 + noise.at(x * 1.7, z * 1.7) * 0.07; // the last sets each facet a little apart from its neighbours
      ramp(clamp(s), tint);
      for (let k = 0; k < 3; k++) col.push(tint.r, tint.g, tint.b);
    }
  }
}

/** True if vertices 10 m apart would follow the ground here to within 12 cm. */
function plain({ ground: G, nx }, i0, j0, cells) {
  for (let j = j0; j < j0 + cells; j += 2) for (let i = i0; i < i0 + cells; i += 2) {
    const k = j * nx + i, a = G[k], b = G[k + 2], c = G[k + 2 * nx], d = G[k + 2 * nx + 2];
    if (Math.abs(G[k + 1] - (a + b) / 2) > 0.12 || Math.abs(G[k + nx] - (a + c) / 2) > 0.12 || Math.abs(G[k + nx + 1] - (b + c) / 2) > 0.12) return false;
  }
  return true;
}

const shapes = new Map(); // index buffers, shared by all tiles with the same number of vertices
/** One height-field tile with a short skirt that hides cracks between LODs. */
function groundChunk(field, i0, j0, cells, step) {
  const m = cells / step + 1, w = m + 2, n = field.nx, rows = field.nz, G = field.ground;
  const pos = new Float32Array(w * w * 3), nor = new Float32Array(w * w * 3), idx = shapes.has(w) ? null : [];
  const at = (i, j) => G[clamp(j, 0, rows - 1) * n + clamp(i, 0, n - 1)];
  for (let r = 0; r < w; r++) for (let q = 0; q < w; q++) {
    const i = i0 + clamp(q - 1, 0, m - 1) * step, j = j0 + clamp(r - 1, 0, m - 1) * step;
    const skirt = q === 0 || r === 0 || q === w - 1 || r === w - 1;
    const k = (r * w + q) * 3;
    pos[k] = -WORLD.x + i * CELL; pos[k + 1] = at(i, j) - (skirt ? 9 : 0); pos[k + 2] = -WORLD.z + j * CELL;
    const nx = at(i - 1, j) - at(i + 1, j), nz = at(i, j - 1) - at(i, j + 1), ny = 2 * CELL, l = Math.hypot(nx, ny, nz);
    nor[k] = nx / l; nor[k + 1] = ny / l; nor[k + 2] = nz / l;
    if (idx && r < w - 1 && q < w - 1) { const a = r * w + q; idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (idx) shapes.set(w, new THREE.BufferAttribute(w * w > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1));
  g.setIndex(shapes.get(w));
  return g;
}

/** The land beyond the fine tiles, open in the middle and tucked under their edge. */
function farFloor({ n, step, y }) {
  const pos = new Float32Array(n * n * 3), idx = [], at = (i) => i * step - FAR_HALF;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const out = beyond(at(i), at(j), WORLD);
    pos.set([at(i), y[j * n + i] - 9 * clamp(1 - out / step), at(j)], (j * n + i) * 3);
    if (i === n - 1 || j === n - 1 || [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]].every(([a, b]) => beyond(at(a), at(b), WORLD) < -5)) continue;
    const a = j * n + i; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function createGroundMaterial() {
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
}

/** Painted facets. After dark their planes show only where trees nearby light them. */
function createMountainMaterial() {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = shared.uGlow; sh.uniforms.uGlowMap = shared.uGlowMap;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position; vWN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld; varying vec3 vWN; uniform float uGlow; ${GLSL_GLOW}`)
      .replace('#include <opaque_fragment>', 'if (uGlow > .003) outgoingLight += (max(diffuseColor.rgb, 0.) * 1.4 + .12) * glowLight(vWorld, vWN) * uGlow;\n#include <opaque_fragment>');
    mist(sh);
  };
  return mat;
}
