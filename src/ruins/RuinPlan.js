import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { CELL, RUINS, SUN_DIR } from '../config.js';
import { AGES, aged, settling } from './decay.js';
import { LATER, STYLES, assemble, ruinGenome, stance, suits } from './sculpt.js';
import { selectSites } from './siteSelection.js';

const LINE_MARGIN = 16;     // ground-level clearance from roads, rail and streams
const HEADROOM = 11;        // least gap under a wing that can be flown through
const OVERHEAD = 24;        // masonry may pass over a line only above this height
const ATTEMPTS = 2;         // designs tried per style before the next style gets its turn
const GRID = 6;             // spacing of the ground samples handed to the sculptor
const NONE = -32768;          // in the rasters: no masonry here
const TALL = 0.05;            // metres to one step of them
const ASIDE = [[0, 0], ...[10, 20, 30].flatMap((r) => Array.from({ length: 8 }, (_, a) => [Math.cos(a * 0.7854) * r, Math.sin(a * 0.7854) * r]))]; // where else a landmark may stand

/** How far a place is from the middle of a ruin; of a very long one (`arm`), from its middle line. */
export const aside = ({ x, z, arm }, px, pz) => {
  const t = arm ? Math.max(-1, Math.min(1, ((px - x) * arm[0] + (pz - z) * arm[1]) / (arm[0] ** 2 + arm[1] ** 2))) : 0;
  return arm ? Math.hypot(x + arm[0] * t - px, z + arm[1] * t - pz) : Math.hypot(x - px, z - pz);
};

/** What the ruins of a region occupy, for whoever plants, walks or flies there. Plain data, on both sides of the worker. */
export class Occupied {
  /** @param {import('../terrain/Patch.js').Patch} field */
  constructor(field, data) {
    this.field = field; this.region = field.region; this.n = field.nx;
    const cells = field.nx * field.nz;
    Object.assign(this, data ?? { tops: new Int16Array(cells).fill(NONE), lows: new Int16Array(cells).fill(NONE), near: new Uint8Array(cells) }); // highest and lowest masonry per cell, and the cells with masonry in or next to them
  }

  index(x, z) { return Math.round((z - this.region.z0) / CELL) * this.n + Math.round((x - this.region.x0) / CELL); }
  top(k) { const v = this.tops[k]; return v === NONE ? -Infinity : v * TALL; }
  low(k) { const v = this.lows[k]; return v === NONE ? Infinity : v * TALL; }

  /** Marks what the points of a cut ruin touch. */
  occupy(pts, { elements: e }) {
    for (let i = 0; i < pts.length; i += 3) {
      const a = pts[i], b = pts[i + 1], c = pts[i + 2], h = Math.round((e[1] * a + e[5] * b + e[9] * c + e[13]) / TALL);
      const k = this.index(e[0] * a + e[4] * b + e[8] * c + e[12], e[2] * a + e[6] * b + e[10] * c + e[14]);
      if (this.tops[k] === NONE) this.tops[k] = this.lows[k] = h; else if (h > this.tops[k]) this.tops[k] = h; else if (h < this.lows[k]) this.lows[k] = h;
      this.near[k] = this.near[k + 1] = this.near[k - 1] = this.near[k + this.n] = this.near[k - this.n] = 1;
    }
  }

  /** Masonry standing on the ground here (a wing high overhead does not count). */
  blocked(x, z, margin = 0) {
    const f = this.field, hit = (px, pz) => { const k = this.index(px, pz), g = f.heightAt(px, pz); return this.top(k) > g + 0.4 && this.low(k) < g + 9; };
    if (hit(x, z)) return true;
    if (margin) for (let a = 0; a < 8; a++) if (hit(x + Math.cos(a * 0.785) * margin, z + Math.sin(a * 0.785) * margin)) return true;
    return false;
  }

