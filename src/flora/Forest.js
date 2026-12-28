import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { Noise2D } from '../core/noise.js';
import { C } from '../core/color.js';
import { beyond, clamp, smoothstep } from '../core/math.js';
import { quality } from '../core/quality.js';
import { addLevels, drawList, sealed } from '../core/drawList.js';
import { CORE, START, SUMMIT, WIND_DIR, WORLD } from '../config.js';
import { lonLatToWorld } from '../data/projection.js';
import { TreeGenome } from './TreeGenome.js';
import { MeshBuilder, PRESSED } from './MeshBuilder.js';
import { TREE_TEXELS, createFloraMaterial, createFloraDepthMaterial } from './floraMaterial.js';
import { createSpecies } from './species/index.js';

/**
 * Sizes run from knee-high saplings to a few trees as tall as the mountain, all in
 * metres. `tall` is the height aimed for (or two thirds of the width, for trees that
 * spread); full-grown trees keep the size their genes give them, times `scale`.
 * The largest are `slim`, or their feet would cover whole blocks of the valley.
 * `detail` is mesh density, `age` how elaborate the form (see TreeGenome.ripen).
 */
const STATURE = {
  sapling: { tall: [1.5, 17], detail: 0.12, age: -0.7, archetypes: 4 },
  grown: { scale: [0.34, 1.4], detail: 1, age: 0 },
  great: { tall: [105, 200], detail: 1.15, age: 0.4, archetypes: 3 },
  giant: { tall: [250, 440], slim: 0.8, detail: 1.45, age: 0.8 },
  colossus: { tall: [580, 860], slim: 0.6, detail: 1.8, age: 1 },
};
const PLAIN = 0.45; // detail at which a tree's room is measured, whatever it is drawn at: that of a phone, for which it costs nothing
const MARKED = [9, 38]; // height in metres at which the drawn marks of floraMarks.js begin, and are at full strength
const COUNT = { grown: 1080, outer: 240, sapling: 2600 };
const GREAT = 0.1;            // share of the trees in the valley that have grown great
/** How many giants stand in the planted region and in the ring of open land around it, and how far apart. */
const GIANTS = [['colossus', 7, false, 1000], ['colossus', 5, true, 1100], ['giant', 30, false, 430], ['giant', 18, true, 480]];
const GIANT_FORMS = { colossus: 2, giant: 3 }; // different meshes per species; further giants of a kind wear one of these
const GIANT_SPECIES = { disc: 1.4, brush: 1.2, frond: 1, spindle: 0.7, cap: 0.4 };
const DISC_COURTS = 74;       // stacked-disc trees placed around the stations before the rest
const WAIST = 1.2;            // metres above the ground at which someone on foot meets a tree
const HEADROOM = 24;          // a crown may reach over a track only above this height
const LEAST = 0.006;          // a tree smaller than this share of its distance, a few hazy pixels, is not drawn
const LOST = 1.7;             // nor is one below 100 m that lies so deep in the haze that 5 % of it would show (distance x fog density)
const WIND_YAW = Math.atan2(-WIND_DIR[1], WIND_DIR[0]);

/**
 * Plants the valley. Each tree owns a unique genome; the most dissimilar genomes of
 * each species become geometry archetypes and every tree is drawn from its nearest
 * archetype, then deformed by its own instance genes on the GPU. A tree has one shape,
 * seen from anywhere: far off it is only drawn with fewer of its own vertices, chosen so
 * that nothing moves by as much as a pixel (see MeshBuilder).
 */
