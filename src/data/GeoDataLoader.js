import { BOUNDS, VALLEY } from '../config.js';
import { ProceduralGeo } from './ProceduralGeo.js';
import { projectionFor } from './projection.js';

/**
 * @typedef {Object} ElevationGrid
 * @property {(lon:number, lat:number) => number|null} sample  metres, null outside the grid
 * @property {string} source
 *
 * @typedef {Object} GeoLine
 * @property {'road'|'rail'|'water'} kind
 * @property {string} name
 * @property {1|2|3} rank        1 = major corridor
 * @property {string} [ko]     name in Korean
 * @property {number[][]} coords   lon/lat, WGS84, then the width of the road there in metres if known
 *
 * @typedef {Object} Building
 * @property {string} id
 * @property {string} name
 * @property {string} type
 * @property {number} lon        centre of the footprint, WGS84
 * @property {number} lat
 * @property {number} area       footprint, square metres
 * @property {number} height     metres, 0 when the data does not say
 * @property {[number, number][]} outline   metres east/north of the centre, not closed
 *
 * @typedef {Object} GeoDataset
 * @property {ElevationGrid|null} elevation
 * @property {GeoLine[]} lines
 * @property {GeoLine[]} streets     every line in the data but deep express rail, for the map in the corner; `under` marks long road tunnels
 * @property {Building[]} buildings   every footprint in the data; ruins/siteSelection.js filters them
 * @property {{name:string,nameKo?:string,lon:number,lat:number,weight:number}[]} hubs
 * @property {ProceduralGeo} procedural   always present; fills gaps and the far horizon
 * @property {{elevation:string, lines:string, buildings:string, credits:string[], warnings:string[]}} provenance
 */

// Vite resolves this at build time, so there are no speculative 404 requests
// and any file dropped into ./data is picked up in both dev and build.
const FILES = import.meta.glob(['/data/**/*.{json,geojson,tif,tiff}', '!/data/lanes.json'], { query: '?url', import: 'default' });

const LANES = import.meta.glob('/data/lanes.json', { query: '?url', import: 'default' });

/** Lanes and footpaths for the map of one who walks, read only then; none without the file. @returns {Promise<{foot:boolean, coords:number[][]}[]>} */
export async function loadLanes() {
  try { const [find] = Object.values(LANES); return find ? (await (await fetch(await find())).json()).lanes : []; } catch (err) { console.warn('[data] no lanes:', err); return []; }
}

export class GeoDataLoader {
  /** @returns {Promise<GeoDataset>} */
  async load() {
    const procedural = new ProceduralGeo();
    const warnings = [], credits = new Set(), lines = [], hubs = [], buildings = [];
    let elevation = null;
    const lineSources = [], buildingSources = [];

    const files = Object.entries(FILES).map(([path, resolve]) => { const res = Promise.resolve(resolve()).then((url) => fetch(url)); res.catch(() => {}); return [path, res]; }); // all at once, not one after another
    for (const [path, coming] of files) {
      const file = path.split('/').pop();
      try {
        const res = await coming;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        if (/\.tiff?$/i.test(path)) {
          elevation ??= await parseGeoTiff(await res.arrayBuffer(), file);
          continue;
        }
        const json = await res.json();
        if (typeof json.attribution === 'string') credits.add(json.attribution);
        if (json.type === 'FeatureCollection' || json.type === 'Feature') {
          const before = lines.length, built = buildings.length;
          parseGeoJson(json, lines, hubs, buildings);
          if (lines.length > before) lineSources.push(file);
          if (buildings.length > built) buildingSources.push(file);
        } else {
          elevation ??= parseHeightmapJson(json, file);
        }
      } catch (err) {
        console.warn(`[data] skipped ${file}:`, err);
        warnings.push(`${file}: ${err.message}`);
      }
    }

    const shown = lines.filter((l) => !l.buried || servesStations(l, hubs)), real = shown.filter((l) => !l.under), stitched = fillRoads(selectLines(stitch(real)), real), stations = rankHubs(hubs), lanes = oneWays(real);
    return {
      elevation,
      lines: stitched.length ? stitched.map((l) => (l.kind === 'road' ? spanCarriageways(l, lanes) : l)) : procedural.lines,
      streets: shown.length ? shown : procedural.lines,
      hubs: stations.length ? stations : procedural.hubs,
      buildings,
      procedural,
      provenance: {
        elevation: elevation ? elevation.source : 'procedural model',
        lines: stitched.length ? lineSources.join(', ') : 'procedural model',
        buildings: buildings.length ? buildingSources.join(', ') : 'procedural sites',
        credits: [...credits], warnings,
      },
    };
  }
}

