import * as THREE from 'three';
import { quality } from './quality.js';

const frustum = new THREE.Frustum(), vp = new THREE.Matrix4(), seen = { drawn: 0, commands: 0 };
const groups = [], picked = [], ids = []; // levels in use this time, and each visible item's level and id

// Everything drawn from the same stretch of the index shares one command. A command's number leads
// to where its items begin in the list of ids; the copy being drawn counts on from there.
THREE.ShaderChunk.batching_pars_vertex = THREE.ShaderChunk.batching_pars_vertex.replace(/float getIndirectIndex\([^]*?\n\t\}/, /* glsl */`uint batchingEntry( const in int i ) { int size = textureSize( batchingIdTexture, 0 ).x; return texelFetch( batchingIdTexture, ivec2( i % size, i / size ), 0 ).r; }
	float getIndirectIndex( const in int i ) { return float( batchingEntry( int( batchingEntry( i ) ) + gl_InstanceID ) ); }`);

/** three.js issues multi-draws without copies. Lists that carry `copies` go to the instanced form of the same call. */
function instanced(renderer) {
  const ext = renderer.extensions.get('WEBGL_multi_draw');
  if (!ext || ext.plain) return !!ext;
  ext.plain = ext.multiDrawElementsWEBGL;
  ext.multiDrawElementsWEBGL = function (mode, counts, c, type, starts, s, n) {
    if (counts.copies) this.multiDrawElementsInstancedWEBGL(mode, counts, c, type, starts, s, counts.copies, 0, n); else this.plain(mode, counts, c, type, starts, s, n);
  };
  return true;
}

/** How many copies take turns. More are written than frames can be waiting; 1 is only for the self-test. */
export const turns = { of: 8 };

/**
 * Small lists written anew every frame must never go into a texture the graphics chip may still be
 * reading: Safari then waits until all the work queued before it is done, several times in every
 * frame. So copies take turns, all filled from the same array.
 */
export class Turns {
  constructor(data, width, height, format, type) {
    this.copies = Array.from({ length: turns.of }, () => new THREE.DataTexture(data, width, height, format, type));
    this.at = 0;
  }
  /** The copy to use now, to be filled from the array as it stands when drawn. */
  next() {
    this.at = (this.at + 1) % Math.min(turns.of, this.copies.length);
    const copy = this.copies[this.at];
    copy.needsUpdate = true;
    return copy;
  }
  dispose() { for (const copy of this.copies) copy.dispose(); }
}

/**
 * Writes the draw list of a BatchedMesh by hand: which items are in view, and how finely
 * each is drawn. An item's `levels` are stretches of the index that draw the same vertices,
 * all of them or only some, each with the metres by which it strays from the full mesh.
 * The coarsest that stays within `quality.stray` pixels is used, so nothing is seen to change.
 * Items with the same shape share their `levels`, and those at the same level go out as one
 * command: on a phone a thousand commands cost more than all the triangles in them.
 *
 * @param {THREE.BatchedMesh} mesh  prepared by sealed()
 * @param {{id:number, sphere:THREE.Sphere, levels:{start:number, count:number, stray:number}[], scale?:number, fine?:number, shown?:boolean}[]} items  `start` in bytes; `fine`: share of `quality.stray` allowed to this one
 * @param {THREE.Camera} camera   the visitor's eye, by which fineness is judged
 * @param {{through?:THREE.Camera, texel?:number, skip?:(item:object, away:number)=>boolean}} [o]  `through`: what sees them, the eye or a light whose shadow map has texels of `texel` metres
 */
export function drawList(mesh, items, renderer, camera, { through = camera, texel = 0, skip } = {}) {
  const { x, y, z } = camera.position, perMetre = renderer.domElement.height / 2 / Math.tan((camera.fov * Math.PI) / 360), share = instanced(renderer);
  frustum.setFromProjectionMatrix(vp.multiplyMatrices(through.projectionMatrix, through.matrixWorldInverse));
  let n = 0, g = 0;
  for (const item of items) {
    if (item.shown === false) continue;
    const { center: c, radius } = item.sphere, dx = c.x - x, dy = c.y - y, dz = c.z - z, away = Math.sqrt(dx * dx + dy * dy + dz * dz); // Math.hypot is many times slower
    if (skip?.(item, away) || !frustum.intersectsSphere(item.sphere)) continue;
    const { levels } = item, loose = Math.max((quality.stray * (item.fine ?? 1) * Math.max(1, away - radius)) / perMetre, texel * quality.shade) / (item.scale ?? 1);
    let k = levels.length - 1;
    while (k && levels[k].stray > loose) k--;
    const level = share ? levels[k] : { ...levels[k], copies: 0 };
    if (!level.copies) groups[g++] = level;
    level.copies = (level.copies || 0) + 1;
    picked[n] = level; ids[n++] = item.id;
  }
  const { _multiDrawStarts: starts, _multiDrawCounts: counts, _indirectTexture: { image: { data } } } = mesh, { copies } = counts;
  let next = g, spare = 0;
  for (let i = 0; i < g; i++) {
    const l = groups[i];
    starts[i] = l.start; counts[i] = l.count; copies[i] = l.copies; data[i] = l.next = next;
    next += l.copies; spare += (l.copies - 1) * l.count; l.copies = 0;
  }
  for (let i = 0; i < n; i++) data[picked[i].next++] = ids[i];
  mesh._indirectTexture = mesh.lists.next();
  mesh._multiDrawCount = g;
  renderer.info.render.triangles += spare / 3; // three.js counts each command's triangles once
  seen.drawn = n; seen.commands = g;
  return seen;
}

/** Add a geometry whose `userData.levels` count in indices; returns its id and the levels as drawList() wants them. */
export function addLevels(mesh, geometry) {
  const geometryId = mesh.addGeometry(geometry), { start } = mesh.getGeometryRangeAt(geometryId), bytes = mesh.geometry.index.array.BYTES_PER_ELEMENT;
  geometry.dispose();
  return { geometryId, levels: geometry.userData.levels.map((l) => ({ start: (start + l.start) * bytes, count: l.count, stray: l.stray })) };
}

/** For an attribute's onUpload: nothing changes any more, so the copy the graphics card holds is enough. */
export function drop() { this.array = null; }

/** Prepare a filled batch for drawList(): no culling of its own, and no copy kept of what the graphics card holds. */
export function sealed(mesh) {
  const size = Math.ceil(Math.sqrt(mesh.instanceCount * 2)); // room for as many commands as items
  mesh.frustumCulled = mesh.perObjectFrustumCulled = mesh.sortObjects = false;
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4); // or three would work it out from the copies dropped here
  mesh._indirectTexture.dispose();
  mesh.lists = new Turns(new Uint32Array(size * size), size, size, THREE.RedIntegerFormat, THREE.UnsignedIntType);
  mesh._indirectTexture = mesh.lists.next();
  const dispose = mesh.dispose;
  mesh.dispose = function () { this.lists.dispose(); return dispose.call(this); };
  mesh._multiDrawCounts.copies = new Int32Array(mesh._multiDrawCounts.length);
  for (const a of [...Object.values(mesh.geometry.attributes), mesh.geometry.index]) a.onUpload(drop);
  return mesh;
}
