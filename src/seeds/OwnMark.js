import * as THREE from 'three';
import { matt } from '../core/clay.js';
import { shared } from '../core/uniforms.js';
import { mist } from '../atmosphere/mist.js';
import { GROWTH } from './sowing.js';

const SIDES = 48, FAR = 700;     // straight pieces to a hoop; metres beyond which none is drawn
const BARE = [0.1, 0.3], ROOM = 1.22, LEAST = 0.2; // between which shares of its height the slimmest place is looked for, and how far off its outline they keep, as it sways and swells; and how wide they are at least, a share of its height: close round a thin stem nobody saw them

/** Where the hoops go round a plant: round its foot, outside of all that is there. In units of its mesh. */
export function waist({ attributes, index, height }) {
  const p = attributes.find((a) => a.name === 'position').array, N = 40, wide = new Float32Array(N), row = (y) => Math.min(N - 1, Math.max(0, Math.floor((y / height) * N)));
  for (let i = 0; i < index.length; i += 3) { // by triangles: a straight stem has no corners between its ends
    let lo = N, hi = 0, r = 0;
    for (let k = 0; k < 3; k++) { const v = index[i + k] * 3, y = row(p[v + 1]); lo = Math.min(lo, y); hi = Math.max(hi, y); r = Math.max(r, Math.hypot(p[v], p[v + 2])); }
    for (let y = lo; y <= hi; y++) wide[y] = Math.max(wide[y], r);
  }
  let best = null;
  for (let y = Math.round(BARE[0] * N); y <= BARE[1] * N; y++) { const r = Math.max(...wide.subarray(Math.max(0, y - 5), y + 6)); if (!best || r < best.r - 1e-6) best = { y, r }; }
  return { y: ((best.y + 0.5) / N) * height, r: Math.max(best.r * ROOM, LEAST * height) };
}

/**
 * The sign by which visitors know the plants they have sown themselves: the two hoops that turned about the seed, one pearl and
 * one in its colour, stay behind and turn slowly round the foot of the plant, a light running along them. They open once
 * it has unfolded and grow with it. One draw call.
 */
export class OwnMark extends THREE.InstancedMesh {
  constructor(most) {
    super(hoops(most), material(), most);
    this.frustumCulled = false; this.receiveShadow = true; this.matrixAutoUpdate = false; this.count = 0; this.spots = [];
  }

  /** @param {{matrix:THREE.Matrix4, plant:object}[]} plants */
  set(plants) {
    const { aGrow, aRing, aTone } = this.geometry.attributes;
    plants.forEach(({ matrix, plant: p }, i) => {
      const { y, r } = (p.waist ??= waist(p.form));
      this.setMatrixAt(i, matrix); aGrow.setXYZW(i, p.birth, p.first, p.most, p.form.height); aRing.setXYZ(i, y, r, p.gene); aTone.setXYZ(i, ...p.light);
    });
    this.count = plants.length; this.spots = plants.map(({ plant }) => plant);
    for (const a of [this.instanceMatrix, aGrow, aRing, aTone]) a.needsUpdate = true;
  }

  update(now, eye) { this.material.userData.clock.value = now; this.visible = this.spots.some((p) => Math.hypot(p.x - eye.x, p.z - eye.z) < FAR); }
}

function hoops(most) {
  const way = [], out = [], which = [];
  for (let h = 0; h < 2; h++) for (let i = 0; i < SIDES; i++) for (let k = 0; k < 4; k++) { // square bars, as those of the seed
    const corner = (n, e) => { const a = (n / SIDES) * Math.PI * 2, b = (e / 4) * Math.PI * 2 + Math.PI / 4; way.push(Math.cos(a), 0, Math.sin(a)); out.push(Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)); which.push(h, k); };
    corner(i, k); corner(i + 1, k); corner(i + 1, k + 1); corner(i, k); corner(i + 1, k + 1); corner(i, k + 1);
  }
  const g = new THREE.BufferGeometry(), each = (n) => new THREE.InstancedBufferAttribute(new Float32Array(most * n), n);
  g.setAttribute('position', new THREE.Float32BufferAttribute(way, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(out, 3)); g.setAttribute('aHoop', new THREE.Float32BufferAttribute(which, 2));
  g.setAttribute('aGrow', each(4)); g.setAttribute('aRing', each(3)); g.setAttribute('aTone', each(3));
  return g;
}

const VERTEX = /* glsl */`#include <common>
attribute vec4 aGrow; attribute vec3 aRing, aTone; attribute vec2 aHoop; uniform float uSown, uTime; varying vec3 vTone; varying vec2 vRun;
vec3 turned(vec3 v){ // leaning over, the way it leans going slowly round: the two against each other
  float side = 1. - 2. * aHoop.x, a = uTime * .55 * side + aRing.z, lean = min(.15 + .03 * side, .6 * aRing.x / aRing.y) /* broad ones lie flatter, or they would dip into the ground */; vec3 k = vec3(cos(a), 0., sin(a));
  return v * cos(lean) + cross(k, v) * sin(lean) + k * dot(k, v) * (1. - cos(lean));
}`;
const PLACE = /* glsl */`
  float age = uSown - aGrow.x, open = smoothstep(${(GROWTH.wakes + GROWTH.unfolds * 0.8).toFixed(2)}, ${(GROWTH.wakes + GROWTH.unfolds * 1.15).toFixed(2)}, age);
  float tall = mix(aGrow.y, aGrow.z, clamp(log(1. + max(0., age - ${GROWTH.on}.) / ${GROWTH.quick}.) / ${Math.log1p(GROWTH.grown / GROWTH.quick).toFixed(4)}, 0., 1.)), k = tall / aGrow.w; // as tallAt() in sowing.js
  float away = distance(cameraPosition, (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz), bar = clamp(away * .0012, tall * .0085, tall * .026) * open; // a little stouter from afar, or it would be finer than a pixel
  float round1 = (aRing.y * k + tall * .012) * (1.16 - .16 * aHoop.x) * open;
  vec3 transformed = turned(position * round1 + normal * bar * 1.41) + vec3(0., aRing.x * k, 0.);
  vTone = aTone; vRun = vec2(aHoop.x, atan(position.z, position.x));`;

function material() {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), clock = (mat.userData.clock = { value: 0 });
  mat.onBeforeCompile = (sh) => {
    for (const k of ['uTime', 'uGlow', 'uFill']) sh.uniforms[k] = shared[k];
    sh.uniforms.uSown = clock; matt(sh, { wrap: 0.16, sheen: 0.4 });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', VERTEX)
      .replace('#include <beginnormal_vertex>', 'float flat1 = (aHoop.y + 1.) * 1.5708; vec3 objectNormal = turned(position * cos(flat1) + vec3(0., sin(flat1), 0.));')
      .replace('#include <begin_vertex>', PLACE);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow, uFill, uTime; varying vec3 vTone; varying vec2 vRun;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = mix(vec3(.95, .9, .86), vTone * .6, step(.5, vRun.x));')
      .replace('#include <opaque_fragment>', `
        float run = pow(.5 + .5 * cos(vRun.y - uTime * (1. - 2. * vRun.x) * .9), 14.); // the light that runs along it
        outgoingLight += diffuseColor.rgb * .1 * uFill + mix(mix(vTone, vec3(1.1, 1., .92), .5), vTone, step(.5, vRun.x)) * (run * mix(.35, 1.5, uGlow) + .4 * uGlow);
        #include <opaque_fragment>`);
    mist(sh);
  };
  mat.customProgramCacheKey = () => 'ownMark';
  return mat;
}
