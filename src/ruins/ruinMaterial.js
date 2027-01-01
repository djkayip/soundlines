import * as THREE from 'three';
import { GLSL_GLOW } from '../atmosphere/GlowField.js';
import { mist } from '../atmosphere/mist.js';
import { C, glslVec3 } from '../core/color.js';
import { GLSL_NOISE } from '../core/noise.js';
import { clay, matt } from '../core/clay.js';
import { shared } from '../core/uniforms.js';
import { GLSL_GROUND, GLSL_LIT, GROUND_UNIFORMS } from '../terrain/groundShade.js';

/** How worn and how overgrown one ruin is, as the one number that travels beside its colour. */
export const weathering = ({ erosion, overgrowth }) => Math.round(erosion * 100) + 0.9 * overgrowth;

/**
 * Matte mineral, drawn without a single texture. Each face knows what it is (`stone`:
 * occlusion, bared core, kind and depth of earth, tone) and the shader lays the matching work on it: brick
 * courses, cast panels, a skin of tiles, stair treads. Every line is filtered by its size
 * on screen, so it dissolves into plain colour with distance instead of shimmering.
 */
export function createRuinMaterial() {
  const mat = clay({ roughness: 0.94 });
  mat.onBeforeCompile = (sh) => {
    matt(sh, { wrap: 0.16, sheen: 0.5, grit: true, out: true, relief: 'vRuin' });
    for (const k of GROUND_UNIFORMS) sh.uniforms[k] = shared[k];
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 stone; varying vec3 vRuin, vRuinN, vStand, vFace; centroid varying vec3 vStone; centroid varying float vEarth; varying float vKind; varying vec2 vAged;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRuin = position; vFace = normal; vRuinN = mat3(batchingMatrix) * normal; vStand = (batchingMatrix * vec4(position, 1.)).xyz;
        vStone = stone.xyw; float made = floor(stone.z * 255. + .5); vKind = floor(made / 32.); vEarth = (made - vKind * 32.) / 31.;
        float aged = getBatchingColor(getIndirectIndex(gl_DrawID)).a; vAged = vec2(floor(aged) / 100., fract(aged) / .9);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vRuin, vRuinN, vStand, vFace; centroid varying vec3 vStone; centroid varying float vEarth; varying float vKind; varying vec2 vAged; uniform float uFill, uGlow;
        ${GLSL_GLOW} ${GLSL_NOISE} ${GLSL_GROUND}
        // A dark joint every \`period\` units, never thinner than a pixel, gone before it could alias.
        float seam(float x, float period, float w, float px) {
          float d = abs(fract(x / period + .5) - .5) * period, s = max(w, px);
          return (1. - smoothstep(s * .5, s * 1.3, d)) * (w / s) * (1. - smoothstep(.2, .5, px / period));
        }
        float strand(float x, float w, float px) { float s = max(w, px * .7); return (1. - smoothstep(s * .6, s * 1.4, abs(x))) * w / s; }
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
        float ao = vStone.x, core = smoothstep(.12, .8, vStone.y), tone = vStone.z, mark = 0., vary = 0., louvre = 0., rosy = 0.;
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
          float storey = v / 5.6, floor_ = floor(storey), up_ = (storey - floor_) * 5.6, screen = smoothstep(.96, .98, tone), slats = smoothstep(.6, .64, tone) * (1. - smoothstep(.76, .8, tone)); // every floor of these towers lies on one grid (cluster.js)
          if (screen > .01) { // a window: upright mullions, two rails before it, panes that take a little of the sky, and here and there none left
            float pane = floor(u / 1.5), in_ = abs(u / 1.5 - pane - .5) * 1.5, part = step(3.1, up_), h1 = slHash(vec2(pane, floor_ * 2. + part + 3.)), gone = step(.8, h1) * seen(1.5, px);
            float bars = max(strand(.75 - in_, .13, px), strand(up_ - 3.1, .08, px)), rails = max(strand(up_ - 1.75, .07, px), strand(up_ - 2.1, .07, px)), slab = 1. - smoothstep(.3, .32 + px, min(up_, 5.6 - up_));
            float lit = max(max(bars, slab), rails * .9) * screen, room_ = screen * wall * (1. - lit), sky_ = smoothstep(.4, 5., up_ + 1.4 * (slNoise(vec2(u * .11 + v * .2, floor_ * 3.)) - .5));
            louvre = mix(.9, .3, gone) * room_; mark = mix(mark, mix(.5 - .34 * sky_ + .12 * (h1 - .4) * seen(1.5, px), .84, gone), room_); vary *= 1. - .8 * screen; tone = mix(tone, .1, screen);
            pressed = (1. - smoothstep(.02, .1, px)) * .03 * lit;
          } else if (slats > .01) { // louvres: level blades, a dark gap under each, held by a few uprights
            float b = fract(v / .56), blade = smoothstep(.36 - px, .4 + px, b) * (1. - smoothstep(.97, 1., b)), hold = strand(abs(fract(u / 4.8) - .5) * 4.8, .1, px);
            mark = mix(mark, mix(.58, mix(.78, .06, max(blade, hold)), seen(.56, px)), slats * wall); vary *= .4; tone = .3; pressed = .03 * blade * (1. - smoothstep(.02, .1, px));
          } else if (tone < .05) { // the edge of a floor, a smooth level band: a groove near each rim, a wide joint seldom
            float at = up_ - 5.6 * step(2.8, up_), groove = max(strand(at + .72, .07, px), max(strand(at - .62, .07, px), strand(at - .8, .05, px)));
            mark = max(.34 * seam(u, 5.4, .04, px), .55 * groove) * wall; vary = vary * .55 + .1 * strand(at + .6, .1, px) * wall; pressed = -.014 * groove * (1. - smoothstep(.02, .08, px));
          } else if (tone > .25 && tone < .5) { // closed walls: large plates, set like bricks, no two of one shade
            float row = floor(v / 1.4), run = u / 6.3 + .37 * mod(row, 3.), plate = slHash(vec2(row, floor(run)));
            vec2 joint = vec2(seam(v + .7, 1.4, .05, px), seam((run + .5) * 6.3, 6.3, .05, px)); mark = .62 * max(joint.x, joint.y) * wall; vary = vary * .5 + (plate - .5) * .24 * seen(1.4, px) * wall;
            pressed = -.012 * max(joint.x, joint.y) * (1. - smoothstep(.02, .08, px));
          } else if (tone < .25) {
            // The edge of each floor shows in the wall: a shadow gap over a narrow band.
            mark = max(mark, wall * max(.5 * strand(up_ - .08, .12, px), .24 * strand(up_ - .74, .05, px)));
            if (px < .5 && wall > .9) { // narrow slits for the small rooms behind, in groups, no two gaps alike
              vec2 cell = vec2(floor(u / 13.2), floor_); float h1 = slHash(cell * 1.3 + 5.), h2 = slHash(cell + 17.), in_ = u - cell.x * 13.2, slot = floor(in_ / 1.1), h3 = slHash(vec2(slot + cell.x * 12., floor_));
              float there = step(.45, h1) * step(1. + 5. * h2, slot) * step(slot, 4. + 7. * h2) * step(.16, h3), wide = .13 + .2 * fract(h3 * 7.3), at = abs(in_ - (slot + .5) * 1.1), high = h2 > .5 ? 1.9 : 3.7;
              float open = (1. - smoothstep(wide, wide + px, at)) * smoothstep(1.35 - px, 1.35, up_) * (1. - smoothstep(high, high + px, up_)) * there * seen(.8, px);
              mark = mix(mark, .8, open); vary = mix(vary, .12, there * seen(.5, px) * (1. - smoothstep(.0, .05 + px, abs(up_ - 1.28) - .05)) * (1. - smoothstep(wide + .1, wide + .1 + px, at)));
            }
            if (px < .06) { vec2 tie = abs(vec2(fract(u / 1.8) - .5, fract(v / 1.4 + .5) - .5)) * vec2(1.8, 1.4); mark = max(mark, wall * .5 * (1. - smoothstep(.022, .026 + px, length(tie))) * seen(.05, px * .5)); } // where the shuttering was tied
          }
          if (wall < .5) {
            vec2 g2 = abs(fract(p.xz / 1.8) - .5) * 1.8;
            if (n.y > 0.) mark = .2 * max(seam(p.x, 1.2, .03, px), seam(p.z, 2.4, .03, px)); // terraces laid with slabs
            else if (tone > .25 && tone < .5 || tone < .05) { // plates on the soffits too, with long slots between them
              float lane = floor(p.x / 2.7), run = p.z / 8.1 + .5 * mod(lane, 2.), in_ = abs(fract(run) - .5) * 8.1, slot = (1. - smoothstep(.13, .15 + px, abs(p.x / 2.7 - lane - .5) * 2.7)) * (1. - smoothstep(2.2, 2.2 + px, in_)) * step(.35, slHash(vec2(lane, floor(run))));
              mark = max(.3 * max(seam(p.x, 2.7, .035, px), seam(p.z, 4.05, .035, px)), .8 * slot * seen(.5, px)); vary *= .5;
            } else { float rib = 1. - smoothstep(.16, .18 + px, .9 - max(g2.x, g2.y)); mark = mix(mark, mix(.42, .0, rib), seen(1.8, px)); vary += .1 * rib * seen(1.8, px); } // floors seen from below: a grid of ribs
          }
        } else if (vKind < 2.5) { // a skin of tiles between flowing lines
          float a = p.x * .82 + p.z * .57 + p.y * .3, b = p.y * 1.04 - p.x * .18 + p.z * .16, row = floor(b / .6);
          mark = max(.22 * max(seam(b, .6, .02, px), seam(a + row * .43, 1.2, .02, px)), .15 * seam(b, 4.8, .08, px));
          vary = (slHash(vec2(row, floor((a + row * .43) / 1.2 + .5))) - .5) * .15 * seen(.6, px) + (slHash(vec2(floor(b / 4.8), 5.)) - .5) * .06;
        } else if (vKind < 3.5) { // stair: treads catch the light, risers do not
          float s = fract(v / .2), w = clamp(dp.y / .2, .02, 1.); // steps a person could climb, a deeper one every 2.4 m
          vary = mix(.0, .32 * (smoothstep(.0, w, s) * (1. - smoothstep(.55 - w * .5, .55 + w * .5, s)) - .5), 1. - smoothstep(.35, .9, w)); mark = .06 + .22 * seam(v, 2.4, .09, px);
        } else if (vKind < 6.5 && tone < .7) mark = .1;
        else if (vKind < 6.5) { // the shaded band under a deck: long level slats before a deep ground, held by leaning fins
          float a = floor(atan(n.x, n.z + 1e-4) / .1309 + .5) * .1309; u = p.x * cos(a) - p.z * sin(a) + v * .34;
          float slat = abs(fract(v / .62) - .5) * 2.; louvre = max(wall, 1. - step(-.2, n.y));
          vary = (mix(.42, smoothstep(.3 - px, .55 + px, slat), seen(.62, px)) - .42) * 1.1 + (slHash(vec2(floor(v / .62), floor(u / 7.2))) - .5) * .4 * seen(.62, px);
          vary += .55 * (1. - smoothstep(.09, .13 + px, abs(fract(u / 2.4) - .5) * 2.4)) * seen(1.2, px); mark = .45 * seam(u, 7.2, .16, px);
        } else { // pale slabs. Level: laid in fields, each running another way; edges: long level lines, close joints and what rain drew down them
          float a = wall > .01 ? floor(atan(n.x, n.z + 1e-4) / .1309 + .5) * .1309 : 0.; u = mix(u, p.x * cos(a) - p.z * sin(a), wall);
          vec3 flags = vec3(0.); float in_ = tone * 25.5, edge_ = in_, road = step(13.2, in_), field_ = (1. - road) * smoothstep(3.6 - px, 3.6 + px, in_); tone = .06;
          if (wall < .99) { // lines that run along the edge, strip beside strip, or pale strands down the middle of a road
            float o = abs(in_ - 19.7), strands = max(max(strand(o, .16, px), strand(o - .95, .16, px)), strand(o - 1.9, .16, px));
            float strips = max(max(strand(in_ - .75, .06, px), strand(in_ - 2.5, .07, px)), max(strand(in_ - 3.6, .1, px), .6 * max(strand(in_ - 6.2, .06, px), strand(in_ - 9.4, .06, px))));
            flags = vec3(mix(.5 * strips, .45 * max(strand(o - 2.9, .07, px), strand(o - 4.6, .07, px)), road), road * (.5 * strands - .05), 0.);
          }
          if (wall < .99 && field_ > .01 && px < 3.) {
            vec2 field = stones(p.xz / 9. + 3.); float turn = floor(field.y * 6.) * .5236 + .2; vec2 q = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * p.xz;
            float lane = floor(q.x / 1.25), run = q.y + 2.1 * slHash(vec2(lane, field.y * 31.)), stone = slHash(vec2(lane, floor(run / 3.7 + .5) + field.y * 57.));
            flags.x = max(flags.x, field_ * max(.34 * (1. - smoothstep(.004, .008 + px * .12, field.x)) * seen(4., px), .42 * max(seam(q.x + .625, 1.25, .045, px), seam(run, 3.7, .045, px))));
            flags.y += field_ * ((field.y - .5) * .15 * seen(9., px) + (stone - .5) * .34 * seen(1.25, px)); flags.z = field_ * smoothstep(.62, .95, stone) * seen(1.25, px) + .35 * smoothstep(.6, .9, field.y);
            if (px < .05) flags.x = max(flags.x, .12 * seam(q.x, .3125, .012, px)); // fine grooves within a slab
          }
          vec3 edge = vec3(max(.0, .22 * seam(u + .9 * slHash(vec2(floor(v / .83), 2.)), 3.1, .035, px)), (slHash(vec2(floor(v / .83), floor((u + .9 * slHash(vec2(floor(v / .83), 2.))) / 3.1 + .5))) - .5) * .14 * seen(.83, px), 0.);
          { // laid up of strips, one a little behind the other: a shadow under each, light on the lip of the next
            float gaps = max(max(strand(edge_ - .42, .1, px), strand(edge_ - .96, .13, px)), strand(edge_ - 1.46, .1, px)), lips = max(max(strand(edge_ - .06, .1, px), strand(edge_ - .6, .08, px)), max(strand(edge_ - 1.14, .08, px), strand(edge_ - 1.62, .08, px)));
            edge.x = max(edge.x, .62 * gaps); edge.y += .2 * lips - .05 * (step(.42, edge_) + step(.96, edge_) + step(1.46, edge_)); pressed -= wall * .012 * gaps * (1. - smoothstep(.02, .08, px));
          }
          edge.y += (slNoise(vec2(u * .9, v * .07)) - .5) * .3 * seen(1.1, px) + (px < .3 ? (slNoise(vec2(u * 3.4, v * .13)) - .5) * .22 * seen(.3, px) : 0.);
          vec3 laid = mix(flags, edge, wall); mark = laid.x; vary = laid.y;
          rosy = laid.z * .42 + .3 * smoothstep(.45, .8, slFbm(p.xz * .03 + p.y * .05 + 5.));
        }
        float raw = max(core, step(4.5, vKind) * step(vKind, 5.5));
        if (raw > .01 && px < 1.32) { // the inside of a wall: packed rubble, bedded in rough layers
          // Blend the drawings of the two planes, never their coordinates: those would fold into a maze.
          vec2 heap = wall < .99 ? rubble(p.xz, px) : vec2(0.), face = wall > .01 ? rubble(vec2(u, v * 1.35), px) : vec2(0.), r = mix(heap, face, wall);
          float bed = slNoise(vec2(u * .16 + v * .05, v * .9)) - .5;
          mark = mix(mark, r.x, raw); vary = mix(vary, r.y + bed * .26 * wall * seen(1.1, px), raw);
        } else { mark *= 1. - raw; vary *= 1. - raw; }

        // Here and there a doorway a person could walk through, 1.1 m wide and 2.3 m high, under a pale lintel.
        if (vKind < .5 && wall > .9 && raw < .5 && px < .66) {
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
        body *= 1. + .1 * step(6.5, vKind) * (1. - raw); // the palest stone of all
        body = mix(body, body * vec3(1.02, .84, .8), rosy * (1. - raw)); body = mix(body, ${glslVec3(C('#41577f'))}, louvre * .86 * (1. - raw));
        // Long weather: rain draws dark tongues down the walls, dust pales whatever lies level.
        float patchy = slFbm(p.xz * .045 + p.y * .021), tongue = slNoise(vec2(u * .42, v * .035)) * slNoise(vec2(u * 1.3 + 9., v * .06));
        body *= 1. - vAged.x * wall * .32 * smoothstep(.18, .7, tongue);
        body *= 1. + vAged.x * (patchy - .5) * .24;
        body = mix(body, body * 1.12 + .02, vAged.x * (1. - wall) * step(0., n.y) * .6);
        // Lichen the colour of the valley settles on ledges, in joints and around the foot.
        float foot = 1. - smoothstep(-2., 26., p.y), ledge = smoothstep(.45, .9, n.y);
        float moss = vAged.y * smoothstep(.62 - .3 * foot, .86 - .22 * foot, slFbm(p.xz * .09 + vec2(p.y * .06, 4.)) + .16 * ledge + .08 * mark) * mix(.35, 1., max(ledge, foot));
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
