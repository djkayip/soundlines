import * as THREE from 'three';
import { FOG_DENSITY, WORLD } from './config.js';
import { beyond, clamp, smoothstep } from './core/math.js';
import { quality } from './core/quality.js';
import { shared } from './core/uniforms.js';
import { HeightField } from './terrain/HeightField.js';
import { Terrain } from './terrain/Terrain.js';
import { Soundlines } from './terrain/Soundlines.js';
import { Rocks } from './terrain/Rocks.js';
import { Ruins } from './ruins/Ruins.js';
import { Forest, within } from './flora/Forest.js';
import { Undergrowth } from './flora/Undergrowth.js';
import { DayCycle } from './atmosphere/DayCycle.js';
import { GlowField } from './atmosphere/GlowField.js';
import { SkyDome } from './atmosphere/SkyDome.js';
import { RingClouds } from './atmosphere/RingClouds.js';
import { WindStreams } from './atmosphere/WindStreams.js';
import { Creatures } from './atmosphere/Creatures.js';
import { SeedSystem } from './seeds/SeedSystem.js';
import { Company } from './company/Company.js';

const SHADOW_HALF = 200;

/** Scene assembly. Geography is built once, ruins per threshold and ruin seed, everything alive per seed. */
export class World {
  constructor(dataset) {
    this.buildings = dataset.buildings;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xffffff, FOG_DENSITY);
    this.field = new HeightField(dataset);
    this.terrain = new Terrain(this.field);
    this.lines = new Soundlines(this.field);
    this.scene.add(still(this.terrain), still(this.lines));
    this.visibility = new Map();
    this.gathered = new Set(); // ids of the seeds collected in this visit, in whichever world
    this.harvest = 0;          // and how many: new ones grow back while others are here
    this.time = 0;

