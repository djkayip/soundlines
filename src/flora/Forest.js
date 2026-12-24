import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { Noise2D } from '../core/noise.js';
import { C } from '../core/color.js';
import { clamp } from '../core/math.js';
import { CORE_HALF, WIND_DIR } from '../config.js';
import { TreeGenome } from './TreeGenome.js';
import { MeshBuilder } from './MeshBuilder.js';
import { TREE_TEXELS, createFloraMaterial, createFloraDepthMaterial } from './floraMaterial.js';
import { createSpecies } from './species/index.js';

const TARGET = 400;           // trees in the valley
const DISC_COURTS = 34;       // stacked-disc trees placed around the stations before the rest
const SHADOW_KEEP = 330;      // nearby trees are always drawn: they may cast shadows into view
const WIND_YAW = Math.atan2(-WIND_DIR[1], WIND_DIR[0]);

/**
 * Plants the valley. Each tree owns a unique genome; the most dissimilar genomes of
 * each species become geometry archetypes and every tree is drawn from its nearest
 * archetype, then deformed by its own instance genes on the GPU. There are no distance
 * levels: a tree has one shape, seen from anywhere.
 */
export class Forest extends THREE.Group {
  /** @param {number} detail  mesh density 0..1, chosen once per device and the same at every distance */
  constructor(field, seed, ruins, detail = 1) {
    super();
    this.name = 'forest';
    this.field = field; this.ruins = ruins; this.detail = detail;
    this.species = createSpecies();
    this.trees = [];
    this.hidden = new Set();
    this.data = { value: null };
    this.material = createFloraMaterial(this.data);
    this.depthMaterial = createFloraDepthMaterial(this.data);
    this.lastKey = null;
    this.#plant(seed);
    const forms = [];
    for (const sp of this.species) this.#realise(sp, this.trees.filter((t) => t.species === sp), forms);
    this.trees = this.trees.filter((t) => t.form !== undefined);
    if (this.trees.length) this.#assemble(forms);
  }

  site(x, z, groveNoise = 0) {
    const f = this.field, gradient = f.slopeAt(x, z);
    let hub = 0;
    for (const h of f.hubs) hub = Math.max(hub, h.weight * Math.exp(-(((x - h.x) ** 2 + (z - h.z) ** 2) / 170 ** 2)));
    return { x, z, gradient, elevation: f.heightAt(x, z), slope: Math.min(1, Math.hypot(...gradient)), track: f.distToTrack(x, z), water: f.distToWater(x, z), hub, mountain: f.isMountain(x, z), grove: groveNoise };
  }

  #plant(seed) {
    const rng = new RNG(hashSeed(seed, 'plant')), cell = 72, grid = new Map(), reach = CORE_HALF * 0.93;
    const groves = this.species.map((sp) => new Noise2D(hashSeed(seed, 'grove', sp.id)));
    const add = (sp, site, yaw, inRuin = false) => {
      const genome = new TreeGenome(sp, hashSeed(seed, sp.id, this.trees.length), site);
      this.trees.push({ species: sp, genome, site, yaw, inRuin });
    };
    const claim = (x, z, r) => { const key = Math.floor(x / cell) * 1000 + Math.floor(z / cell); grid.has(key) ? grid.get(key).push({ x, z, r }) : grid.set(key, [{ x, z, r }]); };

    // Arcades first: they own the road.
    const arcade = this.species.find((s) => s.arcade);
    for (const path of this.field.paths.filter((p) => p.kind === 'road')) {
      const P = path.points;
      for (let i = rng.int(20, 50); i < P.length - 22; i += rng.int(120, 210)) {
        const a = P[i], b = P[i + 9], c = P[i + 18];
        if (Math.max(Math.abs(a.x), Math.abs(a.z)) > reach) continue;
        const yaw = Math.atan2(-(c.z - a.z), c.x - a.x);
        const drift = Math.hypot(b.x - (a.x + c.x) / 2, b.z - (a.z + c.z) / 2);
        if (drift > 3 || this.field.isMountain(b.x, b.z)) continue;
        // An arch may only span its own road, never wall off a crossing line.
        const crossed = this.field.paths.some((o) => o !== path && o.points.some((q) => Math.hypot(q.x - b.x, q.z - b.z) < 85));
        if (crossed || [a, b, c].some((q) => this.ruins.blocked(q.x, q.z, 16))) continue;
        add(arcade, this.site(a.x, a.z), yaw);
      }
    }

