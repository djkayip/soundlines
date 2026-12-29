import * as THREE from 'three';
import { clamp } from '../core/math.js';
import { quality } from '../core/quality.js';
import { addLevels, drawList, sealed } from '../core/drawList.js';
import { createFloraMaterial, createFloraDepthMaterial } from './floraMaterial.js';
import { TREE_TEXELS } from './ForestPlan.js';

const LEAST = 0.006;          // a tree smaller than this share of its distance, a few hazy pixels, is not drawn
const TALL = 100;             // metres above which a tree is a landmark, seen from everywhere against the sky, and drawn more truly from afar
const LOST = 1.7;             // nor is one below 100 m that lies so deep in the haze that 5 % of it would show (distance x fog density)

/** Draws the trees of one region, planned in ForestPlan.js. They stand there always, near or far: this is what one flies towards. */
export class Forest extends THREE.Group {
  /** @param {object} plan  from ForestPlan.pack() */
  constructor({ forms, data, list }) {
    super();
    this.name = 'forest';
    this.hidden = new Set(); this.fog = 0; this.drawn = this.commands = 0;
    const texture = this.data = { value: new THREE.DataTexture(data, TREE_TEXELS, Math.max(1, list.length), THREE.RGBAFormat, THREE.FloatType) };
    texture.value.needsUpdate = true;
    this.material = createFloraMaterial(this.data); this.depthMaterial = createFloraDepthMaterial(this.data);
    this.trees = list.map(({ position, sphere: [x, y, z, r], ...t }, id) => ({ ...t, id, shown: true, position: new THREE.Vector3(...position), sphere: new THREE.Sphere(new THREE.Vector3(x, y, z), r) }));
    if (list.length) this.#assemble(forms);
  }

  /**
   * One batch for the whole forest: a tree's shape, matrix and data row are set here
   * once and never change with distance, so nothing can swap or re-index later.
   */
  #assemble(forms) {
    const { trees } = this, m = new THREE.Matrix4(), mesh = this.mesh = new THREE.BatchedMesh(trees.length, forms.reduce((n, f) => n + f.attributes[0].array.length / 3, 0), forms.reduce((n, f) => n + f.index.length, 0), this.material);
    const cuts = forms.map((f) => {
      const g = new THREE.BufferGeometry(); g.userData.levels = f.levels; g.setIndex(new THREE.BufferAttribute(f.index, 1));
      for (const { name, size, array } of f.attributes) g.setAttribute(name, new THREE.BufferAttribute(array, size));
      return addLevels(mesh, g);
    });
    for (const t of trees) { mesh.addInstance(cuts[t.form].geometryId); t.levels = cuts[t.form].levels; t.fine = t.height > TALL ? quality.tall : 1; mesh.setMatrixAt(t.id, m.fromArray(t.matrix)); delete t.matrix; }
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.customDepthMaterial = this.depthMaterial;
    // Only the trees inside the light's own box cast shadows; without this every tree in view would be drawn twice.
    const skip = (t, away) => t.sphere.radius * 2 < away * LEAST || (t.height < 100 && away * this.fog > LOST);
    sealed(this.mesh);
    this.mesh.onBeforeRender = (renderer, scene, camera) => { const { drawn, commands } = drawList(this.mesh, trees, renderer, camera, { skip }); this.drawn = drawn; this.commands = commands; };
    this.mesh.onBeforeShadow = (renderer, object, camera, light) => {
      const texel = (light.right - light.left) / quality.shadowMap;
      drawList(this.mesh, trees, renderer, camera, { skip: (t, away) => t.height < texel * 9 || skip(t, away), through: light, texel });
    };
    this.add(this.mesh);
  }

  #shown(t) { return !this.hidden.has(t.layer) && !(t.inRuin && this.hidden.has('ruins')); }

  setVisible(layer, on) { on ? this.hidden.delete(layer) : this.hidden.add(layer); for (const t of this.trees) t.shown = this.#shown(t); this.onChange?.(); }

  /** What each visible tree casts on its surroundings after dark. */
  pools() {
    return this.trees.filter((t) => t.shown).map((t) => ({
      x: t.sphere.center.x, z: t.sphere.center.z, reach: clamp(t.sphere.radius * 2, 14, 420),
      color: { r: t.light[0], g: t.light[1], b: t.light[2] }, phase: t.phase, period: t.period, strength: t.stage === 'sapling' ? 0.3 : 0.62,
    }));
  }

  countOf(layer) { return this.trees.filter((t) => t.layer === layer).length; }

  dispose() { this.depthMaterial.dispose(); this.material.dispose(); this.data.value.dispose(); this.mesh?.dispose(); }
}

/** Whether a place is inside such an outline or within `room` metres of it. `open`: one may walk through it, as through an arcade. */
export function within(stem, x, z, room, open = false) {
  let turn = 0; // how far the outline goes round the place: once if it is inside, next to nothing if it only lies beside an open sheet
  for (let i = 0; i < stem.length; i += 4) {
    const ax = stem[i] - x, az = stem[i + 1] - z, bx = stem[i + 2] - x, bz = stem[i + 3] - z, dx = bx - ax, dz = bz - az, t = clamp(-(ax * dx + az * dz) / (dx * dx + dz * dz + 1e-9));
    if (Math.hypot(ax + dx * t, az + dz * t) < room) return true;
    turn += Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
  }
  return !open && Math.abs(turn) > 4;
}
