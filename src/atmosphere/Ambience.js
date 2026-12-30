import * as THREE from 'three';
import { shared } from '../core/uniforms.js';

const STEP = 0.02;         // hours after which the light from all round is worked out anew: about seven times a second while the day runs
const SOFT = 3;            // levels of the map that are kept up to date: the roughest three, for nothing here is glossy
const SMALL = 16;          // pixels along a side of the dome's picture

/**
 * The light that comes from everywhere: a small painted dome, sky above, haze at the horizon, the colour that
 * the valley throws up from below, and a broad brightness round the sun, turned into an environment map for all
 * lit materials (`scene.environment`). It fills shadows with colour, and as it differs on every side, forms stay
 * round in them. It follows the hour.
 *
 * Three's own generator works out every level at once, most of it for mirrors. Here only the rough levels are
 * renewed, one a frame, from a tiny picture of the dome.
 */
export class Ambience {
  constructor(scene) {
    this.scene = scene; this.hour = null; this.turn = -1;
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthTest: false, depthWrite: false,
      uniforms: { uTop: shared.uTop, uLow: shared.uLow, uSky: shared.uSky, uHaze: shared.uHaze, uLightDir: shared.uLightDir, uKey: shared.uKey },
      vertexShader: 'varying vec3 vWay; void main(){ vWay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: /* glsl */`
        varying vec3 vWay; uniform vec3 uTop, uLow, uSky[6], uHaze, uLightDir, uKey;
        vec3 hue(vec3 c){ c = max(c, 0.); return c / max(dot(c, vec3(.3, .55, .15)), 1e-4); }
        void main(){
          vec3 d = normalize(vWay); float power = dot(uTop, vec3(.3, .55, .15)), toward = dot(d, uLightDir);
          vec3 sky = uTop * mix(vec3(1.), hue(uSky[3]), .3), rim = power * mix(vec3(1.), hue(uHaze), .5) * 1.1;
          vec3 c = mix(rim, sky, smoothstep(0., .55, d.y));
          c = mix(uLow * mix(.8, 1., smoothstep(-1., -.1, d.y)), c, smoothstep(-.12, .12, d.y));
          c *= 1. + .3 * toward;                                             // the side away from the sun is a little deeper
          c += uKey * .16 * pow(max(toward, 0.), 3.) * smoothstep(-.1, .2, d.y); // the bright air round it
          gl_FragColor = vec4(c / 3.14159, 1.);
        }`,
    });
    this.dome = new THREE.Scene(); this.dome.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material));
  }

  /** Call once a frame, when everything in it is drawn. @param {number} mood  changes with the weather */
  update(renderer, hour, mood = 0) {
    if (!this.map) {
      this.maker = new THREE.PMREMGenerator(renderer); this.map = this.maker.fromScene(this.dome, 0, 0.1, 10);
      this.small = new THREE.WebGLCubeRenderTarget(SMALL, { type: THREE.HalfFloatType, depthBuffer: false });
      this.camera = new THREE.CubeCamera(0.1, 10, this.small);
      this.scene.environment = this.map.texture; this.hour = hour; this.mood = mood; this.turn = -1; return;
    }
    if (this.turn < 0) {
      const gap = Math.abs(hour - this.hour);
      if (Math.min(gap, 24 - gap) < STEP && Math.abs(mood - this.mood) < 0.03) return;
      this.hour = hour; this.mood = mood; this.turn = SOFT; this.camera.update(renderer, this.dome); return;
    }
    const last = this.map.texture.mipmaps.length - 1, lod = last - --this.turn, { _integrationMaterial: material, _cubeMapGenerator: cube } = this.maker;
    material.uniforms.envMap.value = this.small.texture; material.uniforms.sourceLod.value = 0; material.uniforms.roughness.value = THREE.PMREMGenerator.lodToRoughness(lod, last); cube.render(this.map, lod, material);
    if (!this.turn) this.turn = -1;
  }
}
