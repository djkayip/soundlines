# soundlines / 소리숲길

Procedural Three.js world of the Gupabal–Jichuk-dong basin (Seoul/Goyang). See `README.md` for usage and `data/README.md` for data formats.

## 1. Context and artistic vision

**Lineage.** A web-native evolution of the 2017 mobile art project *soundlines (소리숲길)*, which treats the city as a superorganism shaped by bottom-up, emergent interactions between urban data, virtual flora, sound and human movement.

**Concept.** The real topography and OSM building footprints, reimagined as a serene, post-civilization parallel world that blurs the boundary between Earth and an ancient alien civilization. Turquoise ground, coral-orange and golden sculptural flora, magenta mountains, monumental Brutalist–Deconstructivist ruins.

**Flora aesthetic.** A paradox: a world whose living plants have the forms of abstract sculpture. This holds for every species, present and future. Form is constructed (taut lines, clear edges, steady rhythm, deliberate geometry), never a likeness of real plants and never softly organic; life shows in how it moves, breathes, grows and glows. When a form turns too organic, bring back its edges and structure, not less motion.

**Dual experience**
1. *Remote web mode (current):* desktop and mobile web, through airplane-style Flight, Orbit and Cinematic spline cameras.
2. *On-site parallel reality mode (planned, no code yet):* on a phone in Gupabal–Jichuk-dong, GPS and device orientation place the walker in this world, so reality and its virtual counterpart are experienced at once.
3. *Emergent sound ecosystem (planned, no code yet):* each plant species and visitor trace generates its own spatial audio texture (Web Audio API), echoing the original project.

Prefer choices that keep 2 and 3 possible. Do not build them unless asked.

## 2. Architecture and data

