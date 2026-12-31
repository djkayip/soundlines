import * as THREE from 'three';
import { GLSL_NOISE } from '../core/noise.js';
import { GLSL_DECK } from './deck.js';
import { GLSL_MIST, MIST_UNIFORMS } from './mist.js';
import { shared } from '../core/uniforms.js';

/**
 * Gradient dome with wind-combed, painterly streaks of high cloud, a sun and stars, the deck of clouds of the real
 * weather (deck.js), a rainbow where rain meets sun, and the real moon: a ball of clay, lit from where the sun is,
 * its seas cut as level plates, its dark side faint in the light of the earth.
 */
export class SkyDome extends THREE.Mesh {
  constructor(seed) {
    const offset = new THREE.Vector2((seed % 97) * 1.7, (seed % 61) * 2.3);
    super(new THREE.SphereGeometry(8000, 48, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uTime: shared.uTime, uWindDir: shared.uWindDir, uSky: shared.uSky, uCloud: shared.uCloud, uSunDir: shared.uSunDir, uMoonDir: shared.uMoonDir, uStars: shared.uStars, ...MIST_UNIFORMS, uDeck: shared.uDeck, uDeckTone: shared.uDeckTone, uDrift: shared.uDrift, uCirrus: shared.uCirrus, uFlash: shared.uFlash, uBow: shared.uBow, uRain: shared.uRain, uMoon: shared.uMoon, uKey: shared.uKey, uHaze: shared.uHaze, uLightDir: shared.uLightDir, uFill: shared.uFill, uOffset: { value: offset } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; }`,
      fragmentShader: /* glsl */`
        varying vec3 vDir; uniform float uTime; uniform vec2 uWindDir, uOffset;
        uniform vec3 uSky[6], uCloud[2], uSunDir, uMoonDir, uKey, uHaze, uLightDir; uniform float uStars, uCirrus, uBow, uFill, uRain; uniform vec4 uMoon;
        ${GLSL_NOISE}
        ${GLSL_MIST}
        ${GLSL_DECK}
        /** Colours of the bow, a from 0 (violet, inside) to 1 (red). */
        vec3 bow(float a){ vec3 c = vec3(1. - abs(a - .86) * 2.9 , 1. - abs(a - .52) * 2.6, 1. - abs(a - .2) * 3.1); c = max(c, 0.); c.r += .35 * max(0., 1. - abs(a - .06) * 9.); return c * smoothstep(0., .12, a) * smoothstep(1., .88, a); }
        /** The moon at p, a place on its disc from -1 to 1: rgb, and how much of it is there. */
        vec4 moonFace(vec2 p, vec3 across, vec3 upward, float px){
          float r2 = dot(p, p), r = sqrt(r2), on = 1. - smoothstep(1. - px * 1.5, 1., r); if (on <= 0.) return vec4(0.);
          vec3 n = across * p.x + upward * p.y - uMoonDir * sqrt(max(0., 1. - r2));
          float sea = slNoise(p * 1.9 + 4.2) * .62 + slNoise(p * 4.3 + 9.) * .38, plate = smoothstep(.5, .5 + px * 1.2 + .02, sea) * .55 + smoothstep(.62, .62 + px * 1.2 + .02, sea) * .45;
          vec2 pit = vec2(-.28, -.62); float rings = 0.; for (int i = 0; i < 3; i++) { float d = length((p - pit) * vec2(1., 1.18)) - .07 - .075 * float(i); rings += (1. - smoothstep(.006 + px, .014 + px * 2., abs(d))) * (.5 - .13 * float(i)); pit += i == 0 ? vec2(.004, 0.) : vec2(0.); }
          float day = smoothstep(-.06, .3, dot(n, uMoon.xyz)), clay = 1. - .4 * plate + .2 * rings;
          vec3 lit = vec3(.86, .9, .93) * clay * (.3 + .7 * day), dim = vec3(.035, .075, .11) * clay * (1. - uMoon.w * .8);
          return vec4(mix(dim, lit, day), on * mix(.55, 1., day));
        }
        /** Sparse twinkling points on a cube-projected grid; cells near the edge of a face are left empty. */
        float stars(vec3 d){
          vec3 a = abs(d); vec2 p; float face;
          if (a.x > a.y && a.x > a.z) { p = d.yz / a.x; face = sign(d.x); } else if (a.y > a.z) { p = d.xz / a.y; face = 3. + sign(d.y); } else { p = d.xy / a.z; face = 7. + sign(d.z); }
          float s = 0.;
          for (int i = 0; i < 2; i++) {
            float k = i == 0 ? 46. : 95.; vec2 g = p * k, id = floor(g) + face * 31. + float(i) * 57.;
            float r = slHash(id); vec2 o = vec2(slHash(id + 3.7), slHash(id + 9.1)) * .7 + .15;
            float size = i == 0 ? .08 : .1, tw = .62 + .38 * sin(uTime * (1. + 2.5 * slHash(id + 5.)) + r * 60.);
            s += step(i == 0 ? .84 : .8, r) * (1. - smoothstep(size * .35, size, length(fract(g) - o))) * tw * (i == 0 ? 1. : .5);
          }
          return s;
        }
        void main(){
          vec3 d = normalize(vDir); float h = d.y;
          vec3 col = uSky[0];
          col = mix(col, uSky[1], smoothstep(.02, .085, h));
          col = mix(col, uSky[2], smoothstep(.07, .17, h));
          col = mix(col, uSky[3], smoothstep(.14, .32, h));
          col = mix(col, uSky[4], smoothstep(.28, .58, h));
          col = mix(col, uSky[5], smoothstep(.55, 1., h));
          // Project onto a high cloud plane, then comb along the wind.
          vec2 p = d.xz / (max(h, 0.) + .16);
          vec2 w = uWindDir, q = vec2(dot(p, w), dot(p, vec2(-w.y, w.x)));
          q = q * vec2(.62, 1.75) + uOffset + vec2(-uDrift * .006, 0.);
          vec2 warp = vec2(slFbm(q * .8 + 3.1), slFbm(q * .8 + 11.7)) - .5;
          float body = slFbm(q + warp * 1.7), wisps = slFbm(q * vec2(1.4, 4.2) + warp * 2.6 + 20.);
          float cloud = smoothstep(.45, .78, body * .72 + wisps * .34);
          cloud *= smoothstep(.03, .2, h) * mix(.5, .98, uCirrus) * (1. - .5 * uDeck);
          if (uStars > .003) {
            col += vec3(.85, .95, 1.1) * stars(d) * uStars * smoothstep(.02, .3, h) * 1.1;
            // A slow teal veil, like a faint aurora.
            float veil = slFbm(vec2(q.x * .5 - uTime * .012, q.y * .22) + 40.);
            col += vec3(.02, .16, .17) * smoothstep(.5, .85, veil) * smoothstep(.05, .35, h) * uStars;
          }
          float moon = dot(d, uMoonDir), moonUp = smoothstep(-.02, .08, uMoonDir.y), dusk = 1. - smoothstep(-.2, .1, uSunDir.y), veiled = 1. - uDeck * .55;
          if (moonUp > 0.) {
            float shine = moonUp * uMoon.w * dusk;
            col += vec3(.16, .3, .42) * (pow(max(moon, 0.), 40.) * .35 + pow(max(moon, 0.), 500.) * .7) * shine * veiled;
            if (uCirrus > .4 && shine > .02) { float ring = acos(clamp(moon, -1., 1.)) - .384; col += vec3(.2, .27, .32) * (exp(-ring * ring * 5200.) * .5 + step(0., ring) * exp(-ring * 16.) * .16) * smoothstep(.4, .95, uCirrus) * shine * veiled; } // ice clouds draw a ring of 22 degrees
            if (moon > .998) {
              vec3 across = normalize(cross(vec3(0., 1., 0.), uMoonDir)), upward = cross(uMoonDir, across); vec2 p = vec2(dot(d, across), dot(d, upward)) / .0385;
              vec4 face = moonFace(p, across, upward, max(length(dFdx(p)), length(dFdy(p))));
              float pale = (1. - dusk) * .55; // by day it is part of the sky
              vec3 day = max(col, 0.) + vec3(.5, .52, .54) * smoothstep(-.06, .3, face.r) * .7;
              col = mix(col, mix(face.rgb, day, step(.01, pale) * smoothstep(0., .55, pale)), face.a * smoothstep(0., .04, uMoonDir.y + .02) * (pale > .3 ? smoothstep(.2, 1., face.r) : 1.));
            }
          }
          vec3 cc = mix(uCloud[0], uCloud[1], smoothstep(.08, .55, h + (wisps - .5) * .5));
          col = mix(col, cc, cloud * (1. - .35 * uStars));
          // Sun glow, warmer and wider as it nears the horizon.
          float sun = max(dot(d, uSunDir), 0.), low = 1. - smoothstep(.05, .4, uSunDir.y), sunUp = smoothstep(-.12, .06, uSunDir.y), thin = 1. - .82 * uDeck * uDeck;
          col = mix(col, uAirSun, airSun(d) * smoothstep(.42, -.02, h) * thin); // the same lit air as before the land
          vec3 warm = mix(vec3(1.9, 1.35, 1.1), vec3(2.6, .95, .4), low);
          col += warm * (pow(sun, 6.) * (.07 + .1 * low) + pow(sun, 60.) * (.2 + .2 * low)) * sunUp * thin;
          col += warm * smoothstep(.9992, .9996, sun) * low * 1.6 * sunUp;
          if (uDeck > .02) {
            vec3 beam = uSunDir.y > -.05 ? uSunDir : uMoonDir; vec2 s = beam.xz; s = length(s) > .01 ? normalize(s) : vec2(1., 0.);
            vec2 r = p + cameraPosition.xz * vec2(1., 1.) / 5200.; r = vec2(dot(r, w), dot(r, vec2(-w.y, w.x))) * 1.25 + uOffset * 1.3 - vec2(uDrift * .0085, 0.);
            vec4 over = deck(d, r, vec2(dot(s, w), dot(s, vec2(-w.y, w.x))), beam, uSunDir.y > -.05 ? sunUp : moonUp * uMoon.w * dusk * .5);
            float low2 = smoothstep(-.01, .16, h); // towards the horizon they sink into the haze
            col = mix(col, mix(uSky[0] * .5 + uHaze * .5, over.rgb, low2), over.a * mix(uDeck * .8, 1., low2) * smoothstep(-.03, .06, h));
          }
          if (uRain > .02) { // showers hanging from the clouds, far off
            float round = atan(d.z, d.x) * 9., fall = slNoise(vec2(round + h * 1.6 - uDrift * .01, 3.)) * .7 + slNoise(vec2(round * 4.1 + h * 6., uTime * .15)) * .3;
            col = mix(col, uDeckTone[0] * .85 + uHaze * .1, smoothstep(.42, .78, fall) * uRain * .62 * smoothstep(.5, .1, h) * smoothstep(-.02, .05, h));
          }
          if (uBow > .01 && sunUp > .01) { // opposite the sun, 42 degrees round the shadow of one's own head, and a second one, turned over, outside it
            float a = acos(clamp(-dot(d, uSunDir), -1., 1.)) * 57.2958, one = (a - 38.6) / 4.4, two = (54.6 - a) / 5.4, lines = .86 + .14 * cos(a * 18.);
            float show = uBow * sunUp * smoothstep(-.02, .1, h) * (1. - .5 * uDeck);
            vec3 arc = one > 0. && one < 1. ? bow(one) * .62 : two > 0. && two < 1. ? bow(two) * .17 : vec3(0.);
            col *= 1. - .1 * show * smoothstep(42.5, 43.5, a) * smoothstep(50., 49., a); // the air between them is darker
            col += (arc * lines + vec3(.05) * smoothstep(40., 30., a)) * show * (.35 + .65 * uFill);
          }
          if (uMist > .002) { vec4 veil = mistAlong(d * 7000., cameraPosition.y); col = mix(col, veil.rgb, veil.a); }
          gl_FragColor = vec4(col, 1.);
        }`,
    }));
    this.name = 'sky';
    this.frustumCulled = false;
    this.renderOrder = 10; // after everything solid, so that hidden sky costs nothing; it lies exactly on the far plane
  }
}
