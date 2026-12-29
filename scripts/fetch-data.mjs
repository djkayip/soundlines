/**
 * Downloads real terrain and map data for the Gupabal–Jichuk area into ./data.
 *   npm run fetch-data            everything
 *   npm run fetch-data buildings  just one of: elevation, map, buildings, lanes
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { fromUrl } from 'geotiff';

const AREA = { west: 126.855, south: 37.585, east: 126.9995, north: 37.712 };
const DATA = new URL('../data/', import.meta.url);
const only = process.argv[2];

/** Copernicus GLO-30: a cloud-optimised GeoTIFF, so only the needed window is transferred. */
async function elevation() {
  const id = 'Copernicus_DSM_COG_10_N37_00_E126_00_DEM';
  const image = await (await fromUrl(`https://copernicus-dem-30m.s3.amazonaws.com/${id}/${id}.tif`)).getImage();
  const [ox, oy] = image.getOrigin(), [rx, ry] = image.getResolution();
  const x0 = Math.floor((AREA.west - ox) / rx), x1 = Math.min(image.getWidth(), Math.ceil((AREA.east - ox) / rx));
  const y0 = Math.floor((AREA.north - oy) / ry), y1 = Math.ceil((AREA.south - oy) / ry);
  const [band] = await image.readRasters({ window: [x0, y0, x1, y1], samples: [0] });
  const width = x1 - x0, height = y1 - y0;
  await writeFile(new URL('elevation.json', DATA), JSON.stringify({
    source: 'Copernicus DEM GLO-30',
    attribution: '© DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA',
    // Bounds refer to the centres of the outermost pixels.
    bounds: [ox + (x0 + 0.5) * rx, oy + (y1 - 0.5) * ry, ox + (x1 - 0.5) * rx, oy + (y0 + 0.5) * ry],
    width, height, data: Array.from(band, (v) => Math.round(v * 10) / 10),
  }));
  console.log(`elevation.json: ${width} × ${height} samples`);
}

const BOX = `${AREA.south},${AREA.west},${AREA.north},${AREA.east}`;
const round = (v) => Math.round(v * 1e6) / 1e6;
const pick = (tags, keep) => Object.fromEntries(keep.filter((k) => tags?.[k]).map((k) => [k, tags[k]]));

async function overpass(query) {
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST', body: new URLSearchParams({ data: query }), headers: { 'User-Agent': 'soundlines-data-fetch/1.0' },
  });
  if (!res.ok) throw new Error(`Overpass answered HTTP ${res.status}; try again in a minute`);
  const { elements, remark } = await res.json();
  if (remark) throw new Error(`Overpass: ${remark}`); // a timeout still arrives as HTTP 200
  return elements;
}

async function save(file, features) {
  await writeFile(new URL(file, DATA), JSON.stringify({ type: 'FeatureCollection', attribution: '© OpenStreetMap contributors (ODbL)', features }));
  console.log(`${file}: ${features.length} features`);
}

async function map() {
  const elements = await overpass(`[out:json][timeout:60];(
    way[highway~"^(motorway|trunk|primary|secondary)$"](${BOX});
    way[railway~"^(subway|rail|light_rail)$"][!service](${BOX});
    way[waterway~"^(river|stream|canal)$"](${BOX});
    node[railway=station](${BOX}););out geom;`);
  const keep = ['name', 'name:en', 'name:ko', 'highway', 'railway', 'waterway', 'station', 'tunnel', 'oneway', 'lanes', 'width', 'ref'];
  await save('map.geojson', elements.map((e) => ({
    type: 'Feature', id: `${e.type}/${e.id}`, properties: pick(e.tags, keep),
    geometry: e.type === 'node' ? { type: 'Point', coordinates: [round(e.lon), round(e.lat)] }
      : { type: 'LineString', coordinates: e.geometry.map((p) => [round(p.lon), round(p.lat)]) },
  })));
}

/** Every footprint is kept: the size threshold is a percentile, so it needs the whole population. */
async function buildings() {
  const elements = await overpass(`[out:json][timeout:170];(way[building](${BOX});relation[building][type=multipolygon](${BOX}););out geom qt;`);
  const keep = ['building', 'height', 'building:levels', 'name', 'name:en'];
  const closed = (g) => g?.length > 3 && g[0].lat === g.at(-1).lat && g[0].lon === g.at(-1).lon;
  await save('buildings.geojson', elements.flatMap((e) => {
    // Courtyards are dropped; an outline split over several ways is skipped.
    const outers = (e.type === 'way' ? [e.geometry] : e.members.filter((m) => m.role === 'outer').map((m) => m.geometry)).filter(closed);
    return outers.map((g, i) => ({
      type: 'Feature', id: `${e.type}/${e.id}${i ? `/${i}` : ''}`, properties: pick(e.tags, keep),
      geometry: { type: 'Polygon', coordinates: [g.map((p) => [round(p.lon), round(p.lat)])] },
    }));
  }));
}

/** Lanes and footpaths where one walks on site: only for the map in the corner, which reads them when a walk begins. */
const WALKS = ['37.6430,126.9110,37.6565,126.9310', '37.5945,126.8930,37.6150,126.9200']; // Jichuk-dong; round Seobuk Hospital
async function lanes() {
  const elements = await overpass(`[out:json][timeout:60];(${WALKS.map((b) => `way[highway~"^(tertiary|unclassified|residential|living_street|service|pedestrian|footway|path|cycleway|track|steps)$"][access!~"^(private|no)$"][service!~"^(parking_aisle|driveway)$"][footway!~"^(crossing|sidewalk)$"](${b});`).join('')});out geom;`);
  const foot = /^(pedestrian|footway|path|cycleway|track|steps)$/, five = (v) => Math.round(v * 1e5) / 1e5;
  await writeFile(new URL('lanes.json', DATA), JSON.stringify({ attribution: '© OpenStreetMap contributors (ODbL)', lanes: elements.map((e) => ({ foot: foot.test(e.tags.highway), coords: e.geometry.map((p) => [five(p.lon), five(p.lat)]) })) }));
  console.log(`lanes.json: ${elements.length} lanes`);
}

await mkdir(DATA, { recursive: true });
const jobs = Object.entries({ elevation, map, buildings, lanes }).filter(([name]) => !only || only === name);
const results = await Promise.allSettled(jobs.map(([, run]) => run()));
results.forEach((r, i) => { if (r.status === 'rejected') { console.error(`${jobs[i][0]} failed:`, r.reason.message); process.exitCode = 1; } });
