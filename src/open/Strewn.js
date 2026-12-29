import * as THREE from 'three';
import { drop } from '../core/drawList.js';
import { unpack } from './scatter.js';

const AHEAD = 260, BEHIND = 420; // metres before a tile comes into view at which it is made, and past which it is given up
const A_FRAME = 5000;            // things made in one frame at most

/** Small things strewn over a region (scatter.js). Only the tiles around the visitor exist as meshes; they are made ahead of them and given up behind. */
export class Strewn extends THREE.Group {
  /** Subclasses set `tones` and `material`, and say `reach(tile)`, metres within which a tile can be seen, `geometry(tile, forms)` and `home(tile)`. */
  constructor({ tiles, total }) { super(); this.tiles = tiles; this.total = total; for (const t of tiles) { t.mesh = null; t.cx = t.x + t.size / 2; t.cz = t.z + t.size / 2; } }

  /** The group that a tile is drawn in. */
  home() { return this; }

  /** @param {number} most  how many things may be made just now */
  update(camera, most = A_FRAME) {
    const { x, y, z } = camera.position;
    let left = most;
    for (const t of this.tiles) {
      const dx = t.cx - x, dy = this.height(t) - y, dz = t.cz - z, away = Math.sqrt(dx * dx + dy * dy + dz * dz), reach = this.reach(t, camera), near = away < reach;
      if (!t.mesh && away < reach + AHEAD && left > 0) { left -= t.count; this.#make(t); } else if (t.mesh && away > reach + BEHIND) this.#drop(t);
      if (t.mesh) { t.mesh.visible = near; if (near) this.show?.(t, away); }
    }
  }

  height(t) { return t.level; }

  #make(t) {
    const { matrix, color, form } = unpack(t, this.tones), mesh = (t.mesh = new THREE.InstancedMesh(this.geometry(t, new THREE.InstancedBufferAttribute(form, 1)), this.material, 0));
    mesh.count = t.count;
    mesh.instanceMatrix = new THREE.InstancedBufferAttribute(matrix, 16); mesh.instanceColor = new THREE.InstancedBufferAttribute(color, 3);
    mesh.computeBoundingSphere();
    for (const a of [mesh.instanceMatrix, mesh.instanceColor, mesh.geometry.attributes.aForm]) a.onUpload(drop); // nothing moves here: the graphics card's copy is enough
    mesh.receiveShadow = true; mesh.customDepthMaterial = this.depthMaterial;
    mesh.updateMatrixWorld(true); mesh.matrixAutoUpdate = false;
    this.home(t).add(mesh);
  }

  #drop(t) {
    this.home(t).remove(t.mesh);
    for (const g of t.mesh.userData.forms ?? [t.mesh.geometry]) { for (const name of Object.keys(g.attributes)) if (name !== 'aForm') g.deleteAttribute(name); g.dispose(); } // the forms are shared by all tiles and stay
    t.mesh.dispose(); t.mesh = null;
  }

  /** Forms that every tile carries: the first is `position`, the others ride along as extra attributes; `aForm` picks one for each thing. */
  stack(forms, picks) {
    const g = new THREE.BufferGeometry();
    forms.forEach((f, i) => g.setAttribute(i ? `aForm${i}` : 'position', f)); g.setAttribute('aForm', picks);
    return g;
  }

  dispose() { for (const t of this.tiles) if (t.mesh) this.#drop(t); this.material.dispose(); this.depthMaterial.dispose(); }
}
