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
  uGold: { value: 0 },                                             // the golden hour, 0 to 1
  uAirNear: { value: new Color() }, uAirSun: { value: new Color() }, // the air some hundred metres off, and the air towards the sun: see atmosphere/mist.js
  uFill: { value: 1 }, uStars: { value: 0 },
  uGlow: { value: 0 },                                             // bioluminescence, 0 by day
  uGlowMap: { value: null },                                       // light cast by the trees, see atmosphere/GlowField.js
  uGlowAt: { value: new Vector2() },                               // the middle of that map
  uRipple: { value: new Vector4(0, 0, 0, 1) },                     // light running out over the view when a seed is taken in: colour on screen, progress (1 = none)
  uGreet: { value: new Vector4(0, 0, 0, 0) },                      // a seed has been sown at x, z: light runs out from there through the trees, now so many metres off, so strong
  uMist: { value: 0 }, uMistCool: { value: new Color() }, uMistWarm: { value: new Color() }, // morning mist, and fog
  uMistTall: { value: 52 },                                        // metres in which it thins to a third
  // The real weather, written by weather/Weather.js: shares 0..1.
  uDeck: { value: 0 }, uCirrus: { value: 0.6 }, uFog: { value: 0 }, uRain: { value: 0 }, uSnow: { value: 0 }, uWhite: { value: 0 }, uWet: { value: 0 },
  uBow: { value: 0 },                                              // how well a rainbow shows
  uDrift: { value: 0 },                                            // seconds the clouds have gone with the wind
  uFlash: { value: new Vector4(0, 1, 0, 0) },                      // lightning inside the clouds: where, how bright
  uMoon: { value: new Vector4(0, 1, 0, 1) },                       // how the real moon is lit: towards the sun from there, and how full it is
  uDeckTone: { value: [new Color(), new Color(), new Color()] },   // clouds that hide the sky: deep, body, lit rim
};
