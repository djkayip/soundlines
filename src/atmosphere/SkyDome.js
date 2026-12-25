import * as THREE from 'three';
import { GLSL_NOISE } from '../core/noise.js';
import { GLSL_MIST } from './mist.js';
import { shared } from '../core/uniforms.js';

/** Gradient dome with wind-combed, painterly cloud streaks, a sun, a moon and stars. */
export class SkyDome extends THREE.Mesh {
  constructor(seed) {
    const offset = new THREE.Vector2((seed % 97) * 1.7, (seed % 61) * 2.3);
    super(new THREE.SphereGeometry(8000, 48, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uTime: shared.uTime, uWindDir: shared.uWindDir, uSky: shared.uSky, uCloud: shared.uCloud, uSunDir: shared.uSunDir, uMoonDir: shared.uMoonDir, uStars: shared.uStars, uMist: shared.uMist, uMistCool: shared.uMistCool, uMistWarm: shared.uMistWarm, uMistSun: shared.uSunDir, uOffset: { value: offset } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; }`,
      fragmentShader: /* glsl */`
        varying vec3 vDir; uniform float uTime; uniform vec2 uWindDir, uOffset;
        uniform vec3 uSky[6], uCloud[2], uSunDir, uMoonDir; uniform float uStars;
        ${GLSL_NOISE}
        ${GLSL_MIST}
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
          q = q * vec2(.62, 1.75) + uOffset + vec2(-uTime * .006, 0.);
          vec2 warp = vec2(slFbm(q * .8 + 3.1), slFbm(q * .8 + 11.7)) - .5;
          float body = slFbm(q + warp * 1.7), wisps = slFbm(q * vec2(1.4, 4.2) + warp * 2.6 + 20.);
          float cloud = smoothstep(.45, .78, body * .72 + wisps * .34);
          cloud *= smoothstep(.03, .2, h) * .84;
          if (uStars > .003) {
            col += vec3(.85, .95, 1.1) * stars(d) * uStars * smoothstep(.02, .3, h) * 1.1;
            // A slow teal veil, like a faint aurora.
            float veil = slFbm(vec2(q.x * .5 - uTime * .012, q.y * .22) + 40.);
            col += vec3(.02, .16, .17) * smoothstep(.5, .85, veil) * smoothstep(.05, .35, h) * uStars;
          }
          float moon = dot(d, uMoonDir), moonUp = smoothstep(-.02, .08, uMoonDir.y);
          col += vec3(.16, .3, .42) * (pow(max(moon, 0.), 40.) * .5 + pow(max(moon, 0.), 500.)) * moonUp;
          float disc = smoothstep(.99925, .99945, moon) * moonUp;
          col = mix(col, vec3(1.5, 1.75, 1.95) * (.72 + .5 * slNoise(d.xy * 90.)), disc);
          vec3 cc = mix(uCloud[0], uCloud[1], smoothstep(.08, .55, h + (wisps - .5) * .5));
          col = mix(col, cc, cloud * (1. - .35 * uStars));
          if (uMist > .002) { vec4 veil = mistAlong(d * 7000., cameraPosition.y); col = mix(col, veil.rgb, veil.a); }
          // Sun glow, warmer and wider as it nears the horizon.
          float sun = max(dot(d, uSunDir), 0.), low = 1. - smoothstep(.05, .4, uSunDir.y), sunUp = smoothstep(-.12, .06, uSunDir.y);
          vec3 warm = mix(vec3(1.9, 1.35, 1.1), vec3(2.6, .95, .4), low);
          col += warm * (pow(sun, 6.) * (.07 + .1 * low) + pow(sun, 60.) * (.2 + .2 * low) + smoothstep(.9992, .9996, sun) * low * 1.6) * sunUp;
          gl_FragColor = vec4(col, 1.);
        }`,
    }));
    this.name = 'sky';
    this.frustumCulled = false;
    this.renderOrder = 10; // after everything solid, so that hidden sky costs nothing; it lies exactly on the far plane
  }
}