  /** Masonry overhead that something `tall` standing here, `wide` across its crown, would grow into. */
  roofed(x, z, tall, wide) {
    const f = this.field, hit = (px, pz) => { const k = this.index(px, pz), gap = this.low(k) - f.heightAt(px, pz); return gap >= 9 && gap < tall; };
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
    if (this.region.land(x, z) > -CELL * 2) return out;
    const k = this.index(x, z);
    if (this.near[k] === 0) return out;
    const ground = this.field.heightAt(x, z);
    for (const d of [0, 1, -1, this.n, -this.n]) {
      const top = this.top(k + d), low = this.low(k + d);
      if (top === -Infinity) continue;
      if (low < ground + HEADROOM || y > (top + low) / 2) out.over = Math.max(out.over, top); else out.under = Math.min(out.under, low);
    }
    // Between a wing and a wall there may be no room: then the only way is over.
    if (out.under < out.over + HEADROOM) { for (const d of [0, 1, -1, this.n, -this.n]) out.over = Math.max(out.over, this.top(k + d)); out.under = Infinity; }
    return out;
  }
}

/**
 * Chooses the ruins of one region, stands them on the terrain and records what they occupy, so that trees, shards
 * and the flight cushion can respond to them. Positions come from the intact designs, so no amount of decay ever
 * moves a ruin. Cutting the stone is left to others: `jobs()` says what is to be cut, and `settle()` takes in what was
 * measured on the cuts. No scene here; Ruins.js draws them.
 */
