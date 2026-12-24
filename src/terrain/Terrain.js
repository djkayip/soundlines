import * as THREE from 'three';
import { gradient } from '../core/color.js';
import { GLSL_GROUND, GLSL_LIT, GROUND_UNIFORMS } from './groundShade.js';
import { GLSL_NOISE, Noise2D } from '../core/noise.js';
import { clamp } from '../core/math.js';
import { shared } from '../core/uniforms.js';
import { GLSL_GLOW } from '../atmosphere/GlowField.js';
import { mist } from '../atmosphere/mist.js';
import { WORLD_HALF, CORE_HALF, CELL, FACET_LINE, SUN_DIR } from '../config.js';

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
    // Fine tiles in the planted core, one coarse tile per 4 x 4 beyond it.
    const chunks = Math.floor((field.n - 1) / CHUNK), core = (c) => Math.abs(-WORLD_HALF + (c + 0.5) * CHUNK * CELL) < CORE_HALF;
    const tile = (cx, cz, span, step) => {
      const mesh = new THREE.Mesh(groundChunk(field, cx * CHUNK, cz * CHUNK, CHUNK * span, step), material);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.ground.add(mesh);
    };
    for (let z = 0; z < chunks; z += 4) for (let x = 0; x < chunks; x += 4) {
      if (!(core(x) && core(z))) { tile(x, z, 4, 5); continue; }
      for (let j = 0; j < 4; j += 2) for (let i = 0; i < 4; i += 2) tile(x + i, z + j, 2, 1);
    }
    // Far disc carries the floor out to where haze takes over completely.
    const disc = new THREE.Mesh(new THREE.RingGeometry(WORLD_HALF * 0.98, 9000, 96, 1).rotateX(-Math.PI / 2), material);
    disc.position.y = -4;
    this.ground.add(disc);
  }

  #buildMountains(field) {
    const { positions: P, peak, tris } = field.facets;
    const pos = new Float32Array(tris.length * 3), col = new Float32Array(tris.length * 3);
    const ramp = gradient([[0, '#3b1d4d'], [0.2, '#5e2c69'], [0.4, '#8f3f86'], [0.6, '#c25a9e'], [0.78, '#e887b4'], [0.9, '#f7b4c4'], [1, '#f8e2c4']], 0.75);
    const noise = new Noise2D(77), sun = new THREE.Vector3(...SUN_DIR).normalize();
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nrm = new THREE.Vector3(), tint = new THREE.Color();
    for (let t = 0; t < tris.length; t += 3) {
      const v = [a, b, c];
      for (let k = 0; k < 3; k++) { v[k].fromArray(P, tris[t + k] * 3); v[k].toArray(pos, (t + k) * 3); }
      nrm.copy(b).sub(a).cross(c.clone().sub(a)).normalize();
      const y = (a.y + b.y + c.y) / 3, x = (a.x + b.x + c.x) / 3, z = (a.z + b.z + c.z) / 3;
      const top = Math.max(peak[tris[t]], FACET_LINE + 26);
      const h = clamp((y - FACET_LINE) / (top - FACET_LINE));
      const s = Math.pow(h, 0.8) * 0.86 + nrm.dot(sun) * 0.3 - 0.06 + noise.at(x / 60, z / 60) * 0.12;
      ramp(clamp(s), tint);
      for (let k = 0; k < 3; k++) tint.toArray(col, (t + k) * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, createMountainMaterial());
    mesh.receiveShadow = true;
    mesh.name = 'mountains';
    return mesh;
  }
}

/** One height-field tile with a short skirt that hides cracks between LODs. */
function groundChunk(field, i0, j0, cells, step) {
  const m = cells / step + 1, w = m + 2, n = field.n, G = field.ground;
  const pos = new Float32Array(w * w * 3), nor = new Float32Array(w * w * 3), idx = [];
  const at = (i, j) => G[clamp(j, 0, n - 1) * n + clamp(i, 0, n - 1)];
  for (let r = 0; r < w; r++) for (let q = 0; q < w; q++) {
    const i = i0 + clamp(q - 1, 0, m - 1) * step, j = j0 + clamp(r - 1, 0, m - 1) * step;
    const skirt = q === 0 || r === 0 || q === w - 1 || r === w - 1;
    const k = (r * w + q) * 3;
    pos[k] = -WORLD_HALF + i * CELL; pos[k + 1] = at(i, j) - (skirt ? 5 : 0); pos[k + 2] = -WORLD_HALF + j * CELL;
    const nx = at(i - 1, j) - at(i + 1, j), nz = at(i, j - 1) - at(i, j + 1), ny = 2 * CELL, l = Math.hypot(nx, ny, nz);
    nor[k] = nx / l; nor[k + 1] = ny / l; nor[k + 2] = nz / l;
    if (r < w - 1 && q < w - 1) { const a = r * w + q; idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx);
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
      .replace('#include <opaque_fragment>', `outgoingLight = groundShade(vWorld, vWN, ${GLSL_LIT});\n#include <opaque_fragment>`);
    mist(sh);
  };
  return mat;
}

/**
 * Painted facets. After dark their planes show only where trees nearby light them. Haze
 * lies in the valley and thins with height, so Bukhansan still reads from Wonheung, 9 km away.
 */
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
    sh.fragmentShader = sh.fragmentShader.replace('#include <fog_fragment>', /* glsl */`
      #ifdef USE_FOG
        float haze = (1. - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth)) * mix(1., .26, smoothstep(20., 150., vWorld.y));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, haze);
      #endif`);
  };
  return mat;
}
