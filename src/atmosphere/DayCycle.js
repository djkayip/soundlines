import { Color, Vector3 } from 'three';
import { C } from '../core/color.js';
import { clamp, smoothstep } from '../core/math.js';
import { shared } from '../core/uniforms.js';
import { SUN_DIR } from '../config.js';

export const DAY_SECONDS = 180;
const HOURS = 24, RATE = HOURS / DAY_SECONDS;

/** Named moments offered by the panel. */
export const PRESETS = { dawn: 6.1, day: 11, sunset: 18.3, night: 0 };

/*
 * The day as a ring of moods. Hex values are colours as seen on screen; bare triples
 * are light, in scene-linear units.
 *   sky     six stops from horizon to zenith      cloud   shaded and lit side
 *   key     sun or moon light                     top/low light from the sky and thrown up by the valley (Ambience)
 *   ground  multiplies the painted floor          shade   how the floor is tinted in shadow
 *   fill    scales light that materials add by hand (pigment bounce, wind streaks)
 *   expose  how long the film is exposed          bounce  strength of the light from all round
 *   line    soundline colour    ring  ring-cloud inner light    glow  bioluminescence
 */
const DAY = {
  sky: ['#f98fba', '#f8b4cc', '#b9d3dd', '#6fcedb', '#1fc0d6', '#0aa5cb'], cloud: ['#f3c3cd', '#f3e2df'], haze: '#f6a9c6',
  key: [2.05, 1.95, 1.8], top: [1, 1.025, 1.25], low: [1.25, 0.775, 0.9], ground: [1, 1, 1], shade: [0.15, 0.25, 0.46],
  fill: 1, bounce: 0.95, line: [1, 1, 1], ring: '#dfe8f6', stars: 0, glow: 0,
};
const NIGHT = { // almost nothing but the trees: they light the valley themselves
  sky: ['#0e2a38', '#0a1f30', '#071627', '#050f1e', '#030916', '#02050e'], cloud: ['#050d1a', '#0d2434'], haze: '#081a26',
  key: [0.1, 0.17, 0.29], top: [0.012, 0.022, 0.058], low: [0.004, 0.014, 0.02], ground: [0.032, 0.042, 0.075], shade: [0.4, 0.45, 0.6],
  fill: 0.018, line: [0.1, 0.28, 0.4], ring: '#0f2433', stars: 1, glow: 1,
};
const KEYS = [
  { h: 0, ...NIGHT },
  { h: 4.2, ...NIGHT },
  {
    h: 5.4, sky: ['#d9809a', '#b478a4', '#7c6aa8', '#4c5699', '#2f4384', '#1d2f68'], cloud: ['#6a5490', '#d88fa2'], haze: '#b878a0',
    key: [1.2, 0.8, 0.75], top: [0.34, 0.38, 0.72], low: [0.5, 0.3, 0.42], ground: [0.38, 0.36, 0.5], shade: [0.3, 0.32, 0.55],
    fill: 0.36, line: [0.62, 0.66, 0.85], ring: '#9a86bd', stars: 0.35, glow: 0.5,
  },
  {
    h: 6.6, sky: ['#ffab8c', '#ffc2a8', '#f3cbcb', '#b3c1df', '#74aed6', '#3f86bf'], cloud: ['#ee9da6', '#ffdcc0'], haze: '#fbb5a6',
    key: [2.1, 1.45, 1.1], top: [0.72, 0.76, 1.12], low: [1.05, 0.66, 0.68], ground: [0.92, 0.78, 0.84], shade: [0.25, 0.29, 0.52],
    fill: 0.8, line: [1, 0.95, 0.92], ring: '#f7cfc6', stars: 0, glow: 0.06,
  },
  { h: 9, ...DAY },
  { h: 14.6, ...DAY },
  { // the golden hour: honey low down, lilac in the shade
    h: 16.4, sky: ['#ffb081', '#ffc697', '#fbdcc0', '#b6d5d6', '#53b8ca', '#1c8db8'], cloud: ['#f3a58f', '#fff0c8'], haze: '#fdbb98',
    key: [3, 2.05, 0.98], top: [0.8, 0.78, 1.08], low: [1.32, 0.78, 0.58], ground: [1.06, 0.92, 0.82], shade: [0.22, 0.25, 0.5],
    fill: 0.95, line: [1, 0.96, 0.88], ring: '#ffe3bd', stars: 0, glow: 0,
  },
  {
    h: 17.7, sky: ['#ff9552', '#ffae6c', '#fdc79a', '#e0b6b8', '#8aa0c8', '#3f6aaa'], cloud: ['#e8808a', '#ffe0a0'], haze: '#ff9f6e',
    key: [3.3, 1.8, 0.66], top: [0.66, 0.6, 1.02], low: [1.3, 0.66, 0.46], ground: [1.02, 0.78, 0.74], shade: [0.24, 0.24, 0.52],
    fill: 0.88, line: [1, 0.93, 0.8], ring: '#ffd2a0', stars: 0, glow: 0.03,
  },
  {
    h: 18.5, sky: ['#ff6a4d', '#ff8662', '#f58f86', '#b07fb4', '#5b68b0', '#2d428f'], cloud: ['#d9506e', '#ffb07e'], haze: '#f77f6c',
    key: [2.4, 1.05, 0.55], top: [0.52, 0.46, 0.86], low: [1.1, 0.48, 0.5], ground: [0.86, 0.58, 0.66], shade: [0.25, 0.26, 0.5],
    fill: 0.66, line: [1, 0.86, 0.8], ring: '#ff9f86', stars: 0.02, glow: 0.22,
  },
  {
    h: 19.7, sky: ['#b9508a', '#8d4a92', '#5b4490', '#343b80', '#1f2d69', '#14204f'], cloud: ['#4a3a7c', '#b4608f'], haze: '#8c4a88',
    key: [0.9, 0.6, 0.8], top: [0.26, 0.27, 0.62], low: [0.36, 0.18, 0.34], ground: [0.32, 0.27, 0.42], shade: [0.3, 0.32, 0.55],
    fill: 0.3, line: [0.6, 0.62, 0.85], ring: '#8a62a8', stars: 0.4, glow: 0.7,
  },
  { h: 21.2, ...NIGHT },
].map(compile);

