import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { Noise2D } from '../core/noise.js';
import { C } from '../core/color.js';
import { clamp, lerp, smoothstep } from '../core/math.js';
import { WIND_DIR } from '../config.js';
import { TreeGenome } from './TreeGenome.js';
import { MeshBuilder, PRESSED } from './MeshBuilder.js';
import { createSpecies } from './species/index.js';
import { aside } from '../ruins/RuinPlan.js';

/** Texels per tree in the forest's data texture, in the order pack() writes them. */
export const TREE_TEXELS = 6;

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
const SWEEPING = ['disc', 'cap', 'helical', 'drop']; // made of wide curves, on which corners show from kilometres off: tall ones are cut as fine on a phone as anywhere, and there are few of them
const PLAIN = 0.45; // detail at which a tree's room is measured, whatever it is drawn at: that of a phone, for which it costs nothing
const MARKED = [9, 38]; // height in metres at which the drawn marks of floraMarks.js begin, and are at full strength
const COUNT = { grown: 1080, outer: 240, sapling: 2600 };
const GREAT = 0.1;            // share of the trees in the valley that have grown great
/** How many giants stand in the planted land and in the ring of open land around it, and how far apart. These numbers and the others here are the valley's; a smaller region has its share. */
const GIANTS = [['colossus', 7, false, 1000], ['colossus', 5, true, 1100], ['giant', 30, false, 430], ['giant', 18, true, 480]];
const GIANT_FORMS = { colossus: 2, giant: 3 }; // different meshes per species; further giants of a kind wear one of these
const GIANT_SPECIES = { disc: 1.4, brush: 1.2, frond: 1, spindle: 0.7, cap: 0.4 };
const DISC_COURTS = 74;       // stacked-disc trees placed around the stations before the rest
const WAIST = 1.2;            // metres above the ground at which someone on foot meets a tree
/** Species that joined later (`late`) stand only where the others left room, so that nothing that stood before has to move. Numbers as above. */
const LATE = [['giant', 4, 150], ['great', 17, 26], ['grown', 105, 15], ['sapling', 125, 4]], LATE_TALL = [215, 330];
/** Into how many ways of growing the trees of one archetype may part, if their species knows several (`ways`); the rest is a matter of memory. */
const PARTED = { sapling: 6, grown: 3, great: 3, giant: 2, colossus: 2 };
const HEADROOM = 24;          // a crown may reach over a track only above this height
const INSET = 110;            // metres that trees keep from the rim of the planted land
const WIND_YAW = Math.atan2(-WIND_DIR[1], WIND_DIR[0]);

/**
 * Plants one region: which trees stand where, and their meshes. Each tree owns a unique genome; the most dissimilar genomes of
 * each species become geometry archetypes and every tree is drawn from its nearest
 * archetype, then deformed by its own instance genes on the GPU. A tree has one shape,
 * seen from anywhere: far off it is only drawn with fewer of its own vertices, chosen so
 * that nothing moves by as much as a pixel (see MeshBuilder). No scene here; Forest.js draws what comes out.
 */
export class ForestPlan {
  /** @param {import('../ruins/RuinPlan.js').RuinPlan} ruins  @param {number} detail  mesh density 0..1, chosen once per device */
  constructor(field, seed, ruins, detail = 1) {
    this.field = field; this.ruins = ruins; this.detail = detail;
    this.species = createSpecies();
    this.trees = []; this.forms = [];
    this.#plant(seed);
    for (const sp of this.species) if (!sp.late) this.#realise(sp, this.trees.filter((t) => t.species === sp), this.forms);
    this.trees = this.trees.filter((t) => t.form !== undefined);
    this.trees.forEach(rhythm);
  }

