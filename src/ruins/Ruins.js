import * as THREE from 'three';
import { addLevels, drawList, sealed } from '../core/drawList.js';
import { quality } from '../core/quality.js';
import { RNG, hashSeed } from '../core/prng.js';
import { C } from '../core/color.js';
import { beyond } from '../core/math.js';
import { CELL, RUINS, WORLD } from '../config.js';
import { DECAY, settling } from './decay.js';
import { Quarry } from './Quarry.js';
import { STYLES, assemble, ruinGenome, stance, suits } from './sculpt.js';
import { selectSites } from './siteSelection.js';
import { createRuinMaterial } from './ruinMaterial.js';

const LINE_MARGIN = 16;     // ground-level clearance from roads, rail and streams
const HEADROOM = 11;        // least gap under a wing that can be flown through
const OVERHEAD = 24;        // masonry may pass over a line only above this height
const ATTEMPTS = 2;         // designs tried per style before the next style gets its turn
const GRID = 6;             // spacing of the ground samples handed to the sculptor
const STONE = {             // ash-grey stone, cool cast mineral, pearl
  inverted: ['#ccc9c6', '#c1bfbf', '#d0cdc7'], cluster: ['#ccd2dc', '#c3cad6', '#d6d3d6'], shell: ['#f3ece6', '#e9edf1', '#f1e4dc'],
};

/**
 * Stands the ruins on the terrain and records what they occupy, so that trees, shards
 * and the flight cushion can respond to them. The constructor only plans: positions come
 * from the intact designs, so no amount of decay ever moves a ruin. raise() cuts the stone.
 */
export class Ruins extends THREE.Group {
  /** @param {{threshold?:number, seed?:number, style?:string, decay?:object, detail?:number}} [o]  style: 'mixed' or one of STYLES */
  constructor(buildings, field, { threshold = RUINS.threshold, seed = 1, style = 'mixed', decay = {}, detail = 1 } = {}) {
    super();
    this.name = 'ruins';
    this.field = field; this.threshold = threshold; this.seed = seed; this.style = style; this.detail = detail;
    this.decay = { ...DECAY, ...decay };
    this.n = field.nx;
    this.top = new Float32Array(field.nx * field.nz).fill(-Infinity);  // highest masonry per cell
    this.low = new Float32Array(field.nx * field.nz).fill(Infinity);   // lowest masonry per cell
    this.near = new Uint8Array(field.nx * field.nz);                   // cells with masonry in or next to them
    this.material = createRuinMaterial(this.decay);
    this.sockets = [];
    const { sites, limit, stats } = selectSites(buildings, field, { threshold, seed });
    this.list = []; this.tally = Object.fromEntries(STYLES.map((s) => [s, 0]));
    for (const site of sites) {
      if (this.list.length >= limit) break;
      this.#place(site);
    }
    this.stats = { ...stats, standing: this.list.length };
  }

