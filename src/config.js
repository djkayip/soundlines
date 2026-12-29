/**
 * World-scale constants. One world unit is one metre, so a step on the ground is a step
 * in the world. Only heights are stretched, 1.5x, so Bukhansan stands tall on a screen.
 */
export const START = { lon: 126.8737, lat: 37.6505 };  // Wonheung station, where a visit begins
export const VALLEY = [START, { lon: 126.8955, lat: 37.6531 }, { lon: 126.9137, lat: 37.648 }, { lon: 126.9189, lat: 37.6368 }]; // Wonheung, Samsong, Jichuk, Gupabal
export const ORIGIN = { lon: 126.893, lat: 37.646 };   // world x = z = 0, the middle of the valley
export const SUMMIT = { lon: 126.978, lat: 37.6588 };  // Baegundae, the top of Bukhansan and the first thing in view
export const BOUNDS = { west: 126.855, south: 37.585, east: 126.9995, north: 37.712 };

/** A compass needle points this many degrees east of true north here (west, as it is negative; it changes by about 0.1 a year). */
export const DECLINATION = -8.9;

export const METERS_PER_UNIT = 1;
export const VERTICAL = 1.5 / METERS_PER_UNIT; // metres above datum -> world units
/** Mountains beyond the valley rise further still, as they do in memory and in paintings. Set to 1 for true angles on site. */
export const FAR_LIFT = 1.5;
export const DATUM_M = 20;                     // elevation that maps to y = 0, the valley floor at Wonheung

/** Half-sizes, east-west by north-south. Both are whole numbers of terrain tiles (1,300 m). */
export const CORE = { x: 3250, z: 1950 };   // detailed, planted region, Wonheung to Gupabal; footprints and elevation in data/ end at its western edge
export const WORLD = { x: 4550, z: 3250 };  // fine terrain and giant trees continue to here
/** Where one may fly: half-sizes about (cx, cz). East it takes in Baegundae and the ridge behind it, south the neighbourhood of Seobuk Hospital. */
export const FLY = { x: 7150, z: 5950, cx: 1550, cz: 750 };
export const FAR_HALF = 13000;   // coarse land and mountains beyond: Baegundae is 9.2 km from Wonheung
export const CELL = 5;           // ground raster cell size

/**
 * The regions of the open world. Each is planned by itself, always the same way, and is opened when a visitor comes
 * near and closed when they are gone (src/open/). `land`: its fine ground, [west, north, width, depth] in metres, whole
 * tiles of 1,300 m that share edges with those next door but never overlap. Planted is either a rectangle `core` about
 * the middle of the land (half-sizes) or all within `radius` of `middle`. `start`: where one is set down, with an open
 * view to Bukhansan. `always`: public streets, as lon/lat, on which some of the seeds stand whatever the world seed, for trials
 * on foot: `count` of them, on `streets` as near to `at` as there is room, or spread as evenly as can be over the places listed in `spots`. `seeds` are numbered from `first`; the relay knows 64 of them in all (SEEDS in server/Room.js).
 */
