# Soundlines

A procedural Three.js world that reinterprets the Gupabal and Jichuk-dong basin
on the Seoul/Goyang border, scattered with ruins that stand where the area's largest and tallest
real buildings are. A full day passes every three minutes, and the trees glow after dark. All geometry, colour, sky and motion is generated in
code; there are no models, textures or HDRIs.

```bash
npm install
npm run dev
```

## Controls

| Key | Action |
| --- | --- |
| 1 / 2 / 3 | Flight, cinematic, walk |
| W / S or Up / Down | Nose down / up (inverted, like a stick; switch it in the panel) |
| Drag, second finger | On phones and tablets: fly the way the finger moves; turbo |
| A / D or Left / Right | Bank and turn |
| Jump, phone in hand (Walk; or Space) | Shoot up some 50 m; walk on and you travel through the air, stand still and you float down |
| − / + | Slower, down to hovering / faster (touch: the round button 호버) |
| Space (hold) | Turbo |
| Q / E, Shift | Sink / rise, slow down |
| O (or F), or the seed at the bottom right | Sow a gathered seed (each kind unfolds in its own way); it sprouts at once, on foot right where you look, is remembered on this device and keeps the seed's two hoops round its foot |
| R | Screenshot, saved as a file with place, heading, hour and weather written under it |
| T | New seed for the ruins |
| P | Play or pause the day |
| H | Show or hide the panel |
| M | Closer or wider map (or click the map). The way ahead is always up; the coral half of the needle points north |

**Walk** is for a phone out in the valley: allow location and motion, and the world shows the very place you stand on and the way you look, and moves as you walk. It needs `https`. If the direction is off, drag sideways. Two fingers draw the view nearer; let go, and it springs back. Switch to Flight, and you float up from where you stand and gather speed. Seeds do not come by themselves there: walk up to one (15 m) and touch it on the screen. 24 always stand in Jichuk-dong and sixteen in the streets and the park by Seobuk Hospital (`?start=seobuk` opens there). Anywhere else you start at Wonheung station and your steps carry you from there. Others see you where you really are, as an upright, hovering form in your colour, turned the way you look; open the site with `?alone=1` to walk unseen.

It starts in flight, 5 m above a road by Wonheung station, facing Bukhansan (in orbit, if the system asks for reduced motion). You ride a craft 7 to 8 m long, at about 147 km/h, or 540 in turbo; the Speed slider goes up to three times that. In flight, dragging works as a stick, the wheel is the throttle, and a second finger is the turbo.

URL options: `?seed=77`, `?ruins=3` (ruin seed), `?size=8` (building threshold in percent),
`?style=inverted|cluster|shell|sweep`, `?collapse=60&erosion=65&burial=45&overgrowth=75` (state of the ruins, 0 to 100; these are the defaults),
`?time=18.3` (hold the clock at that hour), `?weather=clear|cloudy|fog|rain|snow` (instead of the real weather), `?date=2027-01-22` (the moon of that evening), `?mode=fly|cinematic|walk|orbit`, `?start=seobuk` (begin by Seobuk Hospital), `?route=1&d=900` (start point of the flythrough), `?hud=0` (clean frame for captures),
`?room=friends` (a valley of your own to meet in), `?alone=1` (no other visitors),
`?perf=1` (frame rate, script time and triangles on screen), `?perf=test` (about a minute of measurements: which part costs this device how much, with the margin of error), `?quality=phone|full` (a touch device gets `phone`: coarser forms far away, fewer pixels, held at an even 30 fps if it cannot reach 60), `?contact=0|1` (shade where things meet; off on phones unless asked for).

## Shaping the ruins

The Ruins section of the panel sets how they look. A design never changes with its decay, so the same
building can be followed from new to remnant. The flowing ruins (*sweep*) stand in five ages side by side, from
worn to remnant, and the sliders move them all. Ruins are recut in the background, which takes a few seconds.

| Control | Effect |
| --- | --- |
| Mixed, Inverted, Cluster, Shell, Sweep | One style everywhere, or the one that suits each building's proportions |
| Fresh, Worn, Ancient, Remnant | Presets for the four sliders below; Ancient is where the world starts, Remnant is far more ruined |
| Collapse | How much has come down: the crown, chambers and skin, first on each ruin's weak side, and the rubble below |
| Erosion | Rounded edges, washed-out walls, fallen facing stone, rain streaks |
| Burial | How far a ruin has sunk and tilted, and how high the ground has drifted against it |
| Overgrowth | Lichen, and how many trees root in the stone |

## How it fits together

- `src/data` loads files from `data/` (see `data/README.md`) or falls back to `ProceduralGeo`.
- `src/open` makes it an open world. The map is made of regions (`REGIONS` in `config.js`), so far the valley and
  the neighbourhood of Seobuk Hospital. A worker plans a region when a visitor comes within 4 km of it: ground,
  tracks, ruins, trees, plants, seeds. All its trees and a light form of its ruins then stand there for the far
  view; full ruins, small plants and stones exist only near the visitor.
- `src/terrain/HeightField` splits elevation into a smooth floor and faceted ridges, and answers
  placement queries (height, slope, distance to tracks and water).
- `src/flora` grows the trees. `TreeGenome` draws a tree's genes from its seed and site;
  `ForestPlan` turns the most distinct genomes into archetype geometry, `Forest` draws every tree from its
  nearest archetype, and deforms each one individually in the vertex shader. The forest of a region is one batch.
  A tree has the same mesh at every distance; mesh density is chosen once, lower on touch devices.
