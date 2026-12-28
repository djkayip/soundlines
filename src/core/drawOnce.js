/**
 * Draws one of everything, behind the opening picture: whatever is out of sight at the start gets its
 * shaders ready now. Left until it first came into view, that held the picture up.
 * Things not yet in use are drawn as nothing (their matrices and corners are still zero) or are hidden by the veil.
 * @param {import('three').Scene} scene  @param {() => void} draw
 */
export function drawOnce(scene, draw) {
  const seen = new Set(), undo = [], kinds = (o) => [o.material].flat();
  const set = (o, key, value) => { if (o[key] === value) return; const was = o[key]; undo.push(() => { o[key] = was; }); o[key] = value; };
  scene.traverseVisible((o) => { if (o.isMesh && o.count !== 0 && o.geometry.instanceCount !== 0) for (const m of kinds(o)) seen.add(m); });
  scene.traverse((o) => {
    if (!o.isMesh || kinds(o).every((m) => seen.has(m))) return;
    for (const m of kinds(o)) seen.add(m);
    for (let p = o; p; p = p.parent) set(p, 'visible', true);
    set(o, 'frustumCulled', false);
    if (o.isInstancedMesh && !o.count) set(o, 'count', 1);
    if (o.geometry.instanceCount === 0) set(o.geometry, 'instanceCount', 1);
    if (o.geometry.drawRange.count === 0) set(o.geometry.drawRange, 'count', 6);
  });
  draw();
  undo.reverse().forEach((f) => f());
}
