import * as THREE from 'three';
import { addLevels, drawList, sealed } from '../core/drawList.js';
import { quality } from '../core/quality.js';
import { C } from '../core/color.js';
import { Occupied } from './RuinPlan.js';
import { createRuinMaterial, weathering } from './ruinMaterial.js';

const STONE = {             // ash-grey stone, cool cast mineral, pearl
  inverted: ['#ccc9c6', '#c1bfbf', '#d0cdc7'], cluster: ['#ccd2dc', '#c3cad6', '#d6d3d6'], shell: ['#f3ece6', '#e9edf1', '#f1e4dc'],
  sweep: ['#ebe3da', '#e6dfd9', '#ece1d6'], // pale warm slabs
};

/**
 * Draws the ruins of one region (planned in RuinPlan.js). All of them stand there always, as light as they need to be from afar.
 * Those near the visitor are cut anew, in full, and take the place of the light ones; left behind, they are given up again.
 */
export class Ruins extends THREE.Group {
  /**
   * @param {object} plan     from RuinPlan.pack()
   * @param {object[]} jobs   what to cut, one for each ruin
   * @param {object[]} far    their light forms
   * @param {import('./Quarry.js').Quarry} quarry
   * @param {Map<number, Promise<object>>} [early]  those near the start, being cut in full already
   */
  constructor(field, { list, occupied, stats }, jobs, far, quarry, early = null) {
    super();
    this.name = 'ruins';
    this.stats = stats; this.jobs = jobs; this.quarry = quarry; this.early = early;
    this.occupied = new Occupied(field, occupied);
    this.material = createRuinMaterial();
    this.list = list.map((r) => ({ ...r, matrix: new THREE.Matrix4().fromArray(r.matrix), near: null }));
    if (this.list.length) this.far = this.#batch(this.list, far);
  }

  /** So many ruins in one draw call (and one for shadows), still culled one by one. */
  #batch(ruins, meshes) {
    const mesh = new THREE.BatchedMesh(ruins.length, meshes.reduce((n, m) => n + m.position.length / 3, 0), meshes.reduce((n, m) => n + m.index.length, 0), this.material);
    const items = ruins.map((r, i) => {
      const m = meshes[i], g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 4, true)); g.setAttribute('stone', new THREE.BufferAttribute(m.stone, 4, true));
      g.setIndex(new THREE.BufferAttribute(m.index, 1));
      g.userData.levels = m.levels; g.computeBoundingSphere();
      const { geometryId, levels } = addLevels(mesh, g), id = mesh.addInstance(geometryId), tones = STONE[r.style], { r: red, g: green, b: blue } = C(tones[r.seed % tones.length], 0.86).multiplyScalar(1 + 0.05 * r.shade);
      mesh.setMatrixAt(id, r.matrix); mesh.setColorAt(id, new THREE.Vector4(red, green, blue, weathering(r.decay)));
      return { id, levels, scale: 1 / quality.hewn, sphere: g.boundingSphere.clone().applyMatrix4(r.matrix) };
    });
    mesh.castShadow = mesh.receiveShadow = true; mesh.items = items;
    sealed(mesh); // chosen ruin by ruin instead
    mesh.onBeforeRender = (renderer, scene, camera) => drawList(mesh, items, renderer, camera);
    mesh.onBeforeShadow = (renderer, object, camera, light) => drawList(mesh, items, renderer, camera, { through: light, texel: (light.right - light.left) / quality.shadowMap });
    mesh.updateMatrixWorld(true); mesh.matrixAutoUpdate = false;
    this.add(mesh);
    return mesh;
  }

  /** Has those cut in full that the visitor comes near to, nearest first, and gives up those left behind. Resolves once all that were wanted stand. */
  async approach({ x, z }, onProgress, within = quality.whole) {
    for (const r of this.list) r.away = Math.hypot(r.x - x, r.z - z) - r.reach;
    this.list.forEach((r, i) => { if (r.near && r.away > quality.whole * 1.3) { this.#swap(r, i, null); } });
    if (this.busy) return;
    const { early } = this; this.early = null;
    const wanted = this.list.map((r, i) => i).filter((i) => !this.list[i].near && this.list[i].away < (early?.has(i) ? quality.whole : within)).sort((a, b) => this.list[a].away - this.list[b].away);
    if (!wanted.length) return;
    this.busy = true;
    try {
      if (early) {
        await Promise.all(wanted.filter((i) => early.has(i)).map(async (i) => { const mesh = await early.get(i); if (mesh && !this.gone) this.#swap(this.list[i], i, mesh); }));
        early.enough = true; // the others lie too far from where the visit really begins: their workers may go, for what they hold is wanted by the first picture
        for (let k = wanted.length; k--;) if (this.list[wanted[k]].near) wanted.splice(k, 1);
        if (!wanted.length) return;
      }
      await this.quarry.cut(wanted.map((i) => whole(this.jobs[i])), (done, of) => onProgress?.(done, of) !== false && !this.gone, (k, mesh) => { const r = this.list[wanted[k]]; if (!this.gone && r.away < quality.whole * 1.3) this.#swap(r, wanted[k], mesh); });
    } finally { this.busy = false; }
  }

  #swap(ruin, i, mesh) {
    if (ruin.near) { this.remove(ruin.near); ruin.near.dispose(); }
    ruin.near = mesh && this.#batch([ruin], [mesh]);
    this.far.items[i].shown = !mesh;
  }

  dispose() { this.gone = true; for (const mesh of [...this.children]) mesh.dispose(); this.material.dispose(); }
}

/**
 * Share of `quality.whole` round the start within which ruins are cut in full before the first picture. The few between follow
 * in flight, unless they are close to the visitor (`within` of approach): waiting for all took a second, and their workers' memory
 * was still held when the first picture took its own.
 */
export const AT_ONCE = 0.8;

/** The same ruin as fine as this device draws it. The largest are cut a little coarser, or they alone would fill the memory. */
export const whole = ({ ...job }) => {
  const { L, H, style } = job.genome;
  if (style === 'sweep') return { ...job, steps: undefined, voxel: quality.detail < 1 ? 1.6 : 1.1 * Math.min(1.1, Math.max(1, (L / 130) ** 0.5)), tolerance: quality.detail < 1 ? 0.16 : 0.1 }; // its edges are laid up of thin strips
  return quality.detail < 1 ? job : { ...job, steps: undefined, voxel: 1.5 * Math.min(1.28, Math.max(1, ((L * H) / 6000) ** 0.25)) * ({ shell: 0.86, cluster: 0.74 }[style] ?? 1), tolerance: 0.12 };
};
