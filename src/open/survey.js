import { GeoDataLoader } from '../data/GeoDataLoader.js';
import { ForestPlan } from '../flora/ForestPlan.js';
import { growUnder } from '../flora/undergrowthPlan.js';
import { RuinPlan } from '../ruins/RuinPlan.js';
import { lateSeeds, scatterSeeds, stepAside } from '../seeds/seedPlan.js';
import { FarLand } from '../terrain/FarLand.js';
import { HeightField } from '../terrain/HeightField.js';
import { lineParts } from '../terrain/lineParts.js';
import { strewRocks } from '../terrain/rocksPlan.js';
import { farTiles, groundTiles, hillTiles } from '../terrain/terrainParts.js';
import { regionOf } from './Region.js';

/**
 * Works out one region from nothing but the geodata and the seeds, always the same way. It needs neither screen nor
 * scene, and runs in a worker (survey.worker.js) so that the picture goes on meanwhile. All that comes out is plain data.
 *
 * @param {{id:string, seed:number, ruins:object, detail:number, land:boolean, far:object|null}} job  `land`: whether ground and
 *   tracks are wanted, or only what stands on them; `far`: the coarse land around, if it has been worked out before
 * @param {(name:string, data:object) => void} tell  hands over a part as soon as it is ready
 * @param {(jobs:object[]) => Promise<Float32Array[]>} cut  has the ruins cut, and brings back points on their surfaces
 */
export async function survey({ id, seed, ruins: wish, detail, land, far }, tell, cut) {
  const region = regionOf(id), dataset = await new GeoDataLoader().load();
  if (!far) { const { tris, ...data } = FarLand.survey(dataset); far = data; tell('far', { ...data, tiles: farTiles({ ...data, tris }) }); }
  const field = new HeightField(dataset, region, new FarLand(far));
  const ruins = new RuinPlan(dataset.buildings, field, wish), cuts = cut(ruins.jobs()); // the longest part goes to other hands first, and the ground is made ready meanwhile
  if (land) tell('land', { patch: field.pack(), ground: groundTiles(field), hills: hillTiles(field), lines: lineParts(field) });
  dataset.buildings = null; // large, and not asked for again
  ruins.settle(await cuts);
  const forest = new ForestPlan(field, seed, ruins, detail), seeds = scatterSeeds(seed, forest.trees, field, ruins), grown = forest.join(seed, seeds) /* species that came later stand clear of the seeds */;
  lateSeeds(seed, seeds, forest.trees, field);
  forest.giveWay();
  stepAside(seeds, forest.trees, field, ruins);
  const trees = grown.pack();
  tell('life', { under: growUnder(field, forest.trees, seed, ruins), rocks: strewRocks(field, seed, ruins), seeds, trees, ruins: ruins.pack() });
}
