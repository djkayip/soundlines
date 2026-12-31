import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { clamp, lerp, smoothstep } from '../core/math.js';
import { C } from '../core/color.js';
import { addLevels, drawList, sealed } from '../core/drawList.js';
import { quality } from '../core/quality.js';
import { shared } from '../core/uniforms.js';
import { lonLatToWorld, worldToLonLat } from '../data/projection.js';
import { poolColor, signature, treeRow } from '../flora/ForestPlan.js';
import { createFloraDepthMaterial, createFloraMaterial } from '../flora/floraMaterial.js';
import { OwnMark } from './OwnMark.js';
import { TreeGenome } from '../flora/TreeGenome.js';
import { BROAD, FIRST, GROWTH, SOWABLE, fadeAt, gone, landAt, read, restrain, spotNear, tallAt, write } from './sowing.js';

const KEPT = 60;                 // plants remembered on a device; beyond that the oldest makes room
const ROW = 8;                   // texels to a plant: those of any tree, one that tells how it grows, one that tells how it unfolds
const UNFOLDS = { disc: 0, cap: 1, drop: 3 }, FURLED = 2; // dishes open like umbrellas, caps lift their rims from the stem, drops bud from drops, everything else unwinds
const buds = ({ attributes }) => { const w = attributes.find((a) => a.name === 'aHinge').array; let most = 0; for (let i = 3; i < w.length; i += 4) most = Math.max(most, Math.floor(-w[i]) - 99); return most; }; // how many drops follow one another: see swell.js
const LEAST = 0.004;             // share of its distance below which one is not drawn
const DETAIL = lerp(0.36, 0.62, quality.detail);
const NEED = { afoot: 0.8, aloft: 5 }, LOOK = { afoot: 26, aloft: 60 }; // metres of free ground it wants round its foot, and within how many metres of where it was thrown a place is looked for
const APART = { afoot: 2.6, aloft: 12 }, GAP = 0.3; // metres between the feet of two of one's own at least, however small they are; and what is left between them when both are grown
const STORE = 'soundlines.sown';

/**
 * What the visitor has sown. A seed in the hand is thrown before them, lands, and a plant unfolds there at once; then it goes on
 * growing by the clock, whether anyone is there or not. For now all of it is the visitor's own: it is remembered on this device
 * and nobody else hears of it. One draw call, one for the shadows and one for the hoops by which they are known; none before anything has been sown.
 */
export class Garden extends THREE.Group {
  /** @param {{world:import('../World.js').World, species:object[]}} o */
  constructor({ world, species }) {
    super();
    this.name = 'garden'; this.world = world; this.species = Object.fromEntries(species.map((s) => [s.id, s])); this.clock = { value: 0 };
    this.trees = { value: null }; this.material = createFloraMaterial(this.trees, this.clock); this.shade = createFloraDepthMaterial(this.trees, this.clock);
    this.hand = [];              // seeds gathered and not yet sown, of kinds that can be sown
    this.plants = recall().map((p) => { const [x, z] = lonLatToWorld(p.lon, p.lat); return this.#raise({ ...p, x, z }); }).filter((p) => !gone(p, p.age(this.clock.value)));
    this.waiting = new Map(); this.asked = 0; this.greeting = null;
    this.add(this.own = new OwnMark(KEPT));
    this.#lay();
    for (const p of this.plants) this.#cut(p);
  }

  /** What a plant has beside what is remembered of it. `birth`: when it landed, by this visit's clock. */
  #raise(p, birth = this.clock.value - (Date.now() - p.born) / 1000) {
    const sp = this.species[p.species], genome = { genes: p.genes }, rng = new RNG(hashSeed(p.seed, 'plant'));
    return Object.assign(p, { birth, age: (now) => now - p.birth, color: signature({ species: sp, genome }), light: poolColor({ species: sp, genome }), yaw: rng.range(0, 6.283), gene: rng.range(0, 6.283), phase: rng.next(), period: rng.range(4, 8), top: 0 });
  }

  /** A gathered seed comes to the hand, if its kind can be sown. */
  take(seed) { if (SOWABLE.includes(seed.speciesId) && seed.genes) this.hand.push({ species: seed.speciesId, seed: hashSeed(seed.dna, this.hand.length, Date.now()), genes: seed.genes, tone: seed.tone, color: seed.color }); }

  /** Seeds for trials, as if they had been gathered, one of each kind in turn (?sow=9). */
  fill(count) {
    for (let i = 0; i < count; i++) {
      const id = SOWABLE[i % SOWABLE.length], species = this.species[id], genome = new TreeGenome(species, hashSeed('hand', i)); if (id === 'disc') genome.genes.tint = i % 3;
      const color = signature({ species, genome }); this.take({ speciesId: id, dna: genome.seed, genes: genome.genes, color, tone: C(color, 0.8) });
    }
  }

  /** Metres that a place is free: from tracks, water, trunks and ruins. */
  #free(x, z, edge) {
    const { field, trees, places } = this.world; let room = Math.min(field.distToTrack(x, z), field.distToWater(x, z)) - edge;
    for (const t of trees) { const d = Math.hypot(t.position.x - x, t.position.z - z) - t.foot; if (d < room) room = d; }
    for (const p of places.values()) if (p.ruins?.occupied.blocked(x, z, 2)) room = Math.min(room, 0);
    return room;
  }

