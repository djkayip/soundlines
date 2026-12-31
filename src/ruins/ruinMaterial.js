import * as THREE from 'three';
import { GLSL_GLOW } from '../atmosphere/GlowField.js';
import { mist } from '../atmosphere/mist.js';
import { C, glslVec3 } from '../core/color.js';
import { GLSL_NOISE } from '../core/noise.js';
import { clay, matt } from '../core/clay.js';
import { shared } from '../core/uniforms.js';
import { GLSL_GROUND, GLSL_LIT, GROUND_UNIFORMS } from '../terrain/groundShade.js';

/**
 * Matte mineral, drawn without a single texture. Each face knows what it is (`stone`:
 * occlusion, bared core, kind and depth of earth, tone) and the shader lays the matching work on it: brick
 * courses, cast panels, a skin of tiles, stair treads. Every line is filtered by its size
 * on screen, so it dissolves into plain colour with distance instead of shimmering.
 */
export function createRuinMaterial({ erosion, overgrowth }) {
  const mat = clay({ roughness: 0.94 });
  mat.onBeforeCompile = (sh) => {
    matt(sh, { wrap: 0.16, sheen: 0.5, grit: true, out: true, relief: 'vRuin' });
    for (const k of GROUND_UNIFORMS) sh.uniforms[k] = shared[k];
    sh.uniforms.uWorn = { value: erosion }; sh.uniforms.uMoss = { value: overgrowth };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 stone; varying vec3 vRuin, vRuinN, vStand, vFace; centroid varying vec3 vStone; centroid varying float vEarth; varying float vKind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRuin = position; vFace = normal; vRuinN = mat3(batchingMatrix) * normal; vStand = (batchingMatrix * vec4(position, 1.)).xyz;
        vStone = stone.xyw; float made = floor(stone.z * 255. + .5); vKind = floor(made / 32.); vEarth = (made - vKind * 32.) / 31.;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vRuin, vRuinN, vStand, vFace; centroid varying vec3 vStone; centroid varying float vEarth; varying float vKind; uniform float uFill, uGlow, uWorn, uMoss;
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
          vec2 heap = vec2(0.); // sizes too small to be seen from here are not worked out at all
          if (px < 1.32) { vec2 big = stones(q / 2.2); heap += vec2(.09 * (1. - smoothstep(.0, .4, big.x)) * seen(1.1, px), (big.y - .5) * .42 * seen(2.2, px)); }
          if (px < .33) { vec2 small = stones(q / .55 + 7.); heap += vec2(.13 * (1. - smoothstep(.0, .45, small.x)) * seen(.32, px), (small.y - .5) * .34 * seen(.55, px)); }
          return heap;
        }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        vec3 n = normalize(vFace), p = vRuin; vec3 dp = fwidth(p); float px = max(dp.x, max(dp.y, dp.z)), wall = 1. - smoothstep(.6, .86, abs(n.y));
        float ao = vStone.x, core = smoothstep(.12, .8, vStone.y), tone = vStone.z, mark = 0., vary = 0.;
        float side = step(abs(n.x), abs(n.z)), u = mix(p.z, p.x, side), v = p.y;
        if (vKind < .5) { // brick: courses of 16 cm, a bed of matting every seventh, a building lift every 7.7 m, weep holes
          float row = floor(v / .16), run = u + .19 * mod(row, 2.), bed = floor(v / 1.12);
          mark = wall * max(.32 * seam(v, .16, .018, px), .24 * seam(run, .38, .016, px)) + wall * (.24 * seam(v, 1.12, .06, px) + .2 * seam(v, 7.7, .16, px));
          mark += (1. - wall) * .22 * max(seam(p.x, .76, .03, px), seam(p.z, .76, .03, px));
          vary = ((slHash(vec2(row, floor(run / .38 + .5))) - .5) * .24 * seen(.3, px) + (slHash(vec2(bed, floor(u / 2.6 + slHash(vec2(bed, 1.))))) - .5) * .13 * seen(1.12, px)) * wall + (slHash(vec2(floor(v / 7.7), 3.)) - .5) * .1 * wall;
          vec2 hole = abs(vec2(fract(u / 2.6) - .5, fract(v / 3.36 + .3) - .5)) * vec2(2.6, 3.36);
          mark += wall * .6 * (1. - smoothstep(.05, .07 + px, hole.x)) * (1. - smoothstep(.12, .14 + px, hole.y)) * seen(.25, px) * (1. - core);
        } else if (vKind < 1.5) { // concrete cast between rough boards: they stand upright, each lift of 2.8 m has its own, and nothing but the seam between two lifts runs across
          float a = wall > .01 ? atan(n.x, n.z + 1e-4) : 0.; a = floor(a / .1309 + .5) * .1309; u = p.x * cos(a) - p.z * sin(a);
          float along = mix(p.z, v, wall), over = mix(p.x, u, wall), lift = floor(along / 2.8), down = 1. - fract(along / 2.8), shift = slHash(vec2(lift, 11.)) * 5.;
          mark = .4 * seam(along, 2.8, .05, px); vary = .16 * seam(along + .07, 2.8, .06, px);
          // Rain and cement have run down with the grain: broad streaks that are read from afar, narrower ones inside them.
          vary += (slNoise(vec2(over * .75, along * .05)) - .5) * .36 * seen(1.3, px);
          if (px < .4) vary += (slNoise(vec2(over * 2.6, along * .11)) - .5) * .34 * seen(.4, px) - .26 * down * down * smoothstep(.56, .86, slNoise(vec2(over * 3.4 - shift, lift * 5.3))) * seen(.3, px);
          if (px < .09) { // the boards themselves, 14 cm wide, no two set quite alike, with a fin of cement pressed out between them
            float board = over / .14 + shift * 7., which = slHash(vec2(floor(board), lift)), k = seen(.14, px), edge = abs(fract(board) - .5) * 2.;
            vary += (which - .5) * .26 * k; mark += .2 * k * smoothstep(1. - max(.12, px * 9.), 1., edge) * step(.35, fract(which * 7.7));
            pressed = (1. - smoothstep(.003, .012, px)) * .005 * smoothstep(.72, 1., edge);
            if (px < .02) { float fibre = slNoise(vec2(over * 60., along * 1.6 + which * 40.)) - .5; vary += fibre * .2 * seen(.03, px); pressed += fibre * .0022 * seen(.03, px); }
          }
        } else if (vKind < 2.5) { // a skin of tiles between flowing lines
          float a = p.x * .82 + p.z * .57 + p.y * .3, b = p.y * 1.04 - p.x * .18 + p.z * .16, row = floor(b / .6);
          mark = max(.22 * max(seam(b, .6, .02, px), seam(a + row * .43, 1.2, .02, px)), .15 * seam(b, 4.8, .08, px));
          vary = (slHash(vec2(row, floor((a + row * .43) / 1.2 + .5))) - .5) * .15 * seen(.6, px) + (slHash(vec2(floor(b / 4.8), 5.)) - .5) * .06;
        } else if (vKind < 3.5) { // stair: treads catch the light, risers do not
          float s = fract(v / .2), w = clamp(dp.y / .2, .02, 1.); // steps a person could climb, a deeper one every 2.4 m
          vary = mix(.0, .32 * (smoothstep(.0, w, s) * (1. - smoothstep(.55 - w * .5, .55 + w * .5, s)) - .5), 1. - smoothstep(.35, .9, w)); mark = .06 + .22 * seam(v, 2.4, .09, px);
        } else if (vKind > 5.5) mark = .1;
        float raw = max(core, step(4.5, vKind) * step(vKind, 5.5));
        if (raw > .01 && px < 1.32) { // the inside of a wall: packed rubble, bedded in rough layers
          // Blend the drawings of the two planes, never their coordinates: those would fold into a maze.
          vec2 heap = wall < .99 ? rubble(p.xz, px) : vec2(0.), face = wall > .01 ? rubble(vec2(u, v * 1.35), px) : vec2(0.), r = mix(heap, face, wall);
          float bed = slNoise(vec2(u * .16 + v * .05, v * .9)) - .5;
          mark = mix(mark, r.x, raw); vary = mix(vary, r.y + bed * .26 * wall * seen(1.1, px), raw);
        } else { mark *= 1. - raw; vary *= 1. - raw; }

        // Here and there a doorway a person could walk through, 1.1 m wide and 2.3 m high, under a pale lintel.
        if (vKind < 1.5 && wall > .9 && raw < .5 && px < .66) {
          vec2 cell = vec2(floor(u / 9.6), floor(v / 7.7)), at = vec2(u, v) - (cell + vec2(.3 + .4 * slHash(cell + 4.), 0.)) * vec2(9.6, 7.7);
          float there = step(.74, slHash(cell * 1.7 + 2.)) * seen(1.1, px), arch = 1.75 + sqrt(max(0., .3 - at.x * at.x));
          float open = (1. - smoothstep(.55, .55 + px, abs(at.x))) * smoothstep(.1 - px, .1, at.y) * (1. - smoothstep(arch, arch + px, at.y));
          float jamb = (1. - smoothstep(.85, .85 + px, abs(at.x))) * smoothstep(.0 - px, .0, at.y) * (1. - smoothstep(2.65, 2.65 + px, at.y));
          vary += .16 * there * jamb * (1. - open); mark = mix(mark, .82, there * open);
        }
        if (px < .09) vary += (slNoise(vec2(u, v) * 7.) - .5) * .12 * seen(.15, px); // grit, for whoever comes close

        grit = grain(p, px); vary += (grit - .5) * .1;

        vec3 deep = diffuseColor.rgb * vec3(.7, .69, .76), bare = diffuseColor.rgb * vec3(.82, .74, .71) * .94;
        vec3 body = mix(diffuseColor.rgb, deep, tone);
        body = mix(body, bare, raw * .8);
        // Long weather: rain draws dark tongues down the walls, dust pales whatever lies level.
        float patchy = slFbm(p.xz * .045 + p.y * .021), tongue = slNoise(vec2(u * .42, v * .035)) * slNoise(vec2(u * 1.3 + 9., v * .06));
        body *= 1. - uWorn * wall * .32 * smoothstep(.18, .7, tongue);
        body *= 1. + uWorn * (patchy - .5) * .24;
        body = mix(body, body * 1.12 + .02, uWorn * (1. - wall) * step(0., n.y) * .6);
        // Lichen the colour of the valley settles on ledges, in joints and around the foot.
        float foot = 1. - smoothstep(-2., 26., p.y), ledge = smoothstep(.45, .9, n.y);
        float moss = uMoss * smoothstep(.62 - .3 * foot, .86 - .22 * foot, slFbm(p.xz * .09 + vec2(p.y * .06, 4.)) + .16 * ledge + .08 * mark) * mix(.35, 1., max(ledge, foot));
        body = mix(body, ${glslVec3(C('#2fb9ad'))} * (.75 + .5 * patchy), clamp(moss, 0., .8));
        body *= (1. - mark) * (1. + vary);

        // Each plane has its own value: level faces palest, one flank cool, the other warm, soffits deep.
        float up = vRuinN.y, heading = n.x * .8 + n.z * .6, rise = smoothstep(-4., 90., p.y);
        vec3 plane = mix(vec3(.86, .9, 1.), vec3(1.03, 1., .965), heading * .5 + .5);
        plane = mix(plane, up > 0. ? vec3(1.09, 1.07, 1.05) : vec3(.76, .78, .9), smoothstep(.25, .9, abs(up)));
        float hollow = ao * ao * .55 + ao * .45;
        diffuseColor.rgb = body * plane * mix(vec3(.93, .95, 1.), vec3(1.05, 1.035, 1.02), rise) * mix(vec3(.15, .16, .25), vec3(1.), hollow);`)
      .replace('#include <opaque_fragment>', /* glsl */`
        // Drifted earth is the valley floor itself. Its edge is found per pixel, so it runs clean across large faces.
        float bank = vEarth + (slNoise(vRuin.xz * .7) - .5) * .05, soft = fwidth(vEarth) + .008;
        float earth = max(step(3.5, vKind) * step(vKind, 4.5), smoothstep(.5 - soft, .5 + soft, bank));
        float sunlit = ${GLSL_LIT}, low = 1. - smoothstep(0., 18., vRuin.y);
        outgoingLight += diffuseColor.rgb * ${glslVec3(C('#35cfc6'))} * (.06 + .26 * low) * (.55 - .45 * up) * uFill; // light off the valley floor
        // After dark a silhouette: only the foot catches a little of what the trees give.
        outgoingLight *= 1. - .35 * uGlow;
        if (uGlow > .003) outgoingLight += max(diffuseColor.rgb, 0.) * glowLight(vStand + vec3(vRuinN.x, 0., vRuinN.z) * 9., vRuinN) * uGlow * .3 * exp(-max(vRuin.y, 0.) / 26.);
        if (earth > .01) outgoingLight = mix(outgoingLight, groundShade(vStand, normalize(vRuinN), sunlit, px) * mix(.55, 1., ao), earth);
        outgoingLight += max(diffuseColor.rgb, 0.) * vec3(.022, .036, .07) * (.35 + .65 * ao) * (.7 + .3 * up) * uGlow; // starlight, just enough to read the mass
        #include <opaque_fragment>`);
    mist(sh);
  };
  return mat;
}
