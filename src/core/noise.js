import { RNG } from './prng.js';

/** Seeded 2D gradient noise, output roughly in [-1, 1]. */
export class Noise2D {
  constructor(seed) {
    const rng = new RNG(seed);
    const p = new Uint8Array(256).map((_, i) => i);
    for (let i = 255; i > 0; i--) { const j = rng.int(0, i); [p[i], p[j]] = [p[j], p[i]]; }
    this.p = new Uint8Array(512).map((_, i) => p[i & 255]);
    this.gx = new Float32Array(256); this.gy = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const a = rng.next() * Math.PI * 2;
      this.gx[i] = Math.cos(a); this.gy[i] = Math.sin(a);
    }
  }
  at(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const { p, gx, gy } = this, X = xi & 255, Y = yi & 255;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const a = p[p[X] + Y], b = p[p[X + 1] + Y], c = p[p[X] + Y + 1], d = p[p[X + 1] + Y + 1];
    const n00 = gx[a] * xf + gy[a] * yf, n10 = gx[b] * (xf - 1) + gy[b] * yf;
    const n01 = gx[c] * xf + gy[c] * (yf - 1), n11 = gx[d] * (xf - 1) + gy[d] * (yf - 1);
    const nx0 = n00 + u * (n10 - n00), nx1 = n01 + u * (n11 - n01);
    return (nx0 + v * (nx1 - nx0)) * 1.5;
  }
  fbm(x, y, octaves = 4) {
    let s = 0, a = 0.5, n = 0;
    for (let i = 0; i < octaves; i++) { s += a * this.at(x, y); n += a; a *= 0.5; x = x * 2.03 + 17.1; y = y * 2.03 - 9.7; }
    return s / n;
  }
  ridged(x, y, octaves = 4) {
    let s = 0, a = 0.5, n = 0;
    for (let i = 0; i < octaves; i++) { const r = 1 - Math.abs(this.at(x, y)); s += a * r * r; n += a; a *= 0.5; x = x * 2.1 + 31.4; y = y * 2.1 + 5.2; }
    return s / n;
  }
}

/** GLSL value noise / fbm shared by every procedural shader. */
export const GLSL_NOISE = /* glsl */`
float slHash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float slNoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(slHash(i), slHash(i+vec2(1,0)), f.x), mix(slHash(i+vec2(0,1)), slHash(i+vec2(1,1)), f.x), f.y);
}
float slFbm(vec2 p){
  float s = 0., a = .5;
  for (int i = 0; i < 5; i++) { s += a * slNoise(p); p = mat2(1.6,1.2,-1.2,1.6) * p + 7.3; a *= .5; }
  return s / .96875;
}
`;
