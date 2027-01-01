import * as THREE from 'three';
import { EDITION, FOG_DENSITY, RUINS } from './config.js';
import { clamp, smoothstep } from './core/math.js';
import { hashSeed } from './core/prng.js';
import { quality } from './core/quality.js';
import { shared } from './core/uniforms.js';
import { FarLand } from './terrain/FarLand.js';
import { Land } from './terrain/Land.js';
import { Horizon } from './terrain/Terrain.js';
import { DECAY } from './ruins/decay.js';
import { Quarry } from './ruins/Quarry.js';
import { within } from './flora/Forest.js';
import { createSpecies } from './flora/species/index.js';
import { Ambience } from './atmosphere/Ambience.js';
import { DayCycle } from './atmosphere/DayCycle.js';
import { Falling } from './atmosphere/Falling.js';
import { GlowField } from './atmosphere/GlowField.js';
import { SkyDome } from './atmosphere/SkyDome.js';
import { Pollen } from './atmosphere/WindStreams.js';
import { Weather } from './weather/Weather.js';
import { SeedSystem } from './seeds/SeedSystem.js';
import { Garden } from './seeds/Garden.js';
import { Company } from './company/Company.js';
import { Place } from './open/Place.js';
import { regionAt, regions } from './open/Region.js';
import { Surveyor } from './open/Surveyor.js';

const SHADOW_HALF = 200;
const SOW = { least: 2, afoot: 3.6, aloft: 26, on: 1.6, most: 150, high: 60, stay: 16 }; // metres before one's feet at which a seed is sown, there where one looks, or this far if one looks ahead (at eye height any nearer would lie under the edge of the view); and before a craft that hovers; so many more for each metre a second it makes, and at most; how high one may fly; seconds for which the craft lingers
const OPEN = 4000, CLOSE = 5200; // metres from its planted land at which a region is opened: the haze still hides it then; and closed again
const HURRY = 3000, SETTLE = 20000; // while ruins near by are being cut, and for the first 20 s (ms), a region is opened only this near: both at once took the browser past 3 GB

/**
 * An open world: regions (config.js) lie side by side, and those round the visitor are open. Each is worked out by itself in a
 * worker (src/open/), always the same way, and then stands there whole, for it is the trees and ruins far off that one flies
 * towards. What is seen only near by, the small plants, the stones and the full form of ruins, is there only round the visitor.
 */