export class Forest extends THREE.Group {
  /** @param {number} detail  mesh density 0..1, chosen once per device */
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
    this.fog = 0;
    this.#plant(seed);
    const forms = [];
    for (const sp of this.species) this.#realise(sp, this.trees.filter((t) => t.species === sp), forms);
    this.trees = this.trees.filter((t) => t.form !== undefined);
    if (this.trees.length) this.#assemble(forms);
  }

  site(x, z, groveNoise = 0) {
    const f = this.field, gradient = f.slopeAt(x, z);
    let hub = 0;
    for (const h of f.hubs) hub = Math.max(hub, h.weight * Math.exp(-(((x - h.x) ** 2 + (z - h.z) ** 2) / 260 ** 2)));
    return { x, z, gradient, y: f.heightAt(x, z), elevation: f.heightAt(x, z), slope: Math.min(1, Math.hypot(...gradient)), track: f.distToTrack(x, z), water: f.distToWater(x, z), hub, mountain: f.isMountain(x, z), grove: groveNoise };
  }

  #plant(seed) {
    const rng = new RNG(hashSeed(seed, 'plant')), cell = 40, grid = new Map(), reach = { x: CORE.x - 110, z: CORE.z - 110 }, outer = { x: WORLD.x - 150, z: WORLD.z - 150 }, f = this.field;
    const groves = this.species.map((sp) => new Noise2D(hashSeed(seed, 'grove', sp.id))), named = (id) => this.species.find((s) => s.id === id);
    const tree = (sp, site, stage, yaw) => ({ species: sp, stage, site, yaw, inRuin: false, size: 1, genome: new TreeGenome(sp, hashSeed(seed, sp.id, stage, this.trees.length), site).ripen(STATURE[stage].age) });
    const facing = (sp) => (sp.windAligned ? WIND_YAW + rng.bell() * 0.35 : rng.next() * Math.PI * 2);
    const add = (sp, site, stage, yaw = facing(sp)) => { const t = tree(sp, site, stage, yaw), { tall, scale } = STATURE[stage]; if (tall) t.tall = tall[0] + (tall[1] - tall[0]) * rng.next() ** 1.5; else t.size = scale[0] + (scale[1] - scale[0]) * rng.next() ** 1.15; this.trees.push(t); return t; };

    // Ground already taken, as circles filed under every cell they touch.
    const cells = (x, z, r, visit) => { for (let j = Math.floor((z - r) / cell); j <= Math.floor((z + r) / cell); j++) for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++) if (visit(i * 4096 + j)) return true; return false; };
    const claim = (x, z, r) => { const o = { x, z, r }; cells(x, z, r, (key) => { grid.has(key) ? grid.get(key).push(o) : grid.set(key, [o]); }); };
    const taken = (x, z, r) => cells(x, z, r, (key) => (grid.get(key) ?? []).some((o) => Math.hypot(o.x - x, o.z - z) < r + o.r));
    const nearRuin = (x, z, r) => this.ruins.list.some((o) => Math.hypot(o.x - x, o.z - z) < r + o.reach);

    // From the station the view to Bukhansan stays open: nothing on that side rises into the ridge.
    const [ox, oz] = lonLatToWorld(START.lon, START.lat), [sx, sz] = lonLatToWorld(SUMMIT.lon, SUMMIT.lat), aim = Math.atan2(sz - oz, sx - ox);
    const tooTall = (x, z, top) => {
      const d = Math.hypot(x - ox, z - oz), off = Math.abs(Math.atan2(Math.sin(Math.atan2(z - oz, x - ox) - aim), Math.cos(Math.atan2(z - oz, x - ox) - aim)));
      const limit = off < 0.2 ? 0.07 : off < 0.62 ? 0.07 + 0.36 * smoothstep(0.2, 0.62, off) : Infinity;
      return top - 46 > d * limit;
    };

    // The giants choose first. Each has a mesh of its own and tries spot after spot until its foot fits between the tracks.
    const tall = Object.entries(GIANT_SPECIES).map(([id, w]) => [named(id), w]), weight = tall.reduce((s, t) => s + t[1], 0), elders = [], cuts = new Map();
    for (const [stage, count, ring, gap] of GIANTS) for (let n = 0; n < count; n++) {
      let w = rng.next() * weight, k = 0;
      while ((w -= tall[k][1]) > 0) k++;
      const sp = tall[k][0], [low, high] = STATURE[stage].tall, height = low + (high - low) * rng.next(), span = ring ? outer : reach;
      let t = null;
      for (let tries = 0; tries < 240; tries++) {
        const x = rng.range(-span.x, span.x), z = rng.range(-span.z, span.z);
        if (ring && beyond(x, z, CORE) < 0 || Math.hypot(x - ox, z - oz) < height * 0.9 || tooTall(x, z, height + f.heightAt(x, z))) continue;
        if (f.isMountain(x, z) || elders.some((e) => Math.hypot(e.x - x, e.z - z) < gap)) continue;
        const site = this.site(x, z);
        if (site.slope > 0.4) continue;
        if (!t) {
          t = tree(sp, site, stage, 0); t.tall = height;
          const key = stage + sp.id, made = cuts.get(key) ?? cuts.set(key, []).get(key);
          if (made.length < GIANT_FORMS[stage]) made.push({ genome: t.genome, geometry: this.#grow(t) });
          t.cut = made.length < GIANT_FORMS[stage] ? made.at(-1) : rng.pick(made);
        } else t.site = site;
        t.yaw = facing(sp);
        if (!this.#settle(t, t.cut.genome, t.cut.geometry) || nearRuin(x, z, t.foot + 6)) { t.matrix = null; continue; }
        break;
      }
      if (t?.matrix) { this.trees.push(t); elders.push(t.site); claim(t.site.x, t.site.z, t.foot * 0.85); }
    }

    // Arcades own the road.
    const arcade = this.species.find((s) => s.arcade);
    for (const path of f.paths.filter((p) => p.kind === 'road')) {
      const P = path.points;
      for (let i = rng.int(20, 50); i < P.length - 22; i += rng.int(90, 170)) {
        const a = P[i], b = P[i + 9], c = P[i + 18];
        if (beyond(a.x, a.z, reach) > 0) continue;
        const yaw = Math.atan2(-(c.z - a.z), c.x - a.x);
        const drift = Math.hypot(b.x - (a.x + c.x) / 2, b.z - (a.z + c.z) / 2);
        if (drift > 3 || f.isMountain(b.x, b.z)) continue;
        // An arch may only span its own road, never wall off a crossing line.
        const crossed = f.paths.some((o) => o !== path && o.points.some((q) => Math.hypot(q.x - b.x, q.z - b.z) < 85));
        if (crossed || [a, b, c].some((q) => this.ruins.blocked(q.x, q.z, 16) || taken(q.x, q.z, 24))) continue;
        add(arcade, this.site(a.x, a.z), 'grown', yaw).size = 1;
        claim(b.x, b.z, 40);
      }
    }

    // Then the ruins: trees root in their crevices and on their terraces.
    const settlers = ['helical', 'brush', 'frond'].map(named);
    for (const { x, z, y, kind } of this.ruins.sockets) {
      const sp = settlers[Math.floor(rng.next() ** 1.3 * settlers.length)], site = this.site(x, z);
      if (kind === 'terrace') Object.assign(site, { y, slope: 0, gradient: [0, 0] });
      const t = add(sp, site, 'grown');
      t.inRuin = true; t.size = (kind === 'terrace' ? 0.38 : 0.52) * rng.range(0.6, 1.25);
      claim(x, z, 10);
    }

    // Disc trees next, in courts around the stations: ruins favour the same ground, so they choose early.
    const disc = named('disc'), hubs = f.hubs.filter((h) => beyond(h.x, h.z, reach) < 0);
    for (let tries = 0, stood = 0; hubs.length && tries < 20000 && stood < DISC_COURTS; tries++) {
      const h = rng.pick(hubs), a = rng.next() * Math.PI * 2, d = 50 + 620 * rng.next() ** 1.1, x = h.x + Math.cos(a) * d, z = h.z + Math.sin(a) * d;
      if (beyond(x, z, reach) > 0 || f.distToTrack(x, z) < 34 || f.distToWater(x, z) < 26) continue;
      const site = this.site(x, z);
      if (site.mountain || site.slope > 0.35 || tooTall(x, z, site.y + 85) || taken(x, z, 30) || this.ruins.blocked(x, z, 12) || this.ruins.blocked(x, z, 26)) continue;
      claim(x, z, 30); add(disc, site, 'grown'); stood++;
    }

    // The forest: thick near the paths, thinning out into the open land beyond the planted region.
    const grow = (count, from, to) => {
      const most = this.trees.length + count;
      for (let tries = 0; tries < 140000 && this.trees.length < most; tries++) {
        const x = rng.range(-to.x, to.x), z = rng.range(-to.z, to.z);
        if (from && beyond(x, z, from) < 0) continue;
        if (f.distToTrack(x, z) > 420 && rng.chance(from ? 0.3 : 0.75)) continue; // spend detail near the paths
        const site = this.site(x, z);
        let total = 0;
        const w = this.species.map((sp, i) => {
          const s = clamp(sp.suitability({ ...site, grove: groves[i].fbm(x / 190, z / 190, 2) * 1.6 })) * sp.share;
          total += s; return s;
        });
        if (total < 0.02 || !rng.chance(Math.min(1, total * 0.9))) continue;
        let pick = rng.next() * total, k = 0;
        while ((pick -= w[k]) > 0 && k < w.length - 1) k++;
        const sp = this.species[k], great = rng.chance(from ? GREAT * 2 : GREAT), r = great ? 48 : (site.hub > 0.35 ? 22 : 29) + (sp.id === 'helical' ? 8 : 0);
        if (tooTall(x, z, site.y + (great ? 170 : 60)) || taken(x, z, r) || this.ruins.blocked(x, z, 12) || this.ruins.blocked(x, z, 26)) continue;
        claim(x, z, r); add(sp, site, great ? 'great' : 'grown');
      }
    };
    grow(COUNT.grown, null, reach); grow(COUNT.outer, reach, outer);

    // Saplings: families around older trees, and company for whoever walks the tracks.
    const parents = this.trees.filter((t) => !t.inRuin && !t.species.arcade && t.stage !== 'colossus' && beyond(t.site.x, t.site.z, reach) < 0), kinds = this.species.filter((s) => !s.arcade);
    const tracks = f.paths.filter((p) => p.points.some((q) => beyond(q.x, q.z, reach) < 0)), most = this.trees.length + COUNT.sapling;
    for (let tries = 0; tries < COUNT.sapling * 6 && this.trees.length < most; tries++) {
      const family = parents.length > 0 && (!tracks.length || rng.chance(0.55)), a = rng.next() * Math.PI * 2;
      const parent = family ? rng.pick(parents) : null, q = family ? parent.site : rng.pick(rng.pick(tracks).points), d = family ? rng.range(9, 52) : q.half + rng.range(3, 28), x = q.x + Math.cos(a) * d, z = q.z + Math.sin(a) * d;
      if (beyond(x, z, reach) > 0 || f.distToTrack(x, z) < 8.5 || f.distToWater(x, z) < 7 || f.isMountain(x, z) || this.ruins.blocked(x, z, 4)) continue;
      add(parent?.species ?? rng.pick(kinds), this.site(x, z), 'sapling');
    }
  }

  /**
   * Cut one tree's mesh, as fine as its stature needs. How much room it takes is measured on the same
   * plain cut everywhere: where one fits decides where all others stand, and everyone must share one valley.
   */
  #grow({ species, genome, stage }) {
    const cut = (detail) => { const mb = new MeshBuilder(); species.build(genome.genes, genome.rng(1), Math.max(0.1, detail), mb); return mb; };
    const full = STATURE[stage].detail, plain = stage === 'sapling' ? 1 : PLAIN, drawn = stage === 'sapling' ? 1 : this.detail, geometry = cut(full * drawn).build();
    geometry.userData.form = drawn !== plain ? cut(full * plain).measure() : { points: geometry.attributes.position.array, hinges: geometry.attributes.aHinge.array, height: geometry.userData.height, radius: geometry.userData.radius };
    return geometry;
  }

  /**
   * Pick archetypes by farthest-point sampling in gene space; every tree wears the nearest
   * one for good. Trees of different stature never share one: a giant is not a sapling enlarged.
   */
  #realise(sp, all, forms) {
    for (const t of all.filter((t) => t.cut)) { t.form = t.cut.form ??= forms.push(t.cut.geometry) - 1; t.layer = sp.layer ?? sp.id; delete t.cut; }
    for (const [stage, { archetypes }] of Object.entries(STATURE)) this.#cast(sp, all.filter((t) => t.stage === stage && t.form === undefined), archetypes ?? sp.archetypes, forms);
  }

  #cast(sp, trees, archetypes, forms) {
    if (!trees.length) return;
    const vec = trees.map((t) => t.genome.shapeVector());
    const dist = (a, b) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);
    const chosen = [0], best = vec.map((v) => dist(v, vec[0])), owner = vec.map(() => 0);
    while (chosen.length < Math.min(archetypes, trees.length)) {
      let far = 0;
      for (let i = 1; i < best.length; i++) if (best[i] > best[far]) far = i;
      const c = chosen.push(far) - 1;
      vec.forEach((v, i) => { const d = dist(v, vec[far]); if (d < best[i]) { best[i] = d; owner[i] = c; } });
    }
    chosen.forEach((ti, c) => {
      const { genome } = trees[ti], geometry = this.#grow(trees[ti]);
      const mine = trees.filter((t, i) => owner[i] === c && this.#settle(t, genome, geometry));
      delete geometry.userData.form; // needed no more, and large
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
    const cuts = forms.map((g) => { delete g.userData.form; return addLevels(this.mesh, g); });
    trees.forEach((t) => {
      t.id = this.mesh.addInstance(cuts[t.form].geometryId); t.levels = cuts[t.form].levels; t.shown = this.#shown(t);
      this.mesh.setMatrixAt(t.id, t.matrix);
      const { shading: s, motion: m } = t.species, tone = C(t.species.swatch), peak = Math.max(tone.r, tone.g, tone.b), rng = t.genome.rng(3);
      t.phase = rng.next(); t.period = rng.range(4, 10); // its own slow breath of light
      data.set([
        ...t.gene, ...t.tint,
        ...[tone.r, tone.g, tone.b].map((v) => Math.max(0, v) / peak), s.night ?? 1,
        s.streak ?? 0.1, s.glow ?? 0.2, s.fill ?? 0.06, s.marks && t.height > MARKED[0] ? s.marks + 0.05 + 0.4 * smoothstep(...MARKED, t.height) : 0, // kind of marks, with their strength as the fraction
        m.twist ?? 0, m.pulse ?? 0, m.coil ?? 0, m.sweep ?? 0,
        t.phase, t.period, t.tempo, Math.max(1, t.size ** 0.7), // giants carry finer brush marks for their size
      ], t.id * TREE_TEXELS * 4);
    });
    const texture = new THREE.DataTexture(data, TREE_TEXELS, trees.length, THREE.RGBAFormat, THREE.FloatType);
    texture.needsUpdate = true;
    this.data.value = texture;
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

  /** Fit a tree onto the terrain; false if it would block a track. */
  #settle(tree, archetype, geometry) {
    const { genes: g } = tree.genome, { site } = tree, sp = tree.species, f = this.field, a = archetype.genes, { height, radius } = geometry.userData.form;
    // Carry over the height difference the archetype could not express.
    const upright = g.stretch * clamp(g.height && a.height ? g.height / a.height : 1, 0.75, 1.3);
    const slim = STATURE[tree.stage].slim ?? 1;
    if (tree.tall) tree.size = tree.tall / Math.max(height * upright, radius * slim * 1.25) / g.size;
    const sy = g.size * tree.size * upright, size = g.size * tree.size * slim, rng = tree.genome.rng(2), small = tree.stage === 'sapling';
    // Only what is low enough to stand in the way counts, so a crown may arch over a track.
    const margin = small ? 7 : sp.id === 'helical' ? 10 : 17, feet = lowPoints(geometry.userData.form, size, HEADROOM / sy, small ? 3 : 7);
    const clear = (yaw) => {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      return feet.every(([lx, lz]) => { const px = site.x + lx * c + lz * s, pz = site.z - lx * s + lz * c; return f.distToTrack(px, pz) >= margin && f.distToWater(px, pz) >= (small ? 5 : 12); });
    };
    if (!sp.arcade) {
      let tries = 0;
      while (!clear(tree.yaw)) { if (++tries > (sp.windAligned ? 1 : 7)) return false; tree.yaw += sp.windAligned ? rng.bell() * 0.4 : 0.9; }
    }

    if (!tree.inRuin && this.ruins.roofed(site.x, site.z, height * sy * 0.95, radius * size * 0.6)) return false; // it would grow into a ruin's overhang

    // Lean the root plane a little into the slope; arcades follow the road's pitch.
    const [gx, gz] = site.gradient, k = sp.arcade ? 1 : tree.size > 2 ? 0 : 0.35;
    const up = new THREE.Vector3(-gx * k, 1, -gz * k).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), tree.yaw));
    // A wide foot sinks to the lowest ground under it, so no side of it hangs in the air.
    let ground = site.y;
    if (tree.size > 2) { const c = Math.cos(tree.yaw), s = Math.sin(tree.yaw); for (const [lx, lz] of feet) ground = Math.min(ground, Math.max(site.y - height * sy * 0.05, f.heightAt(site.x + lx * c + lz * s, site.z - lx * s + lz * c))); }
    tree.foot = feet.reduce((r, [lx, lz]) => Math.max(r, Math.hypot(lx, lz)), 1);
    tree.height = height * sy; tree.scale = Math.max(size, sy);
    tree.tempo = clamp((60 / tree.height) ** 0.45, 0.3, 2.2);
    tree.position = new THREE.Vector3(site.x, ground - (0.4 + site.slope * 3) * Math.min(1.5, size), site.z);
    tree.matrix = new THREE.Matrix4().compose(tree.position, q, new THREE.Vector3(size, sy, size));
    tree.stem = tree.foot > 1.5 ? slice(geometry, (site.y + WAIST - tree.position.y) / sy, size, tree) : null;
    tree.gene = [g.torsion, g.lean * height, rng.range(0, 6.28), sp.shading.sway];
    const w = clamp(g.warmth, -1, 1), v = rng.range(0.93, 1.07);
    tree.tint = [v, v * (1 + 0.13 * w), v * (1 - 0.08 * w), g.pallor];
    tree.sphere = new THREE.Sphere(tree.position.clone().setY(tree.position.y + tree.height / 2), Math.hypot(radius * size, tree.height / 2) * 1.15 + 4 * Math.min(1, size));
    return true;
  }

  #shown(t) { return !this.hidden.has(t.layer) && !(t.inRuin && this.hidden.has('ruins')); }

  setVisible(layer, on) { on ? this.hidden.delete(layer) : this.hidden.add(layer); for (const t of this.trees) t.shown = this.#shown(t); this.onChange?.(); }

  /** What each visible tree casts on its surroundings after dark. */
  pools() {
    return this.trees.filter((t) => t.shown).map((t) => ({
      x: t.sphere.center.x, z: t.sphere.center.z, reach: clamp(t.sphere.radius * 2, 14, 420),
      color: poolColor(t), phase: t.phase, period: t.period, strength: t.stage === 'sapling' ? 0.3 : 0.62,
    }));
  }

  countOf(layer) { return this.trees.filter((t) => t.layer === layer).length; }

  dispose() { this.depthMaterial.dispose(); this.material.dispose(); this.data.value?.dispose(); this.mesh?.dispose(); }
}
/** Discs come in three glazes; everything else spills its species colour. */
const DISC_TINTS = ['#ff9bb4', '#e9dcff', '#7fe6f2'];
/** The colour a tree is known by, as seen on screen. */
export const signature = ({ species: sp, genome }) => (sp.id === 'disc' ? DISC_TINTS[genome.genes.tint] : sp.swatch);
const poolColor = (tree) => { const c = C(signature(tree), 0.7); for (const k of ['r', 'g', 'b']) c[k] = Math.max(0, c[k]); return c; };