  /**
   * Species that came to this world later, planted once everything else stands, the seeds too: from random
   * numbers of their own, on free ground, a few of them where a visit begins.
   * @param {{at:number[]}[]} seeds  what they must keep clear of
   */
  join(seed, seeds) {
    const f = this.field, { region } = f, { taken, claim, nearRuin, tooTall, planted, tree } = this.ground, { x: ox, z: oz } = region.start, aim = region.view.yaw;
    for (const sp of this.species.filter((s) => s.late)) {
      const rng = new RNG(hashSeed(seed, 'late', sp.id, ...region.salt)), mine = [], towers = [];
      for (const [stage, share, room, heights, skew] of sp.sizes ?? LATE) for (let n = 0, tries = 0, most = region.portion(Math.round(share * (sp.crowd ?? 1))); n < most && tries < most * (heights ? 1500 : 260); tries++) {
        const first = n < 3 && (stage === 'great' || stage === 'grown'), a = aim + rng.sign() * rng.range(0.2, 0.62), d = rng.range(170, 620); // the first of these stand in the first view
        const big = stage === 'giant' || stage === 'colossus', elder = heights && stage === 'sapling' && towers.length + mine.length > 0 && rng.chance(0.55) ? rng.pick(mine) : null, near = elder && elder.room + room + rng.range(1, 34); // small ones gather round larger ones, by which one sees how large those are
        const [x, z] = first ? [ox + Math.cos(a) * d, oz + Math.sin(a) * d] : elder ? [elder.site.x + Math.cos(a * 9) * near, elder.site.z + Math.sin(a * 9) * near] : region.anywhere(rng, INSET), tall = heights ? lerp(...heights, rng.next() ** skew) : big ? lerp(...LATE_TALL, rng.next()) : 0;
        const track = f.distToTrack(x, z);
        if (!planted(x, z) || f.isMountain(x, z) || f.distToWater(x, z) < 10 || track < (stage === 'sapling' ? 9 : 22) || (track > 260 && rng.chance(0.8)) || taken(x, z, big && !heights ? 40 : room) || this.ruins.blocked(x, z, 12)) continue;
        const site = this.site(x, z);
        if (site.slope > 0.45 || tooTall(x, z, site.y + (tall || (stage === 'great' ? 170 : 70)))) continue;
        if (big && (Math.hypot(x - ox, z - oz) < tall * 1.4 || towers.some((o) => Math.hypot(o.x - x, o.z - z) < 700))) continue;
        const keep = big ? 60 : stage === 'great' ? 34 : stage === 'grown' ? 24 : 12;
        if (seeds.some((s) => Math.hypot(s.at[0] - x, s.at[2] - z) < keep) || this.trees.some((t) => Math.hypot(t.position.x - x, t.position.z - z) < t.foot + room * 0.5) || (big && nearRuin(x, z, 30))) continue;
        if (big && heights && this.trees.some((t) => t.height > 100 && Math.hypot(t.position.x - x, t.position.z - z) < tall * 0.2 + t.height * 0.15)) continue; // their bodies would meet high up
        const t = tree(sp, site, stage, rng.next() * Math.PI * 2, this.trees.length + mine.length), { tall: range, scale } = STATURE[stage];
        t.room = room;
        if (heights) t.tall = tall; else if (range) t.tall = tall || lerp(...range, rng.next() ** 1.5); else t.size = lerp(...scale, 0.25 + 0.75 * rng.next());
        if (big) towers.push(site);
        if (stage !== 'sapling') claim(x, z, big && !heights ? 40 : room);
        mine.push(t); n++;
      }
      this.#realise(sp, mine, this.forms);
      for (const t of mine) if (t.form !== undefined) { rhythm(t); this.trees.push(t); }
    }
    return this;
  }

  /** Makes way for ruins that have taken their true length: what rooted in them moves to where one can root now, and what they reach is gone. */
  giveWay() {
    const { ruins } = this, gone = new Set(), reached = (t) => { const { x, z } = t.position; return !t.inRuin && (ruins.blocked(x, z, clamp(t.foot * 0.8, 3, 30)) || ruins.roofed(x, z, t.height * 0.95, t.sphere.radius * 0.5)); };
    const fresh = [...ruins.list.map((r) => r.long).filter(Boolean), ...ruins.late], close = this.trees.filter((t) => fresh.some((r) => aside(r, t.position.x, t.position.z) < r.reach + 90 + t.sphere.radius) && !reached(t)), stretched = ruins.stretch();
    for (const { from, to } of stretched) from.forEach((s, i) => {
      const t = this.trees.find((o) => o.inRuin && o.site.x === s.x && o.site.z === s.z), at = to[i];
      if (!t) return;
      if (!at) { gone.add(t); return; }
      const move = new THREE.Vector3(at.x - s.x, at.y - s.y, at.z - s.z);
      t.site = { ...t.site, x: at.x, z: at.z, y: at.y, track: this.field.distToTrack(at.x, at.z) };
      t.position.add(move); t.sphere.center.add(move); t.matrix.setPosition(t.position);
      if (t.stem) t.stem = t.stem.map((v, k) => v + (k % 2 ? move.z : move.x));
    });
    for (const t of close) if (reached(t)) gone.add(t);
    this.trees = this.trees.filter((t) => !gone.has(t));
  }

