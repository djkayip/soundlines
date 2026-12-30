/**
 * What the weather service says, turned into what this world needs to know: shares from 0 to 1. No DOM, no scene: runs in Node.
 *   low, high   cover of the deck that hides the sky, and of the thin ice clouds far above it
 *   fog         0 from 8 km of sight, 1 at 200 m         smog, sand   fine dust, and yellow dust from the deserts
 *   rain, snow  how hard it falls                          white, wet   snow that lies, and ground still wet
 *   thunder     0 or 1                                     breeze       strength of the wind, 1 = the usual
 */
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), num = (v, or = 0) => (Number.isFinite(v) ? v : or);
/** Straight lines between [value, share]. */
const curve = (points) => (v) => { let i = 1; while (i < points.length - 1 && v > points[i][0]) i++; const [a, p] = points[i - 1], [b, q] = points[i]; return p + (q - p) * clamp((v - a) / (b - a)); };
const RAIN = curve([[0, 0], [0.2, 0.2], [1, 0.4], [4, 0.65], [15, 1]]);       // mm an hour
const SNOW = curve([[0, 0], [0.1, 0.25], [0.7, 0.55], [3, 1]]);               // cm an hour
const WHITE = curve([[0, 0], [0.01, 0.3], [0.04, 0.62], [0.12, 1]]);          // m lying
const SMOG = curve([[20, 0], [35, 0.16], [75, 0.55], [150, 1]]);              // µg/m³ of PM2.5; 35 and 75 are where it is called bad and very bad
const SAND = curve([[60, 0], [150, 0.4], [500, 1]]);                          // µg/m³ of desert dust

export const FAIR = { low: 0, high: 0.6, fog: 0, smog: 0, sand: 0, rain: 0, snow: 0, white: 0, wet: 0, thunder: 0, breeze: 1 };

/** Weather to choose by hand, and what one sees without a line to the service. */
export const KINDS = {
  clear: { ...FAIR },
  cloudy: { ...FAIR, low: 0.72, high: 0.4, breeze: 1.15 },
  fog: { ...FAIR, low: 0.25, high: 0.2, fog: 1, breeze: 0.6 },
  rain: { ...FAIR, low: 0.94, fog: 0.16, rain: 0.62, wet: 1, breeze: 1.35 },
  snow: { ...FAIR, low: 0.88, fog: 0.14, snow: 0.75, white: 0.72, breeze: 0.8 },
};
export const NAMES = { clear: '맑음', cloudy: '구름 많음', fog: '짙은 안개', rain: '비', snow: '눈' };

/**
 * @param {object} sky  answer of the forecast service   @param {object} [air]  and of its sister for the air, if there is one
 * @returns {{now:object, words:string, temperature:number}|null}  null if it cannot be read
 */
export function read(sky, air) {
  const c = sky?.current; if (!c || !Number.isFinite(c.cloud_cover)) return null;
  const code = num(c.weather_code), hourly = 3600 / Math.max(60, num(c.interval, 900)), a = air?.current ?? {}; // amounts are for the last quarter of an hour
  const wetCode = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95, snowCode = (code >= 71 && code <= 77) || code === 85 || code === 86, mixed = code === 66 || code === 67;
  const rain = Math.max(RAIN(Math.max(num(c.rain) + num(c.showers), 0) * hourly), wetCode ? 0.18 : 0), snow = Math.max(SNOW(num(c.snowfall) * hourly), snowCode ? 0.25 : 0);
  const low = clamp(1 - (1 - num(c.cloud_cover_low, c.cloud_cover) / 100) * (1 - 0.85 * num(c.cloud_cover_mid) / 100)), falling = rain > 0 || snow > 0;
  const sight = num(c.visibility, 20000), fog = Math.max(clamp(Math.log10(8000 / Math.max(sight, 100)) / Math.log10(8000 / 200)) * (falling ? 0.5 : 1), code === 45 || code === 48 ? 0.6 : 0);
  const before = (sky.hourly?.rain ?? []).reduce((s, v) => s + num(v), 0); // rain of the last hours
  const smog = SMOG(num(a.pm2_5)), sand = SAND(num(a.dust)), temperature = num(c.temperature_2m, NaN);
  const now = {
    low: Math.max(low, falling ? 0.7 : 0), high: clamp(num(c.cloud_cover_high) / 100), fog, smog, sand, rain, snow,
    white: Math.max(WHITE(num(c.snow_depth)), snow * 0.35), wet: Math.max(rain > 0 ? 1 : 0, temperature < 0 ? 0 : clamp(before / 2)),
    thunder: code >= 95 ? 1 : 0, breeze: clamp(0.55 + num(c.wind_speed_10m) * 0.11, 0.55, 2.2),
  };
  const words = [code >= 95 ? '천둥비' : rain > 0 && (snow > 0 || mixed) ? '진눈깨비' : snow > 0 ? (snow > 0.7 ? '함박눈' : '눈') : rain > 0 ? (code >= 51 && code <= 57 ? '이슬비' : rain > 0.75 ? '세찬 비' : '비') : fog > 0.55 ? '안개' : low > 0.85 ? '흐림' : low > 0.5 ? '구름 많음' : low > 0.2 ? '구름 조금' : now.high > 0.6 ? '높은 구름' : '맑음'];
  if (!falling && fog > 0.2 && fog <= 0.55) words.push('옅은 안개');
  if (sand > 0.2) words.push('황사'); else if (num(a.pm2_5) > 75) words.push('초미세먼지 매우 나쁨'); else if (num(a.pm2_5) > 35) words.push('초미세먼지 나쁨');
  return { now, words: words.join(', '), temperature };
}
