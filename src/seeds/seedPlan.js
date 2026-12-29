import { Vector3 } from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { signature } from '../flora/ForestPlan.js';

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
  sow(near, home, 120);
  for (const gap of [520, 420, 320, 200]) sow(hosts, count, gap);
  return found.map(({ tree: t, at }, i) => ({
    slot: first + i, id: `${seed}-${first + i}`, speciesId: t.species.id, color: signature(t), parent: { seed: t.genome.seed, genes: { ...t.genome.genes }, x: t.site.x, z: t.site.z },
    at: [at.x, at.y, at.z], ground: field.heightAt(at.x, at.z), phase: rng.next() * 6.283, size: rng.range(5, 6.4), spin: rng.range(0.25, 0.5) * rng.sign(), breath: t.period,
  }));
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
