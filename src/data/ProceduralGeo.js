import { Noise2D } from '../core/noise.js';
import { clamp, smoothstep, lerp } from '../core/math.js';
import { lonLatToWorld } from './projection.js';
import { METERS_PER_UNIT } from '../config.js';

/** The model was drawn in steps of 4.4 m around this point; it keeps that frame wherever the world is centred. */
const STEP_M = 4.4, MIDDLE = lonLatToWorld(126.93, 37.648), STEP = STEP_M / METERS_PER_UNIT;
const local = (x, z) => [(x - MIDDLE[0]) / STEP, (z - MIDDLE[1]) / STEP];
const place = (lon, lat) => local(...lonLatToWorld(lon, lat));

/*
 * Mathematical stand-in for the Gupabal–Jichuk basin. Positions and summit
 * heights are approximate, hand-placed from general knowledge of the area:
 * good enough for a recognisable skyline, not survey data.
 */

/** Ridge lines as [lon, lat, summit metres] polylines. */
const RIDGES = [
  // Bukhansan main ridge: Jokduribong > Bibong > Munsubong > Mangyeongdae > Baegundae > Insubong
  [[126.9365, 37.6165, 370], [126.95, 37.6225, 535], [126.9575, 37.625, 560], [126.963, 37.629, 567], [126.9715, 37.633, 727],
    [126.987, 37.643, 600], [126.9815, 37.656, 800], [126.978, 37.6594, 836], [126.9805, 37.6625, 810], [126.988, 37.667, 604], [127.0, 37.676, 430]],
  // Uisang ridge
  [[126.956, 37.65, 502], [126.96, 37.6455, 571], [126.967, 37.637, 688], [126.9715, 37.633, 727]],
  // Wonhyobong > Yeomchobong > Baegundae
  [[126.9605, 37.66, 505], [126.9705, 37.6605, 662], [126.978, 37.6594, 836]],
  // Nogosan, north of Jichuk
  [[126.932, 37.679, 300], [126.945, 37.688, 487], [126.957, 37.7, 380]],
  // Aengbongsan, west of Gupabal
  [[126.9, 37.6325, 170], [126.9055, 37.623, 235], [126.9035, 37.6135, 190]],
  // Low wooded hills around the basin
  [[126.905, 37.6655, 150], [126.913, 37.6725, 175]],
  [[126.881, 37.676, 130], [126.876, 37.684, 150]],
  [[126.932, 37.6425, 118], [126.9355, 37.6385, 135]],
].map((r) => r.map(([lon, lat, h]) => [...place(lon, lat), h]));

const LINES = [
  { kind: 'road', name: 'Tongil-ro', ko: '통일로', rank: 1, coords: [[126.936, 37.585], [126.93, 37.606], [126.9212, 37.6192], [126.9178, 37.6285], [126.9193, 37.6367], [126.9135, 37.6445], [126.9035, 37.6502], [126.8945, 37.6545], [126.8885, 37.663], [126.8872, 37.674], [126.881, 37.69], [126.874, 37.71]] },
  { kind: 'road', name: 'Bukhansan-ro', ko: '북한산로', rank: 2, coords: [[126.9135, 37.6445], [126.9215, 37.6483], [126.931, 37.6545], [126.9415, 37.6622], [126.948, 37.671], [126.96, 37.682], [126.968, 37.7]] },
  { kind: 'road', name: 'Seooreung-ro', ko: '서오릉로', rank: 2, coords: [[126.9212, 37.6192], [126.9115, 37.6335], [126.899, 37.6395], [126.884, 37.638], [126.866, 37.644], [126.845, 37.643]] },
  { kind: 'rail', name: 'Seoul Metro Line 3', ko: '3호선', rank: 2, coords: [[126.929, 37.6], [126.9222, 37.619], [126.9205, 37.629], [126.9187, 37.637], [126.9165, 37.643], [126.9138, 37.648], [126.9055, 37.6525], [126.8955, 37.6531], [126.884, 37.6515], [126.873, 37.6507], [126.85, 37.648]] },
  { kind: 'water', name: 'Changneungcheon', ko: '창릉천', rank: 1, coords: [[126.968, 37.6535], [126.957, 37.6555], [126.948, 37.6585], [126.938, 37.6605], [126.927, 37.6575], [126.918, 37.6535], [126.9075, 37.6528], [126.8975, 37.6475], [126.888, 37.6415], [126.876, 37.634], [126.862, 37.622], [126.845, 37.612]] },
  { kind: 'water', name: 'Gupabalcheon', ko: '구파발천', rank: 3, coords: [[126.94, 37.6335], [126.931, 37.6355], [126.924, 37.6405], [126.9195, 37.6465], [126.918, 37.6535]] },
];

