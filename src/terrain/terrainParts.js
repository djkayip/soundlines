import * as THREE from 'three';
import { gradient } from '../core/color.js';
import { Noise2D } from '../core/noise.js';
import { clamp } from '../core/math.js';
import { CELL, FACET_LINE, SUN_DIR } from '../config.js';

/*
 * The meshes of the land as plain arrays, worked out away from the screen (src/open/Surveyor.js) and drawn by Terrain.js.
 */

const CHUNK = 65; // raster cells per chunk side
const MASSIF = 1300; // metres to a tile of hills, three times that for the far mountains: small enough to leave out what a narrow screen does not show

/**
 * Fine tiles in the planted core, a little coarser where no stream cuts into them, one coarse tile per 4 x 4 beyond it.
 * Four fine tiles are the `parts` of one that stands for them from afar, so that a wide view does not take a draw call for each.
 */
export function groundTiles(field) {
  const { region } = field, out = [], core = (cx, cz) => region.core(region.x0 + (cx + 2) * CHUNK * CELL, region.z0 + (cz + 2) * CHUNK * CELL) < (region.radius ? 600 : 0);
  for (let z = 0; z < (field.nz - 1) / CHUNK; z += 4) for (let x = 0; x < (field.nx - 1) / CHUNK; x += 4) {
    if (!core(x, z)) { out.push(groundChunk(field, x * CHUNK, z * CHUNK, CHUNK * 4, 5)); continue; }
    const whole = groundChunk(field, x * CHUNK, z * CHUNK, CHUNK * 4, 2), off = lost(field, x * CHUNK, z * CHUNK, CHUNK * 4);
    for (const l of whole.levels) l.miss += off;
    whole.parts = [];
    for (let j = 0; j < 4; j += 2) for (let i = 0; i < 4; i += 2) { const i0 = (x + i) * CHUNK, j0 = (z + j) * CHUNK; whole.parts.push(groundChunk(field, i0, j0, CHUNK * 2, lost(field, i0, j0, CHUNK * 2) < 0.12 ? 2 : 1)); }
    out.push(whole);
  }
  return out;
}

/** The hills of a region. */
export const hillTiles = (field) => tiled((at) => colourFacets(field.facets, field.facets.tris, (x, z) => at(`${Math.floor(x / MASSIF)},${Math.floor(z / MASSIF)}`), (x, z) => field.groundAt(x, z)));

/** The far mountains; `under` names the regions whose own hills take their place. */
export const farTiles = (far) => far.tris.flatMap(({ under, list }) => tiled((at) => colourFacets(far, list, (x, z) => at(`${Math.floor(x / MASSIF / 3)},${Math.floor(z / MASSIF / 3)}`))).map((t) => ({ ...t, under })));

function tiled(fill) {
  const tiles = new Map();
  fill((key) => tiles.get(key) ?? tiles.set(key, { pos: [], col: [] }).get(key));
  return [...tiles.values()].map(({ pos, col }) => {
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); // every facet has its own corners
    return { pos: g.attributes.position.array, nor: g.attributes.normal.array, col: new Float32Array(col) };
  });
}

/** Triangles of hills, each with its own colour and its own corners, by the tile they fall in. */
function colourFacets({ positions: P, peak }, tris, tileAt, floorAt = () => Infinity) {
  const ramp = gradient([[0, '#6a3a86'], [0.2, '#85429a'], [0.4, '#a64c9c'], [0.6, '#c25a9e'], [0.78, '#e887b4'], [0.9, '#f7b4c4'], [1, '#f8e2c4']], 0.75);
  const noise = new Noise2D(77), sun = new THREE.Vector3(...SUN_DIR).normalize();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nrm = new THREE.Vector3(), tint = new THREE.Color();
  for (let t = 0; t < tris.length; t += 3) {
    const v = [a, b, c];
    for (let k = 0; k < 3; k++) v[k].fromArray(P, tris[t + k] * 3);
    nrm.copy(b).sub(a).cross(c.clone().sub(a)).normalize();
    const y = (a.y + b.y + c.y) / 3, x = (a.x + b.x + c.x) / 3, z = (a.z + b.z + c.z) / 3;
    const { pos, col } = tileAt(x, z);
    for (const p of v) pos.push(p.x, p.y, p.z);
    const top = Math.max(peak[tris[t]], FACET_LINE + 75);
    const h = clamp(Math.max((y - FACET_LINE) / (top - FACET_LINE), (y - floorAt(x, z)) / 70)); // outcrops low in the valley show the gradient too
    const s = Math.pow(h, 0.8) * 0.86 + nrm.dot(sun) * 0.34 - 0.03 + noise.at(x / 260, z / 260) * 0.12 + noise.at(x * 1.7, z * 1.7) * 0.07; // the last sets each facet a little apart from its neighbours
    ramp(clamp(s), tint);
    for (let k = 0; k < 3; k++) col.push(tint.r, tint.g, tint.b);
  }
}

