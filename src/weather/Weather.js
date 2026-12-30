import { Vector3 } from 'three';
import { ORIGIN } from '../config.js';
import { clamp, smoothstep } from '../core/math.js';
import { shared } from '../core/uniforms.js';
import { FAIR, KINDS, NAMES, read } from './report.js';
import { moonAt } from './moon.js';

const EVERY = 15 * 60e3, AGAIN = 90e3, STALE = 3 * 3600e3; // the service has news four times an hour; after a failure; and how long old news still counts
const AT = `latitude=${ORIGIN.lat}&longitude=${ORIGIN.lon}&timezone=Asia%2FSeoul`; // always the middle of the valley, never where a visitor is
const SKY = `https://api.open-meteo.com/v1/forecast?${AT}&wind_speed_unit=ms&current=temperature_2m,rain,showers,snowfall,snow_depth,weather_code,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,visibility,wind_speed_10m&hourly=rain&past_hours=4&forecast_hours=1`;
const AIR = `https://air-quality-api.open-meteo.com/v1/air-quality?${AT}&current=pm2_5,dust`;
const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const SLOW = { white: 9, wet: 6 }; // seconds in which most of a change has come about; 3 for the rest

/**
 * The weather over the real valley, now, and the real moon. What it finds goes into the shared uniforms, always gliding;
 * DayCycle mixes the light from it, and sky, mist, ground, clay and falling water read it. One may also choose a weather by
 * hand (`choose`), for oneself alone; `?weather=clear|cloudy|fog|rain|snow` does so from the start.
 */
export class Weather {
  constructor() {
    this.now = { ...FAIR }; this.live = null; this.kind = KINDS[params.get('weather')] ? params.get('weather') : 'live';
    this.moon = moonAt(params.get('date') ? new Date(`${params.get('date')}T21:00+09:00`) : Date.now()); this.day = params.get('date'); // ?date=2027-01-22: the moon of another evening, for captures
    this.flash = 0; this.wait = 9; this.strike = new Vector3(0, 1, 0); this.calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.settle();
  }

  /** What the weather is heading for. */
  get aim() { return KINDS[this.kind] ?? this.live?.now ?? FAIR; }
  get words() {
    if (this.kind !== 'live') return NAMES[this.kind];
    return this.live ? `${this.live.words}${Number.isFinite(this.live.temperature) ? `  ${Math.round(this.live.temperature * 10) / 10}°`.replace('-', '−') : ''}` : '';
  }

  choose(kind) { this.kind = KINDS[kind] ? kind : 'live'; this.onChange?.(); if (this.kind === 'live') this.#look(); }

  /** Asks for the first news, waiting no longer than `patience` ms, and goes on asking while the page is looked at. */
  async begin(patience = 2500) {
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden) this.#look(); });
    setInterval(() => { if (!this.day) { this.moon = moonAt(Date.now()); this.onChange?.(); } this.#look(); }, 60e3);
    await Promise.race([this.#look(), new Promise((r) => setTimeout(r, patience))]);
    this.settle();
  }

  async #look() {
    if (this.asking || document.hidden || this.kind !== 'live' || performance.now() < (this.next ?? 0)) return this.asking;
    const get = (url) => fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`weather: ${r.status}`))));
    return (this.asking = Promise.allSettled([get(SKY), get(AIR)]).then(([sky, air]) => {
      const news = sky.status === 'fulfilled' ? read(sky.value, air.value) : null;
      this.next = performance.now() + (news ? EVERY : AGAIN); this.asking = null;
      if (news) this.live = { ...news, at: Date.now() }; else if (this.live && Date.now() - this.live.at > STALE) this.live = null;
      this.onChange?.();
    }));
  }

  /** At once, without gliding. */
  settle() { Object.assign(this.now, this.aim); this.#write(0); }

  update(dt) {
    const { now, aim } = this;
    for (const k in now) now[k] += (aim[k] - now[k]) * (1 - Math.exp(-dt / (SLOW[k] ?? 3)));
    this.#thunder(dt); this.#write(dt);
  }

  /** Sheet lightning far inside the clouds: seldom, soft, never a flicker, and none for whoever wants little motion. */
  #thunder(dt) {
    this.flash *= Math.exp(-dt / 0.42);
    if (this.now.thunder < 0.5 || this.calm || (this.wait -= dt) > 0) return;
    const a = Math.random() * 6.28; this.wait = 9 + 16 * Math.random(); this.flash = 0.5 + 0.5 * Math.random(); this.strike.set(Math.cos(a), 0.25 + 0.3 * Math.random(), Math.sin(a)).normalize();
  }

  /** How much of the sun is taken away, 0..1. */
  get gloom() { const { low, fog, rain, snow } = this.now; return clamp(smoothstep(0.35, 1, low) * 0.72 + 0.2 * fog + 0.16 * rain + 0.05 * snow); }

  #write(dt) {
    const u = shared, w = this.now;
    u.uDeck.value = w.low; u.uCirrus.value = w.high; u.uRain.value = w.rain; u.uSnow.value = w.snow; u.uWhite.value = w.white; u.uWet.value = w.wet;
    u.uFog.value = Math.max(w.fog, 0.1 * w.smog); u.uFlash.value.set(this.strike.x, this.strike.y, this.strike.z, this.flash);
    u.uBow.value = smoothstep(0.03, 0.3, Math.max(w.rain, w.wet * 0.35)) * (1 - smoothstep(0.8, 1, w.low)) * (1 - w.fog);
    // Clouds go with the wind; the way they have come is added up, so that they never jump.
    u.uDrift.value += dt * (0.4 + 0.6 * w.breeze);
    if (!this.ownWind) u.uWind.value = w.breeze;
  }

  /** How many times thicker the haze is than on a clear day. */
  get thick() { const w = this.now; return 1 + 1.1 * w.smog + 0.9 * w.sand + 0.55 * w.rain + 0.7 * w.snow + 0.3 * w.fog; }

  /** A number that changes with everything that changes the light. */
  get pulse() { const w = this.now; return w.low + w.fog + w.smog + w.sand + w.rain + w.snow + w.white; }
}
