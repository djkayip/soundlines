import * as THREE from 'three';
import { mist } from '../atmosphere/mist.js';
import { matt } from '../core/clay.js';
import { shared } from '../core/uniforms.js';

/** The beat of fins and tail, for the drawing and for its shadow. aLife: phase, turbo, how much of a seed's light is still in it, how far it is there. */
const beat = (shader) => shader
  .replace('#include <common>', `#include <common>
    attribute vec3 aPart, aHull, aLight, aGift; attribute vec2 aFlex; attribute vec4 aLife; uniform float uTime;
    varying vec3 vHull, vLight, vGift, vPart, vLocal; varying vec4 vLife;`)
  .replace('#include <begin_vertex>', `#include <begin_vertex>
    float wing = aFlex.x, tail = aFlex.y;
    transformed.y += sin(uTime * 1.25 + aLife.x - wing * 1.1) * wing * .62 + sin(uTime * 2.1 + aLife.x - position.z * .55) * tail * (.3 + .2 * aLife.y);
    transformed.x *= 1. - .2 * wing * aLife.y; transformed.z += .75 * wing * aLife.y; // in turbo the fins are laid back
    if (aPart.x > 1.5) { float turn = .3 * sin(uTime * .7 + aLife.x); vec2 p = transformed.yz - vec2(.17, 1.95); transformed.yz = vec2(.17, 1.95) + mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * p; }
    vHull = aHull; vLight = aLight; vGift = aGift; vPart = aPart; vLocal = position; vLife = aLife;`);
/** They come and go grain by grain, and one that flies through the visitor's eye does not fill the view. */
const GRAIN = 'float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));';

export function whaleMaterial() {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    for (const k of ['uTime', 'uGlow', 'uFill']) sh.uniforms[k] = shared[k];
    matt(sh, { wrap: 0.14, sheen: 0.35, round: 0.8 }); sh.vertexShader = beat(sh.vertexShader);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uGlow, uFill, uTime; varying vec3 vHull, vLight, vGift, vPart, vLocal; varying vec4 vLife;
        float cut(float at, float every, float wide, float px){ float d = abs(fract(at / every + .5) - .5) * every; return (1. - smoothstep(wide, wide + px, d)) * smoothstep(every * .45, every * .15, px); } // a line every so many metres, gone before it is finer than a pixel`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        ${GRAIN} if (vLife.w * smoothstep(2.4, 7., length(vViewPosition)) <= grain) discard;`)
      .replace('#include <color_fragment>', `
        vec3 pearl = vec3(.62, .57, .54); float px = fwidth(vLocal.z) + fwidth(vLocal.x) * .5 + fwidth(vLocal.y) * .5 + 1e-4, lines = 0., round = abs(vPart.z);
        if (vPart.x < .5) { // the hull: its colour above, pearl below, where pleats run from the chin to the middle
          float below = 1. - smoothstep(.205, .21, round), girth = 5.6 * (1. - .55 * vPart.y), around = vPart.z * girth, pw = fwidth(around) + 1e-4;
          diffuseColor.rgb = mix(vHull, pearl, below);
          lines = below * smoothstep(.62, .5, vPart.y + round * .4) * smoothstep(.03, .08, vPart.y) * max(cut(around, .2, .016, pw), .16 * smoothstep(.03, .2, pw)); // too far off to be told apart they leave their light
          lines = max(lines, (1. - smoothstep(.018, .018 + pw, abs(round - .2085) * girth)) * smoothstep(.02, .06, vPart.y)); // one line along each side
          diffuseColor.rgb *= 1. - .3 * cut(vLocal.z, .6, .008, px) * (1. - below); // plates of 60 cm
          float glass = smoothstep(.285, .29, round) * smoothstep(-2.86, -2.84, vLocal.z) * smoothstep(-2.28, -2.3, vLocal.z + (round - .4) * 1.2);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012, .02, .05), glass); lines = max(lines * (1. - glass), glass * .14);
        } else if (vPart.x < 1.5) { // the blades: ribs along them, and a bright rear edge
          float edge = smoothstep(.8, .84, vPart.z); diffuseColor.rgb = mix(vHull, pearl, edge * .8) * (1. - .22 * cut(vPart.z * .55, .12, .006, fwidth(vPart.z) * .55 + 1e-4));
          lines = edge * (.35 + .5 * vPart.y);
        } else { diffuseColor.rgb = pearl; lines = .5; }`)
      .replace('#include <opaque_fragment>', `
        // Its light: faint by day, its own after dark; more of it in turbo, and for a while that of a seed it has taken in, running from snout to tail.
        float wave = vLife.z * (.55 + .45 * sin(vLocal.z * 2.2 - uTime * 9.));
        vec3 light = mix(vLight, vGift * 1.7, min(1., vLife.z * 1.4));
        outgoingLight += diffuseColor.rgb * .08 * uFill + light * (lines * (mix(.85, 2.1, uGlow) + .9 * vLife.y) + .1 * uGlow + wave * mix(.5, .7, uGlow));
        #include <opaque_fragment>`);
    mist(sh);
  };
  mat.customProgramCacheKey = () => 'whale';
  return mat;
}

export function whaleShadow() {
  const mat = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.uTime; sh.vertexShader = beat(sh.vertexShader);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vLife;').replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${GRAIN} if (vLife.w <= grain) discard;`);
  };
  mat.customProgramCacheKey = () => 'whaleShadow';
  return mat;
}
