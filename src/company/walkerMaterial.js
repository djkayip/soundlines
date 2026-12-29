import * as THREE from 'three';
import { mist } from '../atmosphere/mist.js';
import { matt } from '../core/clay.js';
import { shared } from '../core/uniforms.js';

/** It breathes: the bundles slide apart and together, the outer ones further. aLife: phase, pace, how much of a seed's light is still in it, how far it is there. */
const breathe = (shader) => shader
  .replace('#include <common>', `#include <common>
    attribute vec3 aPart, aHull, aLight, aGift; attribute vec2 aFlex; attribute vec4 aLife; uniform float uTime;
    varying vec3 vHull, vLight, vGift, vPart, vLocal; varying vec2 vFlex; varying vec4 vLife;`)
  .replace('#include <begin_vertex>', `#include <begin_vertex>
    float tier = floor(aFlex.y), slow = uTime * 1.1 + aLife.x;
    transformed.x += aFlex.x * tier * .009 * (1. + sin(slow - tier * .9));
    transformed.y += tier * .02 * sin(slow - tier * .9);
    vHull = aHull; vLight = aLight; vGift = aGift; vPart = aPart; vFlex = aFlex; vLocal = position; vLife = aLife;`);
const GRAIN = 'float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));';

export function walkerMaterial() {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    for (const k of ['uTime', 'uGlow', 'uFill']) sh.uniforms[k] = shared[k];
    matt(sh, { wrap: 0.14, sheen: 0.3 }); sh.vertexShader = breathe(sh.vertexShader);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uGlow, uFill, uTime; varying vec3 vHull, vLight, vGift, vPart, vLocal; varying vec2 vFlex; varying vec4 vLife;`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        ${GRAIN} if (vLife.w * smoothstep(.7, 1.7, length(vViewPosition)) <= grain) discard; // who stands where one stands does not fill the view`)
      .replace('#include <color_fragment>', `
        vec3 pearl = vec3(.62, .57, .54), dusk = vec3(.022, .009, .034) + vHull * .05; float lines = 0., px = length(fwidth(vLocal)) + 1e-4, fine = 1. - smoothstep(.012, .05, px); // from afar the grooves run together
        if (vPart.x < .5) { // ribs: their colour, deeper from bundle to bundle; light lies in the grooves and runs along them in broken lengths, as on the tracks
          float tier = floor(vFlex.y), groove = smoothstep(.1, .85, vPart.y), lane = fract(sin((floor(vFlex.y * 40.) + 9.) * 12.99) * 437.58);
          diffuseColor.rgb = mix(dusk, vHull, .05 + .1 * tier) * (1. - .7 * groove);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(pearl, vHull, .35), .75 * (1. - groove) * step(.88, lane));
          float dash = .25 + .75 * smoothstep(.12, .3, abs(fract(vPart.z * .45 - uTime * (.05 + .16 * vLife.y) + lane * 7.) - .5) * 2.);
          lines = mix(.42, groove * dash * 1.9, fine);
        } else { // the drop: dark glass, an ember in it that swells and sinks, hottest in its middle
          float ember = exp(-pow((vPart.y - .56 - .05 * sin(uTime * .8 + vLife.x)) * 3.1, 2.)) * (1. - .8 * vPart.z * vPart.z);
          diffuseColor.rgb = dusk * .35; lines = 2.6 * ember * ember * (.85 + .15 * sin(uTime * 1.3 + vLife.x)) + .25 * smoothstep(.9, 1., vPart.z);
        }`)
      .replace('#include <opaque_fragment>', `
        // Light runs down from the crown, faster when one walks; for a while it is that of a seed one has taken in.
        float run = .75 + .25 * sin(vLocal.y * 5. + uTime * (1.3 + 2. * vLife.y) + vLife.x), wave = vLife.z * (.5 + .5 * sin(vLocal.y * 9. + uTime * 9.));
        vec3 light = mix(vLight, vGift * 1.7, min(1., vLife.z * 1.4));
        outgoingLight += diffuseColor.rgb * .08 * uFill + light * (lines * run * mix(.75, .95, uGlow) + .025 * uGlow + wave * mix(.5, .7, uGlow));
        #include <opaque_fragment>`);
    mist(sh);
  };
  mat.customProgramCacheKey = () => 'walker';
  return mat;
}

export function walkerShadow() {
  const mat = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.uTime; sh.vertexShader = breathe(sh.vertexShader);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vLife;').replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${GRAIN} if (vLife.w <= grain) discard;`);
  };
  mat.customProgramCacheKey = () => 'walkerShadow';
  return mat;
}
