import * as THREE from 'three';
import { quality } from './quality.js';

const frustum = new THREE.Frustum(), vp = new THREE.Matrix4(), seen = { drawn: 0, triangles: 0 };

/**
 * Writes the draw list of a BatchedMesh by hand: which items are in view, and how finely
 * each is drawn. An item's `levels` are stretches of the index that draw the same vertices,
 * all of them or only some, each with the metres by which it strays from the full mesh.
 * The coarsest that stays within `quality.stray` pixels is used, so nothing is seen to change.
 *
 * @param {THREE.BatchedMesh} mesh  with frustum culling switched off
 * @param {{id:number, sphere:THREE.Sphere, levels:{start:number, count:number, stray:number}[], scale?:number, shown?:boolean}[]} items  `start` in bytes
 * @param {THREE.Camera} camera   the visitor's eye, by which fineness is judged
 * @param {{through?:THREE.Camera, texel?:number, skip?:(item:object, away:number)=>boolean}} [o]  `through`: what sees them, the eye or a light whose shadow map has texels of `texel` metres
 */
export function drawList(mesh, items, renderer, camera, { through = camera, texel = 0, skip } = {}) {
  const starts = mesh._multiDrawStarts, counts = mesh._multiDrawCounts, ids = mesh._indirectTexture.image.data;
  const { x, y, z } = camera.position, perMetre = renderer.domElement.height / 2 / Math.tan((camera.fov * Math.PI) / 360);
  frustum.setFromProjectionMatrix(vp.multiplyMatrices(through.projectionMatrix, through.matrixWorldInverse));
  let n = 0, triangles = 0;
  for (const item of items) {
    if (item.shown === false) continue;
    const { center: c, radius } = item.sphere, away = Math.hypot(c.x - x, c.y - y, c.z - z);
    if (skip?.(item, away) || !frustum.intersectsSphere(item.sphere)) continue;
    const { levels } = item, loose = Math.max((quality.stray * Math.max(1, away - radius)) / perMetre, texel * 0.7) / (item.scale ?? 1);
    let k = levels.length - 1;
    while (k && levels[k].stray > loose) k--;
    starts[n] = levels[k].start; counts[n] = levels[k].count; ids[n++] = item.id; triangles += levels[k].count / 3;
  }
  mesh._indirectTexture.needsUpdate = true;
  mesh._multiDrawCount = n;
  seen.drawn = n; seen.triangles = triangles;
  return seen;
}

/** Add a geometry whose `userData.levels` count in indices; returns its id and the levels as drawList() wants them. */
export function addLevels(mesh, geometry) {
  const geometryId = mesh.addGeometry(geometry), { start } = mesh.getGeometryRangeAt(geometryId), bytes = mesh.geometry.index.array.BYTES_PER_ELEMENT;
  geometry.dispose();
  return { geometryId, levels: geometry.userData.levels.map((l) => ({ start: (start + l.start) * bytes, count: l.count, stray: l.stray })) };
}

/** Prepare a filled batch for drawList(): no culling of its own, and no copy kept of what the graphics card holds. */
export function sealed(mesh) {
  const drop = function () { this.array = null; };
  mesh.frustumCulled = mesh.perObjectFrustumCulled = mesh.sortObjects = false;
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4); // or three would work it out from the copies dropped here
  for (const a of [...Object.values(mesh.geometry.attributes), mesh.geometry.index]) a.onUpload(drop);
  return mesh;
}
