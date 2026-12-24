import { ORIGIN, METERS_PER_UNIT } from '../config.js';

const RAD = Math.PI / 180;
const M_LAT = 110991; // metres per degree at 37.65 N, on the WGS84 ellipsoid
const M_LON = 111412.84 * Math.cos(ORIGIN.lat * RAD) - 93.5 * Math.cos(3 * ORIGIN.lat * RAD);

/** lon/lat (WGS84) -> world x (east) / z (south). North is -z. */
export const lonLatToWorld = (lon, lat) => [
  ((lon - ORIGIN.lon) * M_LON) / METERS_PER_UNIT,
  (-(lat - ORIGIN.lat) * M_LAT) / METERS_PER_UNIT,
];
export const worldToLonLat = (x, z) => [
  ORIGIN.lon + (x * METERS_PER_UNIT) / M_LON,
  ORIGIN.lat - (z * METERS_PER_UNIT) / M_LAT,
];

/** Forward transverse Mercator on GRS80/WGS84 (sub-metre within a zone). */
function transverseMercator({ lat0, lon0, k, fe, fn }) {
  const a = 6378137, f = 1 / 298.257222101, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const M = (p) => a * ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * p
    - ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * p)
    + ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * p)
    - ((35 * e2 ** 3) / 3072) * Math.sin(6 * p));
  const M0 = M(lat0 * RAD);
  return (lon, lat) => {
    const p = lat * RAD, s = Math.sin(p), c = Math.cos(p), t = Math.tan(p) ** 2, C = ep2 * c * c;
    const N = a / Math.sqrt(1 - e2 * s * s), A = (lon - lon0) * RAD * c;
    const x = k * N * (A + ((1 - t + C) * A ** 3) / 6 + ((5 - 18 * t + t * t + 72 * C - 58 * ep2) * A ** 5) / 120);
    const y = k * (M(p) - M0 + N * Math.tan(p) * (A * A / 2 + ((5 - t + 9 * C + 4 * C * C) * A ** 4) / 24
      + ((61 - 58 * t + t * t + 600 * C - 330 * ep2) * A ** 6) / 720));
    return [fe + x, fn + y];
  };
}

/** Coordinate systems Korean public DEMs are commonly published in. */
const PROJECTIONS = {
  4326: (lon, lat) => [lon, lat],
  4737: (lon, lat) => [lon, lat], // KGD2002 geographic; equals WGS84 at this scale
  3857: (lon, lat) => [lon * 111319.490793, 6378137 * Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2))],
  5179: transverseMercator({ lat0: 38, lon0: 127.5, k: 0.9996, fe: 1000000, fn: 2000000 }),
  5185: transverseMercator({ lat0: 38, lon0: 125, k: 1, fe: 200000, fn: 600000 }),
  5186: transverseMercator({ lat0: 38, lon0: 127, k: 1, fe: 200000, fn: 600000 }),
  32652: transverseMercator({ lat0: 0, lon0: 129, k: 0.9996, fe: 500000, fn: 0 }),
};

export function projectionFor(epsg) {
  const p = PROJECTIONS[epsg];
  if (!p) throw new Error(`Unsupported CRS EPSG:${epsg}. Reproject to EPSG:4326 (supported: ${Object.keys(PROJECTIONS).join(', ')}).`);
  return p;
}
