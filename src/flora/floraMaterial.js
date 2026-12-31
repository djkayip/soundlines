import * as THREE from 'three';
import { GLSL_GLOW } from '../atmosphere/GlowField.js';
import { GLSL_MARKS } from './floraMarks.js';
import { GLSL_ROCK } from './rock.js';
import { GLSL_SWELL } from './swell.js';
import { GLSL_RUNNING } from './running.js';
import { GLSL_CELL } from './species/CellLantern.js';
import { mist } from '../atmosphere/mist.js';
import { clay, matt } from '../core/clay.js';
import { shared } from '../core/uniforms.js';

/*
 * The whole forest is one BatchedMesh, so what differs from tree to tree is read from
 * a small float texture by batch index. A tree keeps its row for life, which is what
 * keeps its shape, colour and rhythm its own at any distance.
 *
 * Per-tree values travel in ordinary varyings, never `flat` ones: on Metal, browsers
 * rewrite the whole index buffer on every draw whose shader holds a flat varying.
 * Colours are `centroid`: on a sliver of a triangle they would otherwise be read outside
 * it, far beyond either end of the gradient, and show as black or burning dots.
 */
const PARS = /* glsl */`
attribute vec2 aFlex, aSt; attribute vec4 aHinge; attribute vec3 aBack;
uniform highp sampler2D uTrees; uniform float uTime, uWind; uniform vec2 uWindDir;
vec4 aGene;    // torsion, lean offset, phase, sway
vec4 aMotion;  // twist, pulse, coil, sweep: how this species moves
float aTempo;  // its own pace: a giant takes its time, a sapling is quick
mat4 treeMatrix;
mat3 rocked; float torsion, high; // worked out once for a vertex and its normal; high = its height once rocked, 0 at the root, 1 at the crown
vec4 treeData(float batch, int k){ return texelFetch(uTrees, ivec2(k, int(batch)), 0); }
float squeeze, sunk; // how far a pressed body has sunk here, 0 to 1, and what is left of its height
bool isLattice(){ return aHinge.w < -.5 && aHinge.w > -50.; }
#ifdef SOWN
float sownShut(); float sownBud(float k); // how far a part is still shut; how far bud number k has swollen: see below
#endif
float now(){ return uTime * aTempo * (isLattice() ? 1.7 : 1.); }
/** Drops: a breath climbs the chain. */${GLSL_SWELL}
/** Rings: their shape runs round them. */${GLSL_RUNNING}
/** Cells: their windows open and shut. */${GLSL_CELL}
#ifdef SOWN
/*
 * A plant that was sown (src/seeds/): a shoot rises, its dishes still folded up round the stem like shut umbrellas, and they
 * open from the lowest to the uppermost. A cap's rim hangs down along the stem at first and lifts. Everything else (rings, ribbons,
 * fronds, threads, bands, cells) comes up as a tight, wound bundle that unwinds and spreads from the foot to the crown. Drops bud one out of another. From then on it only grows, by the sum of tallAt() in sowing.js.
 */
uniform float uSown; float sownAge, sownPart, sownRise, sownScale, sownTall, sownKind, sownCount; // seconds since it was sown; how far it has unfolded; what there is of its height; metres to a unit of its mesh, and its height there
void sownLoad(vec4 row, vec4 way){ // born, first height, last height, height of the mesh; 0 = dishes, 1 = a cap, 2 = furled, 3 = buds, and how many follow one another
  sownKind = way.x; sownCount = way.y;
  sownTall = row.w; sownAge = uSown - row.x; sownPart = clamp((sownAge - .7) / 8.5, 0., 1.);
  float up = min(1., sownPart / .7); sownRise = sownKind > 2.5 ? 1. : 1. - (1. - up) * (1. - up) * (1. - up);
  sownScale = mix(row.y, row.z, clamp(log(1. + max(0., sownAge - 12.) / 60.) / 9.2184, 0., 1.)) / row.w * smoothstep(0., .1, sownPart);
}
float sownOpen(float h){ float x = clamp((sownPart - .2 - .5 * h) / .3, 0., 1.); return x * x * (3. - 2. * x); }
float sownShut(){ return 1. - sownOpen(aFlex.x); }
/** Drop after drop swells out of its point, the next as soon as the one below is nearly full, a little beyond its size at first. */
float sownBud(float k){ float x = clamp(sownPart * (1.2 + .8 * (sownCount - 1.)) - .8 * k, 0., 1.2), t = min(1., x); return t * t * (3. - 2. * t) + .09 * sin(clamp((x - .7) * 2., 0., 1.) * 3.14159); }
vec3 sownDish(vec3 d, float open){
  float r = length(d.xz), lift = (1. - open) * (sownKind > .5 ? -1.05 : 1.25), wide = mix(.2, 1., open) + .1 * sin(open * 3.14159) * open; vec2 way = d.xz / max(r, 1e-4);
  return vec3(way.x * r * wide * cos(lift), d.y * sownRise + r * wide * sin(lift), way.y * r * wide * cos(lift));
}
vec3 sownNormal(vec3 n, vec3 d, float open){
  if (open > .999) return n;
  float lift = (1. - open) * (sownKind > .5 ? -1.05 : 1.25), c = cos(lift), s = sin(lift); vec2 way = d.xz / max(length(d.xz), 1e-4); float out1 = dot(n.xz, way);
  n.xz += way * (out1 * c - n.y * s - out1); n.y = out1 * s + n.y * c; return n;
}
#endif
float windy(){ return .45 + .55 * min(uWind, 1.8); }
vec3 floraTwist(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c*p.x + s*p.z, p.y, c*p.z - s*p.x); }
/** Hinged parts rock on two axes at once; each tier runs a little behind the one below. */${GLSL_ROCK}
/** Twist fixed by the genes, plus a torsion wave climbing the trunk. */
float floraTorsion(){ return aGene.x * high + aMotion.x * windy() * sin(now() * .8 - high * 3.2 + aGene.z) * (.25 + .75 * high); }
// After rocking, everything depends on where a point now is, not on where it was at rest: so
// parts that rock clear of each other stay clear, however the tree bends, twists and breathes.
/** Sinking climbs the body a little behind the root. x: how far it has got at height h; y: the sum of that from the root up, so no part ever parts from the next. */
vec2 floraPress(float h){ float a = now() * .95 + aGene.z; return vec2(.5 + .5 * sin(a - h * 1.5), .5 * h + (cos(a - h * 1.5) - cos(a)) / 3.); }
/** Lattice: every band draws shut to two wires, or opens wide, out of step with its neighbours. */
vec3 latticeSlide(vec3 p){
  float s = sin(now() * .55 - floor(-aHinge.w - .99) * 1.9 + aGene.z);
  #ifdef SOWN
    s = mix(s, 1., sownShut()); // it comes up as a frame of wire, and its bands draw open from the lowest up
  #endif
  return p + aHinge.xyz * (.97 * smoothstep(.1, .85, s) - .42 * smoothstep(.1, .85, -s));
}
/** Then a swelling and a waist climb it, its breadth and depth trade places, and the long sides fold in: box, star, box. */
vec3 latticeForm(vec3 p, float h){
  float t = now(), ph = aGene.z, free = smoothstep(0., .2, h), q = .15 * sin(t * .33 + h * 2. + ph * .7) * free;
  float fold = smoothstep(-.3, .85, sin(t * .42 - h * 3.6 + ph * 1.3)) * free;
  p.xz *= (1. + .25 * sin(t * .5 - h * 4.6 + ph) * free) * (fract(-aHinge.w) > .4 ? 1. - .72 * fold : 1. + .05 * fold);
  p.x *= 1. + q; p.z *= 1. - q;
  // The tower writhes: its bands tip to one side and another, and its spine bends as the wave climbs.
  vec2 lean = vec2(sin(t * .46 - h * 4.2 + ph), cos(t * .39 - h * 3.7 + ph * 1.7)) * free;
  p.y += dot(p.xz, lean) * .2; p.xz += lean.yx * vec2(1., -1.) * 3.6 * h;
  return p;
}
bool isPressed(){ return aHinge.w > .1 && aHinge.w < .5; }
vec3 floraDeform(vec3 p){
  float h = high, h2 = h * h, ph = aGene.z, air = windy();
  if (isPressed()) { p.xz *= 1. + aHinge.x * squeeze; p.y *= sunk; }
  if (isLattice()) p = latticeForm(latticeSlide(p), h);
  if (isCell()) p += aHinge.xyz * cellShut();
  if (isRing()) p = ringPlace(p);
  if (isDrop()) p = dropPlace(p);
  if (aHinge.w > .5) { // discs, stems and caps
    #ifdef SOWN
      p = aHinge.xyz * sownRise + rocked * sownDish(p - aHinge.xyz, sownOpen(aHinge.y / sownTall));
    #else
      p = aHinge.xyz + rocked * (p - aHinge.xyz);
    #endif
    p.y += h * 1.5 * sin(now() * .55 - h * 3.2 + ph * 1.7); // the stack breathes
  }
  #ifdef SOWN
    else if (sownKind > 2.5) ;
    else if (sownKind > 1.5) { float open = sownOpen(aFlex.x); p.xz *= mix(.07, 1., open) + .12 * sin(open * 3.14159) * open; p.y *= sownRise; }
    else p *= vec3(1., sownRise, 1.) * (.1 + .9 * smoothstep(0., .4, sownPart)); // the plate it stands on
  #endif
  // Pulse: swells and gathers like a jellyfish, the crown a beat behind the root.
  float pulse = aMotion.y * sin(now() * 1.05 - h * 2.2 + ph);
  p.xz *= 1. + pulse * smoothstep(0., .35, h); p.y *= 1. - pulse * .45;
  // Coil: a wave runs along the body, so every loop opens and closes in turn.
  float loop = sin(now() * 1.25 - p.x * .13 + ph), lag = cos(now() * 1.25 - p.x * .13 + ph);
  p.z *= 1. + aMotion.z * loop * air; p.y *= 1. + aMotion.z * .8 * lag * air; p.x += aMotion.z * 14. * loop * h * air;
  // Sweep: limbs open and fold like a conductor's arms.
  float arc = aMotion.w * air * (sin(now() * .9 + ph + p.x * .05) + .4 * sin(now() * 1.7 + ph * 2.1 - p.z * .06));
  p.xz *= 1. + arc * h; p.y -= abs(arc) * length(p.xz) * h * .35;
  p = floraTwist(p, torsion);
  p.x += aGene.y * h2;
  vec2 base = treeMatrix[3].xz;
  vec3 w = vec3(uWindDir.x, 0., uWindDir.y);
  vec3 lw = vec3(dot(normalize(treeMatrix[0].xyz), w), 0., dot(normalize(treeMatrix[2].xyz), w));
  // Gust fronts roll across the valley in the wind direction.
  float front = dot(base, uWindDir) * .012, gust = .5 + .5 * sin(uTime * .7 - front);
  float sway = sin(now() * 1.25 + ph) * .6 + sin(now() * 2.4 + ph * 1.7) * .25;
  float flutter = sin(now() * 4.2 + p.x * .33 + p.y * .47 + ph) * aFlex.y;
  p += lw * uWind * aGene.w * ((sway * (.4 + gust) + gust * 1.4) * h2 + flutter * .55 * (.4 + gust));
  p.y += uWind * aGene.w * flutter * .3;
  #ifdef SOWN
    p *= sownScale;
  #endif
  return p;
}`;
const LOAD = /* glsl */`#include <batching_vertex>
  float treeId = getIndirectIndex(gl_DrawID); treeMatrix = batchingMatrix;
  aGene = treeData(treeId, 0); aMotion = treeData(treeId, 4); aTempo = treeData(treeId, 5).z;
  high = aFlex.x;
  if (aHinge.w > .5) { rocked = floraRock(); high *= max(0., (aHinge.y + (rocked * (position - aHinge.xyz)).y) / max(position.y, .01)); }
  #ifdef SOWN
    sownLoad(treeData(treeId, 6), treeData(treeId, 7));
  #endif
  if (isLattice()) high *= latticeSlide(position).y / max(position.y, .01);
  if (isRing()) high *= max(0., ringPlace(position).y / max(position.y, .01));
  if (isDrop()) high *= max(0., dropPlace(position).y / max(position.y, .01));
  #ifdef SOWN
    high *= sownRise;
  #endif
  torsion = floraTorsion();
  #ifdef SOWN
    if (sownKind > 1.5 && sownKind < 2.5) torsion += (1. - sownOpen(aFlex.x)) * 3.4;
  #endif
  squeeze = 0.; sunk = 1.;
  if (isPressed()) { vec2 pressed = floraPress(high); squeeze = pressed.x; torsion += aHinge.z * pressed.y; sunk = 1. - aHinge.y * (high > .001 ? pressed.y / high : squeeze); }`;