export const REGIONS = [
  { id: 'valley', ko: '원흥 · 구파발', land: [-WORLD.x, -WORLD.z, WORLD.x * 2, WORLD.z * 2], core: CORE, start: START, seeds: { first: 0, count: 50, home: 7 }, always: [
    { count: 24, spots: [[126.92318, 37.65116], [126.91514, 37.64594], [126.91522, 37.6523], [126.92034, 37.64642], [126.91748, 37.64922], [126.92697, 37.64982], [126.91928, 37.6522], [126.92094, 37.64909], [126.92415, 37.64847], [126.92651, 37.65218],
      [126.91758, 37.64701], [126.91501, 37.6483], [126.92275, 37.64685], [126.91724, 37.65131], [126.92092, 37.65093], [126.91508, 37.65005], [126.91938, 37.64793], [126.92528, 37.65081], [126.91898, 37.65047], [126.92207, 37.65232],
      [126.9223, 37.64999], [126.9217, 37.64789], [126.92572, 37.64894], [126.91677, 37.64591], [126.91923, 37.6492], [126.92436, 37.64977], [126.91566, 37.64714], [126.91879, 37.64618], [126.91685, 37.6481], [126.92695, 37.65103],
      [126.91671, 37.65232], [126.91615, 37.64936], [126.92384, 37.64744], [126.9177, 37.65027], [126.91815, 37.64825], [126.91849, 37.65145], [126.92155, 37.64663], [126.92363, 37.65201], [126.91945, 37.64702], [126.92093, 37.65003],
      [126.92043, 37.6483], [126.92428, 37.6512], [126.91509, 37.6492], [126.91824, 37.65234], [126.9185, 37.64741], [126.91658, 37.64671], [126.92142, 37.65164], [126.91777, 37.64614], [126.916, 37.64854], [126.9202, 37.6519],
      [126.91996, 37.6506], [126.92511, 37.64832], [126.92105, 37.64729], [126.92171, 37.64866], [126.91964, 37.6499], [126.92136, 37.64591], [126.91501, 37.6516], [126.92292, 37.64755], [126.91681, 37.64739], [126.91574, 37.64783],
      [126.916, 37.65191], [126.92166, 37.64952], [126.9168, 37.6488], [126.92251, 37.65073], [126.91826, 37.64893], [126.91578, 37.64639], [126.91759, 37.64774], [126.91965, 37.64857], [126.92275, 37.65194], [126.91817, 37.65083],
      [126.92612, 37.651], [126.92633, 37.64939], [126.92447, 37.64787], [126.92462, 37.65039], [126.9243, 37.64914], [126.91952, 37.64639], [126.91826, 37.64663], [126.91889, 37.64844], [126.92682, 37.65043], [126.91503, 37.64763],
      [126.92668, 37.6516], [126.91743, 37.64848], [126.91504, 37.64683], [126.92215, 37.64743]] }, // pavements, lanes and park paths of Jichuk-dong round Jihyo primary school, this side of the Changneungcheon, never on a main road
  ] },
  { id: 'seobuk', ko: '서북병원', land: [-650, 3250, 3900, 3900], middle: { lon: 126.9063, lat: 37.6048 }, radius: 1500, start: { lon: 126.9063, lat: 37.6048 }, seeds: { first: 50, count: 14, home: 5 }, always: [
    { at: [126.9045, 37.6041], count: 3, streets: [[[126.90308, 37.60555], [126.90354, 37.60514], [126.90386, 37.60495], [126.9041, 37.60495], [126.90459, 37.60472], [126.90485, 37.60471], [126.90537, 37.60472], [126.90553, 37.6046], [126.90578, 37.60458], [126.90627, 37.60461], [126.90671, 37.60469], [126.90697, 37.60474], [126.90727, 37.60472], [126.90787, 37.60442]]] }, // Garhyeon-ro 7-gil, the street before its gate
  ], places: [{ name: 'Seobuk Hospital', nameKo: '서북병원', lon: 126.9045, lat: 37.6041 }] },
];
/** Goes up whenever the same seeds would grow another world: only visitors with the same one share seeds. */
export const EDITION = 4;

/** World height where smooth valley floor hands over to faceted hill: 49 m above the sea, so the low hills around Wonheung count too. */
export const FACET_LINE = 44;

/** Sun direction (towards the sun), shared by light, sky and shaders. */
export const SUN_DIR = [-0.62, 0.62, 0.42];
export const WIND_DIR = [0.93, -0.36]; // xz, blows west -> east-north-east

export const FOG_DENSITY = 0.00046;

/**
 * Address of the relay through which visitors see each other (server/), on Cloudflare's free plan.
 * Empty: everyone is alone. `npm run dev` has a relay of its own.
 */
export const RELAY = 'wss://soundlines-relay.unfamiliar-senses-counter.workers.dev/together';

/** Whoever is on the relay sees the same forest, ruins and seeds: none can grow others for themselves. With `?alone=1` one still can. */
export const ONE_WORLD = true;

/** What moves the seeds (`seedPhysics.js`), for a mass of 1: metres and seconds. */
export const SEED_FORCES = {
  pull: 24, field: 25, haste: 0.14,          // the visitor's magnet: m/s² at its pole, metres at which half of that is left, and metres more for each m/s one flies (far more in turbo)
  // The lines of its field wind like a river: how many bends at most, how wide (a share of the distance), and how firmly a seed is held in their trough: 1/s² and 1/s, m/s² at most.
  bends: 3, sway: 0.45, hold: 16, calm: 7, grip: 340, soar: 34, // and metres above the ground at which it takes the first bend
  along: 0.16, across: 0.8,                  // 1/s by which air slows a seed, moving along its length and across it
  steer: 26,                                 // rad/s: how promptly its length follows its way
  roll: 13, gyre: 0.35,                      // rad/s about its length once loose, like a well-thrown rugby ball, and how strongly that steadies it (its two moments of inertia)
  breeze: 2, gust: 6,                        // m/s
  tether: { spring: 0.9, holds: 3.2, most: 14, recoil: 28, seen: 1 }, // what keeps a seed at its place: m/s² per metre, metres at which it gives way, most m/s², and m/s at which it is flung aside when that snaps, and seconds a visitor must have had it in view before
};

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
