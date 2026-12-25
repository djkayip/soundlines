/**
 * How finely the world is drawn on this device. The world itself is the same everywhere:
 * the same seeds put the same trees, ruins and tracks in the same places.
 *
 * `detail`   mesh density of trees and ruins, 0..1, fixed when they are made
 * `ratio`    canvas pixels per CSS pixel, at most
 * `samples`  antialiasing samples per pixel
 * `stray`    pixels by which a distant tree or hill may differ from its full mesh
 * `shadowMap`              size of the shadow map
 * `shadowEvery`, `glowEvery`  frames from one drawing of the shadows, or of the light trees cast at night, to the next; never both in one frame
 * `bloom`, `glow`             resolution of the bloom and of the map of light at night, as shares
 * `dust`     metres beyond which shards on the ground are too small to see, however high one flies
 * `sprouts`, `streaks`        share of the smallest ground plants and of the particles in each flock
 */
const FULL = { name: 'full', detail: 1, ratio: 1.75, samples: 4, stray: 0.6, shadowMap: 3072, shadowEvery: 1, glowEvery: 1, bloom: 1, glow: 1, dust: 1700, sprouts: 1, streaks: 1 };
const PHONE = { name: 'phone', detail: 0.45, ratio: 1.3, samples: 2, stray: 0.9, shadowMap: 1536, shadowEvery: 4, glowEvery: 2, bloom: 0.5, glow: 0.5, dust: 1050, sprouts: 0.4, streaks: 0.6 };

const asked = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('quality'); // ?quality=phone | full
/** Steered with a finger: a phone or a tablet. */
export const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

export const quality = { ...(asked === 'phone' || (asked !== 'full' && touch) ? PHONE : FULL) };