  /** The ground at a place, as the forest asks of it (ForestPlan.site). */
  #site(x, z) {
    const f = this.world.field, e = 6, gx = (f.heightAt(x + e, z) - f.heightAt(x - e, z)) / (2 * e), gz = (f.heightAt(x, z + e) - f.heightAt(x, z - e)) / (2 * e), far = (v) => Math.min(v, 9999); // Infinity cannot be written down
    return { slope: Math.min(1, Math.hypot(gx, gz)), hub: f.hubs.reduce((m, h) => Math.max(m, h.weight * Math.exp(-(((x - h.x) ** 2 + (z - h.z) ** 2) / 260 ** 2))), 0), track: far(f.distToTrack(x, z)), water: far(f.distToWater(x, z)), elevation: f.heightAt(x, z), mountain: f.isMountain(x, z), grove: 0 };
  }

  /**
   * Sows the seed that was gathered first, about `ahead` metres before the visitor, or as near to that as there is room.
   * @param {{position:THREE.Vector3, ahead:THREE.Vector3, far:number, afoot:boolean, flying?:THREE.Vector3}} o  `ahead`: where they look
   * @returns {object|null}  the plant to be
   */
  sow({ position: eye, ahead, far, afoot }) {
    const s = this.hand.shift(); if (!s) return null;
    const kind = afoot ? 'afoot' : 'aloft', way = flat.set(ahead.x, 0, ahead.z).normalize(), f = this.world.field;
    const goal = { x: eye.x + way.x * far, z: eye.z + way.z * far }, need = NEED[kind], edge = afoot ? 0.5 : 1.5, step = afoot ? 0.5 : 1;
    const free = (x, z) => { // and from the visitor, and from what they have sown before
      let room = Math.hypot(x - eye.x, z - eye.z) - (afoot ? 1 : 25);
      for (const p of this.plants) { const d = Math.hypot(p.x - x, p.z - z); room = Math.min(room, d - p.wide - GAP, d - APART[kind] + need); }
      return room < 0 ? room : Math.min(room, this.#free(x, z, edge));
    };
    const aside = (x, z) => Math.atan2(way.x * (z - eye.z) - way.z * (x - eye.x), way.x * (x - eye.x) + way.z * (z - eye.z)); // to the right of where one looks, in radians
    let spot = spotNear(goal, (x, z) => (Math.abs(aside(x, z)) < 0.27 ? free(x, z) : -1), need, afoot ? 8 : LOOK[kind] / 2, step); // before one's eyes if there is room, else wherever there is
    if (spot.room < need) spot = spotNear(goal, free, need, LOOK[kind], step);
    const site = this.#site(spot.x, spot.z), sp = this.species[s.species], land = landAt(site, sp.id === 'disc' ? null : sp.late ? smoothstep(6, 60, site.track) * (1 - site.slope) * (site.mountain ? 0.4 : 1) /* these take what ground is free */ : sp.suitability({ ...site, grove: 0.4 })), [lon, lat] = worldToLonLat(spot.x, spot.z);
    const flight = afoot ? Math.max(0.6, (eye.y - f.heightAt(spot.x, spot.z)) / 34) : clamp(far / 72, 0.75, 1.5), plant = this.#raise({ species: s.species, seed: s.seed, genes: s.genes, site, lon, lat, x: spot.x, z: spot.z, first: FIRST[kind], most: land.most, days: land.days, born: Date.now() + flight * 1000 }, this.clock.value + flight);
    plant.room = Math.max(need * 0.6, this.#free(spot.x, spot.z, edge)); plant.broad = Math.min(BROAD[kind], Math.max(need * 0.6, spot.room)); plant.wide = 1; plant.aside = aside(spot.x, spot.z); plant.off = Math.hypot(spot.x - eye.x, spot.z - eye.z);
    if (this.plants.length >= KEPT) this.plants.splice(this.plants.indexOf(this.plants.reduce((a, b) => (a.born < b.born ? a : b))), 1);
    this.plants.push(plant); this.#cut(plant);
    this.world.seeds.cast({ from: eye.clone().addScaledVector(ahead, afoot ? 0.9 : 8).add(low.set(0, afoot ? -0.2 : -0.6, 0)) /* straight out of the middle of the view */, to: new THREE.Vector3(spot.x, f.heightAt(spot.x, spot.z), spot.z), time: flight, tone: s.tone, size: afoot ? 0.55 : 3.4, reach: afoot ? 3.2 : 17 });
    this.greeting = { x: spot.x, z: spot.z, from: plant.birth };
    return plant;
  }

  /** Has its mesh cut in a worker, so that the view does not stop meanwhile. */
  #cut(plant) {
    const n = ++this.asked, job = { n, plant: { species: plant.species, seed: plant.seed, genes: plant.genes, site: plant.site }, detail: DETAIL };
    this.waiting.set(n, plant);
    const here = () => import('./sproutMesh.js').then(({ sproutMesh }) => this.#cutDone({ n, form: sproutMesh(job.plant, DETAIL) }));
    if (this.worker === undefined) { try { this.worker = new Worker(new URL('./sprout.worker.js', import.meta.url), { type: 'module' }); this.worker.onmessage = ({ data }) => this.#cutDone(data); this.worker.onerror = () => { this.worker = null; for (const [k, p] of [...this.waiting]) { this.waiting.delete(k); this.#cut(p); } }; } catch { this.worker = null; } }
    if (this.worker) this.worker.postMessage(job); else here().catch((err) => console.error(err));
  }

  #cutDone({ n, form, error }) {
    const plant = this.waiting.get(n); this.waiting.delete(n); if (!plant || !this.plants.includes(plant)) return;
    if (error) { console.error(error); return; }
    plant.form = form;
    if (plant.room !== undefined) { // it was sown just now: it grows no larger than the room it stands in
      plant.first = Math.min(plant.first, (plant.broad * form.height) / form.radius);
      plant.most = clamp((plant.room * form.height) / form.radius, plant.first * 1.4, plant.most); delete plant.room; delete plant.broad; this.#share(plant);
      plant.birth = Math.max(plant.birth, this.clock.value - GROWTH.wakes); this.#keep();
    }
    if (!this.waiting.size) this.#lay();
  }

  /** Two that stand close share the ground between them, so that they never grow into each other: each gets half, and what the other leaves. */
  #share(plant) {
    const now = this.clock.value, size = (p) => p.form.height / p.form.radius, reach = (p) => p.most / size(p);
    for (const p of this.plants) {
      if (p === plant || !p.form) continue;
      const between = Math.hypot(p.x - plant.x, p.z - plant.z) - GAP; if (reach(p) + reach(plant) <= between) continue;
      restrain(p, Math.max(between / 2, between - reach(plant)) * size(p), p.age(now)); restrain(plant, Math.max(plant.first / size(plant), between - reach(p)) * size(plant), 0);
    }
  }

  /** Puts all plants up as one batch. Small, and only when something was sown or land was opened. */
  #lay() {
    const { material, world } = this, stand = this.plants.filter((p) => p.form), hoops = [], data = new Float32Array((stand.length + 1) * ROW * 4), forms = [...stand.map((p) => p.form), NOTHING];
    if (this.mesh) { this.mesh.removeFromParent(); this.mesh.dispose(); this.trees.value.dispose(); }
    const mesh = this.mesh = new THREE.BatchedMesh(forms.length, forms.reduce((n, f) => n + f.attributes[0].array.length / 3, 0), forms.reduce((n, f) => n + f.index.length, 0), material);
    this.items = forms.map((form, id) => {
      const p = stand[id], g = new THREE.BufferGeometry(); g.userData.levels = form.levels; g.setIndex(new THREE.BufferAttribute(form.index, 1));
      for (const { name, size, array } of form.attributes) g.setAttribute(name, new THREE.BufferAttribute(array, size));
      const { geometryId, levels } = addLevels(mesh, g), sphere = new THREE.Sphere(new THREE.Vector3(), p ? 1 : 1e7); mesh.addInstance(geometryId);
      if (!p) return { id, levels, sphere, height: 1e7 };
      const sp = this.species[p.species], { genes: e } = p, w = clamp(e.warmth ?? 0, -1, 1), h = 6, y = this.world.field?.heightAt(p.x, p.z) ?? 0, slope = [(world.field?.heightAt(p.x + h, p.z) ?? 0) - (world.field?.heightAt(p.x - h, p.z) ?? 0), (world.field?.heightAt(p.x, p.z + h) ?? 0) - (world.field?.heightAt(p.x, p.z - h) ?? 0)].map((v) => (v / 2 / h) * 0.8);
      p.y = y; p.wide = Math.max(1, (p.first * form.radius) / form.height);
      turn.setFromUnitVectors(UP, low.set(-slope[0], 1, -slope[1]).normalize()).multiply(spin.setFromAxisAngle(UP, p.yaw));
      mesh.setMatrixAt(id, matrix.compose(flat.set(p.x, y - 0.02, p.z), turn, scale.setScalar(Math.max(1e-3, fadeAt(p, p.age(this.clock.value))))));
      hoops.push({ matrix: matrix.clone(), plant: p });
      data.set([...treeRow({ species: sp, genome: p, gene: [e.torsion ?? 0, (e.lean ?? 0) * form.height, p.gene, sp.shading.sway], tint: [1, 1 + 0.13 * w, 1 - 0.08 * w, e.pallor ?? 0], height: 1, size: 1, tempo: 1.7, phase: p.phase, period: p.period }), p.birth, p.first, p.most, form.height, UNFOLDS[p.species] ?? FURLED, p.species === 'drop' ? buds(form) : 0, 0, 0], id * ROW * 4);
      return { id, levels, sphere, plant: p, height: 0 };
    });
    this.trees.value = new THREE.DataTexture(data, ROW, forms.length, THREE.RGBAFormat, THREE.FloatType); this.trees.value.needsUpdate = true;
    mesh.castShadow = mesh.receiveShadow = true; mesh.customDepthMaterial = this.shade; mesh.matrixAutoUpdate = false; sealed(mesh);
    const skip = (t, away) => t.sphere.radius * 2 < away * LEAST;
    mesh.onBeforeRender = (renderer, scene, camera) => { drawList(mesh, this.items, renderer, camera, { skip }); };
    mesh.onBeforeShadow = (renderer, object, camera, light) => { const texel = (light.right - light.left) / quality.shadowMap; drawList(mesh, this.items, renderer, camera, { skip: (t, away) => t.height < texel * 3 || skip(t, away), through: light, texel }); };
    this.own.set(hoops); this.add(mesh); this.visible = stand.length > 0; this.#measure(); this.onChange?.();
  }

  /** How large each is now. */
  #measure() {
    const now = this.clock.value;
    for (const t of this.items) { const p = t.plant; if (!p) continue; const { form } = p, tall = tallAt(p, p.age(now)), k = Math.max(tall, 0.05) / form.height; p.top = t.height = tall; p.wide = Math.max(p.wide, form.radius * k); t.scale = k; t.sphere.radius = Math.hypot(form.radius * k, tall / 2) * 1.25 + 0.3; t.sphere.center.set(p.x, p.y + tall / 2, p.z); }
  }

  /** The land has changed under them: a region was opened or closed. */
  settle() { if (this.plants.some((p) => p.form)) this.#lay(); }

  /** Light they cast after dark, for GlowField. */
  pools() { return this.plants.filter((p) => p.form).map((p) => ({ x: p.x, z: p.z, reach: clamp(Math.max(p.first * 3, p.top * 2.4), 6, 40), color: { r: p.light[0], g: p.light[1], b: p.light[2] }, phase: p.phase, period: p.period, strength: 0.35 })); }

  /** Top of a plant at a place, for whoever flies over it. */
  over(x, z) { let top = -Infinity; for (const p of this.plants) if (p.top > 2 && Math.abs(p.x - x) < p.wide && Math.abs(p.z - z) < p.wide) top = Math.max(top, p.y + p.top); return top; }

  update(dt, eye) {
    const now = (this.clock.value += dt), g = this.greeting, u = shared.uGreet.value;
    if (g) { const t = now - g.from - 0.5; u.set(g.x, g.z, Math.max(0, t) * 26, t < 0 ? 0 : 0.95 * smoothstep(0, 0.6, t) * (1 - smoothstep(2.5, 7.5, t))); if (t > 7.6) this.greeting = null; }
    if (this.visible) { this.#measure(); this.own.update(now, eye); }
    for (const p of this.plants) if (!p.told && p.form && p.age(now) > GROWTH.wakes + GROWTH.unfolds) { p.told = true; if (p.age(now) < 30) this.onGrown?.(p); }
  }

  /** Remembered on this device alone. A private window may refuse it; then they are gone with the visit. */
  #keep() { try { localStorage.setItem(STORE, write(this.plants)); } catch { /* as said */ } }
}
const recall = () => { try { return read(localStorage.getItem(STORE) ?? ''); } catch { return []; } };
const flat = new THREE.Vector3(), low = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), scale = new THREE.Vector3(), matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), spin = new THREE.Quaternion();
/** One point, drawn along with the plants, so that their shaders are made ready behind the opening picture though nothing has been sown yet. */
const NOTHING = { height: 1, radius: 1, levels: [{ start: 0, count: 3, stray: 0 }], index: new Uint32Array([0, 1, 2]), attributes: Object.entries({ position: 3, normal: 3, aFront: 3, aBack: 3, aSt: 2, aFlex: 2, aHinge: 4 }).map(([name, size]) => ({ name, size, array: new Float32Array(size * 3) })) };