    this.sun = new THREE.DirectionalLight(0xffffff, 1); // the moon too, after dark
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(quality.shadowMap);
    Object.assign(this.sun.shadow.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 10, far: 4200 });
    this.sun.shadow.bias = -0.00028; this.sun.shadow.normalBias = 0.35; this.sun.shadow.intensity = 0.92; this.sun.shadow.radius = 2;
    const hemisphere = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
    this.scene.add(this.sun, this.sun.target, hemisphere);
    this.glow = new GlowField();
    this.cycle = new DayCycle({ light: this.sun, hemisphere, fog: this.scene.fog });
    this.company = new Company(this); // other visitors
    this.company.onMove = (slot, at, strength) => { if (!this.poolsStale) this.glow.move(this.treePools + this.seeds.list.length + slot, at.x, at.z, strength); };
    this.cycle.common = () => this.company.hour;
    this.scene.add(still(this.company));
  }

  /**
   * Raise the ruins, off the main thread. The old ones stay up until the new ones are
   * ready. The living layers grow around them, so follow with regenerate(). Resolves to
   * false if a later call has overtaken this one.
   */
  async raiseRuins(options = {}, onProgress) {
    const turn = (this.turn = (this.turn ?? 0) + 1), { threshold, seed, style, decay } = this.plan ?? {};
    this.plan = { threshold, seed, style, ...options, decay: { ...decay, ...options.decay } };
    const ruins = new Ruins(this.buildings, this.field, { ...this.plan, detail: quality.detail });
    const stands = await ruins.raise((n, of) => { if (turn === this.turn) onProgress?.(n, of); return turn === this.turn; });
    if (!stands || turn !== this.turn) { ruins.dispose(); return false; }
    if (this.ruins) { this.scene.remove(this.ruins); this.ruins.dispose(); }
    this.ruins = ruins;
    this.scene.add(still(ruins));
    return true;
  }

  /** What a camera must stay above: terrain, or solid masonry standing on it. */
  surfaceAt(x, z, y) { return Math.max(this.field.heightAt(x, z), this.ruins.solidAt(x, z, y, solid).over); }

  /** What a camera at height `y` must stay below: the underside of a wing, or nothing. */
  soffitAt(x, z, y) { return this.ruins.solidAt(x, z, y, solid).under; }

  /** Everything tall enough to block a view: centre, radius and top. */
  landmarks() {
    return [...this.forest.trees.filter((t) => t.sphere.radius > 14).map(({ sphere: { center: c, radius: r } }) => ({ x: c.x, z: c.z, r: r * 0.7, top: c.y + r * 0.8 })), ...this.ruins.list.map((r) => ({ x: r.x, z: r.z, r: r.reach, top: r.ground + r.genome.H }))];
  }

  /**
   * The nearest place to (x, z) where one can stand: not in a trunk, not in masonry. Of two much alike it takes the one
   * nearer to `near`, so that one is not led to and fro.
   */
  openAt(x, z, near = { x, z }) {
    const trees = this.forest.trees.filter((t) => Math.hypot(t.position.x - x, t.position.z - z) < t.foot + 90 && t.stem?.length);
    const shut = (px, pz) => trees.some((t) => Math.hypot(t.position.x - px, t.position.z - pz) < t.foot + 3 && within(t.stem, px, pz, 2, t.species.arcade)) || (beyond(px, pz, WORLD) < -20 && this.ruins.blocked(px, pz, 2));
    if (!shut(x, z)) return { x, z };
    let best = { x, z }, least = Infinity;
    for (let r = 2; r < 260 && r < least; r *= r < 20 ? 1.25 : 1.12) for (let i = 0, n = r < 20 ? 24 : 48; i < n; i++) { // out of the widest trunk too
      const px = x + Math.cos((i / n) * 6.2832) * r, pz = z + Math.sin((i / n) * 6.2832) * r, cost = r + 0.5 * Math.hypot(px - near.x, pz - near.z);
      if (cost < least && !shut(px, pz)) { least = cost; best = { x: px, z: pz }; }
    }
    return best;
  }

  regenerate(seed = this.seed) {
    for (const o of [this.forest, this.undergrowth, this.rocks, this.rings, this.wind, this.creatures, this.seeds, this.sky]) {
      if (!o) continue;
      this.scene.remove(o);
      o.dispose ? o.dispose() : (o.geometry.dispose(), o.material.dispose());
    }
    this.seed = seed;
    this.forest = new Forest(this.field, seed, this.ruins, quality.detail);
    this.forest.onChange = () => { this.poolsStale = true; };
    this.poolsStale = true;
    this.undergrowth = new Undergrowth(this.field, this.forest.trees, seed, this.ruins);
    this.rocks = new Rocks(this.field, seed, this.ruins);
    this.sky = new SkyDome(seed);
    this.rings = new RingClouds(seed, this.field);
    this.wind = new WindStreams(seed, this.forest.trees, this.field, (x, z) => this.surfaceAt(x, z, 1e4));
    this.creatures = new Creatures(seed, this.field, (x, z) => this.surfaceAt(x, z, 1e4));
    this.seeds = new SeedSystem({ seed, trees: this.forest.trees, field: this.field, ruins: this.ruins, gathered: this.gathered, surface: (x, z, y) => this.surfaceAt(x, z, y) });
    this.seeds.onMove = (i, at, strength) => { if (!this.poolsStale) this.glow.move(this.treePools + i, at.x, at.z, strength); }; // its light goes with it
    this.seeds.onCollect = (s, i) => { this.harvest++; this.company.gathered(i); this.onCollect?.(s); };
    this.company.adopt(this.seeds);
    this.scene.add(this.sky, this.forest, this.undergrowth, this.rocks, this.rings, this.wind, this.creatures, this.seeds);
    for (const layer of [this.sky, this.forest, this.undergrowth, this.rocks, this.rings, this.wind, this.creatures, this.seeds]) still(layer);
    for (const [layer, on] of this.visibility) this.setLayer(layer, on);
  }

  /** Call each frame before the scene: asks for new shadows, and draws the light the trees cast. */
  castLight(renderer) {
    const beat = this.beat = (this.beat ?? -1) + 1;
    renderer.shadowMap.needsUpdate = true;
    if (this.poolsStale) { const trees = this.forest.pools(); this.treePools = trees.length; const loose = [...this.seeds.pools(), ...this.company.pools()]; this.glow.setPools([...trees, ...loose]); this.glow.loosen(trees.length, loose.length); this.poolsStale = false; } else if (beat % quality.glowEvery) return;
    this.glow.render(renderer);
  }

  setLayer(layer, on) {
    this.visibility.set(layer, on);
    const target = { ...this.lines.kinds, mountains: this.terrain.mountains, undergrowth: this.undergrowth, rings: this.rings, wind: this.wind, creatures: this.creatures, seeds: this.seeds, company: this.company }[layer];
    if (layer === 'ruins') { this.ruins.visible = this.undergrowth.terraces.visible = on; this.forest.setVisible('ruins', on); } else if (target) target.visible = on; else this.forest.setVisible(layer, on);
  }

  /** @param {number} elapsed  real seconds since the last frame; `dt` is capped for animation  @param {number} boost  how far in turbo the visitor is, 0..1 */
  update(dt, camera, elapsed = dt, boost = 0) {
    camera.updateMatrixWorld(); // the layers below choose what to draw from it
    const all = this.company.time, gap = all === null ? dt : all - this.time; // gliders and trees move alike for everyone
    this.time += Math.abs(gap) > 1.5 && dt > 0 ? gap : clamp(gap, dt * 0.7, dt * 1.3);
    this.cycle.update(elapsed);
    this.rings.material.emissive.copy(this.cycle.ring);
    shared.uTime.value = this.time;
    this.undergrowth.update(camera); this.rocks.update(camera);
    this.rings.update(this.time, camera);
    this.wind.update(dt, camera);
    this.creatures.update(this.time, camera);
    this.company.lead(dt);
    this.seeds.update(dt, this.time, camera);
    this.company.update(dt, camera, boost);

    // Thin the haze with altitude so the valley stays saturated from the air.
    const height = camera.position.y - this.field.heightAt(camera.position.x, camera.position.z);
    shared.uFogDensity.value = this.scene.fog.density = FOG_DENSITY * (1 - 0.4 * smoothstep(60, 700, height)) * (1 + 0.9 * shared.uMist.value);

    // The shadow box grows as the view opens up from the air.
    const half = SHADOW_HALF * (1 + 2.2 * smoothstep(30, 220, height)), box = this.sun.shadow.camera;
    if (Math.abs(half - box.right) > 4) { box.left = box.bottom = -half; box.right = box.top = half; box.updateProjectionMatrix(); }
    this.forest.fog = this.lines.fog = shared.uFogDensity.value;
    this.terrain.update(camera);

    // It rides ahead of the camera, snapped to texels to stop shimmer.
    camera.getWorldDirection(fwd).setY(0).normalize();
    focus.copy(camera.position).addScaledVector(fwd, box.right * 0.62);
    focus.y = this.field.heightAt(focus.x, focus.z);
    const texel = (box.right * 2) / quality.shadowMap;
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