  /** Cut every ruin and stand it up. Resolves to false if `onProgress` called it off. */
  async raise(onProgress) {
    const meshes = await new Quarry().cut(this.list.map((r) => this.#job(r)), onProgress);
    if (!meshes) return false;
    this.list.forEach((r, i) => { r.triangles = meshes[i].levels[0].count / 3; this.#occupy(meshes[i].points, r.matrix); });
    this.list.forEach((r) => this.#findSockets(r));
    this.#batch(meshes);
    return true;
  }

  /** All ruins share one multi-draw call (and one for shadows), still culled one by one. */
  #batch(meshes) {
    const { list } = this;
    if (!list.length) return;
    this.mesh = new THREE.BatchedMesh(list.length, meshes.reduce((n, m) => n + m.position.length / 3, 0), meshes.reduce((n, m) => n + m.index.length, 0), this.material);
    list.forEach((r, i) => {
      const m = meshes[i], g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 4, true)); g.setAttribute('stone', new THREE.BufferAttribute(m.stone, 4, true));
      g.setIndex(new THREE.BufferAttribute(m.index, 1));
      g.userData.levels = m.levels; g.computeBoundingSphere();
      const { geometryId, levels } = addLevels(this.mesh, g), id = this.mesh.addInstance(geometryId), tones = STONE[r.genome.style];
      this.mesh.setMatrixAt(id, r.matrix);
      Object.assign(r, { id, levels, scale: 1 / quality.hewn, sphere: g.boundingSphere.clone().applyMatrix4(r.matrix) });
      this.mesh.setColorAt(id, C(tones[r.genome.seed % tones.length], 0.86).multiplyScalar(1 + 0.05 * r.genome.shade));
    });
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    sealed(this.mesh); // chosen ruin by ruin instead
    this.mesh.onBeforeRender = (renderer, scene, camera) => drawList(this.mesh, list, renderer, camera);
    this.mesh.onBeforeShadow = (renderer, object, camera, light) => drawList(this.mesh, list, renderer, camera, { through: light, texel: (light.right - light.left) / quality.shadowMap });
    this.add(this.mesh);
  }

  #place(site) {
    const reach = Math.hypot(site.length, site.width) * 0.42;
    const crowded = (x, z) => this.list.some((o) => Math.hypot(o.x - x, o.z - z) < reach + o.reach + RUINS.gap);
    if (crowded(site.x, site.z)) return;
    const rng = new RNG(hashSeed(this.seed, site.id, 'style'));
    // The style that suits the site best, held back a little by how often it already stands.
    const order = STYLES.map((s) => [s, (suits(site, s) * rng.range(0.7, 1.3)) / (1 + 0.3 * (this.tally[s] - Math.min(...Object.values(this.tally))))]).sort((a, b) => b[1] - a[1]).map((s) => s[0]);
    const styles = this.style === 'mixed' ? order : [this.style], designs = new Map();
    for (const [x, z] of this.#spots(site)) {
      if (crowded(x, z)) continue;
      const ground = this.#level(site, x, z);
      for (const style of styles) for (let salt = 0; salt < ATTEMPTS * (styles.length > 1 ? 1 : 3); salt++) {
        const key = style + salt;
        if (!designs.has(key)) { const genome = ruinGenome(site, this.seed, salt, style); designs.set(key, { genome, feet: stance(assemble(genome), [3, 11, 19]) }); }
        const { genome, feet } = designs.get(key);
        // Facing the other way often clears a line that the first heading blocks.
        const yaw = [site.yaw, site.yaw + Math.PI].find((a) => this.#clear(feet, x, ground, z, a));
        if (yaw === undefined) continue;
        const { sink, tilt } = settling(genome, this.decay), axis = new THREE.Vector3(Math.cos(genome.lean), 0, Math.sin(genome.lean));
        const matrix = new THREE.Matrix4().makeRotationY(yaw).multiply(new THREE.Matrix4().makeRotationAxis(axis, tilt)).setPosition(x, ground - sink, z);
        this.list.push({ site, genome, x, z, yaw, reach, ground, matrix });
        this.tally[style]++;
        return;
      }
      return; // one clear spot is enough; if no form fits there, leave the valley open
    }
  }

  /** Everything the sculptor needs, as plain data: the genome, the decay and the lie of the land in the ruin's own frame. */
  #job({ genome, matrix }) {
    const m = 34 + genome.H * 0.5, x0 = -genome.L / 2 - m, z0 = -genome.W / 2 - m, nx = Math.ceil((-2 * x0) / GRID) + 1, nz = Math.ceil((-2 * z0) / GRID) + 1;
    const ground = new Float32Array(nx * nz), room = new Float32Array(nx * nz), p = new THREE.Vector3(), f = this.field, up = matrix.elements[5];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      p.set(x0 + i * GRID, 0, z0 + j * GRID).applyMatrix4(matrix);
      ground[j * nx + i] = (f.heightAt(p.x, p.z) - p.y) / up;
      room[j * nx + i] = Math.max(0, Math.min(f.distToTrack(p.x, p.z), f.distToWater(p.x, p.z)) - LINE_MARGIN + 2);
    }
    const grid = (data) => ({ x0, z0, step: GRID, nx, nz, data }), fine = this.detail >= 1;
    const bulk = Math.min(1.28, Math.max(1, (genome.L * genome.H / 6000) ** 0.25)); // the largest are cut a little coarser, or they alone would fill the memory
    const slim = genome.style === 'shell' ? 0.86 : 1, rough = { voxel: 2.2 * slim, tolerance: 0.2 };
    // Trees and seeds are planted round what is measured, so that is done alike on every device: everyone must share one valley.
    return { genome, decay: this.decay, ground: grid(ground), room: grid(room), ...(fine ? { voxel: 1.5 * bulk * slim, tolerance: 0.12, survey: rough } : { ...rough, steps: [1.5, 2.2, 4.5, 9] }) };
  }

