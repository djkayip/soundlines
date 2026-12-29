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
  { h: 15.2, ...DAY },
  {
    h: 17.3, sky: ['#ff9e74', '#ffba8e', '#f3cdb0', '#97cfd0', '#3bb2c8', '#1389b6'], cloud: ['#f79c8c', '#ffe3bd'], haze: '#fdb194',
    key: [2.6, 1.85, 1.08], top: [0.86, 0.8, 1], low: [1.3, 0.72, 0.62], ground: [1.05, 0.88, 0.8], shade: [0.22, 0.26, 0.5],
    fill: 0.94, line: [1, 0.96, 0.9], ring: '#ffdcc0', stars: 0, glow: 0,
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

/**
 * Runs a 24-hour day every 180 seconds and writes it into the shared uniforms and the
 * scene lights. One directional light plays both sun and moon: it hands over while
 * dark, so the change of direction is never seen.
 */
export class DayCycle {
  constructor({ light, scene }) {
    this.light = light; this.scene = scene;
    this.hour = PRESETS.day; this.playing = true; this.target = null;
    this.common = null; this.own = false; // the hour all visitors share, if there are any: () => hour; and whether this visitor has gone their own way
    this.held = false; // true while the panel's slider is being dragged
    this.lightDir = new Vector3();
    this.ring = new Color(); this.glow = 0; this.night = 0;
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

  /** Position on a body's arc: `from` and `to` are its rising and setting hours. */
  #arc(from, to, out) {
    const past = (this.hour - from + HOURS) % HOURS, up = (to - from + HOURS) % HOURS;
    // Half a turn above the horizon, the other half below it, joined without a jump.
    const a = Math.PI * (past < up ? past / up : 1 + (past - up) / (HOURS - up));
    return out.copy(this.rise).multiplyScalar(Math.cos(a)).addScaledVector(this.peak, Math.sin(a));
  }

  apply() {
    let i = KEYS.length - 1;
    while (i > 0 && KEYS[i].h > this.hour) i--;
    const a = KEYS[i], b = KEYS[(i + 1) % KEYS.length], span = (b.h - a.h + HOURS) % HOURS;
    const t = smoothstep(0, 1, (this.hour - a.h) / span), u = shared;
    const slots = [...u.uSky.value, ...u.uCloud.value, u.uHaze.value, key, u.uTop.value, u.uLow.value, u.uGround.value, u.uShade.value, u.uLine.value, this.ring, u.uVeil.value];
    slots.forEach((c, k) => c.lerpColors(a.colors[k], b.colors[k], t));
    const [fill, stars, glow, expose, bounce] = a.scalars.map((v, k) => v + (b.scalars[k] - v) * t);
    u.uFill.value = fill; u.uStars.value = stars; u.uGlow.value = this.glow = glow;
    u.uExposure.value = expose; this.scene.environmentIntensity = bounce;
    this.scene.fog.color.copy(u.uHaze.value);

    // Mist gathers before sunrise, holds while the sun is low, and burns off by mid-morning.
    const h = this.hour, bright = 0.2 + 0.8 * smoothstep(4.9, 6.9, h);
    u.uMist.value = smoothstep(4.2, 5.8, h) * (1 - smoothstep(6.8, 9.4, h));
    u.uMistCool.value.copy(MIST_COOL).multiplyScalar(bright); u.uMistWarm.value.copy(MIST_WARM).multiplyScalar(bright);

    const sun = this.#arc(5.3, 19.1, u.uSunDir.value), moon = this.#arc(19.3, 5.1, u.uMoonDir.value);
    const sunUp = smoothstep(0, 0.09, sun.y), moonUp = smoothstep(0, 0.16, moon.y), up = Math.max(sunUp, moonUp);
    this.night = moonUp;
    // Keep the light a little above the horizon so shadows grow long, not endless.
    this.lightDir.copy(sunUp > 0 ? sun : moon);
    this.lightDir.y = Math.max(this.lightDir.y, 0.15); this.lightDir.normalize();
    u.uLightDir.value.copy(this.lightDir);
    u.uKeyed.value = up * (1 - 0.35 * moonUp);
    u.uLit.value = sunUp * (1 - 0.8 * glow) + moonUp * 0.2;
    this.light.color.copy(key); this.light.intensity = up; u.uKey.value.copy(key).multiplyScalar(up);
  }

  /** "18:24" */
  get clock() {
    const m = Math.floor(clamp(this.hour, 0, 23.9999) * 60);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }
}
const key = new Color(), MIST_COOL = C('#c3dde2'), MIST_WARM = C('#ffd3bc');
