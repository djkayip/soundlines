/**
 * The real moon over Seoul: how far it has run ahead of the sun, how much of it is lit, when it crosses the south and how
 * long it stays up. The usual short series (Meeus), good to about a third of a degree. No DOM, no scene: runs in Node.
 */
const RAD = Math.PI / 180, LATITUDE = 37.646, turn = (a) => ((a % 360) + 360) % 360, sin = (a) => Math.sin(a * RAD), cos = (a) => Math.cos(a * RAD);

/** Right ascension and declination, in degrees, from ecliptic longitude and latitude. */
function equatorial(lon, lat, tilt) {
  return { ra: turn(Math.atan2(sin(lon) * cos(tilt) - Math.tan(lat * RAD) * sin(tilt), cos(lon)) / RAD), dec: Math.asin(sin(lat) * cos(tilt) + cos(lat) * sin(tilt) * sin(lon)) / RAD };
}

/**
 * @param {number|Date} when
 * @returns {{ahead:number, lit:number, age:number, lag:number, half:number, dec:number, name:string, ra:number}}
 *   `ahead`  degrees east of the sun, 0 new, 180 full       `lit`   share of the disc that is lit
 *   `age`    days since new moon                            `lag`   hours after the sun at which it crosses the south
 *   `half`   hours from there until it sets                 `dec`   degrees north of the equator: how high it climbs
 */
export function moonAt(when) {
  const d = +when / 86400000 + 2440587.5 - 2451545, g = 357.529 + 0.98560028 * d, tilt = 23.439 - 0.00000036 * d;
  const sun = 280.459 + 0.98564736 * d + 1.915 * sin(g) + 0.02 * sin(2 * g);
  const L = 218.316 + 13.176396 * d, M = 134.963 + 13.064993 * d, F = 93.272 + 13.22935 * d, D = 297.85 + 12.190749 * d;
  const lon = L + 6.289 * sin(M) + 1.274 * sin(2 * D - M) + 0.658 * sin(2 * D) + 0.214 * sin(2 * M) - 0.186 * sin(g) - 0.114 * sin(2 * F) + 0.059 * sin(2 * D - 2 * M) + 0.057 * sin(2 * D - g - M) + 0.053 * sin(2 * D + M) + 0.046 * sin(2 * D - g) - 0.041 * sin(g - M) - 0.035 * sin(D);
  const lat = 5.128 * sin(F) + 0.281 * sin(M + F) + 0.278 * sin(M - F) + 0.173 * sin(2 * D - F);
  const a = equatorial(lon, lat, tilt), s = equatorial(sun, 0, tilt), ahead = turn(lon - sun);
  const half = Math.acos(Math.max(-1, Math.min(1, -Math.tan(LATITUDE * RAD) * Math.tan(a.dec * RAD)))) / RAD / 15;
  return { ahead, lit: (1 - cos(ahead) * cos(lat)) / 2, age: (ahead / 360) * 29.530589, lag: turn(a.ra - s.ra) / 15, half, dec: a.dec, ra: a.ra, name: name(ahead) };
}

/** What people here call it. */
const name = (a) => (a < 7 || a > 353 ? '삭' : a < 80 ? '초승달' : a < 100 ? '상현달' : a < 172 ? '차오르는 달' : a <= 188 ? '보름달' : a < 260 ? '기우는 달' : a <= 280 ? '하현달' : '그믐달');