  /** Level to build at: the mean of the ground below. */
  #level({ yaw, length, width }, x, z) {
    const c = Math.cos(yaw), s = Math.sin(yaw); let sum = 0;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const u = (i / 5) * length, v = (j / 5) * width; sum += this.field.heightAt(x + u * c + v * s, z - u * s + v * c); }
    return sum / 25;
  }

  /** The building's own position first, then nearby spots, nearest first. */
  * #spots({ x, z, yaw, length, width }) {
    const c = Math.cos(yaw), s = Math.sin(yaw), f = this.field;
    const open = (px, pz) => {
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
        const u = (i / 4) * length, v = (j / 4) * width, qx = px + u * c + v * s, qz = pz - u * s + v * c;
        if (Math.min(f.distToTrack(qx, qz), f.distToWater(qx, qz)) < LINE_MARGIN) return false;
      }
      return !f.isMountain(px, pz);
    };
    if (open(x, z)) yield [x, z];
    for (let r = 8; r <= RUINS.drift; r += 8) for (let a = 0; a < 12; a++) {
      const px = x + Math.cos(a * 0.5236) * r, pz = z + Math.sin(a * 0.5236) * r;
      if (open(px, pz)) yield [px, pz];
    }
  }

  #clear(pts, x, y, z, yaw) {
    const c = Math.cos(yaw), s = Math.sin(yaw), f = this.field; let buried = 0;
    for (let i = 0; i < pts.length; i += 3) {
      const px = x + pts[i] * c + pts[i + 2] * s, pz = z - pts[i] * s + pts[i + 2] * c, d = Math.min(f.distToTrack(px, pz), f.distToWater(px, pz));
      if (d < LINE_MARGIN) { const h = y + pts[i + 1] - f.heightAt(px, pz); if (h > -1 && h < OVERHEAD) return false; }
      if (f.heightAt(px, pz) > y + 7) buried++; // a ridge standing in the way of the stairs or the mouth
    }
    return buried * 3 < pts.length * 0.04;
  }

  #index(x, z) { return Math.round((z + WORLD.z) / CELL) * this.n + Math.round((x + WORLD.x) / CELL); }

  #occupy(pts, { elements: e }) {
    for (let i = 0; i < pts.length; i += 3) {
      const a = pts[i], b = pts[i + 1], c = pts[i + 2], h = e[1] * a + e[5] * b + e[9] * c + e[13];
      const k = this.#index(e[0] * a + e[4] * b + e[8] * c + e[12], e[2] * a + e[6] * b + e[10] * c + e[14]);
      if (h > this.top[k]) this.top[k] = h;
      if (h < this.low[k]) this.low[k] = h;
      this.near[k] = this.near[k + 1] = this.near[k - 1] = this.near[k + this.n] = this.near[k - this.n] = 1;
    }
  }

  /** Masonry standing on the ground here (a wing high overhead does not count). */
  blocked(x, z, margin = 0) {
    const f = this.field, hit = (px, pz) => { const k = this.#index(px, pz), g = f.heightAt(px, pz); return this.top[k] > g + 0.4 && this.low[k] < g + 9; };
    if (hit(x, z)) return true;
    if (margin) for (let a = 0; a < 8; a++) if (hit(x + Math.cos(a * 0.785) * margin, z + Math.sin(a * 0.785) * margin)) return true;
    return false;
  }

  /** Masonry overhead that something `tall` standing here, `wide` across its crown, would grow into. */
  roofed(x, z, tall, wide) {
    const f = this.field, hit = (px, pz) => { const k = this.#index(px, pz), gap = this.low[k] - f.heightAt(px, pz); return gap >= 9 && gap < tall; };
    if (hit(x, z)) return true;
    for (let a = 0; a < 8; a++) if (hit(x + Math.cos(a * 0.785) * wide, z + Math.sin(a * 0.785) * wide)) return true;
    return false;
  }

  /**
   * What masonry means to something flying at height `y`: `over` is the top to stay
   * above, `under` the soffit to stay below. Open space beneath a wing stays open.
   * The cell and its neighbours count, so there is a cushion beside walls as well.
   */
  solidAt(x, z, y = -Infinity, out = {}) {
    out.over = -Infinity; out.under = Infinity;
    if (!this.visible || beyond(x, z, WORLD) > -CELL * 2) return out;
    const k = this.#index(x, z);
    if (this.near[k] === 0) return out;
    const ground = this.field.heightAt(x, z);
    for (const d of [0, 1, -1, this.n, -this.n]) {
      const top = this.top[k + d], low = this.low[k + d];
      if (top === -Infinity) continue;
      if (low < ground + HEADROOM || y > (top + low) / 2) out.over = Math.max(out.over, top); else out.under = Math.min(out.under, low);
    }
    // Between a wing and a wall there may be no room: then the only way is over.
    if (out.under < out.over + HEADROOM) { for (const d of [0, 1, -1, this.n, -this.n]) out.over = Math.max(out.over, this.top[k + d]); out.under = Infinity; }
    return out;
  }

  /**
   * Where life gets back in: open pockets enclosed by masonry, and level terraces
   * under open sky. The forest and the undergrowth plant these.
   */
  #findSockets(ruin) {
    const rng = new RNG(hashSeed(ruin.genome.seed, 'sockets')), f = this.field, R = ruin.site.length * 0.62, found = [];
    const around = Array.from({ length: 8 }, (_, a) => [Math.round(Math.cos(a * 0.785) * CELL * 1.4), Math.round(Math.sin(a * 0.785) * CELL * 1.4)]);
    for (let tries = 0; tries < 420; tries++) {
      const a = rng.next() * 6.283, r = Math.sqrt(rng.next()) * R, x = ruin.x + Math.cos(a) * r, z = ruin.z + Math.sin(a) * r;
      if (Math.min(f.distToTrack(x, z), f.distToWater(x, z)) < LINE_MARGIN) continue;
      const g = f.heightAt(x, z), k = this.#index(x, z), top = this.top[k];
      const ring = around.map(([dx, dz]) => this.top[this.#index(x + dx, z + dz)]);
      if (!this.blocked(x, z)) {
        const walls = around.filter(([dx, dz]) => [1, 2, 3].some((m) => this.top[this.#index(x + dx * m, z + dz * m)] > g + 7)).length;
        if (walls >= 3 && this.low[k] > g + 26) found.push({ x, z, y: g, kind: 'crevice', score: walls + rng.next(), ruin });
      } else if (top > g + 2.5 && top < g + ruin.site.height * 0.5 && ring.every((h) => Math.abs(h - top) < 1.6)) {
        found.push({ x, z, y: top, kind: 'terrace', score: 3 + rng.next() * 3, ruin });
      }
    }
    const kept = [], most = Math.round(9 * this.decay.overgrowth), each = Math.ceil(most * 0.6);
    for (const s of found.sort((p, q) => q.score - p.score)) {
      if (kept.length >= most) break;
      if (kept.filter((o) => o.kind === s.kind).length < each && kept.every((o) => Math.hypot(o.x - s.x, o.z - s.z) > 17)) kept.push(s);
    }
    this.sockets.push(...kept);
  }

  dispose() { this.mesh?.dispose(); this.material.dispose(); }
}
