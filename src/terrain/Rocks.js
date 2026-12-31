import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { C } from '../core/color.js';
import { clay, matt } from '../core/clay.js';
import { shared } from '../core/uniforms.js';
import { GLSL_GLOW } from '../atmosphere/GlowField.js';
import { mist } from '../atmosphere/mist.js';
import { Strewn } from '../open/Strewn.js';
import { FORMS, TONES } from './rocksPlan.js';

const VIEW = 520;
let made; // the forms of one world, the same objects for all its regions

/** Low-poly stones of 10 cm to 2.5 m lying about the valley floor. */
export class Rocks extends Strewn {
  /** @param {object} plan  from strewRocks() */
  constructor(plan, seed) {
    super(plan);
    this.name = 'rocks'; this.tones = TONES.map((h) => C(h, 0.8));
    this.forms = made?.seed === seed ? made.forms : (made = { seed, forms: Array.from({ length: FORMS }, (_, i) => stone(new RNG(hashSeed(seed, 'stone', i)))) }).forms;
    this.material = clay({ roughness: 0.92, flatShading: true });
    this.material.onBeforeCompile = (sh) => {
      pickForm(sh); mist(sh); matt(sh, { wrap: 0.12, sheen: 0.4, out: true, round: 0.7 });
      for (const k of ['uFill', 'uGlow', 'uGlowMap', 'uGlowAt']) sh.uniforms[k] = shared[k];
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace;').replace('#include <project_vertex>', 'vPlace = (instanceMatrix * vec4(transformed, 1.)).xyz;\n#include <project_vertex>');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uFill, uGlow; varying vec3 vPlace; ${GLSL_GLOW}`).replace('#include <opaque_fragment>', `
        outgoingLight += diffuseColor.rgb * .07 * uFill;
        if (uGlow > .003) outgoingLight += (max(diffuseColor.rgb, 0.) + .05) * glowLight(vPlace, inverseTransformDirection(normal, viewMatrix)) * uGlow;
        #include <opaque_fragment>`);
    };
    this.depthMaterial = new THREE.MeshDepthMaterial();
    this.depthMaterial.onBeforeCompile = pickForm;
    this.depthMaterial.customProgramCacheKey = () => 'rock-depth';
  }

  reach({ size }) { return VIEW + size * 0.71; }
  geometry(tile, picks) { return this.stack(this.forms, picks); }
  show({ mesh, size }, away) { mesh.castShadow = away < size; }
}

/** Every tile carries all forms; each stone picks one, and shrinks away before its tile goes. */
const pickForm = (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 aForm1, aForm2, aForm3; attribute float aForm;')
    .replace('#include <begin_vertex>', `vec3 transformed = aForm < .5 ? position : aForm < 1.5 ? aForm1 : aForm < 2.5 ? aForm2 : aForm3;
      { vec3 o = instanceMatrix[3].xyz; float reach = clamp(length(instanceMatrix[0].xyz) * 900., 140., ${VIEW.toFixed(1)}); transformed *= 1. - smoothstep(reach * .75, reach, distance(cameraPosition, o)); }`);
};

/** An icosahedron knocked out of shape and cut flat on a few sides: twenty large facets. */
function stone(rng) {
  const g = new THREE.IcosahedronGeometry(1, 0), p = g.attributes.position, moved = new Map(), v = new THREE.Vector3();
  const cuts = Array.from({ length: 3 }, () => ({ n: new THREE.Vector3(rng.bell(), rng.range(0.1, 1), rng.bell()).normalize(), d: rng.range(0.55, 0.8) }));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    if (!moved.has(key)) { const w = v.clone().multiplyScalar(rng.range(0.78, 1.22)); for (const { n, d } of cuts) { const over = w.dot(n) - d; if (over > 0) w.addScaledVector(n, -over); } moved.set(key, w); }
    p.setXYZ(i, ...moved.get(key).toArray());
  }
  return new THREE.Float32BufferAttribute(p.array.slice(), 3);
}