export class RuinPlan extends Occupied {
  /** @param {{threshold:number, seed:number, style:string, decay:object}} o  style: 'mixed' or one of STYLES */
  constructor(buildings, field, { threshold, seed, style, decay }) {
    super(field);
    Object.assign(this, { threshold, seed, style, decay });
    this.sockets = []; this.ages = Object.fromEntries(STYLES.map((s) => [s, { left: [], fate: new RNG(hashSeed(seed, ...field.region.salt, 'ages', ...(LATER.includes(s) ? [] : [s]))) }]));
    const { sites, limit, landmarks = [], stats } = selectSites(buildings, field, { threshold, seed });
    this.list = [];
    // Two counts of what stands, for two choices at every site: among the first styles only, and among all of them.
    this.first = Object.fromEntries(STYLES.filter((s) => !LATER.includes(s)).map((s) => [s, 0])); this.all = Object.fromEntries(STYLES.map((s) => [s, 0]));
    for (const site of sites) {
      if (this.list.length >= limit) break;
      this.#place(site);
    }
    for (const r of this.list) r.long = this.#long(r);
    this.late = style === 'mixed' ? landmarks.filter((site) => !this.list.some((r) => r.site.id === site.id)).map((site) => this.#late(site)).filter(Boolean) : [];
    this.stats = { ...stats, standing: this.list.length };
  }

  /** What is to be cut. Last come the landmarks once more in common size (`draft`): only their points are wanted, see `stretch`. */
  jobs() { return [...[...this.list.map((r) => r.long ?? r), ...this.late].map((r) => this.#job(r)), ...this.list.filter((r) => r.long).map((r) => ({ ...this.#job(r), draft: true }))]; }

  /** @param {Float32Array[]} points  on the surface of each ruin, in the order of the jobs */
  settle(points) {
    let draft = this.list.length + this.late.length; this.points = points;
    this.list.forEach((r, i) => this.occupy(points[r.long ? draft++ : i], r.matrix));
    this.list.forEach((r) => this.#findSockets(r));
  }

  /**
   * A landmark (RUINS.landmarks) gets a ruin as large as itself. All the world is planned round one of common size
   * first, and only then it takes its true length, so that no other ruin, tree or seed stands elsewhere for it; those it
   * reaches make way.
   * @returns {{from:object[], to:object[]}[]}  where plants could root in each of them before, and where now
   */
  stretch() {
    const grown = this.list.filter((r) => r.long), { points } = this; this.points = null;
    if (!grown.length && !this.late.length) return [];
    const rooted = grown.map((r) => this.sockets.filter((s) => s.ruin === r));
    this.list = [...this.list.map((r) => r.long ?? r), ...this.late]; this.sockets = [];
    this.tops.fill(NONE); this.lows.fill(NONE); this.near.fill(0);
    this.list.forEach((r, i) => this.occupy(points[i], r.matrix));
    this.list.forEach((r) => this.#findSockets(r));
    return grown.map((r, i) => ({ from: rooted[i], to: this.sockets.filter((s) => s.ruin === r.long) }));
  }

  /** What is needed to draw them and to move among them. */
  pack() {
    const { tops, lows, near, stats } = this;
    return { stats, occupied: { tops, lows, near }, list: this.list.map(({ genome: { style, seed, shade, H }, decay, x, z, reach, arm, ground, matrix }) => ({ style, seed, shade, decay, tall: H, x, z, reach, arm, ground, matrix: Float32Array.from(matrix.elements) })) };
  }

  #place(site) {
    const reach = Math.hypot(site.length, site.width) * 0.42;
    const crowded = (x, z) => this.list.some((o) => Math.hypot(o.x - x, o.z - z) < reach + o.reach + RUINS.gap);
    if (crowded(site.x, site.z)) return;
    const rng = new RNG(hashSeed(this.seed, site.id, 'style')), fancy = Object.fromEntries(STYLES.map((s) => [s, suits(site, s) * rng.range(0.7, 1.3)]));
    // The style that suits the site best, held back a little by how often it already stands.
    const order = (tally) => { const least = Math.min(...Object.values(tally)); return Object.keys(tally).map((s) => [s, fancy[s] / (1 + 0.3 * (tally[s] - least))]).sort((a, b) => b[1] - a[1]).map((s) => s[0]); };
    const designs = new Map();
    for (const [x, z] of this.#spots(site)) {
      if (crowded(x, z)) continue;
      const ground = this.#level(site, x, z);
      const fit = (styles) => {
        for (const style of styles) for (let salt = 0; salt < ATTEMPTS * (styles.length > 1 ? 1 : 3); salt++) {
          // Facing the other way often clears a line that the first heading blocks.
          for (const turn of [0, Math.PI]) {
            const yaw = site.yaw + turn, lit = style === 'cluster', key = style + salt + (lit ? turn : ''); // a tower is planned by where the sun stands, so it is another one when turned
            if (!designs.has(key)) { const genome = ruinGenome(site, this.seed, salt, style); if (lit) genome.sun = Math.atan2(SUN_DIR[2], SUN_DIR[0]) + yaw; designs.set(key, { genome, feet: stance(assemble(genome), [3, 11, 19]) }); }
            const { genome, feet } = designs.get(key);
            if (this.#clear(feet, x, ground, z, yaw)) return { genome, yaw };
          }
        }
      };
      const found = this.style === 'mixed' ? this.#settled(fit, order) : fit([this.style]);
      if (found) this.#stand(site, found, x, z, reach, ground);
      return; // one clear spot is enough; if no form fits there, leave the valley open
    }
  }

  /**
   * A style added later takes the places of some that stood before and leaves every other ruin as it was. So the first
   * styles are dealt out as if it did not exist, and it stands where it is chosen once it may compete.
   */
  #settled(fit, order) {
    const before = fit(order(this.first));
    if (!before) return undefined;
    const now = fit(order(this.all));
    this.first[before.genome.style]++; this.all[now.genome.style]++;
    return LATER.includes(now.genome.style) ? now : before;
  }

  /** Ruins have come down by different amounts. Within each style all ages are dealt out before one comes again. */
  #age({ style }) {
    const a = this.ages[style]; if (!a.left.length) a.left = [...AGES];
    return a.left.splice(a.fate.int(0, a.left.length - 1), 1)[0];
  }

  #stand(site, { genome, yaw }, x, z, reach, ground) {
    this.list.push(this.#set(site, { genome, yaw }, aged(this.decay, this.#age(genome)), x, z, reach, ground));
  }

  #set(site, { genome, yaw }, decay, x, z, reach, ground, arm = null) {
    const { sink, tilt } = settling(genome, decay), axis = new THREE.Vector3(Math.cos(genome.lean), 0, Math.sin(genome.lean));
    const matrix = new THREE.Matrix4().makeRotationY(yaw).multiply(new THREE.Matrix4().makeRotationAxis(axis, tilt)).setPosition(x, ground - sink, z);
    return { site, genome, decay, x, z, yaw, reach, arm, ground, matrix };
  }

  /** The same ruin as large as its building, if its form flows along the ground and there is room. */
  #long({ site, genome: g, decay, x, z, yaw, reach }) {
    const { full } = site;
    if (!full || g.style !== 'sweep') return null;
    return this.#fit(site, (k) => ({ ...g, L: full.length * k, W: full.width * k, H: g.H * full.rise }), decay, x, z, yaw, reach);
  }

  /** A landmark that got no ruin when they were dealt out. */
  #late(site) {
    const { style, age, high, hill } = RUINS.landmarks[site.id], { full, x, z, yaw } = site, reach = Math.hypot(site.length, site.width) * 0.42, decay = { ...aged(this.decay, age), ...(hill && { burial: 0 }) }; // the valley's earth does not drift up a hill
    for (let salt = 0; salt < 3; salt++) for (const turn of [0, Math.PI]) {
      const found = this.#fit(site, (k) => ({ ...ruinGenome(site, this.seed, salt, style), sun: Math.atan2(SUN_DIR[2], SUN_DIR[0]) + yaw + turn, L: full.length * k, W: full.width * k, H: high }), decay, x, z, yaw + turn, reach);
      if (found) return found;
    }
    return null;
  }

  /** True size at the true place if possible, else a little smaller or a few steps aside. */
  #fit(site, drawn, decay, x0, z0, yaw, reach) {
    const { hill } = RUINS.landmarks[site.id];
    for (const k of [1, 0.95, 0.9, 0.85, 0.8]) {
      const genome = drawn(k), half = Math.max(0, genome.L - site.length) / 2, arm = [Math.cos(yaw) * half, -Math.sin(yaw) * half], feet = stance(assemble(genome), [3, 11, 19]);
      for (const [dx, dz] of ASIDE) {
        const x = x0 + dx, z = z0 + dz, ground = this.#level({ length: genome.L, width: genome.W, yaw }, x, z, hill);
        if (this.list.some((o) => o.site !== site && aside({ x, z, arm }, o.x, o.z) < reach + o.reach) || !this.#clear(feet, x, ground, z, yaw, hill ? 0.55 : undefined)) continue;
        return this.#set(site, { genome, yaw }, decay, x, z, reach, ground, arm);
      }
    }
    return null;
  }

  /** Everything the sculptor needs, as plain data: the genome, the decay and the lie of the land in the ruin's own frame. */
  #job({ genome, decay, matrix, x, z, reach, arm }) {
    const m = 34 + genome.H * 0.5, x0 = -genome.L / 2 - m, z0 = -genome.W / 2 - m, nx = Math.ceil((-2 * x0) / GRID) + 1, nz = Math.ceil((-2 * z0) / GRID) + 1;
    const ground = new Float32Array(nx * nz), room = new Float32Array(nx * nz), p = new THREE.Vector3(), f = this.field, up = matrix.elements[5];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      p.set(x0 + i * GRID, 0, z0 + j * GRID).applyMatrix4(matrix);
      ground[j * nx + i] = (f.heightAt(p.x, p.z) - p.y) / up;
      room[j * nx + i] = Math.max(0, Math.min(f.distToTrack(p.x, p.z), f.distToWater(p.x, p.z)) - LINE_MARGIN + 2);
    }
    const grid = (data) => ({ x0, z0, step: GRID, nx, nz, data });
    // Trees and seeds are planted round what is measured, so that is done alike on every device: everyone must share one valley.
    return { genome, x, z, reach, arm, decay, ground: grid(ground), room: grid(room), voxel: 2.2 * (genome.style === 'shell' ? 0.86 : 1), tolerance: 0.2, steps: [1.5, 2.2, 4.5, 9] };
  }

  /** Level to build at: the mean of the ground below; on a `hill` low enough for the side towards the valley to stand on it. */
  #level({ yaw, length, width }, x, z, hill = false) {
    const c = Math.cos(yaw), s = Math.sin(yaw), all = []; let sum = 0;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const u = (i / 5) * length, v = (j / 5) * width, h = this.field.heightAt(x + u * c + v * s, z - u * s + v * c); sum += h; all.push(h); }
    return hill ? all.sort((a, b) => a - b)[4] : sum / 25;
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

  #clear(pts, x, y, z, yaw, into = 0.04) {
    const c = Math.cos(yaw), s = Math.sin(yaw), f = this.field; let buried = 0;
    for (let i = 0; i < pts.length; i += 3) {
      const px = x + pts[i] * c + pts[i + 2] * s, pz = z - pts[i] * s + pts[i + 2] * c, d = Math.min(f.distToTrack(px, pz), f.distToWater(px, pz));
      if (d < LINE_MARGIN) { const h = y + pts[i + 1] - f.heightAt(px, pz); if (h > -1 && h < OVERHEAD) return false; }
      if (f.heightAt(px, pz) > y + 7) buried++; // a ridge standing in the way of the stairs or the mouth
    }
    return buried * 3 < pts.length * into;
  }

  /**
   * Where life gets back in: open pockets enclosed by masonry, and level terraces
   * under open sky. The forest and the undergrowth plant these.
   */
  #findSockets(ruin) {
    const rng = new RNG(hashSeed(ruin.genome.seed, 'sockets')), f = this.field, R = ruin.site.length * 0.62, arm = ruin.arm ?? [0, 0], found = [];
    const around = Array.from({ length: 8 }, (_, a) => [Math.round(Math.cos(a * 0.785) * CELL * 1.4), Math.round(Math.sin(a * 0.785) * CELL * 1.4)]);
    for (let tries = 0; tries < 420; tries++) {
      const a = rng.next() * 6.283, r = Math.sqrt(rng.next()) * R, t = ((tries * 0.618) % 1) * 2 - 1, x = ruin.x + arm[0] * t + Math.cos(a) * r, z = ruin.z + arm[1] * t + Math.sin(a) * r;
      if (Math.min(f.distToTrack(x, z), f.distToWater(x, z)) < LINE_MARGIN) continue;
      const g = f.heightAt(x, z), k = this.index(x, z), top = this.top(k);
      const ring = around.map(([dx, dz]) => this.top(this.index(x + dx, z + dz)));
      if (!this.blocked(x, z)) {
        const walls = around.filter(([dx, dz]) => [1, 2, 3].some((m) => this.top(this.index(x + dx * m, z + dz * m)) > g + 7)).length;
        if (walls >= 3 && this.low(k) > g + 26) found.push({ x, z, y: g, kind: 'crevice', score: walls + rng.next(), ruin });
      } else if (top > g + 2.5 && top < g + ruin.site.height * 0.5 && ring.every((h) => Math.abs(h - top) < 1.6)) {
        found.push({ x, z, y: top, kind: 'terrace', score: 3 + rng.next() * 3, ruin });
      }
    }
    const kept = [], most = Math.round(9 * ruin.decay.overgrowth), each = Math.ceil(most * 0.6);
    for (const s of found.sort((p, q) => q.score - p.score)) {
      if (kept.length >= most) break;
      if (kept.filter((o) => o.kind === s.kind).length < each && kept.every((o) => Math.hypot(o.x - s.x, o.z - s.z) > 17)) kept.push(s);
    }
    this.sockets.push(...kept);
  }
}