/** Resolve hex colours once; keep the haze as a display colour too, for the fade between cuts. */
function compile(k) {
  const rgb = ([r, g, b]) => new Color(r, g, b), hex = (v) => C(v), veil = new Color(k.haze).convertLinearToSRGB();
  return {
    h: k.h, colors: [...k.sky.map(hex), ...k.cloud.map(hex), hex(k.haze), rgb(k.key), rgb(k.top), rgb(k.low), rgb(k.ground), rgb(k.shade), rgb(k.line), hex(k.ring), veil],
    scalars: [k.fill, k.stars, k.glow, k.expose ?? 1, k.bounce ?? 1],
  };
}

const NOON = 12.2, SUNRISE = 5.3, SUNSET = 19.1; // hours of this world's sky
const LATITUDE = 37.65;
const light = (c) => Math.max(1e-5, c.r * 0.3 + c.g * 0.55 + c.b * 0.15);
/** A colour as a pure hue, as bright as grey. */
const hue = (hex) => { const c = C(hex); return c.multiplyScalar(1 / light(c)); };
const PEARL = hue('#bfc6dc'), SMOKE = hue('#d9c9bd'), OCHRE = hue('#e2ab72'), SLATE = hue('#8d93bd'), MILK = hue('#dfe6ec'), LILAC = hue('#b9b4e6'), HONEY = hue('#ffbd62');
/** Moves a colour towards a hue, keeping how bright it is, or going to `level`. */
const veiled = (c, tint, share, level = light(c)) => { if (share > 0) c.lerp(tone.copy(tint).multiplyScalar(level), share); return c; };
const tone = new Color();