/** Outline of a tree at one height: x and z of both ends of each piece, in the world. For whoever walks among the trees; it decides nothing about the world. */
function slice({ index, attributes: { position: { array: p } } }, y, size, { yaw, position }) {
  const out = [], c = Math.cos(yaw) * size, s = Math.sin(yaw) * size, at = index.array;
  for (let i = 0; i < at.length; i += 3) {
    const k = [at[i] * 3, at[i + 1] * 3, at[i + 2] * 3], over = (p[k[0] + 1] > y) + (p[k[1] + 1] > y) + (p[k[2] + 1] > y);
    if (over === 0 || over === 3) continue;
    const ends = [0, 0, 0, 0];
    for (let e = 0; e < 3; e++) {
      const a = k[e], b = k[(e + 1) % 3], up = p[b + 1] > y;
      if (p[a + 1] > y === up) continue;
      const t = (y - p[a + 1]) / (p[b + 1] - p[a + 1]), x = p[a] + (p[b] - p[a]) * t, z = p[a + 2] + (p[b + 2] - p[a + 2]) * t, n = up ? 0 : 2;
      ends[n] = position.x + x * c + z * s; ends[n + 1] = position.z - x * s + z * c;
    }
    out.push(...ends);
  }
  return new Float32Array(out);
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

/** Where a tree of this scale meets the first metres of air: points in its own plan, `step` metres apart at most. */
function lowPoints({ points: p, hinges: hinge }, size, below, step) {
  const seen = new Map();
  for (let i = 0; i < p.length; i += 3) {
    const h = (i / 3) * 4, sinks = hinge[h + 3] === PRESSED; // such a body comes lower and wider than it stands at rest
    if (p[i + 1] * (sinks ? 1 - hinge[h + 1] : 1) >= below) continue;
    const wide = size * (sinks ? 1 + hinge[h] : 1), x = Math.round((p[i] * wide) / step), z = Math.round((p[i + 2] * wide) / step); seen.set(x * 65536 + z, [x * step, z * step]);
  }
  return [...seen.values()];
}
