import { HelicalRibbon } from './HelicalRibbon.js';

/** Helical ribbons that lie flat and straddle the road, so the path runs through them. */
export class HelicalArcade extends HelicalRibbon {
  id = 'arcade'; layer = 'helical'; archetypes = 5;
  motion = { coil: 0.045 }; // gentler: the road runs through it
  arcade = true; // planted along tracks by Forest instead of by suitability

  constructor() {
    super();
    Object.assign(this.genes, {
      radius: { min: 20, max: 25 }, flare: { min: 0.95, max: 1.2 }, coils: { min: 4, max: 6.5 },
      length: { min: 62, max: 96 }, rise: { min: 0, max: 0.01 }, bow: { min: -0.5, max: 0.5 },
      strands: { min: 1, max: 2, int: true }, lean: { min: 0, max: 0, instance: true },
      torsion: { min: 0, max: 0, instance: true }, size: { min: 0.95, max: 1.15, instance: true },
    });
  }
  suitability() { return 0; }
}
