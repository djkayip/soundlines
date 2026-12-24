import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { GLSL_MIST } from '../atmosphere/mist.js';
import { shared } from '../core/uniforms.js';

const STYLE = {
  road: { strands: [11, 7, 4], spread: [6.4, 4.2, 2.6], width: [0.62, 0.5, 0.4], tint: '#ffffff', weave: 0.5, lift: 0.45 },
  rail: { strands: [6, 5, 4], spread: [2.6, 2.2, 2], width: [0.34, 0.3, 0.3], tint: '#fff3ea', weave: 0.05, lift: 1.1 },
  water: { strands: [12, 9, 6], spread: [9, 6, 4], width: [0.5, 0.42, 0.36], tint: '#dffcff', weave: 2.4, lift: 0.35 },
};

/** Roads, rail and streams drawn as bundles of luminous parallel strands. */
export class Soundlines extends THREE.Group {
  constructor(field) {
    super();
    this.name = 'soundlines';
    this.bundles = {};
    this.material = createLineMaterial();
    for (const kind of ['road', 'rail', 'water']) {
      const geometry = buildBundle(field, field.paths.filter((p) => p.kind === kind), STYLE[kind]);
      const mesh = new THREE.Mesh(geometry, this.material);
      mesh.renderOrder = 3;
      mesh.frustumCulled = false;
      this.bundles[kind] = mesh;
      this.add(mesh);
    }
  }
}

function buildBundle(field, paths, style) {
  const pos = [], side = [], data = [], tint = [], idx = [];
  const color = new THREE.Color(style.tint), T = new THREE.Vector3();
  for (const path of paths) {
    const rng = new RNG(hashSeed('line', path.name, path.points.length)), r = path.rank - 1, pts = path.points;
    const count = style.strands[r];
    for (let s = 0; s < count; s++) {
      // Wide strands gather in the middle, hairlines stray to the outside.
      const u = count === 1 ? 0 : (s / (count - 1)) * 2 - 1;
      const offset = Math.sign(u) * Math.pow(Math.abs(u), 1.25) * style.spread[r] + rng.range(-0.25, 0.25);
      const width = style.width[r] * (Math.abs(u) > 0.72 ? rng.range(0.16, 0.3) : rng.range(0.55, 1.75));
      const phase = rng.range(0, 6.28), freq = rng.range(0.006, 0.014), seed = rng.next();
      for (let i = 0; i < pts.length; i++) {
        T.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).setY(0).normalize();
        const along = i * 5, o = offset + Math.sin(along * freq + phase) * style.weave * (0.4 + Math.abs(u));
        const x = pts[i].x - T.z * o, z = pts[i].z + T.x * o, y = field.heightAt(x, z) + style.lift;
        const base = pos.length / 3;
        for (const e of [-1, 1]) {
          pos.push(x, y, z); side.push(-T.z * e, T.x * e, width / 2);
          data.push(along, e, seed, Math.min(1, Math.min(i, pts.length - 1 - i) / 24)); tint.push(color.r, color.g, color.b);
        }
        if (i < pts.length - 1) idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 3));
  g.setAttribute('aData', new THREE.Float32BufferAttribute(data, 4));
  g.setAttribute('aColor', new THREE.Float32BufferAttribute(tint, 3));
  g.setIndex(idx);
  return g;
}

function createLineMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: { uTime: shared.uTime, uHaze: shared.uHaze, uFogDensity: shared.uFogDensity, uLine: shared.uLine, uMist: shared.uMist, uMistCool: shared.uMistCool, uMistWarm: shared.uMistWarm, uMistSun: shared.uSunDir },
    vertexShader: /* glsl */`
      attribute vec3 aSide; attribute vec4 aData; attribute vec3 aColor;
      varying vec4 vData; varying vec3 vColor; varying float vFade, vFog; varying vec3 vRay; uniform float uFogDensity;
      void main(){
        vec4 mv = viewMatrix * vec4(position, 1.);
        // Hold a minimum on-screen width; trade the difference for opacity.
        float want = aSide.z, w = max(want, -mv.z * .0014);
        vFade = clamp(want / w, .25, 1.);
        vec3 p = position + vec3(aSide.x, 0., aSide.y) * w;
        p.y += clamp(-mv.z * .0035, 0., 1.6); // keeps distant strands clear of the ground
        mv = viewMatrix * vec4(p, 1.);
        float f = uFogDensity * .75 * length(mv.xyz); vFog = 1. - exp(-f * f);
        vRay = p - cameraPosition;
        vData = aData; vColor = aColor;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying vec4 vData; varying vec3 vColor; varying float vFade, vFog; varying vec3 vRay; uniform float uTime; uniform vec3 uHaze, uLine; ${GLSL_MIST}
      void main(){
        float s = vData.x, seed = vData.z, e = abs(vData.y);
        float edge = 1. - smoothstep(1. - max(fwidth(vData.y) * 1.5, .12), 1., e);
        // Pulses travel along each strand at its own tempo: the "sound" in soundline.
        float pulse = pow(.5 + .5 * sin(s * .021 - uTime * (1.3 + seed) + seed * 40.), 10.);
        float hum = .82 + .18 * sin(s * .11 + seed * 90. + vData.y * 2. - uTime * 2.);
        vec3 col = mix(vColor * uLine * (.98 + pulse * .95), uHaze * 1.25, vFog);
        if (uMist > .002) { vec4 veil = mistAlong(vRay, cameraPosition.y); col = mix(col, veil.rgb * 1.12, veil.a * .85); } // the lines stay readable
        gl_FragColor = vec4(col, edge * vFade * hum * vData.w * (.76 + .24 * pulse));
      }`,
  });
}
