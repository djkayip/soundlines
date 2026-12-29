# Terrain data

`elevation.json` (Copernicus DEM GLO-30), `map.geojson` and `buildings.geojson` (OpenStreetMap, ODbL) come from
`npm run fetch-data`. You can replace them or add your own.

Files placed here are picked up automatically by `npm run dev` and `npm run build`.
`lanes.json` (`npm run fetch-data lanes`) holds lanes and footpaths where one walks on site; only the map in the corner uses it, from the start of a walk.
With nothing here, the world uses the built-in procedural model. Elevation, lines and
buildings fall back independently, so you can supply just one.

| What | Formats | Notes |
| --- | --- | --- |
| Elevation | `.tif` / `.tiff` GeoTIFF | First band, metres. EPSG:4326, 4737, 3857, 5179, 5185, 5186 or 32652 |
| Elevation | `.json` heightmap | See below |
| Building footprints | `.geojson` / `.json` | Polygons, WGS84 lon/lat. See below |
| Roads, rail, streams, stations | `.geojson` / `.json` | WGS84 lon/lat. OpenStreetMap tags work as they are |

Area covered: west 126.872, south 37.603, east 126.996, north 37.695. Partial
coverage is fine; gaps use the procedural model. Only the first elevation file
(alphabetically) is used.

## Heightmap JSON

Row 0 is the northern edge. `data` may be flat or an array of rows; use `null` for gaps.

```json
{ "bounds": [126.872, 37.603, 126.996, 37.695], "width": 256, "height": 256, "data": [41.2, 41.9] }
```

## GeoJSON properties

- Roads: `highway` = motorway, trunk, primary, secondary or tertiary (smaller ones are ignored). `lanes`, `width` and `oneway` set how wide each is drawn
- Rail: `railway` = subway, rail or light_rail
- Water: `waterway` = river, stream or canal
- Hubs: Point features with `railway=station`; stacked-disc trees cluster around them
- Buildings: Polygon or MultiPolygon with `building`, `height` or `kind: "building"`. Area is measured from the
  outline; height comes from `height` (metres) or `building:levels`. Include every building, not just large ones:
  the size threshold is a percentage of them all. Without footprints, generated sites are used instead
- Or set `kind` (`road`, `rail`, `water`) and `rank` (1 to 3) directly

An `attribution` string at the top level of either JSON format is shown in the Controls panel.
Long road tunnels are left out of the world and dashed on the map; also left out are buried rail lines without metro-like station spacing, and parallel carriageways are merged.

A file that cannot be read is skipped, and the reason is shown in the Controls panel.