/* ---------- elevation ---------- */

/** Bilinear sampler over a north-up grid; `toPixel` maps lon/lat to column/row. */
function makeGrid(data, width, height, noData, toPixel, source) {
  const valid = (v) => Number.isFinite(v) && v !== noData && v > -500 && v < 9000;
  return {
    source,
    sample(lon, lat) {
      const [px, py] = toPixel(lon, lat);
      if (!(px >= 0 && py >= 0 && px <= width - 1 && py <= height - 1)) return null;
      const x0 = Math.min(px | 0, width - 2), y0 = Math.min(py | 0, height - 2), fx = px - x0, fy = py - y0;
      const i = y0 * width + x0;
      const a = data[i], b = data[i + 1], c = data[i + width], d = data[i + width + 1];
      if (!(valid(a) && valid(b) && valid(c) && valid(d))) return null;
      return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
    },
  };
}

/** { bounds:[w,s,e,n] | {west,south,east,north}, width, height, data } with row 0 = north. */
function parseHeightmapJson(json, file) {
  let data = json.data ?? json.heights ?? json.elevations;
  if (!Array.isArray(data)) throw new Error('not a heightmap: expected a "data" array');
  const nested = Array.isArray(data[0]);
  const height = nested ? data.length : json.height;
  const width = nested ? data[0].length : json.width;
  data = Float32Array.from(nested ? data.flat() : data, (v) => (v === null ? NaN : v));
  if (!(width > 1 && height > 1) || data.length !== width * height) {
    throw new Error(`heightmap has ${data.length} values, expected width × height`);
  }
  const b = json.bounds ?? json.bbox ?? [BOUNDS.west, BOUNDS.south, BOUNDS.east, BOUNDS.north];
  const [w, s, e, n] = Array.isArray(b) ? b : [b.west, b.south, b.east, b.north];
  return makeGrid(data, width, height, json.noData,
    (lon, lat) => [((lon - w) / (e - w)) * (width - 1), ((n - lat) / (n - s)) * (height - 1)], file);
}

async function parseGeoTiff(buffer, file) {
  const { fromArrayBuffer } = await import('geotiff'); // only fetched when a .tif exists
  const image = await (await fromArrayBuffer(buffer)).getImage();
  const keys = image.getGeoKeys() ?? {};
  const project = projectionFor(keys.ProjectedCSTypeGeoKey ?? keys.GeographicTypeGeoKey ?? 4326);
  const [ox, oy] = image.getOrigin(), [rx, ry] = image.getResolution();
  const width = image.getWidth(), height = image.getHeight();
  const [band] = await image.readRasters({ samples: [0] });
  return makeGrid(band, width, height, image.getGDALNoData(), (lon, lat) => {
    const [x, y] = project(lon, lat);
    return [(x - ox) / rx - 0.5, (y - oy) / ry - 0.5];
  }, file);
}

/* ---------- vectors ---------- */

const ROAD_RANK = { motorway: 1, trunk: 1, primary: 1, secondary: 2, tertiary: 3 };

function classify(p) {
  if (p.kind) return { kind: p.kind, rank: p.rank ?? 2 };
  if (p.waterway === 'river') return { kind: 'water', rank: 1 };
  if (p.waterway === 'stream' || p.waterway === 'canal') return { kind: 'water', rank: 3 };
  if (p.railway === 'subway' || p.railway === 'rail' || p.railway === 'light_rail') return { kind: 'rail', rank: 2 };
  if (p.highway) {
    const rank = ROAD_RANK[p.highway];
    return rank ? { kind: 'road', rank } : null; // footpaths and alleys are left out
  }
  return null;
}

const USUAL_LANES = { motorway: 4, trunk: 4, primary: 3, secondary: 2 }; // each way, where the data does not say