/** Metres by which vertices 10 m apart miss the ground here, at worst. */
function lost({ ground: G, nx }, i0, j0, cells) {
  let worst = 0;
  for (let j = j0; j < j0 + cells; j += 2) for (let i = i0; i < i0 + cells; i += 2) {
    const k = j * nx + i, a = G[k], b = G[k + 2], c = G[k + 2 * nx], d = G[k + 2 * nx + 2];
    worst = Math.max(worst, Math.abs(G[k + 1] - (a + b) / 2), Math.abs(G[k + nx] - (a + c) / 2), Math.abs(G[k + nx + 1] - (b + c) / 2));
  }
  return worst;
}

const shapes = new Map();
/** The index of a tile `w` vertices wide, and where in it each coarser drawing begins. */
export const tileShape = (w) => shapes.get(w) ?? shapes.set(w, tileIndex(w)).get(w);

/** Every square of a tile `w` vertices wide, then the same tile from every second, fifth ... of its points, skirt included. */
function tileIndex(w) {
  const m = w - 2, idx = [], levels = [];
  for (const every of [1, 2, 4, 5, 10, 13]) {
    if ((m - 1) % every) continue;
    const lines = [0, ...Array.from({ length: (m - 1) / every + 1 }, (_, i) => 1 + i * every), w - 1], start = idx.length;
    for (let r = 1; r < lines.length; r++) for (let q = 1; q < lines.length; q++) {
      const a = lines[r - 1] * w + lines[q - 1], b = lines[r - 1] * w + lines[q], c = lines[r] * w + lines[q - 1], d = lines[r] * w + lines[q];
      idx.push(a, c, b, b, c, d);
    }
    levels.push({ every, start, count: idx.length - start });
  }
  return { index: w * w > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), levels };
}

/** One height-field tile with a short skirt that hides cracks between tiles drawn more or less finely. */
function groundChunk(field, i0, j0, cells, step) {
  const m = cells / step + 1, w = m + 2, n = field.nx, rows = field.nz, G = field.ground, { x0, z0 } = field.region;
  const pos = new Float32Array(w * w * 3), nor = new Float32Array(w * w * 3);
  const at = (i, j) => G[clamp(j, 0, rows - 1) * n + clamp(i, 0, n - 1)];
  for (let r = 0; r < w; r++) for (let q = 0; q < w; q++) {
    const i = i0 + clamp(q - 1, 0, m - 1) * step, j = j0 + clamp(r - 1, 0, m - 1) * step;
    const skirt = q === 0 || r === 0 || q === w - 1 || r === w - 1;
    const k = (r * w + q) * 3;
    pos[k] = x0 + i * CELL; pos[k + 1] = at(i, j) - (skirt ? 9 : 0); pos[k + 2] = z0 + j * CELL;
    const nx = at(i - 1, j) - at(i + 1, j), nz = at(i, j - 1) - at(i, j + 1), ny = 2 * CELL, l = Math.hypot(nx, ny, nz);
    nor[k] = nx / l; nor[k + 1] = ny / l; nor[k + 2] = nz / l;
  }
  const { levels } = tileShape(w);
  // How far each coarser drawing misses the finest one, at worst.
  const height = (q, r) => pos[((r + 1) * w + q + 1) * 3 + 1], misses = levels.map(({ every: e }) => {
    let worst = 0;
    if (e > 1) for (let r = 0; r < m; r++) for (let q = 0; q < m; q++) {
      const q0 = Math.min(q - (q % e), m - 1 - e), r0 = Math.min(r - (r % e), m - 1 - e), u = (q - q0) / e, v = (r - r0) / e;
      const a = height(q0, r0), b = height(q0 + e, r0), c = height(q0, r0 + e), d = height(q0 + e, r0 + e);
      worst = Math.max(worst, Math.abs(height(q, r) - (u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v))));
    }
    return worst;
  });
  return { w, pos, nor, levels: levels.map((l, k) => ({ ...l, miss: misses[k] })).filter((l) => l.miss < 6) };
}