  site(x, z, groveNoise = 0) {
    const f = this.field, gradient = f.slopeAt(x, z);
    let hub = 0;
    for (const h of f.hubs) hub = Math.max(hub, h.weight * Math.exp(-(((x - h.x) ** 2 + (z - h.z) ** 2) / 260 ** 2)));
    return { x, z, gradient, y: f.heightAt(x, z), elevation: f.heightAt(x, z), slope: Math.min(1, Math.hypot(...gradient)), track: f.distToTrack(x, z), water: f.distToWater(x, z), hub, mountain: f.isMountain(x, z), grove: groveNoise };
  }

  #plant(seed) {
    const f = this.field, { region } = f, { salt } = region, rng = new RNG(hashSeed(seed, 'plant', ...salt)), cell = 40, grid = new Map();
    // Trees stand in the planted land; a few, and giants, in the ring of open land around it, clear of what a region planned earlier may have at the border.
    const planted = (x, z) => region.core(x, z) < -INSET, ring = () => [rng.range(region.x0 + 150, region.x0 + region.w - 150), rng.range(region.z0 + 150, region.z0 + region.d - 150)];
    const groves = this.species.map((sp) => new Noise2D(hashSeed(seed, 'grove', sp.id))), named = (id) => this.species.find((s) => s.id === id);
    const tree = (sp, site, stage, yaw, number = this.trees.length) => ({ species: sp, stage, site, yaw, inRuin: false, size: 1, genome: new TreeGenome(sp, hashSeed(seed, sp.id, stage, number, ...salt), site).ripen(STATURE[stage].age) });
    const facing = (sp) => (sp.windAligned ? WIND_YAW + rng.bell() * 0.35 : rng.next() * Math.PI * 2);
    const add = (sp, site, stage, yaw = facing(sp)) => { const t = tree(sp, site, stage, yaw), { tall, scale } = STATURE[stage]; if (tall) t.tall = tall[0] + (tall[1] - tall[0]) * rng.next() ** 1.5; else t.size = scale[0] + (scale[1] - scale[0]) * rng.next() ** 1.15; this.trees.push(t); return t; };