export class World {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xffffff, FOG_DENSITY);
    /** @type {Map<string, Place>} */
    this.places = new Map();
    this.quarry = new Quarry(); this.surveyor = new Surveyor(this.quarry);
    this.species = createSpecies();
    this.plan = { threshold: RUINS.threshold, seed: 1, style: 'mixed', decay: { ...DECAY } }; // of the ruins
    this.todo = [];            // what is still to be put up, a step a frame
    this.trees = [];           // all that stand just now
    this.visibility = new Map();
    this.gathered = new Set(); // ids of the seeds collected in this visit, in whichever world
    this.harvest = 0;          // and how many: new ones grow back while others are here
    this.contact = quality.contact; // shade where things meet, see post/Contact.js
    this.time = 0; this.beat = 0; this.turn = 0; this.eye = new THREE.Vector3();

    this.sun = new THREE.DirectionalLight(0xffffff, 1); // the moon too, after dark
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(quality.shadowMap);
    Object.assign(this.sun.shadow.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 10, far: 4200 });
    this.sun.shadow.bias = -0.00028; this.sun.shadow.normalBias = 0.35; this.sun.shadow.intensity = 0.92; this.sun.shadow.radius = quality.taps > 5 ? 3 : 2; // the last two in metres and texels
    this.scene.add(this.sun, this.sun.target);
    this.ambience = new Ambience(this.scene);
    this.glow = new GlowField();
    this.weather = new Weather();
    this.cycle = new DayCycle({ light: this.sun, scene: this.scene, weather: this.weather });
    this.company = new Company(this); // other visitors
    this.company.onMove = (slot, at, strength) => { if (!this.poolsStale) this.glow.move(this.treePools + this.seedPools + slot, at.x, at.z, strength); };
    this.cycle.common = () => this.company.hour;
    this.pollen = new Pollen(); this.falling = new Falling(); // motes of pollen; rain and snow
    this.scene.add(still(this.company), still(this.pollen), still(this.falling));
  }

  /** What each layer shows, by name, in all open regions. */
  #show(place) { for (const [layer, on] of this.visibility) this.#set(place, layer, on); }

  /**
   * Opens a region: has it worked out, and puts it up. Before the first picture that is done in one go, later a step a
   * frame. @param {(text:string, part?:string, share?:number) => void} [say]  what is being done, see ui/Progress.js
   */
  async open(region, say = () => {}) {
    const place = new Place(region), { turn } = this; let life;
    const cuts = await this.surveyor.run(this.#job(region, true), {
      onPart: (name, part) => {
        if (turn !== this.turn) return false;
        if (name === 'far') { const { tiles, ...data } = part; this.far = data; this.field = new Land(new FarLand(data)); this.horizon = still(new Horizon(this.field.far, tiles)); this.scene.add(this.horizon); } else if (name === 'land') { say('Uncovering ruins', 'ruins'); this.#later(() => { place.settle(part); this.places.set(region.id, place); this.#lay(); this.#show(place); }); } else life = part;
      },
      from: this.running ? null : region.start,
      onProgress: (n, of) => { say(n < of ? `Uncovering ruins, ${n} of ${of}` : 'Growing trees', n < of ? 'ruins' : 'trees', n < of ? n / of : null); return turn === this.turn; },
    });
    if (!cuts || turn !== this.turn) { this.#later(() => this.#close(place)); return false; } // the world was grown anew meanwhile
    await this.#furnish(place, life, cuts);
    return true;
  }

  #job(region, land) { return { id: region.id, seed: this.seed, ruins: this.plan, detail: quality.detail, land, far: this.far ?? null }; }

  /** Puts up what lives in a region, in the place of what stood there before. */
  #furnish(place, life, cuts) {
    const { region } = place, surface = (x, z) => this.surfaceAt(x, z, 1e4);
    for (const { name, make } of place.furnish({ seed: this.seed, life, ...cuts, quarry: this.quarry, surface, onChange: () => { this.poolsStale = true; } })) {
      this.#later(() => {
        if (place.closed) return;
        if (place[name]) { place[name].removeFromParent(); place[name].dispose(); }
        this.scene.add(still(place[name] = make()));
        if (name === 'forest') this.#count();
        this.#show(place);
      });
    }
    return this.#later(() => { if (place.closed) return; this.seeds.clear(region.seeds); this.seeds.sow(life.seeds); this.company.settle(); place.whole = true; this.poolsStale = true; this.onOpen?.(place); });
  }

  /** The ground has changed: the far land makes room for the regions that are open, and no more. */
  #lay() { this.field.patches = new Map([...this.places].map(([id, p]) => [id, p.patch])); for (const { region, terrain, lines } of this.places.values()) if (!terrain.parent) this.scene.add(still(terrain), still(lines)); this.horizon.around([...this.places.values()].map((p) => p.region)); this.garden?.settle(); }

  #count() { this.trees = [...this.places.values()].flatMap((p) => p.forest?.trees ?? []); this.poolsStale = true; }

  #close(place) {
    place.closed = true; if (this.places.get(place.region.id) !== place) { if (place.terrain) place.dispose(); return; }
    this.places.delete(place.region.id); this.#lay(); this.seeds.clear(place.region.seeds); place.dispose(); this.#count();
  }

  /** A step of work. While pictures are being drawn there is one in each. Resolves when it is done. */
  #later(run) { if (!this.running) { run(); return Promise.resolve(); } return new Promise((done) => { this.todo.push(() => { run(); done(); }); }); }

  /**
   * Another world: other seeds, or ruins kept differently. What stands stays until the new is worked out. Resolves to false
   * if a later call has overtaken this one.
   */
  async remake({ seed = this.seed, ruins = {} } = {}, onProgress) {
    const turn = (this.turn = (this.turn ?? 0) + 1), first = !this.seeds, before = JSON.stringify(this.plan);
    this.seed = seed; this.plan = { ...this.plan, ...ruins, decay: { ...this.plan.decay, ...ruins.decay } };
    const same = !first && before === JSON.stringify(this.plan) && !this.recut; this.recut = !same && !first; // while other ruins are still being cut, what stands is no guide
    if (!first) this.busy = true; // nothing is opened meanwhile
    try {
      for (const place of [...this.places.values()].filter((p) => p.whole).sort((a, b) => a.away(this.eye) - b.away(this.eye))) {
        let life;
        const cuts = await this.surveyor.run(this.#job(place.region, false), { known: same ? place.points : undefined, onPart: (name, part) => { if (turn !== this.turn) return false; if (name === 'life') life = part; }, onProgress: (n, of) => { onProgress?.(n, of); return turn === this.turn; } });
        if (!cuts || turn !== this.turn) return false;
        await this.#furnish(place, life, cuts);
      }
      if (turn === this.turn) this.recut = false;
    } finally { if (turn === this.turn) this.busy = false; }
    if (first || seed !== this.sky.seed) { if (this.sky) { this.scene.remove(this.sky); this.sky.geometry.dispose(); this.sky.material.dispose(); } this.sky = still(Object.assign(new SkyDome(seed), { seed })); this.scene.add(this.sky); }
    if (first) {
      this.seeds = new SeedSystem({ gathered: this.gathered, trees: () => this.trees, field: { heightAt: (x, z) => this.field.heightAt(x, z) }, surface: (x, z, y) => this.surfaceAt(x, z, y) });
      this.seeds.onMove = (i, at, strength) => { if (!this.poolsStale) this.glow.move(this.treePools + i, at.x, at.z, strength); }; // its light goes with it
      this.garden = new Garden({ world: this, species: this.species }); this.garden.onChange = () => { this.poolsStale = true; }; this.scene.add(still(this.garden)); // what the visitor has sown
      this.seeds.onCollect = (s, i) => { this.harvest++; this.garden.take(s); this.company.gathered(i); this.onCollect?.(s); };
      this.scene.add(still(this.seeds));
    }
    this.company.adopt(this.seeds, hashSeed(EDITION, this.seed, JSON.stringify(this.plan)) >>> 1); // which of the visitors share this world
    return true;
  }

  /**
   * Sows one of the seeds in the hand, before the visitor, who is flying or on foot. @returns {{plant?:object, why?:string}}
   * `why` not: 'none' in the hand, 'high' above the ground, or 'mode', where one only looks on.
   */
  sow(rig) {
    const { camera, mode, flight } = rig, afoot = mode === 'walk', at = camera.position;
    if (!this.garden.hand.length) return { why: 'none' };
    if (mode !== 'fly' && !afoot) return { why: 'mode' };
    if (!afoot && at.y - this.field.heightAt(at.x, at.z) > SOW.high) return { why: 'high' };
    const ahead = camera.getWorldDirection(new THREE.Vector3()), down = -ahead.y / Math.max(1e-3, Math.hypot(ahead.x, ahead.z)), eye = at.y - this.field.heightAt(at.x, at.z);
    const plant = this.garden.sow({ position: at, ahead, afoot, far: afoot ? Math.min(SOW.afoot, Math.max(SOW.least, down > 0 ? eye / down : SOW.afoot)) : Math.min(SOW.most, SOW.aloft + flight.speed * SOW.on) });
    this.harvest--; if (!afoot) flight.linger = { x: plant.x, y: this.field.heightAt(plant.x, plant.z) + plant.first * 0.55, z: plant.z, left: SOW.stay, for: SOW.stay };
    return { plant };
  }

  /** Opens and closes regions as the visitor moves, one at a time, and has near ruins cut in full. */
  #roam(at) {
    for (const p of this.places.values()) p.ruins?.approach(at);
    if (this.busy || this.opening) return;
    for (const p of this.places.values()) if (p.whole && p.away(at) > CLOSE && regionAt(at.x, at.z) !== p.region) { this.#close(p); return; }
    const shut = regions.filter((r) => !this.places.has(r.id)), wait = performance.now() - (this.begun ??= performance.now()) < SETTLE || [...this.places.values()].some((p) => p.ruins?.early || p.ruins?.busy);
    const next = shut.includes(this.called) ? this.called : shut.map((r) => [r.core(at.x, at.z), r]).filter(([away]) => away < (wait ? HURRY : OPEN)).sort((a, b) => a[0] - b[0])[0]?.[1];
    if (!next) return;
    this.opening = this.open(next).catch((err) => { console.error(err); this.failed = next; }).finally(() => { this.opening = null; if (this.called === next) this.called = null; });
  }

  /** Whether one can be set down here. If the region is not open yet, it will be next. */
  readyAt(x, z) {
    const region = regionAt(x, z);
    if (!region || this.places.get(region.id)?.whole || this.failed === region) return true;
    this.called = region; return false;
  }

  /** Everything seen near by is put in place at once, for the first picture. */
  async arrive({ position }, say) {
    await Promise.all([...this.places.values()].map((p) => p.ruins?.approach(position, (n, of) => { say?.(`Uncovering ruins near by, ${n} of ${of}`, 'near', n / of); }, quality.whole * 0.55)));
    for (const p of this.places.values()) { p.undergrowth?.update({ position }, Infinity); p.rocks?.update({ position }, Infinity); }
  }

  placeAt(x, z) { const r = regionAt(x, z); return r && this.places.get(r.id); }
  /** The open region that one is in or nearest to. */
  placeNear(at) { let best = null; for (const p of this.places.values()) if (!best || p.away(at) < best.away(at)) best = p; return best; }

  /** What a camera must stay above: terrain, or solid masonry standing on it. */
  surfaceAt(x, z, y) { const p = this.placeAt(x, z), ground = Math.max(this.field.heightAt(x, z), this.garden?.over(x, z) ?? 0); return p ? Math.max(ground, p.solidAt(x, z, y, solid).over) : ground; }

  /** What a camera at height `y` must stay below: the underside of a wing, or nothing. */
  soffitAt(x, z, y) { return this.placeAt(x, z)?.solidAt(x, z, y, solid).under ?? Infinity; }

  /** Everything tall enough to block a view: centre, radius and top. */
  landmarks() {
    return [...this.trees.filter((t) => t.sphere.radius > 14).map(({ sphere: { center: c, radius: r } }) => ({ x: c.x, z: c.z, r: r * 0.7, top: c.y + r * 0.8 })), ...[...this.places.values()].flatMap((p) => p.ruins?.list ?? []).flatMap((r) => (r.arm ? [-1, -0.5, 0, 0.5, 1] : [0]).map((t) => ({ x: r.x + (r.arm?.[0] ?? 0) * t, z: r.z + (r.arm?.[1] ?? 0) * t, r: r.reach, top: r.ground + r.tall })))];
  }

  /**
   * The nearest place to (x, z) where one can stand: not in a trunk, not in masonry. Of two much alike it takes the one
   * nearer to `near`, so that one is not led to and fro. `y`: height of the eyes of someone in the air, who may be over masonry; Infinity: where nothing at all lies under the sky, not even a wing one could walk beneath.
   */
  openAt(x, z, near = { x, z }, y = null) {
    const trees = this.trees.filter((t) => Math.hypot(t.position.x - x, t.position.z - z) < t.foot + 90 && t.stem?.length);
    const walled = (px, pz) => { const s = this.placeAt(px, pz)?.solidAt(px, pz, Math.min(y, 1e4), solid); return !!s && (y === Infinity ? s.over > -Infinity : s.over > y - 1 || s.under < y + 1); };
    const shut = (px, pz) => trees.some((t) => Math.hypot(t.position.x - px, t.position.z - pz) < t.foot + 3 && within(t.stem, px, pz, 2, t.species.arcade)) || (y === null ? this.placeAt(px, pz)?.ruins?.occupied.blocked(px, pz, 2) ?? false : walled(px, pz));
    if (!shut(x, z)) return { x, z };
    let best = { x, z }, least = Infinity;
    for (let r = 2; r < 260 && r < least; r *= r < 20 ? 1.25 : 1.12) for (let i = 0, n = r < 20 ? 24 : 48; i < n; i++) { // out of the widest trunk too
      const px = x + Math.cos((i / n) * 6.2832) * r, pz = z + Math.sin((i / n) * 6.2832) * r, cost = r + 0.5 * Math.hypot(px - near.x, pz - near.z);
      if (cost < least && !shut(px, pz)) { least = cost; best = { x: px, z: pz }; }
    }
    return best;
  }

  /** Call each frame before the scene: asks for new shadows, and draws the light the trees cast. */
  castLight(renderer) {
    const beat = this.lit = (this.lit ?? -1) + 1;
    renderer.shadowMap.needsUpdate = true;
    if (this.poolsStale) { const trees = [...this.places.values()].flatMap((p) => p.forest?.pools() ?? []).concat(this.garden.pools()), seeds = this.seeds.pools(), loose = [...seeds, ...this.company.pools()]; this.treePools = trees.length; this.seedPools = seeds.length; this.glow.setPools([...trees, ...loose]); this.glow.loosen(trees.length, loose.length); this.poolsStale = false; } else if (beat % quality.glowEvery) return;
    this.glow.render(renderer, this.eye);
  }

  setLayer(layer, on) {
    this.visibility.set(layer, on);
    for (const place of this.places.values()) this.#set(place, layer, on);
    if (layer === 'seeds' || layer === 'company') this[layer].visible = on;
    if (layer === 'contact') this.contact = on;
    if (layer === 'wind') this.pollen.visible = on;
    if (layer === 'falling') this.falling.shown = on;
    if (layer === 'mountains') this.horizon.mountains.visible = on;
  }

  #set(p, layer, on) {
    if (layer === 'ruins') { if (p.ruins) p.ruins.visible = on; if (p.undergrowth) p.undergrowth.terraces.visible = on; p.forest?.setVisible('ruins', on); return; }
    const target = { ...p.lines?.kinds, mountains: p.terrain?.mountains, undergrowth: p.undergrowth, rings: p.rings, wind: p.wind, creatures: p.creatures };
    if (layer in target) { if (target[layer]) target[layer].visible = on; } else p.forest?.setVisible(layer, on);
  }

  countOf(layer) { return this.trees.filter((t) => t.layer === layer).length; }
  /** Trees drawn in the last picture, and the commands that took. */
  get drawn() { let trees = 0, commands = 0; for (const { forest } of this.places.values()) if (forest) { trees += forest.drawn; commands += forest.commands; } return { trees, commands }; }

  /** @param {number} elapsed  real seconds since the last frame; `dt` is capped for animation  @param {number} boost  how far in turbo the visitor is, 0..1 */
  update(dt, camera, elapsed = dt, boost = 0) {
    camera.updateMatrixWorld(); // the layers below choose what to draw from it
    this.eye.copy(camera.position);
    if (this.running) { this.todo.shift()?.(); if (++this.beat % 20 === 0) this.#roam(this.eye); }
    const all = this.company.time, gap = all === null ? dt : all - this.time; // gliders and trees move alike for everyone
    this.time += Math.abs(gap) > 1.5 && dt > 0 ? gap : clamp(gap, dt * 0.7, dt * 1.3);
    this.weather.update(elapsed); this.cycle.update(elapsed);
    shared.uTime.value = this.time;
    for (const { undergrowth, rocks, rings, wind, creatures } of this.places.values()) {
      undergrowth?.update(camera); rocks?.update(camera);
      if (rings) { rings.material.emissive.copy(this.cycle.ring); rings.update(this.time, camera); }
      wind?.update(dt, camera); creatures?.update(this.time, camera);
    }
    this.pollen.update(dt); this.falling.update(dt, camera);
    this.company.lead(dt);
    this.seeds.afoot = this.company.afoot; this.seeds.update(dt, this.time, camera);
    this.company.update(dt, camera, boost);
    this.garden.update(dt, camera.position);

    // Thin the haze with altitude so the valley stays saturated from the air.
    const height = camera.position.y - this.field.heightAt(camera.position.x, camera.position.z);
    shared.uFogDensity.value = this.scene.fog.density = FOG_DENSITY * (1 - 0.4 * smoothstep(60, 700, height)) * (1 + 0.3 * Math.min(shared.uMist.value, 1.2)) * this.weather.thick;

    // The shadow box grows as the view opens up from the air.
    const half = SHADOW_HALF * (1 + 2.2 * smoothstep(30, 220, height)), box = this.sun.shadow.camera;
    if (Math.abs(half - box.right) > 4) { box.left = box.bottom = -half; box.right = box.top = half; box.updateProjectionMatrix(); }
    for (const p of this.places.values()) { if (p.forest) p.forest.fog = shared.uFogDensity.value; p.lines.fog = shared.uFogDensity.value; p.terrain.update(camera); }

    // It rides ahead of the camera, snapped to texels to stop shimmer.
    camera.getWorldDirection(fwd).setY(0).normalize();
    focus.copy(camera.position).addScaledVector(fwd, box.right * 0.62);
    focus.y = this.field.heightAt(focus.x, focus.z);
    const texel = (box.right * 2) / quality.shadowMap;
    this.sun.shadow.normalBias = Math.max(0.3, texel * 2.4); // no more than its softness needs, or shadows part from what casts them
    basis.lookAt(this.cycle.lightDir, ORIGIN, UP);
    local.copy(focus).applyMatrix4(inverse.copy(basis).invert());
    local.x = Math.round(local.x / texel) * texel; local.y = Math.round(local.y / texel) * texel;
    focus.copy(local.applyMatrix4(basis));
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(this.cycle.lightDir, 2200);
  }
}
/** What moves here moves in shaders: a thousand meshes need no new matrix every frame. */
const still = (layer) => { layer.updateMatrixWorld(true); layer.traverse((o) => { o.matrixAutoUpdate = false; }); return layer; };
const solid = { over: 0, under: 0 };
const fwd = new THREE.Vector3(), focus = new THREE.Vector3(), local = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), ORIGIN = new THREE.Vector3();
const basis = new THREE.Matrix4(), inverse = new THREE.Matrix4();
