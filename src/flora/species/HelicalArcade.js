import { HelicalRibbon } from './HelicalRibbon.js';

/** Joined rings that lie flat and straddle the road, so the path runs through them. */
export class HelicalArcade extends HelicalRibbon {
  id = 'arcade'; layer = 'helical'; archetypes = 5;
  motion = { coil: 0.04 }; // gentler: the road runs through it
  arcade = true; // planted along tracks by Forest instead of by suitability

  constructor() {
    super();
    Object.assign(this.genes, {
      radius: { min: 20, max: 25 }, flare: { min: 0.95, max: 1.15 }, length: { min: 62, max: 96 }, rise: { min: 0, max: 0.01 }, bow: { min: -0.5, max: 0.5 },
      ribbon: { min: 0.36, max: 0.46 }, body: { min: 0.01, max: 0.015 }, peak: { min: 0, max: 0.6 }, turn: { min: 0.03, max: 0.06 }, tilt: { min: 0.15, max: 0.3 }, open: { min: 0.6, max: 0.75 }, arch: { min: 1.5, max: 1.6 },
      lean: { min: 0, max: 0, instance: true }, torsion: { min: 0, max: 0, instance: true }, size: { min: 0.95, max: 1.15, instance: true },
    });
  }
  suitability() { return 0; }
}
