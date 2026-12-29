import { RNG, hashSeed } from '../core/prng.js';
import { clamp, lerp } from '../core/math.js';

/**
 * Everything that makes one individual of a species.
 *
 * `genes` are drawn from the species' schema using a private seed, then nudged by
 * the site they grow on (TreeSpecies.adapt). Genes marked `instance: true` in the
 * schema are applied per tree in the vertex shader; the rest shape the geometry.
 */
export class TreeGenome {
  constructor(species, seed, site) {
    this.species = species;
    this.seed = seed >>> 0;
    const rng = new RNG(this.seed);
    this.genes = {};
    for (const [name, g] of Object.entries(species.genes)) {
      // Average of two draws: most trees sit near the species norm, some are extreme.
      const t = (rng.next() + rng.next()) / 2;
      this.genes[name] = g.min + (g.max - g.min) * clamp(0.5 + (t - 0.5) * 1.35);
    }
    if (site) species.adapt(this.genes, site, rng);
    for (const [name, g] of Object.entries(species.genes)) {
      this.genes[name] = clamp(this.genes[name], g.min, g.max);
      if (g.int) this.genes[name] = Math.round(this.genes[name]);
    }
  }

  /** Young trees are simple and old ones elaborate: `age` -1..1 moves every counted gene (tiers, blades, forks) toward its least or most (`old`, if giants have more of it). */
  ripen(age) {
    for (const [name, g] of Object.entries(this.species.genes)) if (g.int && name !== 'tint') this.genes[name] = Math.round(lerp(this.genes[name], age < 0 ? g.min : g.old ?? g.max, Math.abs(age)));
    return this;
  }

  /** Independent random stream for geometry detail. */
  rng(salt = 0) { return new RNG(hashSeed(this.seed, salt)); }

  /** Shape genes normalised to 0..1, used to measure how alike two trees are. */
  shapeVector() {
    return Object.entries(this.species.genes).filter(([, g]) => !g.instance)
      .map(([name, g]) => ((this.genes[name] - g.min) / (g.max - g.min || 1)) * (g.weight ?? 1));
  }
}