/**
 * Runs a 24-hour day every 180 seconds and writes it into the shared uniforms and the
 * scene lights, mixed with the real weather (weather/Weather.js): cloud takes the sun away and leaves
 * a pearl light from all round. One directional light plays both sun and moon: the moon's grows only when the sun is well
 * below the horizon, so the change of direction is never seen. The moon is the real one: it follows the
 * sun by as many hours as it does today, climbs as high, is lit as much, and so some nights have none.
 */
export class DayCycle {
  constructor({ light, scene, weather }) {
    this.light = light; this.scene = scene; this.weather = weather;
    this.hour = PRESETS.day; this.playing = true; this.target = null;
    this.common = null; this.own = false; // the hour all visitors share, if there are any: () => hour; and whether this visitor has gone their own way
    this.held = false; // true while the panel's slider is being dragged
    this.lightDir = new Vector3();
    this.ring = new Color(); this.glow = 0;
    // The arc peaks at the direction the daytime look was composed for.
    this.peak = new Vector3(...SUN_DIR).normalize();
    this.rise = new Vector3(-this.peak.z, 0, this.peak.x).normalize().negate();
    this.apply();
  }

  /** Go to an hour, straight away or by gliding the short way round the clock. */
  seek(hour, glide = false) {
    if (!Number.isFinite(hour)) return;
    hour = ((hour % HOURS) + HOURS) % HOURS;
    if (glide) this.target = hour; else { this.hour = hour; this.target = null; this.apply(); }
  }

  /** @param {number} dt  real seconds, so a slow frame never lengthens the day */
  update(dt) {
    if (!(dt > 0)) return;
    if (this.target !== null) {
      const gap = ((this.target - this.hour + HOURS * 1.5) % HOURS) - HOURS / 2;
      if (Math.abs(gap) < 0.02) { this.hour = this.target; this.target = null; } else this.hour += gap * (1 - Math.exp(-2.6 * dt));
    } else if (this.playing && !this.held) {
      this.hour += dt * RATE;
      const all = this.own ? null : this.common?.() ?? null;
      if (all !== null) this.hour += (((all - this.hour + HOURS * 1.5) % HOURS) - HOURS / 2) * (1 - Math.exp(-1.6 * dt));
    }
    this.hour = ((this.hour % HOURS) + HOURS) % HOURS;
    this.apply();
  }