    // Ground already taken, as circles filed under every cell they touch.
    const cells = (x, z, r, visit) => { for (let j = Math.floor((z - r) / cell); j <= Math.floor((z + r) / cell); j++) for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++) if (visit(i * 4096 + j)) return true; return false; };
    const claim = (x, z, r) => { const o = { x, z, r }; cells(x, z, r, (key) => { grid.has(key) ? grid.get(key).push(o) : grid.set(key, [o]); }); };
    const taken = (x, z, r) => cells(x, z, r, (key) => (grid.get(key) ?? []).some((o) => Math.hypot(o.x - x, o.z - z) < r + o.r));
    const nearRuin = (x, z, r) => this.ruins.list.some((o) => Math.hypot(o.x - x, o.z - z) < r + o.reach);

    // From where visits begin the view to Bukhansan stays open: nothing on that side rises into the ridge.
    const { x: ox, z: oz } = region.start, aim = region.view.yaw;
    const tooTall = (x, z, top) => {
      const d = Math.hypot(x - ox, z - oz), off = Math.abs(Math.atan2(Math.sin(Math.atan2(z - oz, x - ox) - aim), Math.cos(Math.atan2(z - oz, x - ox) - aim)));
      const limit = off < 0.2 ? 0.07 : off < 0.62 ? 0.07 + 0.36 * smoothstep(0.2, 0.62, off) : Infinity;
      return top - 46 > d * limit;
    };

    this.ground = { taken, claim, nearRuin, tooTall, planted, tree };

    // The giants choose first. Each has a mesh of its own and tries spot after spot until its foot fits between the tracks.
    const tall = Object.entries(GIANT_SPECIES).map(([id, w]) => [named(id), w]), weight = tall.reduce((s, t) => s + t[1], 0), elders = [], cuts = new Map();
    for (const [stage, count, outside, gap] of GIANTS) for (let n = 0; n < region.portion(count); n++) {
      let w = rng.next() * weight, k = 0;
      while ((w -= tall[k][1]) > 0) k++;
      const sp = tall[k][0], [low, high] = STATURE[stage].tall, height = low + (high - low) * rng.next();
      let t = null;
      for (let tries = 0; tries < 240; tries++) {
        const [x, z] = outside ? ring() : region.anywhere(rng, INSET);
        if (outside ? region.core(x, z) < 0 || region.yields(x, z, 400) : !planted(x, z)) continue;
        if ( Math.hypot(x - ox, z - oz) < height * 0.9 || tooTall(x, z, height + f.heightAt(x, z))) continue;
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
        if (!planted(a.x, a.z)) continue;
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
    const disc = named('disc'), hubs = f.hubs.filter((h) => planted(h.x, h.z)), courts = region.portion(DISC_COURTS);
    for (let tries = 0, stood = 0; hubs.length && tries < 20000 && stood < courts; tries++) {
      const h = rng.pick(hubs), a = rng.next() * Math.PI * 2, d = 50 + 620 * rng.next() ** 1.1, x = h.x + Math.cos(a) * d, z = h.z + Math.sin(a) * d;
      if (!planted(x, z) || f.distToTrack(x, z) < 34 || f.distToWater(x, z) < 26) continue;
      const site = this.site(x, z);
      if (site.mountain || site.slope > 0.35 || tooTall(x, z, site.y + 85) || taken(x, z, 30) || this.ruins.blocked(x, z, 12) || this.ruins.blocked(x, z, 26)) continue;
      claim(x, z, 30); add(disc, site, 'grown'); stood++;
    }

    // The forest: thick near the paths, thinning out into the open land beyond the planted region.
    const grow = (count, outside) => {
      const most = this.trees.length + count;
      for (let tries = 0; tries < 140000 && this.trees.length < most; tries++) {
        const [x, z] = outside ? ring() : region.anywhere(rng, INSET);
        if (planted(x, z) === outside || (outside && region.yields(x, z, 150))) continue;
        if (f.distToTrack(x, z) > 420 && rng.chance(outside ? 0.3 : 0.75)) continue; // spend detail near the paths
        const site = this.site(x, z);
        let total = 0;
        const w = this.species.map((sp, i) => {
          const s = clamp(sp.suitability({ ...site, grove: groves[i].fbm(x / 190, z / 190, 2) * 1.6 })) * sp.share;
          total += s; return s;
        });
        if (total < 0.02 || !rng.chance(Math.min(1, total * 0.9))) continue;
        let pick = rng.next() * total, k = 0;
        while ((pick -= w[k]) > 0 && k < w.length - 1) k++;
        const sp = this.species[k], great = rng.chance(outside ? GREAT * 2 : GREAT), r = great ? 48 : (site.hub > 0.35 ? 22 : 29) + (sp.id === 'helical' ? 8 : 0);
        if (tooTall(x, z, site.y + (great ? 170 : 60)) || taken(x, z, r) || this.ruins.blocked(x, z, 12) || this.ruins.blocked(x, z, 26)) continue;
        claim(x, z, r); add(sp, site, great ? 'great' : 'grown');
      }
    };
    grow(region.portion(COUNT.grown), false); grow(region.portion(COUNT.outer), true);

    // Saplings: families around older trees, and company for whoever walks the tracks.
    const parents = this.trees.filter((t) => !t.inRuin && !t.species.arcade && t.stage !== 'colossus' && planted(t.site.x, t.site.z)), kinds = this.species.filter((s) => !s.arcade && !s.late);
    const tracks = f.paths.filter((p) => p.points.some((q) => planted(q.x, q.z))), saplings = region.portion(COUNT.sapling), most = this.trees.length + saplings;
    for (let tries = 0; tries < saplings * 6 && this.trees.length < most; tries++) {
      const family = parents.length > 0 && (!tracks.length || rng.chance(0.55)), a = rng.next() * Math.PI * 2;
      const parent = family ? rng.pick(parents) : null, q = family ? parent.site : rng.pick(rng.pick(tracks).points), d = family ? rng.range(9, 52) : q.half + rng.range(3, 28), x = q.x + Math.cos(a) * d, z = q.z + Math.sin(a) * d;
      if (!planted(x, z) || f.distToTrack(x, z) < 8.5 || f.distToWater(x, z) < 7 || f.isMountain(x, z) || this.ruins.blocked(x, z, 4)) continue;
      add(parent?.species ?? rng.pick(kinds), this.site(x, z), 'sapling');
    }
  }

  /**
   * Cut one tree's mesh, as fine as its stature needs. How much room it takes is measured on the same
   * plain cut everywhere: where one fits decides where all others stand, and everyone must share one valley.
   */
  #grow({ species, genome, stage }, way) {
    const cut = (detail, planning = false) => { const mb = new MeshBuilder(); mb.planning = planning; mb.way = way; species.build(genome.genes, genome.rng(1), Math.max(0.1, detail), mb); return mb; };
    const full = STATURE[stage].detail, plain = stage === 'sapling' ? 1 : PLAIN, drawn = stage === 'sapling' || (full > 1 && SWEEPING.includes(species.id)) ? 1 : this.detail, geometry = cut(full * drawn).build();
    if (way) return geometry; // it takes the room of the plain form, which has been measured
    geometry.userData.form = drawn !== plain || species.replanned ? cut(full * plain, true).measure() : { points: geometry.attributes.position.array, hinges: geometry.attributes.aHinge.array, stands: geometry.userData.stands, radius: geometry.userData.radius };
    return geometry;
  }

  /**
   * Pick archetypes by farthest-point sampling in gene space; every tree wears the nearest
   * one for good. Trees of different stature never share one: a giant is not a sapling enlarged.
   */
  #realise(sp, all, forms) {
    if (sp.ways) for (const cut of new Set(all.map((t) => t.cut).filter(Boolean))) { const mine = all.filter((t) => t.cut === cut); this.#dress(sp, mine, cut.genome, cut.geometry, forms); for (const t of mine) delete t.cut; }
    for (const t of all.filter((t) => t.cut)) { t.form = t.cut.form ??= forms.push(t.cut.geometry) - 1; t.layer = sp.layer ?? sp.id; delete t.cut; }
    for (const [stage, { archetypes }] of Object.entries(STATURE)) this.#cast(sp, all.filter((t) => t.stage === stage && t.form === undefined), Math.max(3, Math.round((sp.sizes ? sp.archetypes : archetypes ?? sp.archetypes) * Math.min(1, this.field.region.share * 2))), forms);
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
      if (sp.ways) { this.#dress(sp, mine, genome, geometry, forms); return; }
      for (const t of mine) { if (sp.tints) t.genome.genes.tint = genome.genes.tint; t.form = forms.length; t.layer = sp.layer ?? sp.id; }
      forms.push(geometry);
    });
  }

  /**
   * Trees of one archetype, planted by its plain form `geometry`, part into the ways their species can grow in: each
   * as its place and its own chance would have it, among the few that most of them wish for.
   */
  #dress(sp, trees, genome, geometry, forms) {
    const { stage } = trees[0], { stands: height, radius } = geometry.userData.form ?? geometry.userData, votes = sp.ways.map(() => 0);
    const wish = trees.map((t) => { const rng = t.genome.rng(5), w = sp.wishes(t.site).map((v) => v / -Math.log(rng.range(1e-6, 1 - 1e-6))); votes[w.indexOf(Math.max(...w))]++; return w; });
    const offered = votes.map((v, i) => [v, i]).filter(([v]) => v).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, PARTED[stage]).map(([, i]) => i), made = new Map();
    trees.forEach((t, n) => {
      const way = offered.reduce((a, b) => (wish[n][b] > wish[n][a] ? b : a));
      if (!made.has(way)) { const traits = sp.traits?.(sp.ways[way], genome.rng(20 + way)) ?? null, cut = way || traits ? this.#grow({ species: sp, genome, stage }, { name: sp.ways[way], seed: () => genome.rng(4), height, radius, traits }) : geometry; made.set(way, { cut, form: forms.push(cut) - 1 }); }
      const { cut, form } = made.get(way);
      t.form = form; t.layer = sp.layer ?? sp.id; t.way = sp.ways[way];
      if (cut !== geometry) t.stem = t.foot > 1.5 ? slice(cut, ...t.waist, t) : null;
    });
    delete geometry.userData.form;
    if (made.get(0)?.cut !== geometry) geometry.dispose();
  }

  /** Fit a tree onto the terrain; false if it would block a track. */
  #settle(tree, archetype, geometry) {
    const { genes: g } = tree.genome, { site } = tree, sp = tree.species, f = this.field, a = archetype.genes, { stands: height, radius } = geometry.userData.form;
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
    tree.waist = [(site.y + WAIST - tree.position.y) / sy, size];
    tree.stem = tree.foot > 1.5 ? slice(geometry, ...tree.waist, tree) : null;
    tree.gene = [g.torsion, g.lean * height, rng.range(0, 6.28), sp.shading.sway];
    const w = clamp(g.warmth, -1, 1), v = rng.range(0.93, 1.07);
    tree.tint = [v, v * (1 + 0.13 * w), v * (1 - 0.08 * w), g.pallor];
    tree.sphere = new THREE.Sphere(tree.position.clone().setY(tree.position.y + tree.height / 2), Math.hypot(radius * size, tree.height / 2) * 1.15 + 4 * Math.min(1, size));
    return true;
  }

  /** Everything needed to draw the trees and to move among them, as plain data. A tree's number is its place in the list. */
  pack() {
    const { trees } = this, data = new Float32Array(trees.length * TREE_TEXELS * 4);
    const forms = this.forms.map((g) => ({ levels: g.userData.levels, index: Uint32Array.from(g.index.array), attributes: Object.entries(g.attributes).map(([name, a]) => ({ name, size: a.itemSize, array: a.array })) }));
    const list = trees.map((t, id) => {
      data.set(treeRow(t), id * TREE_TEXELS * 4);
      const { position: p, sphere: { center: c, radius }, species: sp } = t;
      return {
        form: t.form, layer: t.layer, species: { id: sp.id, arcade: !!sp.arcade }, stage: t.stage, inRuin: t.inRuin, foot: t.foot, height: t.height, stem: t.stem, phase: t.phase, period: t.period, track: t.site.track,
        position: [p.x, p.y, p.z], sphere: [c.x, c.y, c.z, radius], matrix: Float32Array.from(t.matrix.elements), light: poolColor(t),
      };
    });
    return { forms, data, list };
  }
}

