import * as THREE from 'three';
import { GLSL_GLOW } from '../atmosphere/GlowField.js';
import { mist } from '../atmosphere/mist.js';
import { C, glslVec3 } from '../core/color.js';
import { GLSL_NOISE } from '../core/noise.js';
import { shared } from '../core/uniforms.js';
import { GLSL_GROUND, GLSL_LIT, GROUND_UNIFORMS } from '../terrain/groundShade.js';

/**
 * Matte mineral, drawn without a single texture. Each face knows what it is (`stone`:
 * occlusion, bared core, kind and depth of earth, tone) and the shader lays the matching work on it: brick
 * courses, cast panels, a skin of tiles, stair treads. Every line is filtered by its size
 * on screen, so it dissolves into plain colour with distance instead of shimmering.
 */
export function createRuinMaterial({ erosion, overgrowth }) {
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (sh) => {
    for (const k of GROUND_UNIFORMS) sh.uniforms[k] = shared[k];
    sh.uniforms.uWorn = { value: erosion }; sh.uniforms.uMoss = { value: overgrowth };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 stone; varying vec3 vRuin, vRuinN, vStand, vFace, vStone; varying float vEarth; flat varying float vKind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRuin = position; vFace = normal; vRuinN = mat3(batchingMatrix) * normal; vStand = (batchingMatrix * vec4(position, 1.)).xyz;
        vStone = stone.xyw; float made = floor(stone.z * 255. + .5); vKind = floor(made / 32.); vEarth = (made - vKind * 32.) / 31.;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vRuin, vRuinN, vStand, vFace, vStone; varying float vEarth; flat varying float vKind; uniform float uFill, uGlow, uWorn, uMoss;
        ${GLSL_GLOW} ${GLSL_NOISE} ${GLSL_GROUND}
        // A dark joint every \`period\` units, never thinner than a pixel, gone before it could alias.
        float seam(float x, float period, float w, float px) {
          float d = abs(fract(x / period + .5) - .5) * period, s = max(w, px);
          return (1. - smoothstep(s * .5, s * 1.3, d)) * (w / s) * (1. - smoothstep(.2, .5, px / period));
        }
        float seen(float size, float px) { return 1. - smoothstep(.2, .6, px / size); }
        // Broken stone: x = distance to the gap between two pieces, y = which piece.
        vec2 stones(vec2 p) {
          vec2 i = floor(p), f = p - i; float a = 9., b = 9., id = 0.;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            vec2 g = vec2(x, y); float h = slHash(i + g); vec2 r = g + vec2(h, fract(h * 47.3)) * .86 - f; float d = max(abs(r.x + r.y * .3), abs(r.y - r.x * .3));
            if (d < a) { b = a; a = d; id = fract(h * 91.7); } else if (d < b) b = d;
          }
          return vec2(b - a, id);
        }
        // Packed rubble on one plane: x = how dark the gaps are, y = how much each piece varies.
        vec2 rubble(vec2 q, float px) {
          vec2 big = stones(q / 3.3), small = stones(q / 1.25 + 7.);
          return vec2(.2 * (1. - smoothstep(.0, .22, big.x)) * seen(1.6, px) + .26 * (1. - smoothstep(.0, .3, small.x)) * seen(.7, px),
            (big.y - .5) * .42 * seen(3.3, px) + (small.y - .5) * .34 * seen(1.25, px));
        }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        vec3 n = normalize(vFace), p = vRuin; vec3 dp = fwidth(p); float px = max(dp.x, max(dp.y, dp.z)), wall = 1. - smoothstep(.6, .86, abs(n.y));
        float ao = vStone.x, core = smoothstep(.12, .8, vStone.y), tone = vStone.z, mark = 0., vary = 0.;
        float side = step(abs(n.x), abs(n.z)), u = mix(p.z, p.x, side), v = p.y;
        if (vKind < .5) { // brick: fine courses, every seventh bedded deeper, small weep holes
          float row = floor(v / .7), run = u + .85 * mod(row, 2.);
          mark = wall * max(.3 * seam(v, .7, .055, px), .2 * seam(run, 1.7, .05, px)) + wall * .3 * seam(v, 7.7, .3, px);
          mark += (1. - wall) * .22 * max(seam(p.x, 3.4, .12, px), seam(p.z, 3.4, .12, px));
          vary = (slHash(vec2(row, floor(run / 1.7 + .5))) - .5) * .2 * seen(1.7, px) * wall + (slHash(vec2(floor(v / 7.7), 3.)) - .5) * .1 * wall;
          vec2 hole = abs(vec2(fract(u / 5.2) - .5, fract(v / 7.7 + .3) - .5)) * vec2(5.2, 7.7);
          mark += wall * .6 * (1. - smoothstep(.13, .17 + px, hole.x)) * (1. - smoothstep(.3, .35 + px, hole.y)) * seen(.5, px) * (1. - core);
        } else if (vKind < 1.5) { // cast panels: long clean joints, a faint vertical grain
          float a = wall > .01 ? atan(n.x, n.z + 1e-4) : 0.; a = floor(a / .1309 + .5) * .1309; u = p.x * cos(a) - p.z * sin(a);
          float row = floor(v / 8.4);
          mark = .42 * max(seam(v, 8.4, .2, px), wall * seam(u + row * 2.7, 10.8, .16, px)) + (1. - wall) * .25 * max(seam(p.x, 9., .16, px), seam(p.z, 9., .16, px));
          vary = (slHash(vec2(row, floor((u + row * 2.7) / 10.8 + .5) + floor(a * 9.))) - .5) * .13 + wall * (slNoise(vec2(u * 2.1, v * .07)) - .5) * .1 * seen(.5, px);
        } else if (vKind < 2.5) { // a skin of tiles between flowing lines
          float a = p.x * .82 + p.z * .57 + p.y * .3, b = p.y * 1.04 - p.x * .18 + p.z * .16, row = floor(b / 3.1);
          mark = .2 * max(seam(b, 3.1, .1, px), seam(a + row * 2.3, 6.4, .1, px));
          vary = (slHash(vec2(row, floor((a + row * 2.3) / 6.4 + .5))) - .5) * .13 * seen(3.1, px);
        } else if (vKind < 3.5) { // stair: treads catch the light, risers do not
          float s = fract(v / .82), w = clamp(dp.y / .82, .02, 1.);
          vary = mix(.0, .32 * (smoothstep(.0, w, s) * (1. - smoothstep(.55 - w * .5, .55 + w * .5, s)) - .5), 1. - smoothstep(.35, .9, w)); mark = .06;
        } else if (vKind > 5.5) mark = .1;
        float raw = max(core, step(4.5, vKind) * step(vKind, 5.5));
        if (raw > .01) { // the inside of a wall: packed rubble, bedded in rough layers
          // Blend the drawings of the two planes, never their coordinates: those would fold into a maze.
          vec2 heap = wall < .99 ? rubble(p.xz, px) : vec2(0.), face = wall > .01 ? rubble(vec2(u, v * 1.35), px) : vec2(0.), r = mix(heap, face, wall);
          float bed = slNoise(vec2(u * .16 + v * .05, v * .9)) - .5;
          mark = mix(mark, r.x, raw); vary = mix(vary, r.y + bed * .26 * wall * seen(1.1, px), raw);
        }

        vec3 deep = diffuseColor.rgb * vec3(.56, .55, .64), bare = diffuseColor.rgb * vec3(.86, .66, .58) * .9;
        vec3 body = mix(diffuseColor.rgb, deep, tone);
        body = mix(body, bare, raw * .8);
        // Long weather: rain draws dark tongues down the walls, dust pales whatever lies level.
        float patchy = slFbm(p.xz * .045 + p.y * .021), tongue = slNoise(vec2(u * .42, v * .035)) * slNoise(vec2(u * 1.3 + 9., v * .06));
        body *= 1. - uWorn * wall * .55 * smoothstep(.22, .62, tongue);
        body *= 1. + uWorn * (patchy - .5) * .42;
        body = mix(body, body * 1.12 + .02, uWorn * (1. - wall) * step(0., n.y) * .6);
        // Lichen the colour of the valley settles on ledges, in joints and around the foot.
        float foot = 1. - smoothstep(-2., 26., p.y), ledge = smoothstep(.45, .9, n.y);
        float moss = uMoss * smoothstep(.62 - .3 * foot, .86 - .22 * foot, slFbm(p.xz * .09 + vec2(p.y * .06, 4.)) + .16 * ledge + .08 * mark) * mix(.35, 1., max(ledge, foot));
        body = mix(body, ${glslVec3(C('#2fb9ad'))} * (.75 + .5 * patchy), clamp(moss, 0., .8));
        body *= (1. - mark) * (1. + vary);

        // Each plane has its own value: level faces palest, one flank cool, the other warm, soffits deep.
        float up = vRuinN.y, heading = n.x * .8 + n.z * .6, rise = smoothstep(-4., 90., p.y);
        vec3 plane = mix(vec3(.86, .9, 1.), vec3(1.03, 1., .965), heading * .5 + .5);
        plane = mix(plane, up > 0. ? vec3(1.09, 1.07, 1.05) : vec3(.66, .7, .86), smoothstep(.25, .9, abs(up)));
        float hollow = ao * ao * .55 + ao * .45;
        diffuseColor.rgb = body * plane * mix(vec3(.84, .87, .95), vec3(1.05, 1.035, 1.02), rise) * mix(vec3(.13, .15, .24), vec3(1.), hollow);`)
      .replace('#include <opaque_fragment>', /* glsl */`
        // Drifted earth is the valley floor itself. Its edge is found per pixel, so it runs clean across large faces.
        float bank = vEarth + (slNoise(vRuin.xz * .7) - .5) * .05, soft = fwidth(vEarth) + .008;
        float earth = max(step(3.5, vKind) * step(vKind, 4.5), smoothstep(.5 - soft, .5 + soft, bank));
        float sunlit = ${GLSL_LIT}, low = 1. - smoothstep(0., 18., vRuin.y);
        outgoingLight += diffuseColor.rgb * ${glslVec3(C('#35cfc6'))} * (.06 + .26 * low) * (.55 - .45 * up) * uFill; // light off the valley floor
        // After dark a silhouette: only the foot catches a little of what the trees give.
        outgoingLight *= 1. - .35 * uGlow;
        if (uGlow > .003) outgoingLight += max(diffuseColor.rgb, 0.) * glowLight(vStand + vec3(vRuinN.x, 0., vRuinN.z) * 9., vRuinN) * uGlow * .3 * exp(-max(vRuin.y, 0.) / 26.);
        if (earth > .01) outgoingLight = mix(outgoingLight, groundShade(vStand, normalize(vRuinN), sunlit) * mix(.55, 1., ao), earth);
        outgoingLight += max(diffuseColor.rgb, 0.) * vec3(.022, .036, .07) * (.35 + .65 * ao) * (.7 + .3 * up) * uGlow; // starlight, just enough to read the mass
        #include <opaque_fragment>`);
    mist(sh);
  };
  return mat;
}