    // Then the ruins: trees root in their crevices and on their terraces.
    const settlers = ['helical', 'brush', 'frond'].map((id) => this.species.find((s) => s.id === id));
    for (const { x, z, y, kind } of this.ruins.sockets) {
      const sp = settlers[Math.floor(rng.next() ** 1.3 * settlers.length)], site = this.site(x, z);
      if (kind === 'terrace') Object.assign(site, { elevation: y, slope: 0, gradient: [0, 0] });
      add(sp, site, sp.windAligned ? WIND_YAW + rng.bell() * 0.35 : rng.next() * Math.PI * 2, true);
      this.trees.at(-1).genome.genes.size *= kind === 'terrace' ? 0.5 : 0.66;
      claim(x, z, 13);
    }

    const blocked = (x, z, r) => {
      const ci = Math.floor(x / cell), cj = Math.floor(z / cell);
      for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
        for (const o of grid.get(i * 1000 + j) ?? []) if (Math.hypot(o.x - x, o.z - z) < r + o.r) return true;
      }
      return false;
    };
    // Disc trees next, in courts around the stations: ruins favour the same ground, so they choose early.
    const disc = this.species.find((sp) => sp.id === 'disc'), hubs = this.field.hubs.filter((h) => Math.max(Math.abs(h.x), Math.abs(h.z)) < reach);
    for (let tries = 0, stood = 0; hubs.length && tries < 9000 && stood < DISC_COURTS; tries++) {
      const h = rng.pick(hubs), a = rng.next() * Math.PI * 2, d = 40 + 470 * rng.next() ** 1.2, x = h.x + Math.cos(a) * d, z = h.z + Math.sin(a) * d;
      if (Math.max(Math.abs(x), Math.abs(z)) > reach || this.field.distToTrack(x, z) < 36 || this.field.distToWater(x, z) < 30) continue;
      const site = this.site(x, z);
      if (site.mountain || site.slope > 0.35 || blocked(x, z, 33) || this.ruins.blocked(x, z, 12) || this.ruins.blocked(x, z, 26)) continue;
      claim(x, z, 33); add(disc, site, rng.next() * Math.PI * 2); stood++;
    }
    for (let tries = 0; tries < 60000 && this.trees.length < TARGET; tries++) {
      const x = rng.range(-reach, reach), z = rng.range(-reach, reach);
      if (this.field.distToTrack(x, z) > 520 && rng.chance(0.8)) continue; // spend detail near the paths
      const site = this.site(x, z);
      let total = 0;
      const w = this.species.map((sp, i) => {
        const s = clamp(sp.suitability({ ...site, grove: groves[i].fbm(x / 190, z / 190, 2) * 1.6 })) * sp.share;
        total += s; return s;
      });
      if (total < 0.02 || !rng.chance(Math.min(1, total * 0.9))) continue;
      let pick = rng.next() * total, k = 0;
      while ((pick -= w[k]) > 0 && k < w.length - 1) k++;
      const sp = this.species[k], r = (site.hub > 0.35 ? 23 : 32) + (sp.id === 'helical' ? 8 : 0);
      if (blocked(x, z, r) || this.ruins.blocked(x, z, 12) || this.ruins.blocked(x, z, 26)) continue;
      claim(x, z, r);
      add(sp, site, sp.windAligned ? WIND_YAW + rng.bell() * 0.35 : rng.next() * Math.PI * 2);
    }
  }

  /** Pick archetypes by farthest-point sampling in gene space; every tree wears the nearest one for good. */
  #realise(sp, trees, forms) {
    if (!trees.length) return;
    const vec = trees.map((t) => t.genome.shapeVector());
    const dist = (a, b) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);
    const chosen = [0], best = vec.map((v) => dist(v, vec[0])), owner = vec.map(() => 0);
    while (chosen.length < Math.min(sp.archetypes, trees.length)) {
      let far = 0;
      for (let i = 1; i < best.length; i++) if (best[i] > best[far]) far = i;
      const c = chosen.push(far) - 1;
      vec.forEach((v, i) => { const d = dist(v, vec[far]); if (d < best[i]) { best[i] = d; owner[i] = c; } });
    }
    chosen.forEach((ti, c) => {
      const { genome } = trees[ti], mb = new MeshBuilder();
      sp.build(genome.genes, genome.rng(1), this.detail, mb);
      const geometry = mb.build(), mine = trees.filter((t, i) => owner[i] === c && this.#settle(t, genome, geometry));
      if (!mine.length) { geometry.dispose(); return; }
      for (const t of mine) { t.form = forms.length; t.layer = sp.layer ?? sp.id; }
      forms.push(geometry);
    });
  }

  /**
   * One batch for the whole forest: a tree's shape, matrix and data row are set here
   * once and never change with distance, so nothing can swap or re-index later.
   */
  #assemble(forms) {
    const { trees } = this, sum = (f) => forms.reduce((n, g) => n + f(g), 0), data = new Float32Array(trees.length * TREE_TEXELS * 4);
    this.mesh = new THREE.BatchedMesh(trees.length, sum((g) => g.attributes.position.count), sum((g) => g.index.count), this.material);
    const ids = forms.map((g) => { const id = this.mesh.addGeometry(g); g.dispose(); return id; });
    trees.forEach((t, i) => {
      t.id = this.mesh.addInstance(ids[t.form]);
      this.mesh.setMatrixAt(t.id, t.matrix);
      const { shading: s, motion: m } = t.species, tone = C(t.species.swatch), peak = Math.max(tone.r, tone.g, tone.b), rng = t.genome.rng(3);
      t.phase = rng.next(); t.period = rng.range(4, 10); // its own slow breath of light
      data.set([
        ...t.gene, ...t.tint,
        ...[tone.r, tone.g, tone.b].map((v) => Math.max(0, v) / peak), s.night ?? 1,
        s.streak ?? 0.1, s.glow ?? 0.2, s.fill ?? 0.06, 0,
        m.twist ?? 0, m.pulse ?? 0, m.coil ?? 0, m.sweep ?? 0,
        t.phase, t.period, 0, 0,
      ], t.id * TREE_TEXELS * 4);
    });
    const texture = new THREE.DataTexture(data, TREE_TEXELS, trees.length, THREE.RGBAFormat, THREE.FloatType);
    texture.needsUpdate = true;
    this.data.value = texture;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.customDepthMaterial = this.depthMaterial;
    this.mesh.sortObjects = false;
    // Culled in update() instead, with room for sway and for shadows thrown into view.
    this.mesh.frustumCulled = this.mesh.perObjectFrustumCulled = false;
    this.add(this.mesh);
  }

  /** Fit a tree onto the terrain; false if it would block a track. */
  #settle(tree, archetype, geometry) {
    const { genes: g } = tree.genome, { site } = tree, sp = tree.species, f = this.field;
    const size = g.size, a = archetype.genes;
    // Carry over the height difference the archetype could not express.
    const tall = clamp(g.height && a.height ? g.height / a.height : 1, 0.75, 1.3);
    const sy = size * g.stretch * tall, height = geometry.userData.height;
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    const rng = tree.genome.rng(2), margin = sp.id === 'helical' ? 10 : 17;
    // Sample the whole footprint, at most 8 units apart.
    const nx = Math.ceil(((max.x - min.x) * size) / 8), nz = Math.ceil(((max.z - min.z) * size) / 8);
    const clear = (yaw) => {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
        const u = i / nx, v = j / nz;
        const lx = (min.x + (max.x - min.x) * u) * size, lz = (min.z + (max.z - min.z) * v) * size;
        const px = site.x + lx * c + lz * s, pz = site.z - lx * s + lz * c;
        if (f.distToTrack(px, pz) < margin || f.distToWater(px, pz) < 12) return false;
      }
      return true;
    };
    if (!sp.arcade) {
      let tries = 0;
      while (!clear(tree.yaw)) { if (++tries > (sp.windAligned ? 1 : 7)) return false; tree.yaw += sp.windAligned ? rng.bell() * 0.4 : 0.9; }
    }

    // Lean the root plane a little into the slope; arcades follow the road's pitch.
    const [gx, gz] = site.gradient, k = sp.arcade ? 1 : 0.35;
    const up = new THREE.Vector3(-gx * k, 1, -gz * k).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), tree.yaw));
    tree.position = new THREE.Vector3(site.x, site.elevation - 0.4 - site.slope * 3, site.z);
    tree.matrix = new THREE.Matrix4().compose(tree.position, q, new THREE.Vector3(size, sy, size));
    tree.gene = [g.torsion, g.lean * height, rng.range(0, 6.28), sp.shading.sway];
    const w = clamp(g.warmth, -1, 1), v = rng.range(0.93, 1.07);
    tree.tint = [v, v * (1 + 0.13 * w), v * (1 - 0.08 * w), g.pallor];
    tree.sphere = new THREE.Sphere(tree.position.clone().setY(tree.position.y + (height * sy) / 2), Math.hypot(geometry.userData.radius * size, (height * sy) / 2) * 1.15 + 4);
    return true;
  }

  #shown(t) { return !this.hidden.has(t.layer) && !(t.inRuin && this.hidden.has('ruins')); }

  setVisible(layer, on) { on ? this.hidden.delete(layer) : this.hidden.add(layer); this.lastKey = null; this.onChange?.(); }

  /** What each visible tree casts on its surroundings after dark. */
  pools() {
    return this.trees.filter((t) => this.#shown(t)).map((t) => ({
      x: t.sphere.center.x, z: t.sphere.center.z, reach: clamp(t.sphere.radius * 2, 46, 120),
      color: poolColor(t), phase: t.phase, period: t.period, strength: 0.62,
    }));
  }

  /** Per-tree culling; only runs when the camera has moved. `keep` is how far off-screen trees still matter for shadows. */
  update(camera, keep = SHADOW_KEEP) {
    const p = camera.position, r = camera.quaternion;
    const key = `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)},${r.x.toFixed(3)},${r.y.toFixed(3)},${r.z.toFixed(3)},${r.w.toFixed(3)},${camera.aspect.toFixed(3)},${camera.fov.toFixed(1)}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const t of this.trees) {
      this.mesh.setVisibleAt(t.id, this.#shown(t) && (t.sphere.center.distanceTo(p) - t.sphere.radius < keep || frustum.intersectsSphere(t.sphere)));
    }
  }

  countOf(layer) { return this.trees.filter((t) => t.layer === layer).length; }

  dispose() { this.depthMaterial.dispose(); this.material.dispose(); this.data.value?.dispose(); this.mesh?.dispose(); }
}
/** Discs come in three glazes; everything else spills its species colour. */
const DISC_TINTS = ['#ff9bb4', '#e9dcff', '#7fe6f2'];
const poolColor = ({ species: sp, genome }) => { const c = C(sp.id === 'disc' ? DISC_TINTS[genome.genes.tint] : sp.swatch, 0.7); for (const k of ['r', 'g', 'b']) c[k] = Math.max(0, c[k]); return c; };
const frustum = new THREE.Frustum(), vp = new THREE.Matrix4();
