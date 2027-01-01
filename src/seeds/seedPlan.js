import { Vector3 } from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { lonLatToWorld } from '../data/projection.js';
import { signature } from '../flora/ForestPlan.js';
import { merge } from './sowing.js';

/** Chooses where the seeds of one region hover: some within the first view of a visit, the others spread over the land, each species with its share. */
export function scatterSeeds(seed, trees, field, ruins) {
  const { region } = field, { count, home, first } = region.seeds, rng = new RNG(hashSeed(seed, 'seeds', ...region.salt)), { x: ox, z: oz } = region.start, aim = region.view.yaw;
  const hosts = trees.filter((t) => !t.inRuin && !t.species.arcade && t.height > 14 && t.height < 220 && t.site.track < 75 && region.core(t.site.x, t.site.z) < -60);
  for (let i = hosts.length - 1; i > 0; i--) { const k = rng.int(0, i); [hosts[i], hosts[k]] = [hosts[k], hosts[i]]; }
  const near = hosts.filter(({ site: s }) => { const d = Math.hypot(s.x - ox, s.z - oz), off = Math.atan2(s.z - oz, s.x - ox) - aim; return d > 110 && d < 900 && Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.75; });
  const found = [], kinds = new Map(), kindsMost = Math.ceil(count / new Set(hosts.map((t) => t.species.id)).size * 1.4);
  const sow = (from, until, gap) => { for (const t of from) {
    if (found.length >= until) return;
    const kind = t.species.id;
    if ((kinds.get(kind) ?? 0) >= kindsMost || found.some((s) => s.tree === t || Math.hypot(s.at.x - t.site.x, s.at.z - t.site.z) < gap)) continue;
    const at = beside(t, trees, field, ruins, rng);
    if (at) { found.push({ tree: t, at }); kinds.set(kind, (kinds.get(kind) ?? 0) + 1); }
  } };
  const fixed = region.always ?? [], rest = count - fixed.reduce((n, f) => n + f.count, 0);
  sow(near, home, 120);
  for (const gap of [520, 420, 320, 200]) sow(hosts, rest, gap);
  found.length = Math.min(found.length, rest);
  for (const f of fixed) found.push(...standing(f, trees, field, ruins, found, rng));
  const descend = lineage(seed, trees);
  return found.map(({ tree: t, at, always = false }, i) => ({
    slot: first + i, id: `${seed}-${first + i}`, always, ...descend(t, first + i),
    at: [at.x, at.y, at.z], ground: field.heightAt(at.x, at.z), phase: rng.next() * 6.283, size: rng.range(5, 6.4), spin: rng.range(0.25, 0.5) * rng.sign(), breath: t.period,
  }));
}

/** What a seed has from its parents. Each is the second generation: the tree beside it and the nearest other one of its kind have each given a copy of their genes. */
function lineage(seed, trees) {
  const adults = trees.filter((t) => !t.inRuin && t.height > 14), mate = (t) => adults.reduce((a, b) => (b !== t && b.species === t.species && (!a || Math.hypot(b.site.x - t.site.x, b.site.z - t.site.z) < Math.hypot(a.site.x - t.site.x, a.site.z - t.site.z)) ? b : a), null) ?? t;
  const kin = (t) => ({ seed: t.genome.seed, genes: { ...t.genome.genes }, x: t.site.x, z: t.site.z });
  return (t, slot) => { const other = mate(t), dna = hashSeed(seed, 'seed', slot), genes = merge(t.genome.genes, other.genome.genes, dna); return { speciesId: t.species.id, color: signature({ species: t.species, genome: { genes } }), dna, genes, parent: kin(t), other: kin(other) }; };
}

/**
 * Species that came later are planted when the seeds have their places, and all numbers are used up. So some seeds, those that
 * hover nearest to trees of these kinds, become theirs. None is moved, and enough are left to every other kind.
 */
export function lateSeeds(seed, seeds, trees, { region }) {
  const { count, home } = region.seeds, kinds = [...new Set(trees.filter((t) => t.species.late).map((t) => t.species))], each = Math.round(count / 12), least = count > 30 ? 4 : 1, descend = lineage(seed, trees), taken = new Map();
  for (let n = 0; n < each; n++) for (const kind of kinds) {
    const hosts = trees.filter((t) => t.species === kind && !t.inRuin && t.height > 14 && t.height < 220), left = seeds.reduce((m, s) => m.set(s.speciesId, (m.get(s.speciesId) ?? 0) + 1), new Map());
    let best = null, near = Infinity;
    for (const [i, s] of seeds.entries()) {
      if (taken.has(s) || left.get(s.speciesId) <= least || (n === 0 && !s.always && i >= home) || (n > 0 && s.always !== (n % 2 === 1) && count > 30)) continue; // the first of each where a visit begins, then in turn on the streets and over the land
      if ([...taken].some(([o, k]) => k === kind && Math.hypot(o.at[0] - s.at[0], o.at[2] - s.at[2]) < 140)) continue;
      for (const t of hosts) { const d = Math.hypot(t.site.x - s.at[0], t.site.z - s.at[2]) + (n === 0 && s.always ? 1e4 : 0); if (d < near) { near = d; best = { s, t }; } }
    }
    if (best) { taken.set(best.s, kind); Object.assign(best.s, descend(best.t, best.s.slot), { breath: best.t.period }); }
  }
  return seeds;
}