/** Width of one way's paving in metres: as surveyed, or from its lanes. */
function paved(p) {
  const lanes = parseFloat(p.lanes) || (USUAL_LANES[p.highway] ?? 1) * (p.oneway === 'yes' ? 1 : 2);
  return Math.min(60, parseFloat(p.width) || lanes * 3.3 + 1);
}

function parseGeoJson(json, lines, hubs, buildings) {
  for (const f of json.features ?? [json]) {
    const p = f.properties ?? {}, g = f.geometry;
    if (!g) continue;
    if (g.type === 'Point' && (p.hub || p.station === 'subway' || p.railway === 'station')) {
      hubs.push({ name: p['name:en'] ?? p.name ?? 'Hub', nameKo: p['name:ko'] ?? p.name, lon: g.coordinates[0], lat: g.coordinates[1], weight: p.weight });
      continue;
    }
    if (g.type === 'Polygon' || g.type === 'MultiPolygon') { parseBuilding(f, buildings); continue; }
    const c = classify(p);
    if (!c) continue;
    const parts = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const coords of parts) {
      if (coords.length < 2) continue;
      // Long road tunnels should not be draped over the mountain above them.
      const tunnel = p.tunnel && p.tunnel !== 'no';
      const under = Boolean(tunnel && p.highway && metres(coords) > 250);
      if (Math.abs(coords[0][0]) > 180 || Math.abs(coords[0][1]) > 90) throw new Error('GeoJSON must be lon/lat (EPSG:4326)');
      lines.push({ ...c, under, buried: Boolean(tunnel && p.railway && p.railway !== 'subway'), name: p['name:en'] ?? p.name ?? '', ko: p['name:ko'] ?? p.name, coords: coords.map((q) => (c.kind === 'road' ? [q[0], q[1], paved(p), p.oneway === 'yes', p['name:en'] ?? p.name ?? ''] : [q[0], q[1]])) });
    }
  }
}

/** Footprint polygons: OSM `building=*`, or any polygon that carries a height or `kind: "building"`. */
function parseBuilding({ id, properties, geometry: g }, out) {
  const p = properties ?? {};
  if ((!p.building || p.building === 'no') && p.kind !== 'building' && p.height === undefined) return;
  const positive = (v) => (parseFloat(v) > 0 ? parseFloat(v) : 0);
  const height = positive(p.height) || positive(p['building:levels'] ?? p.levels) * 3.2;
  for (const [ring] of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
    if (!(ring?.length > 3)) continue;
    const [lon0, lat0] = ring[0];
    if (!(Math.abs(lon0) <= 180 && Math.abs(lat0) <= 90)) throw new Error('GeoJSON must be lon/lat (EPSG:4326)');
    const flat = ring.slice(0, -1).map((q) => [(q[0] - lon0) * 88140, (q[1] - lat0) * 110990]);
    let twice = 0, cx = 0, cy = 0;
    flat.forEach(([x, y], i) => { const [u, v] = flat[(i + 1) % flat.length], k = x * v - u * y; twice += k; cx += (x + u) * k; cy += (y + v) * k; });
    if (!(Math.abs(twice) > 2)) continue;
    cx /= 3 * twice; cy /= 3 * twice;
    out.push({
      id: String(id ?? `${lon0},${lat0}`), name: p['name:en'] ?? p.name ?? '', type: p.building ?? 'yes',
      lon: lon0 + cx / 88140, lat: lat0 + cy / 110990, area: Math.abs(twice) / 2, height, outline: flat.map(([x, y]) => [x - cx, y - cy]),
    });
  }
}

const KM = 1000, dist = (a, b) => Math.hypot((a[0] - b[0]) * 88140, (a[1] - b[1]) * 110990);
const metres = (coords) => coords.reduce((s, c, i, a) => (i ? s + dist(c, a[i - 1]) : 0), 0);
const focusDistance = (c) => Math.min(...VALLEY.map((s) => dist(c, [s.lon, s.lat]))); // from the nearest of the four stations