const animate = (sh, trees, clock) => {
  if (clock) sh.uniforms.uSown = clock;
  for (const k of ['uTime', 'uWind', 'uWindDir', 'uGreet']) sh.uniforms[k] = shared[k];
  sh.uniforms.uTrees = trees;
};

/** Two-sided painted sheets with brush streaks, back-light glow, wind and night glow. @param {{value:number}} [clock]  for plants that were sown: seconds, by which they grow */
export function createFloraMaterial(trees, clock) {
  const mat = clay({ roughness: 0.83, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide });
  if (clock) mat.defines = { ...mat.defines, SOWN: 1 };
  mat.onBeforeCompile = (sh) => {
    animate(sh, trees, clock); matt(sh, { wrap: 0.18, sheen: 0.4, grit: true, out: true, round: 1 });
    for (const k of ['uFill', 'uLit', 'uGlow', 'uGlowMap', 'uGlowAt']) sh.uniforms[k] = shared[k];
    const face = clock ? 'sownNormal(normal, position - aHinge.xyz, sownOpen(aHinge.y / sownTall))' : 'normal';
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aFront;
        centroid varying vec3 vFrontC, vBackC; varying vec2 vSt; varying vec2 vLife; varying vec3 vPlace, vPlaceN;
        varying vec4 vStyle, vSignature; varying vec3 vRhythm; varying vec3 vBody; varying float vGreet; uniform vec4 uGreet; ${PARS}`)
      .replace('#include <batching_vertex>', LOAD)
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal = floraTwist(aHinge.w > .5 ? rocked * ${face} : isDrop() ? dropTurn(normal, true) : isRing() ? ringNormal(normal) : normal, torsion);`)
      .replace('#include <begin_vertex>', `vec3 transformed = floraDeform(position);
        vec4 tint = treeData(treeId, 1);
        vFrontC = mix(aFront * tint.rgb, vec3(1.02, .95, .98), tint.w);
        vBackC = mix((isDrop() ? aFront : isRing() ? ringLining() : aBack) * tint.rgb, vec3(1.02, .95, .98), tint.w); vSt = aSt * treeData(treeId, 5).w; vLife = aFlex; if (isCell() && (dot(aHinge.xyz, aHinge.xyz) > 0. || aHinge.w < -4194304.5)) vLife.y = 1. - cellShut(); // a cell shines as it opens
        vSignature = treeData(treeId, 2); vStyle = treeData(treeId, 3); vRhythm = vec3(treeData(treeId, 5).xy, isCell() ? 2. : isLattice() ? 1. : 0.); // z: flat sides, which turn as they fold; 2 = cells
        vec3 grown = vec3(length(treeMatrix[0].xyz), length(treeMatrix[1].xyz), 0.); // its size, to turn the mesh's units into metres
        float greet = distance(treeMatrix[3].xz, uGreet.xy) + high * 18. - uGreet.z; vGreet = uGreet.w * exp(-greet * greet / 160.); // it climbs each tree as it passes
        #ifdef SOWN
          grown *= sownScale; vGreet = .9 * smoothstep(0., .1, sownPart) * (1. - smoothstep(.7, 1., sownPart)) * (.6 + .4 * aFlex.x); // it shines while it unfolds
        #endif
        vBody = vStyle.w < 2.5 ? vec3(aSt * (grown.x + grown.y) * .5, 0.) : (position - aHinge.xyz) * grown.xyx;
        vPlace = (treeMatrix * vec4(transformed, 1.)).xyz; vPlaceN = mat3(treeMatrix) * objectNormal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        centroid varying vec3 vFrontC, vBackC; varying vec2 vSt; varying vec2 vLife; varying vec3 vPlace, vPlaceN;
        varying vec4 vStyle, vSignature; varying vec3 vRhythm; varying vec3 vBody; varying float vGreet; // style: streak, backlight, pigment, kind of marks
        uniform float uLit, uTime, uFill, uGlow; ${GLSL_GLOW}
        float fHash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float fNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
          return mix(mix(fHash(i), fHash(i+vec2(1,0)), f.x), mix(fHash(i+vec2(0,1)), fHash(i+vec2(1,1)), f.x), f.y); }
        ${GLSL_MARKS}`)
      .replace('#include <color_fragment>', `
        diffuseColor.rgb = gl_FrontFacing ? vFrontC : vBackC;
        // Long bristle marks running with the stroke; faded out before they can alias.
        float bristleFade = 1. - smoothstep(.25, 1.2, fwidth(vSt.y) * 5.);
        if (bristleFade > .005) {
          float bristle = fNoise(vec2(vSt.x * .16, vSt.y * 5.)) * .65 + fNoise(vec2(vSt.x * .4, vSt.y * 13.)) * .35 - .5;
          diffuseColor.rgb *= 1. + bristle * vStyle.x * 1.0 * bristleFade;
        }
        float bodyPx = max(length(dFdx(vBody)), length(dFdy(vBody))), inlay = 0.;
        grit = grain(vBody, bodyPx); diffuseColor.rgb *= .97 + .06 * grit;
        if (vStyle.w > .5) {
          vec2 mark = floraMarks(vStyle.w, vBody, bodyPx) * clamp((fract(vStyle.w) - .05) * 2.5, 0., 1.); inlay = mark.y;
          diffuseColor.rgb *= max(.45, 1. + mark.x * .5); // pressed into the clay, not painted on
          diffuseColor.rgb = mix(diffuseColor.rgb, max(diffuseColor.rgb, 0.) * 1.25 + vec3(.2, .17, .18), min(1., inlay) * .55);
        }`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        if (vRhythm.z > .5) normal = facet(vViewPosition);`)
      .replace('#include <opaque_fragment>', `
        #if NUM_DIR_LIGHTS > 0
          float through = max(-dot(normal, directionalLights[0].direction), 0.);
          outgoingLight += diffuseColor.rgb * through * vStyle.y * uLit;
        #endif
        // Pigment-tinted bounce: shaded coral stays coral instead of going brown.
        outgoingLight += diffuseColor.rgb * (max(diffuseColor.rgb, 0.) * .14 + vStyle.z * .4) * uFill;
        if (vGreet > .004) outgoingLight += (max(diffuseColor.rgb, 0.) * .8 + vSignature.rgb * .22) * vGreet; // greeting a seed that was sown near by
        outgoingLight *= mix(.62, 1., smoothstep(0., .06, vLife.x)); // the foot stands in its own shade
        // After dusk each tree shines in its own colour, to its own slow rhythm, root before crown.
        if (uGlow > .003) {
          vec3 pig = max(mix(diffuseColor.rgb, beneath, .8), 0.); float lum = dot(pig, vec3(.3, .5, .2));
          vec3 own = max(mix(vec3(lum), pig, 1.65), 0.) * mix(vec3(1.), vSignature.rgb, .5);
          float beat = glowBeat(uTime, vRhythm.x - vLife.x * .14, vRhythm.y), rim = pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.);
          outgoingLight += own * uGlow * vSignature.w * beat * (1. + .8 * inlay) * (vRhythm.z > 1.5 ? .1 + 1.05 * vLife.y * vLife.y + (gl_FrontFacing ? 0. : .5) // a cell that is shut stays dark among its shining neighbours
            : .26 + .62 * vLife.x * vLife.x + .5 * vLife.y + .95 * rim + (vRhythm.z > .5 && !gl_FrontFacing ? .85 : 0.)); // a lattice is lit from within
          // Light arriving from neighbours, on the side that faces them.
          vec3 out3 = vRhythm.z > .5 ? facet(vPlace) : normalize(vPlaceN) * (gl_FrontFacing ? 1. : -1.);
          outgoingLight += (pig + .12) * glowLight(vPlace + vec3(out3.x, 0., out3.z) * 15., out3) * uGlow * .5 * (1. - .55 * vLife.x);
        }
        // A lattice has bare flat sides: one light from the side tells them apart, and sweeps over them as the tower turns.
        if (vRhythm.z > .5) {
          vec3 side = facet(vPlace), key = vec3(.78, .2, .59), eye = normalize(cameraPosition - vPlace);
          float lit = smoothstep(-.85, .95, dot(side, key)), sheen = pow(max(dot(side, normalize(key + eye)), 0.), 3.);
          outgoingLight *= (gl_FrontFacing ? mix(.36, 1.6, lit * lit) : mix(.95, 1.6, lit)) + .22 * sheen; // the inside stays bright in the shade
          outgoingLight += diffuseColor.rgb * vLife.y * .3 * uLit;
        }
        #include <opaque_fragment>`);
    mist(sh);
  };
  mat.customProgramCacheKey = () => (clock ? 'flora-sown' : 'flora');
  return mat;
}

/** Depth material that bends exactly like the visible one, so shadows match. */
export function createFloraDepthMaterial(trees, clock) {
  const mat = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); if (clock) mat.defines = { ...mat.defines, SOWN: 1 };
  mat.onBeforeCompile = (sh) => {
    animate(sh, trees, clock);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <batching_vertex>', LOAD)
      .replace('#include <begin_vertex>', 'vec3 transformed = floraDeform(position);');
  };
  mat.customProgramCacheKey = () => (clock ? 'flora-sown-depth' : 'flora-depth');
  return mat;
}