  /** Position on a body's arc: `from` and `to` are its rising and setting hours, `peak` where it stands half-way between. */
  #arc(from, to, peak, out) {
    from = (from + HOURS * 2) % HOURS; to = (to + HOURS * 2) % HOURS;
    const past = (this.hour - from + HOURS) % HOURS, up = (to - from + HOURS) % HOURS;
    // Half a turn above the horizon, the other half below it, joined without a jump.
    const a = Math.PI * (past < up ? past / up : 1 + (past - up) / (HOURS - up));
    return out.copy(this.rise).multiplyScalar(Math.cos(a)).addScaledVector(peak, Math.sin(a));
  }

  apply() {
    let i = KEYS.length - 1;
    while (i > 0 && KEYS[i].h > this.hour) i--;
    const a = KEYS[i], b = KEYS[(i + 1) % KEYS.length], span = (b.h - a.h + HOURS) % HOURS;
    const t = smoothstep(0, 1, (this.hour - a.h) / span), u = shared;
    const slots = [...u.uSky.value, ...u.uCloud.value, u.uHaze.value, key, u.uTop.value, u.uLow.value, u.uGround.value, u.uShade.value, u.uLine.value, this.ring, u.uVeil.value];
    slots.forEach((c, k) => c.lerpColors(a.colors[k], b.colors[k], t));
    let [fill, stars, glow, expose, bounce] = a.scalars.map((v, k) => v + (b.scalars[k] - v) * t);
    const { now: w, gloom, moon: real } = this.weather, h = this.hour, day = smoothstep(4.6, 6.6, h) * (1 - smoothstep(18.6, 20.6, h));

    // Cloud: the sky loses its bands of colour to one pearl light, which comes from everywhere instead of from the sun.
    const mean = u.uSky.value.reduce((m, c) => m + light(c), 0) / 6, dim = 1 - 0.3 * w.rain * gloom;
    for (const c of u.uSky.value) veiled(c, PEARL, 0.66 * gloom, (light(c) * 0.45 + mean * 0.55) * dim);
    veiled(u.uHaze.value, PEARL, 0.5 * gloom, light(u.uHaze.value) * dim); veiled(u.uVeil.value, MILK, 0.45 * gloom);
    key.multiplyScalar(1 - 0.8 * gloom); veiled(u.uTop.value, PEARL, 0.55 * gloom).multiplyScalar(1 + 0.1 * gloom - 0.25 * w.rain * gloom); veiled(u.uLow.value, PEARL, 0.4 * gloom).multiplyScalar(1 - 0.3 * gloom);
    u.uGround.value.multiplyScalar(1 - 0.2 * gloom); veiled(this.ring, PEARL, 0.5 * gloom).multiplyScalar(1 - 0.25 * gloom);
    fill *= 1 - 0.3 * gloom; expose *= 1 + 0.1 * gloom;
    glow = Math.max(glow, day * 0.3 * smoothstep(0.55, 0.95, gloom) * w.rain); // under heavy rain the plants begin to shine by day
    // Fine dust: smoke-coloured far off. Dust from the desert: ochre over everything, and a sun like a coin.
    for (const [tint, share] of [[SMOKE, w.smog], [OCHRE, w.sand]]) if (share > 0.01) {
      u.uSky.value.forEach((c, k) => veiled(c, tint, Math.min(1, share * (1.25 - 0.1 * k)))); veiled(u.uHaze.value, tint, Math.min(1, share * 1.1)); veiled(u.uVeil.value, tint, share * 0.6); u.uCloud.value.forEach((c) => veiled(c, tint, share * 0.8));
      veiled(key, tint, share * 0.6).multiplyScalar(1 - 0.28 * share); veiled(u.uTop.value, tint, share * 0.45);
    }
    stars *= (1 - 0.97 * smoothstep(0.1, 0.9, w.low)) * (1 - 0.9 * w.fog) * (1 - 0.6 * Math.max(w.smog, w.sand));
    // The deck itself: its deep places, its body, and the rim that the light catches.
    const [deep, body, rim] = u.uDeckTone.value, [shaded, lit] = u.uCloud.value;
    veiled(deep.copy(shaded), SLATE, 0.45 + 0.2 * gloom).multiplyScalar(0.5 - 0.1 * gloom - 0.1 * w.rain);
    veiled(body.copy(shaded).lerp(lit, 0.55), PEARL, 0.3 + 0.2 * gloom).multiplyScalar(0.84 - 0.12 * gloom - 0.2 * w.rain);
    veiled(rim.copy(lit), MILK, 0.2 * gloom).multiplyScalar(1.25 - 0.15 * gloom - 0.25 * w.rain);

    u.uFill.value = fill; u.uStars.value = stars; u.uGlow.value = this.glow = glow;
    u.uExposure.value = expose; this.scene.environmentIntensity = bounce;
    this.scene.fog.color.copy(u.uHaze.value);

    // The golden hour, and a lesser one after sunrise. The air: cool near by, honey towards the sun.
    const gold = u.uGold.value = (smoothstep(15.2, 17, h) * (1 - smoothstep(18.1, 19.1, h)) + 0.55 * smoothstep(5.6, 6.5, h) * (1 - smoothstep(7, 8.6, h))) * (1 - 0.9 * gloom);
    u.uAirNear.value.copy(u.uSky.value[2]).lerp(u.uSky.value[3], 0.35).lerp(tone.copy(LILAC).multiplyScalar(light(u.uSky.value[2])), 0.45 * day * (1 - gloom) * (1 - 0.6 * gold)).lerp(u.uHaze.value, 0.25 + 0.5 * (1 - day) + 0.4 * gold);
    u.uAirSun.value.copy(u.uHaze.value).lerp(tone.copy(HONEY).multiplyScalar(light(u.uSky.value[1]) * 1.25), 0.75 * gold);

    // Mist gathers before sunrise, holds while the sun is low, and burns off by mid-morning. Real fog lies at any hour, deeper, in the colours of the sky.
    const dawn = smoothstep(4.2, 5.8, h) * (1 - smoothstep(6.8, 9.4, h)) * (1 - 0.6 * gloom), bright = 0.2 + 0.8 * smoothstep(4.9, 6.9, h), thick = 2.3 * w.fog ** 1.25, part = thick / (thick + dawn + 1e-4);
    u.uMist.value = dawn + thick; u.uMistTall.value = 52 + 34 * w.fog;
    fogged.copy(u.uSky.value[2]).lerp(u.uSky.value[1], 0.3); veiled(fogged, PEARL, 0.3); u.uMistCool.value.copy(MIST_COOL).multiplyScalar(bright).lerp(fogged, part);
    fogged.copy(u.uSky.value[1]).lerp(u.uCloud.value[1], 0.4).multiplyScalar(1.2); u.uMistWarm.value.copy(MIST_WARM).multiplyScalar(bright).lerp(fogged, part);

    const sun = this.#arc(SUNRISE, SUNSET, this.peak, u.uSunDir.value), high = clamp(90 - LATITUDE + real.dec, 26, 78) * Math.PI / 180, side = Math.hypot(this.peak.x, this.peak.z);
    top.set((this.peak.x / side) * Math.cos(high), Math.sin(high), (this.peak.z / side) * Math.cos(high));
    const moon = this.#arc(NOON + real.lag - real.half, NOON + real.lag + real.half, top, u.uMoonDir.value);
    toward.copy(sun).addScaledVector(moon, -sun.dot(moon)); if (toward.lengthSq() < 1e-4) toward.set(-moon.z, 0, moon.x); toward.normalize();
    const e = real.ahead * Math.PI / 180, face = u.uMoon.value; toward.multiplyScalar(Math.abs(Math.sin(e))).addScaledVector(moon, Math.cos(e)); face.set(toward.x, toward.y, toward.z, real.lit);
    const sunUp = smoothstep(0, 0.09, sun.y), dark = 1 - smoothstep(-0.24, -0.03, sun.y), moonUp = smoothstep(0, 0.16, moon.y) * dark * 1.3 * real.lit ** 1.3, up = Math.max(sunUp, moonUp);
    // Keep the light a little above the horizon so shadows grow long, not endless.
    this.lightDir.copy(sun.y > -0.03 || moon.y < -0.03 ? sun : moon);
    this.lightDir.y = Math.max(this.lightDir.y, 0.15); this.lightDir.normalize();
    u.uLightDir.value.copy(this.lightDir);
    u.uKeyed.value = Math.min(1, up) * (sunUp > 0 ? 1 : 0.65) * (1 - 0.8 * gloom);
    u.uLit.value = (sunUp * (1 - 0.8 * glow) + moonUp * 0.2) * (1 - 0.7 * gloom);
    this.light.shadow.intensity = 0.92 * (1 - 0.6 * gloom);
    this.light.color.copy(key); this.light.intensity = up; u.uKey.value.copy(key).multiplyScalar(up);
  }

  /** "18:24" */
  get clock() {
    const m = Math.floor(clamp(this.hour, 0, 23.9999) * 60);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }
}
const key = new Color(), fogged = new Color(), top = new Vector3(), toward = new Vector3(), MIST_COOL = C('#c3dde2'), MIST_WARM = C('#ffd3bc');