/** Seeds that a ruin of true length has come to stand on go to the nearest open spot; all others stay. */
export function stepAside(seeds, trees, f, ruins) {
  const shut = (x, z) => ruins.blocked(x, z, 9) || ruins.roofed(x, z, 18, 5);
  for (const s of seeds) {
    const [x0, y, z0] = s.at;
    if (!shut(x0, z0)) continue;
    search: for (let r = 6; r < 240; r += 6) for (let a = 0; a < 16; a++) {
      const x = x0 + Math.cos(a * 0.3927) * r, z = z0 + Math.sin(a * 0.3927) * r;
      if (shut(x, z) || f.distToTrack(x, z) < 6 || f.distToWater(x, z) < 6 || trees.some((t) => Math.hypot(t.position.x - x, t.position.z - z) < Math.max(t.foot + 6, Math.min(24, t.sphere.radius * 0.6)))) continue;
      const ground = f.heightAt(x, z); s.at = [x, ground + y - s.ground, z]; s.ground = ground; break search;
    }
  }
}

/** Seeds that are to stand on certain streets, wherever the forest leaves room on them: real places one can walk to. */
function standing({ at, count, streets = [], spots: listed = [] }, trees, f, ruins, found, rng) {
  const [mx, mz] = lonLatToWorld(...(at ?? listed[0])), out = [], spots = listed.map(([a, b]) => { const [x, z] = lonLatToWorld(a, b); return { x, z, far: 0 }; }); // these keep their order
  for (const street of streets) { const line = street.map(([a, b]) => lonLatToWorld(a, b)); for (let k = 1; k < line.length; k++) {
    const [ax, az] = line[k - 1], [bx, bz] = line[k], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2);
    for (let i = 0; i < n; i++) { const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n; spots.push({ x, z, far: Math.hypot(x - mx, z - mz) }); }
  } }
  spots.sort((a, b) => a.far - b.far);
  const passes = listed.length ? [220, 190, 165, 145, 125, 110, 95, 80, 60].flatMap((gap) => [[0.6, gap, 8], [0.3, gap, 8]]).concat([[0, 60, 8], [0, 40, Infinity]]) : [[0.6, 30, 8], [0.3, 25, 8], [0, 15, Infinity]];
  for (const [room, gap, steep] of passes) for (const { x, z } of spots) { // less and less room round them, rather than none
    if (out.length >= count) return out;
    const around = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => f.heightAt(x + 14 * Math.cos(k * 0.785), z + 14 * Math.sin(k * 0.785))); // on a steep slope one would have to look for it overhead
    if (Math.max(...around) - Math.min(...around) > steep) continue;
    if (ruins.blocked(x, z, 3 + 6 * room) || ruins.roofed(x, z, 12, 5) || [...found.filter((s) => s.always || !listed.length), ...out].some((s) => Math.hypot(s.at.x - x, s.at.z - z) < gap)) continue;
    if (trees.some((t) => Math.hypot(t.position.x - x, t.position.z - z) < Math.max(t.foot + 5 + 9 * room, Math.min(24, t.sphere.radius * 0.6) * room))) continue;
    const near = (t) => Math.hypot(t.site.x - x, t.site.z - z) + (out.some((s) => s.tree.species === t.species) ? 60 : 0), tree = trees.reduce((a, b) => (b.height > 14 && b.height < 220 && near(b) < near(a) ? b : a)); // another kind each, if there is one near
    out.push({ tree, at: new Vector3(x, f.heightAt(x, z) + rng.range(7, 9.5), z), always: true });
  }
  return out;
}

/** An open spot near a tree and within sight of a track, clear of crowns and masonry. */
function beside(tree, trees, f, ruins, rng) {
  const { x: tx, z: tz } = tree.site;
  for (let tries = 0; tries < 40; tries++) {
    const angle = rng.next() * 6.283, away = tree.foot + rng.range(8, 30), x = tx + Math.cos(angle) * away, z = tz + Math.sin(angle) * away, track = f.distToTrack(x, z);
    if (track < 6 || track > 60 + tries || ruins.blocked(x, z, 9) || ruins.roofed(x, z, 18, 5)) continue;
    if (trees.some((t) => { const dx = t.position.x - x, dz = t.position.z - z, r = Math.max(t.foot + 6, Math.min(24, t.sphere.radius * 0.6)); return dx * dx + dz * dz < r * r; })) continue;
    const ground = Math.max(f.heightAt(x, z), f.heightAt(x + 4, z), f.heightAt(x - 4, z), f.heightAt(x, z + 4), f.heightAt(x, z - 4));
    return new Vector3(x, ground + rng.range(7, 9.5), z);
  }
  return null;
}
