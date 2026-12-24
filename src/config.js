/**
 * World-scale constants. One world unit is one metre, so a step on the ground is a step
 * in the world. Only heights are stretched, 1.5x, so Bukhansan stands tall on a screen.
 */
export const START = { lon: 126.8737, lat: 37.6505 };  // Wonheung station, where a visit begins
export const ORIGIN = START;                           // world x = z = 0: the planted region is laid out around it
export const SUMMIT = { lon: 126.978, lat: 37.6588 };  // Baegundae, the top of Bukhansan and the first thing in view
export const BOUNDS = { west: 126.855, south: 37.585, east: 126.9995, north: 37.712 };

export const METERS_PER_UNIT = 1;
export const VERTICAL = 1.5 / METERS_PER_UNIT; // metres above datum -> world units
/** Mountains more than a few km away rise further still, as they do in memory and in paintings. Set to 1 for true angles on site. */
export const FAR_LIFT = 1.5;
export const DATUM_M = 20;                     // elevation that maps to y = 0, the valley floor at Wonheung

export const CORE_HALF = 1600;   // detailed, planted region (+/- units); footprints in data/ end 1,650 m west of the station
export const WORLD_HALF = 2600;  // fine terrain and giant trees continue to here
export const FAR_HALF = 13000;   // coarse land and mountains beyond: Baegundae is 9.2 km away
export const CELL = 5;           // ground raster cell size

/** World height where smooth valley floor hands over to faceted hill: 49 m above the sea, so the low hills around Wonheung count too. */
export const FACET_LINE = 44;

/** Sun direction (towards the sun), shared by light, sky and shaders. */
export const SUN_DIR = [-0.62, 0.62, 0.42];
export const WIND_DIR = [0.93, -0.36]; // xz, blows west -> east-north-east

export const FOG_DENSITY = 0.00046;

/** Ruins: which buildings survive as monuments, and how far apart they stand. */
export const RUINS = {
  threshold: 0.2,                  // keep the top 20 % by footprint area or by height
  thresholdRange: [0.02, 0.25],
  perPercent: 1.3,                 // ruins allowed per percent of threshold
  maxCount: 34,
  gap: 105,                        // clear ground between neighbouring ruins, metres
  drift: 64,                       // how far a ruin may move off its building to clear a track, metres
  ignore: ['greenhouse', 'roof', 'carport', 'construction'], // light structures leave no ruin
};