/** OSM splits lines into many short ways, drawn in either direction; rejoin them. */
function stitch(lines, anyName = false) {
  // Rail names change mid-line (Line 3 becomes the Ilsan Line), so match on kind alone.
  const key = (l, c) => `${l.kind}|${anyName || l.kind === 'rail' ? '' : l.name}|${c[0].toFixed(6)},${c[1].toFixed(6)}`;
  const ends = new Map(), used = new Set();
  for (const l of lines) for (const c of [l.coords[0], l.coords.at(-1)]) { const k = key(l, c); ends.has(k) ? ends.get(k).push(l) : ends.set(k, [l]); }
  const unit = (a, b) => { const d = dist(a, b) || 1; return [((b[0] - a[0]) * 88140) / d, ((b[1] - a[1]) * 110990) / d]; };
  return [...lines].sort((a, b) => metres(b.coords) - metres(a.coords)).flatMap((seed) => {
    if (used.has(seed)) return [];
    used.add(seed);
    let coords = [...seed.coords];
    for (let side = 0; side < 2; side++) {
      for (;;) {
        const tip = coords.at(-1), h = unit(coords.at(-2), tip);
        let best = null, score = 0.5; // continue only within 60 degrees of straight ahead
        for (const l of ends.get(key(seed, tip)) ?? []) {
          if (used.has(l)) continue;
          const c = dist(l.coords[0], tip) < 1 ? l.coords : [...l.coords].reverse(), d = unit(c[0], c[1]), dot = h[0] * d[0] + h[1] * d[1];
          if (dot > score) { score = dot; best = [l, c]; }
        }
        if (!best) break;
        used.add(best[0]); coords.push(...best[1].slice(1));
      }
      coords.reverse(); // extend the other end, then restore the original direction
    }
    return [{ ...seed, coords }];
  });
}

/** Keep the network legible: prominent lines near the focus, one per corridor. */
function selectLines(lines) {
  const caps = { road: 36, rail: 5, water: 16 }, near = { road: 45, rail: 45, water: 25 };
  const score = (l) => {
    const mean = l.coords.reduce((s, c) => s + focusDistance(c), 0) / l.coords.length;
    return (metres(l.coords) * (4 - l.rank)) / (1 + (mean / (2.6 * KM)) ** 2);
  };
  return ['road', 'rail', 'water'].flatMap((kind) => {
    const kept = [], points = [];
    const ranked = lines.filter((l) => l.kind === kind && metres(l.coords) > 600).map((l) => ({ l, s: score(l) })).sort((a, b) => b.s - a.s);
    for (const { l } of ranked) {
      if (kept.length >= caps[kind]) break;
      // The second carriageway (or track) of a corridor already drawn is skipped.
      const pts = densify(l.coords, 40);
      const shared = pts.filter((p) => points.some((q) => dist(p, q) < near[kind])).length / pts.length;
      if (shared > 0.55) continue;
      kept.push(l); points.push(...pts);
    }
    return kept;
  });
}

const PIECE = 40; // metres: the shortest stretch worth adding

/**
 * selectLines leaves out main roads that are short or run partly beside a line it kept, and
 * so tears holes in the middle of roads. Every stretch that no line runs along is added here.
 */
function fillRoads(kept, lines) {
  const grid = new Map(), cell = (v) => Math.floor(v / APART);
  const walk = (coords) => {
    const P = coords.map(flat);
    return P.map(([x, y], i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { x, y, tx: (b[0] - a[0]) / d, ty: (b[1] - a[1]) / d }; });
  };
  const lay = (points) => { for (const p of points) { const key = `${cell(p.x)},${cell(p.y)}`; grid.has(key) ? grid.get(key).push(p) : grid.set(key, [p]); } };
  const beside = ({ x, y, tx, ty }) => {
    for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (const q of grid.get(`${cell(x) + u},${cell(y) + v}`) ?? []) {
      const dx = q.x - x, dy = q.y - y;
      if (Math.abs(dx * q.tx + dy * q.ty) < 7 && Math.abs(dx * q.ty - dy * q.tx) < APART && Math.abs(q.tx * tx + q.ty * ty) > 0.8) return true;
    }
    return false;
  };
  for (const l of kept) if (l.kind === 'road') lay(walk(densify(l.coords, 10)));
  const pieces = [];
  for (const l of lines.filter((r) => r.kind === 'road').sort((a, b) => metres(b.coords) - metres(a.coords))) {
    const C = densify(l.coords, 10), P = walk(C), open = P.map((p) => !beside(p)), fresh = [];
    for (let i = 0; i < C.length; i++) {
      if (!open[i]) continue;
      let to = i; while (to < C.length - 1 && open[to + 1]) to++;
      const from = Math.max(0, i - 1), end = Math.min(C.length - 1, to + 1); // on to the point where it meets what is there
      if (end > from) { pieces.push({ ...l, coords: C.slice(from, end + 1).map((c) => [c[0], c[1], ...l.coords[0].slice(2)]) }); fresh.push(...P.slice(i, to + 1)); }
      i = to;
    }
    lay(fresh);
  }
  return [...kept, ...stitch(pieces, true).filter((l) => metres(l.coords) > PIECE)];
}

