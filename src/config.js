/**
 * World-scale constants. One world unit is ~4.4 m on the ground; heights are
 * exaggerated 1.5x so Bukhansan reads as a wall of facets from the valley.
 */
export const ORIGIN = { lon: 126.93, lat: 37.648 }; // between Gupabal/Jichuk and Bukhansan
export const FOCUS = { lon: 126.9163, lat: 37.6424 }; // midway between Gupabal and Jichuk stations
export const START = { lon: 126.8737, lat: 37.6505 };  // Wonheung station, where a visit begins
export const SUMMIT = { lon: 126.978, lat: 37.6588 };  // Baegundae, the top of Bukhansan and the first thing in view
export const BOUNDS = { west: 126.872, south: 37.603, east: 126.996, north: 37.695 };

export const METERS_PER_UNIT = 4.4;
export const VERTICAL = 1.5 / METERS_PER_UNIT; // metres above datum -> world units
export const DATUM_M = 30;                     // elevation that maps to y = 0

export const CORE_HALF = 1300;   // detailed, planted region (+/- units)
export const WORLD_HALF = 2600;  // terrain continues, simplified, to here
export const CELL = 5;           // ground raster cell size

/** World height where smooth valley floor hands over to faceted mountain. */
export const FACET_LINE = 17;

/** Sun direction (towards the sun), shared by light, sky and shaders. */
export const SUN_DIR = [-0.62, 0.62, 0.42];
export const WIND_DIR = [0.93, -0.36]; // xz, blows west -> east-north-east

export const FOG_DENSITY = 0.00052;

/** Ruins: which buildings survive as monuments, and how far apart they stand. */
export const RUINS = {
  threshold: 0.2,                  // keep the top 20 % by footprint area or by height
  thresholdRange: [0.02, 0.25],
  perPercent: 2,                   // ruins allowed per percent of threshold
  maxCount: 48,
  scale: 1.35,                     // on top of the building's own proportions
  gap: 58,                         // clear ground between neighbouring ruins, world units
  ignore: ['greenhouse', 'roof', 'carport', 'construction'], // light structures leave no ruin
};
