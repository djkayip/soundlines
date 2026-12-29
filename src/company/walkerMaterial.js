import * as THREE from 'three';
import { mist } from '../atmosphere/mist.js';
import { shared } from '../core/uniforms.js';

/** It breathes: the terraces come forward one after the other, and the drop swings a little. aLife: phase, pace, how much of a seed's light is still in it, how far it is there. */
const breathe = (shader) => shader
  .replace('#include <common>', `#include <common>
    attribute vec3 aPart, aHull, aLight, aGift; attribute vec4 aLife; uniform float uTime;
    varying vec3 vHull, vLight, vGift, vPart, vLocal; varying vec4 vLife;`)
  .replace('#include <begin_vertex>', `#include <begin_vertex>
    if (aPart.x > .5 && aPart.x < 1.5) transformed.z += .011 * sin(uTime * 1.4 + aLife.x + position.z * 42.);
    if (aPart.x > 2.5) transformed.x += .02 * sin(uTime * .9 + aLife.x) * (1.84 - position.y);
    vHull = aHull; vLight = aLight; vGift = aGift; vPart = aPart; vLocal = position; vLife = aLife;`);
const GRAIN = 'float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));';

export function walkerMaterial() {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    for (const k of ['uTime', 'uGlow', 'uFill']) sh.uniforms[k] = shared[k];
    sh.vertexShader = breathe(sh.vertexShader);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uGlow, uFill, uTime; varying vec3 vHull, vLight, vGift, vPart, vLocal; varying vec4 vLife;
        float cut(float at, float every, float wide, float px){ float d = abs(fract(at / every + .5) - .5) * every; return (1. - smoothstep(wide, wide + px, d)) * smoothstep(every * .45, every * .15, px); }`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        ${GRAIN} if (vLife.w * smoothstep(.7, 1.7, length(vViewPosition)) <= grain) discard; // who stands where one stands does not fill the view`)
      .replace('#include <color_fragment>', `
        vec3 pearl = vec3(.62, .57, .54); float px = fwidth(vLocal.y) + 1e-4, lines = 0.;
        if (vPart.x < .5) { // the shell: its colour, with fine courses every 7 cm
          diffuseColor.rgb = mix(vHull * .8, pearl, .12) * (1. - .2 * cut(vLocal.y, .07, .003, px));
          float w = fwidth(vLocal.x) + 1e-4; lines = step(.1, vLocal.z) * step(.3, vLocal.y) * step(vLocal.y, 1.9) * (1. - smoothstep(.007, .007 + w, abs(vLocal.x))) * smoothstep(.12, .02, w); // one line down the back
        } else if (vPart.x < 1.5) { diffuseColor.rgb = mix(pearl, vHull, vPart.z > .5 ? .85 : .3); lines = vPart.z > .5 ? .55 : .04; // terraces: pale treads, and light in the risers
        } else if (vPart.x < 2.5) { // the channel: dark, with broken bars in the middle, as on the soundlines
          float bar = cut(vLocal.y, .09, .016, px) * step(abs(vLocal.x), .03 + .05 * fract(sin(floor(vLocal.y / .09 + .5) * 41.7) * 97.3)) * step(vLocal.y, 1.16);
          diffuseColor.rgb = vHull * .16; lines = bar * .6;
        } else { float w = smoothstep(.0, .35, vPart.z); diffuseColor.rgb = mix(pearl, vHull, w); lines = .75 * w; } // the drop: its colour, pale toward the point`)
      .replace('#include <opaque_fragment>', `
        // Light runs down from the crown, faster when one walks; for a while it is that of a seed one has taken in.
        float run = .6 + .4 * sin(vLocal.y * 5. + uTime * (1.3 + 2. * vLife.y) + vLife.x), wave = vLife.z * (.5 + .5 * sin(vLocal.y * 9. + uTime * 9.));
        vec3 light = mix(vLight, vGift * 1.7, min(1., vLife.z * 1.4));
        outgoingLight += diffuseColor.rgb * .08 * uFill + light * (lines * run * mix(1.05, 2., uGlow) + .07 * uGlow + wave * mix(.5, .7, uGlow));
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