| Area | Files |
| --- | --- |
| Entry, assembly | `src/main.js` (loop, URL options), `src/World.js` (scene, layers, reseeding), `src/config.js` (all tunable constants) |
| Shared | `src/core/`: `uniforms.js` (time, wind, light, fog, glow; shared by reference), `color.js` (palette authored as on-screen colours, inverted through ACES), seeded `prng.js`, `noise.js`; `quality.js` (what a phone draws more coarsely), `drawList.js` (which trees, ruins and tracks are drawn, and how finely), `Pace.js` (even frame rate) |
| Terrain, tracks | `src/terrain/`: `HeightField` (height, slope, distance queries; strips buildings from the surface model; coarse real terrain out to Bukhansan), `Terrain`, `Soundlines` (glowing roads, metro, streams), `Rocks` |
| Ruins | `src/ruins/`: `siteSelection` (top 20% of footprints by area or height) → `Ruins` (style per site, placement, clearance, flight cushion; one `BatchedMesh`) → `Quarry` (worker pool) → `sculpt.js` (genome → form → decay → mesh). `forms/`: `inverted`, `cluster`, `shell`. `decay.js` (all decay rules and presets), `solids.js` (signed distance solids, `Field`), `contour.js` (adaptive dual contouring), `ruinMaterial` (masonry drawn in the shader) |
| Flora | `src/flora/`: `TreeGenome` → `Forest` (archetypes; one `BatchedMesh`; per-tree data texture) → `floraMaterial` (motion and night glow in shaders); species in `species/`; ground shards in `Undergrowth` |
| Seeds | `src/seeds/`: `SeedSystem` (scatters them beside trees, their states, gathering), `seedFlight.js` (the way in, a function of time and the visitor's place only), `seedGeometry.js`, `Motes` (halos and sparks); counter in `src/ui/SeedCounter.js`, light over the view in `PostFX` (`uRipple`) |
| Day and night | `src/atmosphere/`: `DayCycle` (`KEYS` = mood per hour, mist timing), `GlowField` (map of the light trees cast after dark), `mist.js` (dawn mist and the haze that thins with height, shared by all shaders); also sky, ring clouds, wind, gliders. The valley floor's colour is in `src/terrain/groundShade.js`, shared with the earth drifted against ruins |
| Camera | `src/camera/`: `CameraRig` (modes), `FlightController` (physics, no DOM or rendering), `FlightInput` |
| Post, UI | `src/post/`, `src/ui/HUD.js`, `src/ui/MiniMap.js` (the real place, turned so that the way ahead is up, from `dataset.streets`; a coarse sheet of everything and a sharp one of the surroundings, redrawn a little at a time) |

**Pipeline.** `npm run fetch-data` writes Copernicus elevation and OSM lines, stations and footprints to `data/`. `GeoDataLoader` picks up whatever is there. Elevation, lines and stations fall back independently to `ProceduralGeo`, and buildings to generated ruin sites, so the app must always run with `data/` empty. Keep the attribution credits visible in the HUD.

**Coordinates (critical for future GPS alignment)**
- `src/data/projection.js` is the only place that converts WGS84 lon/lat to world x/z (`lonLatToWorld`, `worldToLonLat`). Never duplicate, offset or rotate this mapping elsewhere.
- x = east, north = −z, `ORIGIN` = the middle of the valley (126.893, 37.646), **1 unit = 1 m**. Heights use `VERTICAL` (1.5× exaggeration) and `DATUM_M` (20). Mountains beyond `WORLD` are lifted a further `FAR_LIFT` (1.5×, reached 3 km out); set it to 1 for true angles on site.
- The whole valley is planted, Wonheung, Samsong, Jichuk and Gupabal (`VALLEY`): a rectangle of ±3.25 km east-west by ±1.95 km north-south (`CORE`), with sparser land to ±4.55 by ±3.25 km (`WORLD`) and bare real terrain to ±13 km (`FAR_HALF`). Test positions against these with `beyond()` in `math.js`. One may fly as far as Baegundae (`FLY`): beyond `WORLD`, `heightAt` follows the coarse far triangles exactly, and only the last few hundred metres turn a visitor back. Both are whole numbers of 1.3 km terrain tiles.
- A visit always begins over Wonheung station (`START`) facing Bukhansan (`SUMMIT`, both in `config.js`), whatever the seeds; `CameraRig.takeOff()` picks a spot 5 m above a road or the metro line within 540 m of it, with a clear view and, if possible, the track running ahead.
- Terrain and tracks stay at their true positions. Ruins are about the size of real buildings but may shift up to 64 m (`RUINS.drift`) to find open ground, so never use them as positional landmarks.

## 3. Build, test, controls

```bash
npm run dev          # http://localhost:5173; Vite allows one dev server per project
npm run build        # must finish without errors
npm run preview      # serve the production build
npm run fetch-data   # refresh data/ (optional argument: elevation | map | buildings)
```

There is no automated test suite or linter. After visual changes, run the build, then check in the browser:
- no console errors or shader warnings;
- draw calls and triangles with `?perf=1` (also for real phones), in several places and with turbo, and once with `?quality=phone`;
- a look at day, sunset and night (`?time=11`, `?time=18.3`, `?time=0`) and dawn (`?time=6.1`).

`FlightController` can be imported in plain Node for physics checks, and `sculpt.js` for mesh checks: keep `solids`, `contour`, `decay`, `forms/` and `sculpt` free of `three` and the DOM, since they also run in workers.

| Input | Action |
| --- | --- |
| 1 / 2 / 3 | Flight (default at start) / Cinematic / Orbit |
| W, S or ↑, ↓ | Nose down / up (inverted by default; HUD toggle). On touch devices not inverted: a finger dragged up noses up |
| A, D or ←, → | Bank and turn |
| Space (hold) | Turbo |
| Q / E, Shift | Sink / rise, slow down |
| Drag, wheel, second finger | Virtual stick, throttle, turbo (Flight) |
| R / T / P / H / M | New world seed / new ruin seed / play or pause the day / HUD / closer or wider map |

HUD: Time of Day (scrubber, Play/Pause, Dawn, Day, Sunset, Night), wind, speed, seeds, building size, ruin style, decay presets (Fresh, Worn, Ancient, Remnant) and sliders, species and layer toggles.
URL options: `seed`, `ruins`, `size`, `style`, `collapse`, `erosion`, `burial`, `overgrowth` (0–100), `time`, `mode`, `route`, `d`, `hud=0`, `perf=1` (figures on screen), `perf=test` (`SelfTest.js`: what this device spends its time on, part by part), `quality=phone|full`.

## 4. Strict rules

- **100% procedural.** Pure Three.js and Vite. No `.glb`, `.png`, HDRI, font or audio files, and no runtime requests to other hosts. Geodata in `data/` is the only input.
- **Performance.** Strictly under 180 draw calls everywhere, turbo included, at a smooth 60 fps. Use instancing, batching and vertex shaders, not per-object updates. Keep it mobile-browser friendly for on-site use: the measure is an iPhone 12, held at an even 30 fps if it cannot do 60. Everything drawn from the same stretch of an index goes out as one command (`drawList`: some 1,100 trees in under 200). Never guess what slows a phone: `script` leaves out the browser's graphics process, so run `?perf=test` there; a phone changes its own speed by half within seconds, so compare only with pictures drawn just before and after, as that test does. A fast Mac hides what a phone feels; the graphics time per process that macOS keeps (`ioreg -c AGXDeviceUserClient`, `accumulatedGPUTime`), read while WebKit draws at 487x863, has the same proportions as an iPhone 12, about a sixteenth. Shadows are drawn anew every frame on every device: the sun moves 2° a second, and every 4th frame was seen as jerks. Never write twice into a texture the graphics chip may still be reading: Safari waits for all queued work each time, which cost a quarter of every frame and does not show in Chrome. Small lists written every frame go through `Turns` (`drawList.js`). Draw nothing out of view, and nothing finer than a pixel (`quality.stray`). Every layer lists what is in view each frame; ruins and tracks have lighter drawings as well. In shaders, work out no marks too small to be seen (`if (px < ...)`): ruins cost a third of a frame before that. A phone never takes back fineness it has given up (`Pace`). Settings that differ on phones belong in `quality.js`, never in `matchMedia` checks elsewhere, and must not change where anything stands.
- **Ruins.** Three styles: *inverted* (a pyramid on its point, a form rare on Earth and so a sign of another civilization: tiers widening upward from one narrow foot, the same ribs fanning out from foot to sky, a stepped court sunk from above, a slit up each face, one stair cutting in from below; ash grey, never clay), *cluster* (Brutalist tower: splayed piers, hooded hollow chambers on a few headings, pyramid outline), *shell* (Harbin Opera House: two leaning domes, lifting sheets, ribbon wall). Orderly compositions only: shared headings, steady spacing, no scattered primitives. Masonry lines (courses, cast joints, tiles) are drawn in the shader, never as textures, and filtered so they fade with distance. No literal modern windows, office lights or formwork stains. At night they stay dark, moonlit silhouettes.
- **Decay.** `collapse`, `erosion`, `burial`, `overgrowth` (0–1). `DECAY` in `decay.js` holds the defaults the artist chose (0.6, 0.65, 0.45, 0.75), at which the designs can still be read; they are also the Ancient preset. Remnant keeps the earlier ones (0.89, 1, 0.84, 1). The less has come down, the more triangles stand: check the memory after changing them. Decay never changes a design or moves a ruin: placement uses the intact form, and forms draw the same random numbers at any setting. Rubble lies in the fan of the collapse and never on a track.
- **Distance fields.** Solids must not change faster than one unit per unit (divide steep ones down), or the mesher skips surface. No wall thinner than `g.thin`. Never blend two sets of coordinates in the shader; blend the drawings made from them.
- **Roads.** Each road's bundle is as wide as the real road: from OSM `width` or `lanes`, with both carriageways of a divided road joined and centred (`spanCarriageways`), and `half` on every path point. `distToTrack` is 0 across a wide road, so margins hold from its edge. The outer strands run true along both edges; each strand sheds light, plus a faint band over the whole road. Light is added to the ground, never a grey cover.
- **Main roads are whole.** `selectLines` keeps the long lines, then `fillRoads` adds every stretch of main road that none of them runs along, so no road breaks off halfway. A track fades only where it leads nowhere (`loose`).
- **Streams.** Never drawn like roads: a glassy surface with wandering banks that reflects the sky, with bow-shaped ripples running downstream and no lengthwise strands. On the map, a fine wave along a pale band. A long road tunnel is dashed there, and absent from the world.
- **Language.** Place names at the bottom left are in Korean.
- **Composition.** Keep open breathing room between ruins and clear, glowing tracks that nothing blocks.
- **Scale.** One unit is one metre, and distances, speeds and buildings are true to it. The visitor rides a whale-shaped craft 7–8 m long: 147 km/h cruise, 540 turbo, 70 slow. Cushion height and the gliders in `Creatures.js` (5.6–8 m) follow from that; never speed travel up or enlarge the gliders so that the valley feels small.
- **Scale cues.** Surfaces carry marks at real sizes, in layers from tens of metres down to centimetres, so something new appears at every distance: ground folds, dunes, cracks, ripples and pebbles (`groundMarks`), 16 cm brick courses, 2.8 m cast storeys, 20 cm steps and rare 2.3 m doorways (`ruinMaterial`). Never enlarge them to make them easier to see. Each fades before it is smaller than a pixel. Air starts to pale colours from 200 m (`hazeAt`).
- **Hills.** Purple low-poly hills stand wherever the land rises above `FACET_LINE` (44), with facets of 20 m, plus 112 or fewer invented outcrops (`KNOLLS` in `HeightField.js`) that keep off tracks, streams and the view to Bukhansan. Facets must go on until they are under the floor, or their hem hangs in the air.
- **Company.** Gliders (124 pods of 4, 16 of them in the first view) and particle flocks (`WindStreams.js`: around trees, high across the valley, and low along the tracks and over open ground) give scale by moving among the trees: add more rather than enlarging them.
- **Tree sizes.** `STATURE` in `Forest.js`: saplings (1.5–17 m), grown, great (105–200 m), giants (250–440 m) and a few colossi (580–860 m). The extremes are wanted: they make it another world. Giants move slowly and saplings quickly (`tempo`), feet stay off the tracks, and the view from Wonheung to Bukhansan stays open (`tooTall`).
- **Seeds.** 36 a world (`SEEDS` in `config.js`), 3–4 m tall, each hovering beside its parent in the parent's colour. Within 55 m it goes `idle` → `attracting` → `collected`: it floats in within 3.4 s, whole and one object, on a path like that of the flocks on the wind (two slow waves, winding round them, wide, narrow, wide; `seedFlight.js`), at any speed and frame rate and within the view. Of 16 such ways it takes the one that trees hide least and that turns no sharp corner (`#clearest`). It never dissolves into particles, and its glow must not hide its form. A seed keeps `id`, `speciesId`, `color`, `originPos`, `state` and its `parent`'s genome, so that later it can be sown and sprout. Two draw calls in all (one `InstancedMesh`, one `Motes`); add no others. Not built yet: trees shedding seeds, sowing, sprouting.
- **Ring clouds.** The slabs of a stack share one axis, turn about it each the other way from the one below (half a minute to two minutes a turn), and stay parallel, so they never cut through each other; the axis leans round like a gyroscope's. Whole rings have their hole off the middle, or nobody would see them turn.
- **Marks on trees.** Trees taller than 9 m carry abstract drawn marks (`floraMarks.js`) at true sizes: plates of 2.6 m, lanes of 36 cm, threads of 5 cm, fibres of 1 cm. One language of parallel, broken lines, like the soundlines; each species only gives them another course (`shading.marks`); on caps they are rings round the axis. No literal bark or veins. They set in faintly and are at full strength from 38 m (`MARKED`).
- **Ground plants.** Shards of 0.4–3 m, and 370,000 sprouts of 10 cm to 1 m in beds, thickest along the tracks, drawn within 230 m. Low-poly stones of 10 cm to 2.5 m (`Rocks.js`) lie among them in dry sand and bone, never plum or coral.
- **GPU memory.** Every triangle submitted costs graphics memory as well as time: the shadow pass draws only trees inside the light's box, trees lost in the haze are skipped, and ruin workers number four at most, and copies of what never changes are dropped once uploaded (`onUpload`). The whole browser must stay under 3 GB. Colours on thin geometry travel in `centroid` varyings, or slivers show black dots. Never use `flat` varyings: on Metal, browsers rebuild the index buffer on every draw, gigabytes in all, and this has crashed a Mac. Never draw many frames in one synchronous loop when testing.
- **Flight.** Airplane-style: inverted pitch (never on touch devices, unless the visitor switches it on), banked turns, Space turbo, and a soft cushion over terrain and ruins. Low flight is wanted: over open ground the cushion settles at 2.5 m (slow), 4 m (cruise) or 8 m (turbo) and is felt only a second ahead; ruins keep 8 m and are felt 3 s ahead (`cushion`, `berth`, `brake`). Full stick leans to 46° over about 1.2 s, easing in and out (`roll`), and the heading follows: 13° after a second, 30° after 1.7 s, then 26° a second. Pitch is eased the same way but sooner (`nod`): 3° after 0.2 s, about 53° after a second. On release the nose swings back once, about 1°, and rests; no repeated bouncing. Must behave the same at any frame rate.
- **Flora.** Every species, ground shards included, moves continuously; no static plants. A tree keeps one mesh for life: never swap it for another tree's shape. Far away it may only be drawn from fewer of its own vertices (`levels` in `MeshBuilder`), so that nothing moves by a pixel and no stripe is lost. New species set `motion` as well as `shading.sway`. Each disc of a disc tree tilts on its own joint (`mb.rock`). Discs never cut through each other: `#part` in `StackedDisc.js` works out for each one how far it may lean and rock beside those below, with the same motion as the shader (`rock.js`), and stems bend with the discs they join. String spindles are never rounded lanterns: unbroken threads from under the ground to the tip, pulled straight from ring to ring, with a sharp corner at each swelling. They sink by up to 36 %, their corners are pushed out by just the length the threads then have to spare and grow sharper, and they wind up meanwhile (`mb.press`, `floraPress`). After rocking, bend, twist and breath depend on a point's present height (`high`), or parts that were clear would meet again.
- **Day and night.** 24 hours in 180 seconds, seamless across midnight. Midday keeps the signature pink-to-cyan sky. Trees glow at night in their own species colour (`swatch`). Each tree keeps its own glow phase and period (4–10 s). Night is dark; the trees light the land through `glowLight()`, never through point lights. Any new material must follow the cycle through the shared uniforms and call `mist(sh)`.
- **Determinism.** The same seeds must give the same world. Use `src/core/prng.js`, never `Math.random()`, for world generation.
