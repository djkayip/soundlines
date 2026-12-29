import { Color, Vector2, Vector3, Vector4 } from 'three';
import { WIND_DIR, FOG_DENSITY } from '../config.js';
import { C } from './color.js';

/** Uniform objects shared by reference across every custom material. */
export const shared = {
  uTime: { value: 0 },
  uWind: { value: 1 },
  uWindDir: { value: new Vector2(...WIND_DIR).normalize() },
  uHaze: { value: C('#f6a9c6') },
  uFogDensity: { value: FOG_DENSITY },
  // Written every frame by atmosphere/DayCycle.js.
  uSky: { value: Array.from({ length: 6 }, () => new Color()) },   // horizon to zenith
  uCloud: { value: [new Color(), new Color()] },                   // shaded, lit
  uSunDir: { value: new Vector3(0, 1, 0) }, uMoonDir: { value: new Vector3(0, -1, 0) },
  uLightDir: { value: new Vector3(0, 1, 0) },                      // whichever of the two casts shadows
  uKeyed: { value: 1 },                                            // how firmly shadows are drawn
  uLit: { value: 1 },                                              // strength of that light, 0 at the changeover
  uTop: { value: new Color() }, uLow: { value: new Color() }, uKey: { value: new Color() }, // light from the sky, from the valley, and from sun or moon: see atmosphere/Ambience.js
  uExposure: { value: 1 },
  uGround: { value: new Color(1, 1, 1) }, uShade: { value: new Color() }, uLine: { value: new Color(1, 1, 1) },
  uVeil: { value: new Color() },                                   // haze as a display colour
  uFill: { value: 1 }, uStars: { value: 0 },
  uGlow: { value: 0 },                                             // bioluminescence, 0 by day
  uGlowMap: { value: null },                                       // light cast by the trees, see atmosphere/GlowField.js
  uGlowAt: { value: new Vector2() },                               // the middle of that map
  uRipple: { value: new Vector4(0, 0, 0, 1) },                     // light running out over the view when a seed is taken in: colour on screen, progress (1 = none)
  uMist: { value: 0 }, uMistCool: { value: new Color() }, uMistWarm: { value: new Color() }, // morning mist
};
