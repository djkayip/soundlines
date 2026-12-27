/**
 * @typedef {Object} Site
 * @property {number} x
 * @property {number} z
 * @property {number} elevation   world units above the basin datum
 * @property {number} slope       0 = flat, 1 = 45 degrees
 * @property {number[]} gradient  [dh/dx, dh/dz]
 * @property {number} track       distance to nearest road/rail
 * @property {number} water       distance to nearest stream
 * @property {number} hub         0..1 closeness to a station hub
 * @property {boolean} mountain
 * @property {number} grove       -1..1 species-specific clustering noise
 */

/**
 * Base class for a sculptural species. Subclasses supply:
 *   id, label, swatch, share      identity and relative abundance
 *   genes                         { name: { min, max, int?, instance?, weight? } }
 *   suitability(site)             0..1, where it likes to grow
 *   adapt(genes, site, rng)       terrain response
 *   build(genes, rng, detail, mb) write geometry into a MeshBuilder; 1 suits a full-grown tree, giants ask for more
 *   motion                        how it moves: twist, pulse, coil, sweep (see floraMaterial.js), or parts set by mb.rock and mb.press
 *
 * Every species inherits the instance genes below, applied continuously per tree.
 */
export class TreeSpecies {
  static INSTANCE_GENES = {
    stretch: { min: 0.8, max: 1.28, instance: true },   // vertical scale
    size: { min: 0.8, max: 1.65, instance: true },      // overall scale
    torsion: { min: -0.5, max: 0.5, instance: true },   // radians of extra twist, base to crown
    lean: { min: -0.1, max: 0.22, instance: true },     // crown offset / height, positive = downwind
    warmth: { min: -1, max: 1, instance: true },        // colour-temperature shift
    pallor: { min: 0, max: 0.06, instance: true },       // drift toward white
  };

  id = 'tree';
  label = 'Tree';
  swatch = '#ffffff';
  share = 1;
  archetypes = 12;       // distinct geometries generated per seed
  /** Wind response and brush-streak strength in the shared flora shader. */
  shading = { sway: 1, streak: 0.12, glow: 0.2 };
  /** Every species needs a motion of its own; wind sway from `shading` comes on top. */
  motion = {};
  /** Fixed heading relative to the wind, or null for free rotation. */
  windAligned = false;

  constructor(genes) { this.genes = { ...genes, ...TreeSpecies.INSTANCE_GENES }; }

  suitability() { return 1; }

  /** Common response: exposed, steep ground gives shorter, leaning, paler trees. */
  adapt(genes, site) {
    const exposure = Math.min(1, Math.max(0, site.elevation) / 265);
    genes.stretch *= 1.06 - 0.2 * exposure;
    genes.lean += 0.05 * exposure + site.slope * 0.12;
    genes.warmth += 0.25 - exposure * 0.9;
    genes.pallor += exposure * 0.02;
  }

  build() { throw new Error(`${this.id}: build() not implemented`); }
}
