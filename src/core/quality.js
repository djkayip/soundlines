/**
 * How finely the world is drawn on this device. The world itself is the same everywhere:
 * the same seeds put the same trees, ruins and tracks in the same places.
 *
 * `detail`   mesh density of trees and ruins, 0..1, fixed when they are made
 * `ratio`    canvas pixels per CSS pixel, at most
 * `samples`  antialiasing samples per pixel
 * `stray`    pixels by which a distant tree or hill may differ from its full mesh
 * `tall`     share of `stray` allowed to trees over 100 m
 * `shadowMap`, `shade`  size of the shadow map, and its texels by which a shadow may differ from its full mesh
 * `hewn`     how many times `stray` a ruin may differ: its figure for that is the very worst case
 * `glowEvery`  frames from one drawing of the light that trees cast at night to the next; shadows need every frame, for the sun moves 2 degrees a second
 * `plain`, `cast`  metres to a tile of ground plants beyond which it wears half the facets, and beyond which it casts no shadows
 * `bloom`, `glow`             resolution of the bloom and of the map of light at night, as shares
 * `mirror`   whether rough surfaces mirror their last few hundredths of light
 * `taps`     spots of the shadow map looked at for a soft edge
 * `contact`  whether shade where things meet is worked out from the picture's depth, unless the panel says otherwise
 * `whole`    metres within which ruins are cut in full; beyond, light forms of them stand in, which must look the same from there
 * `dust`     metres beyond which shards on the ground are too small to see, however high one flies
 * `sprouts`, `streaks`        share of the smallest ground plants and of the particles in each flock
 */
const FULL = { name: 'full', detail: 1, ratio: 1.75, samples: 4, stray: 0.6, tall: 0.5, hewn: 1, shadowMap: 3072, shade: 0.7, glowEvery: 1, plain: 560, cast: 360, bloom: 1, glow: 1, mirror: true, taps: 9, contact: true, whole: 1100, dust: 1700, sprouts: 1, streaks: 1 };
const PHONE = { name: 'phone', detail: 0.45, ratio: 1.3, samples: 2, stray: 2.2, tall: 0.3, hewn: 2.5, shadowMap: 1536, shade: 1.5, glowEvery: 2, plain: 300, cast: 300, bloom: 0.5, glow: 0.5, mirror: false, taps: 5, contact: false, whole: 620, dust: 1050, sprouts: 0.4, streaks: 0.6 };

const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search), asked = params.get('quality'); // ?quality=phone | full
/** Steered with a finger: a phone or a tablet. */
export const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

export const quality = { ...(asked === 'phone' || (asked !== 'full' && touch) ? PHONE : FULL) };
if (params.has('contact')) quality.contact = params.get('contact') !== '0'; // ?contact=1 to try it on a phone
