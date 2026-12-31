import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { C } from '../core/color.js';
import { quality } from '../core/quality.js';
import { clay, matt } from '../core/clay.js';
import { shared } from '../core/uniforms.js';
import { GLSL_GLOW } from '../atmosphere/GlowField.js';
import { mist } from '../atmosphere/mist.js';
import { Strewn } from '../open/Strewn.js';
import { FORMS, TONES } from './undergrowthPlan.js';

const VIEW = 820, NEAR = 230; // metres at which shards are no longer drawn, and by which sprouts have shrunk away

/**
 * Tens of thousands of coral buds and pale shards. All five shard forms travel in one
 * geometry and each instance picks its own, so a tile costs a single draw call. Among them
 * grow far more sprouts, a hand to a hip high, drawn only close by.
 */
export class Undergrowth extends Strewn {
  /** @param {object} plan  from growUnder() */
  constructor(plan, seed) {
    super(plan);
    this.name = 'undergrowth'; this.tones = TONES.map(([hex]) => C(hex, 0.72));
    const { variants, small } = shards(seed); this.variants = variants; this.small = small;
    this.material = clay({ roughness: 0.84, flatShading: true, side: THREE.DoubleSide });
    this.material.onBeforeCompile = (sh) => {
      pickForm(sh); matt(sh, { wrap: 0.18, sheen: 0.4, out: true, round: 0.8 });
      for (const k of ['uFill', 'uGlow', 'uGlowMap', 'uGlowAt']) sh.uniforms[k] = shared[k];
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace; varying float vSeed;').replace('#include <project_vertex>', 'vColor.rgb *= mix(vec3(.78, .6, .62), vec3(1.12, 1.3, 1.35), min(1., shardForm.y / 1.1));\nvPlace = (instanceMatrix * vec4(transformed, 1.)).xyz; vSeed = shardSeed;\n#include <project_vertex>');
      // Same pigment bounce as the trees.
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uFill, uGlow, uTime; varying vec3 vPlace; varying float vSeed; ${GLSL_GLOW}`).replace('#include <opaque_fragment>', `
        outgoingLight += diffuseColor.rgb * .14 * uFill;
        // Each shard smoulders to its own rhythm and catches the trees' light.
        if (uGlow > .003) {
          vec3 pig = max(diffuseColor.rgb, 0.);
          outgoingLight += uGlow * (pig * .15 * glowBeat(uTime, vSeed * 7.3, 4. + 6. * vSeed) + (pig + .05) * glowLight(vPlace, vec3(0., 1., 0.)) * .8);
        }
        #include <opaque_fragment>`);
      mist(sh);
    };
    this.depthMaterial = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    this.depthMaterial.onBeforeCompile = pickForm;
    this.depthMaterial.customProgramCacheKey = () => 'shard-depth';
    this.terraces = new THREE.Group(); // shards standing on ruins; hidden along with them
    this.add(this.terraces);
  }

  home(tile) { return tile.kind === 'terrace' ? this.terraces : this; }
  reach({ kind }, camera) { return kind === 'sprouts' ? NEAR + 142 : Math.min(quality.dust, VIEW + Math.max(0, camera.position.y) * 1.5); }
  geometry({ kind }, picks) { return this.stack(kind === 'sprouts' ? this.small : this.variants, picks); }

  show(tile, away) {
    const { mesh, kind } = tile;
    if (kind === 'sprouts') return;
    const forms = (mesh.userData.forms ??= [mesh.geometry, this.stack(this.small, mesh.geometry.attributes.aForm)]);
    mesh.castShadow = away < quality.cast; mesh.geometry = forms[away > quality.plain ? 1 : 0];
  }
}

/** Choose the shard's form, then let it live: it leans with the gusts, nods and curls about its root. */
const pickForm = (sh) => {
  for (const k of ['uTime', 'uWind', 'uWindDir']) sh.uniforms[k] = shared[k];
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 aForm1, aForm2, aForm3, aForm4; attribute float aForm;\nuniform float uTime, uWind; uniform vec2 uWindDir;')
    .replace('#include <begin_vertex>', `float kind = mod(aForm + .5, 8.); vec3 transformed = kind < 1. ? position : kind < 2. ? aForm1 : kind < 3. ? aForm2 : kind < 4. ? aForm3 : aForm4;
      if (aForm > 7.5) transformed *= 1. - smoothstep(${(NEAR * 0.6).toFixed(1)}, ${NEAR.toFixed(1)}, distance(cameraPosition, instanceMatrix[3].xyz)); // sprouts shrink away before their tile goes
      vec3 shardForm = transformed;
      vec2 shardAt = instanceMatrix[3].xz; float shardSeed = fract(sin(dot(shardAt, vec2(12.9898, 78.233))) * 43758.5453), sp = shardSeed * 6.2832;
      float up = max(transformed.y, 0.), gust = .5 + .5 * sin(uTime * .7 - dot(shardAt, uWindDir) * .012), rate = 1.3 + 1.4 * shardSeed;
      float nod = (.16 + .3 * gust) * (.4 + .6 * uWind) * sin(uTime * rate + sp) + .22 * uWind * gust;
      float roll = .2 * (.4 + .6 * uWind) * sin(uTime * rate * .73 + sp * 2.1);
      transformed.x += up * nod + up * up * .12 * sin(uTime * rate * 1.6 + sp); // the tip curls
      transformed.z += up * roll; transformed.y -= up * (nod * nod + roll * roll) * .4;`);
};

/** The forms of one world, the same objects for all its regions. `small`: sprouts, with half the facets. */
const shards = (seed) => (made?.seed === seed ? made : (made = { seed, variants: forms(seed), small: forms(seed, 4, 4) })), forms = (seed, ...fine) => Array.from({ length: FORMS }, (_, i) => shard(new RNG(hashSeed(seed, 'shard', i)), i, ...fine));
let made;

/** A curled fin: lens-shaped sections stacked along a bending spine. */
function shard(rng, kind, sides = 6, levels = 5) {
  const curl = rng.range(0.8, 1.7), thick = rng.range(0.32, 0.6), rings = [];
  const pos = [];
  for (let l = 0; l < levels; l++) {
    const t = l / (levels - 1), w = (1 - t ** 1.7) * (1 + 0.25 * Math.sin(t * 5 + kind)), cx = curl * t * t, y = t * rng.range(1.25, 1.6);
    rings.push(Array.from({ length: sides }, (_, s) => {
      const a = (s / sides) * Math.PI * 2, j = 1 + rng.range(-0.14, 0.14);
      return new THREE.Vector3(cx + Math.cos(a) * w * 0.85 * j, y + rng.range(-0.05, 0.05), Math.sin(a) * w * thick * j);
    }));
  }
  const tri = (...v) => v.forEach((p) => pos.push(p.x, p.y, p.z));
  for (let l = 0; l < levels - 1; l++) for (let s = 0; s < sides; s++) {
    const a = rings[l][s], b = rings[l][(s + 1) % sides], d = rings[l + 1][s], e = rings[l + 1][(s + 1) % sides];
    tri(a, d, b); if (l < levels - 2) tri(b, d, e);
  }
  return new THREE.Float32BufferAttribute(pos, 3);
}
