/**
 * World-scale constants. One world unit is one metre, so a step on the ground is a step
 * in the world. Only heights are stretched, 1.5x, so Bukhansan stands tall on a screen.
 */
export const START = { lon: 126.8737, lat: 37.6505 };  // Wonheung station, where a visit begins
export const VALLEY = [START, { lon: 126.8955, lat: 37.6531 }, { lon: 126.9137, lat: 37.648 }, { lon: 126.9189, lat: 37.6368 }]; // Wonheung, Samsong, Jichuk, Gupabal
export const ORIGIN = { lon: 126.893, lat: 37.646 };   // world x = z = 0, the middle of the valley
export const SUMMIT = { lon: 126.978, lat: 37.6588 };  // Baegundae, the top of Bukhansan and the first thing in view
export const BOUNDS = { west: 126.855, south: 37.585, east: 126.9995, north: 37.712 };

export const METERS_PER_UNIT = 1;
export const VERTICAL = 1.5 / METERS_PER_UNIT; // metres above datum -> world units
/** Mountains beyond the valley rise further still, as they do in memory and in paintings. Set to 1 for true angles on site. */
export const FAR_LIFT = 1.5;
export const DATUM_M = 20;                     // elevation that maps to y = 0, the valley floor at Wonheung

/** Half-sizes, east-west by north-south. Both are whole numbers of terrain tiles (1,300 m). */
export const CORE = { x: 3250, z: 1950 };   // detailed, planted region, Wonheung to Gupabal; footprints and elevation in data/ end at its western edge
export const WORLD = { x: 4550, z: 3250 };  // fine terrain and giant trees continue to here
/** Where one may fly: half-sizes about (cx, cz). East it takes in Baegundae and the ridge behind it. */
export const FLY = { x: 7150, z: 5200, cx: 1550, cz: 0 };
export const FAR_HALF = 13000;   // coarse land and mountains beyond: Baegundae is 9.2 km from Wonheung
export const CELL = 5;           // ground raster cell size

/** World height where smooth valley floor hands over to faceted hill: 49 m above the sea, so the low hills around Wonheung count too. */
export const FACET_LINE = 44;

/** Sun direction (towards the sun), shared by light, sky and shaders. */
export const SUN_DIR = [-0.62, 0.62, 0.42];
export const WIND_DIR = [0.93, -0.36]; // xz, blows west -> east-north-east

export const FOG_DENSITY = 0.00046;

/** Seeds waiting beside trees: how many, how many of them near the start, from how far they come, and seconds they take. */
export const SEEDS = { count: 36, home: 7, reach: 55, flight: 2.1 };

/** Ruins: which buildings survive as monuments, and how far apart they stand. */
export const RUINS = {
  threshold: 0.2,                  // keep the top 20 % by footprint area or by height
  thresholdRange: [0.02, 0.25],
  perPercent: 3,                   // ruins allowed per percent of threshold
  maxCount: 72,
  gap: 105,                        // clear ground between neighbouring ruins, metres
  drift: 64,                       // how far a ruin may move off its building to clear a track, metres
  ignore: ['greenhouse', 'roof', 'carport', 'construction'], // light structures leave no ruin
};