/** What the shader has to know of one tree, in TREE_TEXELS texels: floraMaterial.js reads them in this order. */
export function treeRow(t) {
  const { shading: s, motion: m } = t.species, tone = C(t.species.tints ? signature(t) : t.species.swatch), peak = Math.max(tone.r, tone.g, tone.b);
  return [
    ...t.gene, ...t.tint,
    ...[tone.r, tone.g, tone.b].map((v) => Math.max(0, v) / peak), s.night ?? 1,
    s.streak ?? 0.1, s.glow ?? 0.2, s.fill ?? 0.06, s.marks && t.height > MARKED[0] ? s.marks + 0.05 + 0.4 * smoothstep(...MARKED, t.height) : 0, // kind of marks, with their strength as the fraction
    m.twist ?? 0, m.pulse ?? 0, m.coil ?? 0, m.sweep ?? 0,
    t.phase, t.period, t.tempo, Math.max(1, t.size ** 0.7), // giants carry finer brush marks for their size
  ];
}

/** Every tree has its own slow breath of light. */
const rhythm = (t) => { const rng = t.genome.rng(3); t.phase = rng.next(); t.period = rng.range(4, 10); };

/** Discs come in three glazes; everything else spills its species colour. */
const DISC_TINTS = ['#ff9bb4', '#e9dcff', '#7fe6f2'];
/** The colour a tree is known by, as seen on screen. */
export const signature = ({ species: sp, genome }) => (sp.id === 'disc' ? DISC_TINTS[genome.genes.tint] : sp.tints?.[genome.genes.tint] ?? sp.swatch);
export const poolColor = (tree) => { const c = C(signature(tree), 0.7); return [c.r, c.g, c.b].map((v) => Math.max(0, v)); };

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
