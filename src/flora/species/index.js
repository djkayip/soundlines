import { HelicalRibbon } from './HelicalRibbon.js';
import { HelicalArcade } from './HelicalArcade.js';
import { BrushRibbon } from './BrushRibbon.js';
import { GoldenFrond } from './GoldenFrond.js';
import { StackedDisc } from './StackedDisc.js';
import { CloudCap } from './CloudCap.js';
import { StringSpindle } from './StringSpindle.js';
import { BandedLattice } from './BandedLattice.js';
import { BuddingDrop } from './BuddingDrop.js';
import { CellLantern } from './CellLantern.js';

/** Add a species here and it is planted, instanced and listed in the HUD. */
export const createSpecies = () => [
  new HelicalRibbon(), new HelicalArcade(), new BrushRibbon(), new GoldenFrond(), new StackedDisc(), new CloudCap(), new StringSpindle(), new BandedLattice(), new BuddingDrop(), new CellLantern(),
];