- `src/ruins/siteSelection` keeps the top 20% of footprints by area or height (`RUINS` in `config.js`,
  or the panel), then `RuinPlan` stands the most prominent ones apart from each other and clear of the
  soundlines. A site may shift by up to 64 m to find open ground; sizes are close to the real buildings.
- `src/ruins/sculpt` turns a building into a ruin. A seed made of the building id and the ruin seed gives
  a genome; one of three forms in `src/ruins/forms` (a pyramid standing on its point, Brutalist cluster towers and
  the Harbin Opera House) describes it as solids and voids; `decay` breaks, wears and buries it; `contour`
  meshes the result with crisp edges and few triangles on flat walls. This runs in a pool of workers.
  Trees and shards then root in its crevices and terraces.
- `src/ruins/ruinMaterial` draws brick courses, cast joints, tiles, stairs and rubble in the shader, along
  with stains and lichen. Courses, steps and doorways have real
  sizes, so they tell how large a ruin is. Lines fade into plain colour with distance.
- `src/atmosphere/DayCycle` runs 24 hours in 180 seconds. Its `KEYS` list holds the mood of each hour
  (sky, light, fog, ground, glow) and writes it into `src/core/uniforms.js`, which every shader shares.
  One light plays sun and moon, changing over while it is dark. It also times the dawn mist (`mist.js`).
- `src/atmosphere/GlowField` lets the trees light the land at night. Each tree adds a pool of its colour,
  at its current brightness, to a small map that ground, ridges, ruins and plants sample. One draw call.
- `src/seeds/SeedSystem` sets 48 seeds in the valley and 16 by Seobuk Hospital hovering between trees and tracks, each in the colour of the tree it will be, with genes of two parents. `Garden` and `sowing.js` grow what the visitor sows; `?sow=3` puts seeds in the hand for trials.
  A tall thread of light marks each from afar.
  Fly close and your craft pulls at a seed like a magnet until it tears loose and is drawn in, winding between the trees like a river, moved by the field, the wind and what stands in its way (sliders: Attraction, Swirl, Air drag); the number at the top counts them, and
  the map shows those still waiting. With none in sight the nearest shows at the map's rim.
- `src/camera/FlightController` is the flight model, with no DOM or rendering in it. It runs in fixed
  small steps, so it handles the same at any frame rate. The nose sits on a spring (`FLIGHT.spring`,
  `damping`, `give`): let go of up or down and it swings back once, just past the line, and rests.
- `src/core/color.js` authors palette colours as they should look on screen, inverted through AgX with the look of this world. Everything solid is matt (`src/core/clay.js`) and lit from all round by `src/atmosphere/Ambience.js`.

## Visitors together

Everyone on the site shares one valley. The others are whale-shaped craft (or hovering upright forms, if they are on foot), each in its own colour, and are arrows
on the map; when somebody takes in a seed, all see it. Up to 24 meet in one valley, further visitors in the next.
All see the same trees, ruins and seeds, so seed and ruin settings are fixed there (`ONE_WORLD` in `config.js`); with `?alone=1` they are yours to change.

A site of plain files cannot pass messages on, so this takes a small relay (`server/`). `npm run dev` brings its own.
For the web it runs on Cloudflare's free plan:

```bash
cd server
npx wrangler login
npx wrangler deploy
```

Put the address it prints into `RELAY` in `src/config.js`, with `wss://` in front and `/together` at the end, and publish.
`ORIGINS` in `server/wrangler.toml` lists the sites that may use it. While `RELAY` is empty, everyone flies alone.

The relay passes on positions, colours and which seeds are gone. It asks for no names and stores no personal data.

## Adding a species

Extend `TreeSpecies` in `src/flora/species/`, define `genes`, `suitability(site)` and
`build(genes, rng, detail, mb)`, set `motion` (twist, pulse, coil, sweep) so it moves in its own way, then
add it to `species/index.js`. With `late = true` it is planted after everything else on free ground (numbers in `LATE`, `ForestPlan.js`), and nothing that stood before moves. Planting, batching, wind, shadows, night glow (in the species' `swatch` colour) and the HUD toggle follow from that. Call
`mb.rock(pivot, tier, tilt)` before a part to make it rock on its own joint, as the disc trees do.

## Weather and moon

The world has the weather of the real valley: cloud, fog, rain, snow, fine dust, wind. The page asks
[Open-Meteo](https://open-meteo.com/) for it every 15 minutes (CC BY 4.0, free for non-commercial use), always for the same point
in the middle of the valley, never for the visitor's place. The figures come from weather models, not from a station on the spot.
Without an answer the sky is clear. Phase, height and hour of the moon are worked out here for today's date (`src/weather/moon.js`).
Buttons under Weather in the panel choose another weather, for you alone.

## Terrain data

`data/` holds real elevation (Copernicus DEM GLO-30) and OpenStreetMap lines, stations and building
footprints. Refresh them with `npm run fetch-data`. If you publish the project, keep the credits
shown in the settings panel: both licences require attribution.

One world unit is one metre. The living world covers the valley from Wonheung through Samsong and
Jichuk to Gupabal, 6.5 by 3.9 km, and all within 1.5 km of Seobuk Hospital in Eunpyeong, with real terrain beyond it as far as Bukhansan.

Heights are exaggerated 1.5×, and distant mountains by a further 1.5× (`FAR_LIFT` in `config.js`). At 30 m resolution sharp granite summits are smoothed, so Baegundae
reads about 802 m instead of 836 m. Remove the data files to use the procedural model, whose peaks,
roads and streams are approximate and hand-placed.