const HUBS = [
  { name: 'Wonheung', nameKo: '원흥', lon: 126.8737, lat: 37.6505, weight: 1 },
  { name: 'Gupabal', nameKo: '구파발', lon: 126.9188, lat: 37.6367, weight: 1 },
  { name: 'Jichuk', nameKo: '지축', lon: 126.9138, lat: 37.648, weight: 1 },
  { name: 'Samsong', nameKo: '삼송', lon: 126.8955, lat: 37.6531, weight: 0.55 },
];

function distToSegment(px, pz, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz));
  return [Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t), t];
}

export class ProceduralGeo {
  constructor() {
    this.noise = new Noise2D(3719); // fixed: geography does not change with the flora seed
    this.lines = LINES;
    this.hubs = HUBS;
    this.corridors = LINES.map((l) => l.coords.map(([lon, lat]) => place(lon, lat)));
  }

  /** Elevation in metres at world x/z. Defined everywhere, not just in bounds. */
  elevationAt(worldX, worldZ) {
    const n = this.noise, [x, z] = local(worldX, worldZ);
    // Valley floor drains west/south-west toward the Han river.
    let base = 38 + clamp((x + 200) / 1500, -0.6, 1) * 16
      + n.fbm(x / 230, z / 230, 2) * 13 + n.at(x / 78 + 40, z / 78) * 3.2;

    // Domain warp keeps ridge flanks from reading as perfect cones.
    const wx = x + n.fbm(x / 170 + 9, z / 170, 3) * 75, wz = z + n.fbm(x / 170, z / 170 + 23, 3) * 75;
    let mtn = 0;
    for (const ridge of RIDGES) {
      for (let i = 0; i < ridge.length - 1; i++) {
        const a = ridge[i], b = ridge[i + 1];
        const most = (Math.max(a[2], b[2]) - base) * 2.5 + 130, far = most / STEP_M + 1; // nothing of this piece reaches farther
        if (most <= 0 || wx < Math.min(a[0], b[0]) - far || wx > Math.max(a[0], b[0]) + far || wz < Math.min(a[1], b[1]) - far || wz > Math.max(a[1], b[1]) + far) continue;
        const [d, t] = distToSegment(wx, wz, a, b);
        const h = lerp(a[2], b[2], t) - base;
        const reach = (h * 2.5 + 130) / STEP_M;
        if (d >= reach) continue;
        const f = 1 - d / reach;
        mtn = Math.max(mtn, h * (0.55 * f + 0.45 * f * f * f));
      }
    }
    mtn *= 0.72 + 0.42 * n.ridged(x / 210, z / 210, 3);

    // Distant ranges ring the horizon, lower toward the Han river plain (south-west).
    const r = Math.hypot(x, z);
    if (r > 1300) {
      const open = smoothstep(-0.2, 0.75, (-x + z * 0.7) / (r * 1.22));
      const far = smoothstep(0.42, 0.85, n.ridged(x / 760 + 3, z / 760, 3));
      mtn = Math.max(mtn, far * smoothstep(1300, 2100, r) * lerp(430, 90, open));
    }

    // Streams and roads cut passes through the hills.
    if (mtn > 0) {
      let d = Infinity;
      for (const line of this.corridors) {
        for (let i = 0; i < line.length - 1; i++) d = Math.min(d, distToSegment(x, z, line[i], line[i + 1])[0]);
      }
      mtn *= smoothstep(25, 190, d);
    }
    return base + mtn;
  }
}
