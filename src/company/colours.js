import { C } from '../core/color.js';

/**
 * One colour for each visitor in a valley, as seen on screen, no two alike. The room hands them out
 * from the top, so the first ones lie farthest apart. As many as `MOST` in server/Room.js.
 */
export const COLOURS = [
  '#ff5a3c', '#3d5afe', '#ffd166', '#9b4dff', '#f6f1e7', '#ff4fa3', '#1f9a5b', '#ff9f1c', '#5ec8ff', '#a3214a', '#b6f03c', '#2f3690',
  '#ffb3c7', '#00b89c', '#c77dff', '#a65a2a', '#e8112d', '#8fc7b0', '#ffe9a8', '#0f6e8c', '#d9d0ff', '#7d8c22', '#ff8a78', '#565a70',
];

/** For the hull, lit by the sun; and for its light, which must be bright however dark the hull. */
export const HULLS = COLOURS.map((hex) => { const c = C(hex, 0.75), least = Math.max(c.r, c.g, c.b) * 0.03; for (const k of ['r', 'g', 'b']) c[k] = Math.max(c[k], least); return c; });
export const LIGHTS = HULLS.map((h) => { const c = h.clone(), bright = c.r * 0.25 + c.g * 0.6 + c.b * 0.15; return c.multiplyScalar(Math.min(6, 0.34 / bright)); });