const APART = 45, flat = (c) => [c[0] * 88140, c[1] * 110990];

/** Points along every one-way carriageway, by grid square, to find the other half of a divided road. */
function oneWays(lines) {
  const grid = new Map();
  for (const l of lines) if (l.kind === 'road' && l.coords[0][3]) {
    const P = densify(l.coords, 10).map(flat);
    P.forEach(([x, y], i) => {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, key = `${Math.floor(x / APART)},${Math.floor(y / APART)}`;
      const point = { x, y, tx: (b[0] - a[0]) / d, ty: (b[1] - a[1]) / d, half: l.coords[0][2] / 2, name: l.name };
      grid.has(key) ? grid.get(key).push(point) : grid.set(key, [point]);
    });
  }
  return grid;
}

/** A divided road is two lines in the data: this one is moved to the middle of both and given their full width. */
function spanCarriageways(line, grid) {
  const src = line.coords, C = [];
  for (let i = 1; i < src.length; i++) densify([src[i - 1], src[i]], 15).forEach((c, k) => { if (k || i === 1) C.push([c[0], c[1], ...src[i].slice(2)]); });
  const P = C.map(flat), n = C.length;
  const sides = P.map(([x, y], i) => {
    const a = P[Math.max(0, i - 2)], b = P[Math.min(n - 1, i + 2)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, tx = (b[0] - a[0]) / d, ty = (b[1] - a[1]) / d, half = C[i][2] / 2;
    let lo = -half, hi = half;
    if (C[i][3]) for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (const q of grid.get(`${Math.floor(x / APART) + u},${Math.floor(y / APART) + v}`) ?? []) {
      const dx = q.x - x, dy = q.y - y, off = dy * tx - dx * ty;
      if (q.name !== C[i][4] || Math.abs(dx * tx + dy * ty) > 8 || Math.abs(off) > APART || Math.abs(q.tx * tx + q.ty * ty) < 0.9) continue;
      lo = Math.min(lo, off - q.half); hi = Math.max(hi, off + q.half);
    }
    return { tx, ty, shift: (lo + hi) / 2, wide: hi - lo };
  });
  const even = (key) => { let v = sides.map((s) => s[key]); for (let pass = 0; pass < 2; pass++) v = v.map((_, i) => { const w = v.slice(Math.max(0, i - 4), i + 5); return w.reduce((s, e) => s + e, 0) / w.length; }); return v; };
  const shift = even('shift'), wide = even('wide');
  return { ...line, coords: P.map(([x, y], i) => [(x - sides[i].ty * shift[i]) / 88140, (y + sides[i].tx * shift[i]) / 110990, wide[i]]) };
}

function densify(coords, step) {
  const out = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], b = coords[i], n = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/**
 * Buried rail surfaces as a soundline only if it is local metro in all but tagging
 * (the Ilsan Line under Samsong), not an express passing deep below (GTX-A).
 */
function servesStations(line, hubs) {
  const pts = densify(line.coords, 40);
  const stops = new Set(hubs.filter((h) => pts.some((p) => dist(p, [h.lon, h.lat]) < 150)).map((h) => h.name)).size;
  return stops >= 2 && metres(line.coords) / stops < 3 * KM; // metro spacing
}

/** One hub per station; those of the valley lead, the rest fade with distance. */
function rankHubs(hubs) {
  const seen = new Set();
  return hubs.filter((h) => !seen.has(h.name) && seen.add(h.name)).map((h) => {
    const d = focusDistance([h.lon, h.lat]);
    return { ...h, weight: h.weight ?? (d < 1.2 * KM ? 1 : Math.max(0.3, 0.75 - d / (12 * KM))) };
  });
}
