import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { GLSL_MIST } from '../atmosphere/mist.js';
import { FAR_HALF } from '../config.js';
import { shared } from '../core/uniforms.js';

const STYLE = {
  road: { width: [0.62, 0.5, 0.4], tint: '#ffffff', weave: 0.5, lift: 0.45 },
  rail: { strands: [6, 5, 4], spread: [2.6, 2.2, 2], width: [0.34, 0.3, 0.3], tint: '#fff3ea', weave: 0.05, lift: 1.1 },
  water: { strands: [12, 9, 6], spread: [9, 6, 4], width: [0.5, 0.42, 0.36], tint: '#dffcff', weave: 2.4, lift: 0.35 },
};

const HALO = 7, COLUMNS = 6; // metres of light beyond each edge, and the strips it is drawn in

/** Roads, rail and streams drawn as bundles of luminous parallel strands; a road's bundle is as wide as the road. */
export class Soundlines extends THREE.Group {
  constructor(field) {
    super();
    this.name = 'soundlines';
    this.bundles = {};
    for (const kind of ['road', 'rail', 'water']) {
      const geometry = buildBundle(field, field.paths.filter((p) => p.kind === kind), STYLE[kind]);
      const mesh = new THREE.Mesh(geometry, createLineMaterial(STYLE[kind].tint));
      mesh.renderOrder = 3;
      mesh.frustumCulled = false;
      this.bundles[kind] = mesh;
      this.add(mesh);
    }
  }
}

const ONE = 32767; // 1 in a normalised 16-bit attribute

/** A road has a strand every two metres or so, up to 18. */
function strandsOf({ kind, rank, points }, style) {
  return kind === 'road' ? Math.min(18, Math.max(4, Math.round(points.reduce((s, p) => s + p.half, 0) / points.length) + 2)) : style.strands[rank - 1];
}

function buildBundle(field, paths, style) {
  const T = new THREE.Vector3(), strands = (path) => strandsOf(path, style);
  let verts = 0, faces = 0;
  for (const p of paths) { const n = p.points.length, c = strands(p); verts += n * (c * 2 + COLUMNS + 1); faces += (n - 1) * (c + COLUMNS) * 2; }
  // Packed small: these are the longest things in the world.
  const pos = new Float32Array(verts * 3), side = new Int16Array(verts * 4), run = new Float32Array(verts), data = new Int16Array(verts * 2), idx = new Uint32Array(faces * 3);
  let v = 0, t = 0;
  const put = (x, y, z, sx, sz, width, across, along, seed, fade) => { pos.set([x, y, z], v * 3); side.set([sx * ONE, sz * ONE, width * ONE, across * ONE], v * 4); run[v] = along; data.set([seed * ONE, fade * ONE], v * 2); return v++; };
  const quad = (a, b, c, d) => { idx.set([a, b, c, c, b, d], t); t += 6; };
  for (const path of paths) {
    const rng = new RNG(hashSeed('line', path.name, path.points.length)), r = path.rank - 1, pts = path.points;
    const along = pts.map((_, i) => T.subVectors(pts[Math.min(i + 2, pts.length - 1)], pts[Math.max(i - 2, 0)]).setY(0).normalize().clone());
    const road = path.kind === 'road', edge = pts.map((p) => (road ? p.half : style.spread[r]));
    const count = strands(path);
    // The light the bundle lies in, drawn first. Its negative seed marks it for the shader and holds the lit share.
    for (let i = 0; i < pts.length; i++) {
      const base = v, wide = edge[i] + HALO;
      for (let k = 0; k <= COLUMNS; k++) {
        const u = (k / COLUMNS) * 2 - 1, x = pts[i].x - along[i].z * u * wide, z = pts[i].z + along[i].x * u * wide;
        put(x, field.heightAt(x, z) + style.lift - 0.1, z, 0, 0, 0, u, i * 5, -edge[i] / wide, Math.min(1, Math.min(i, pts.length - 1 - i) / 24));
        if (k && i < pts.length - 1) { const a = base + k - 1, b = a + COLUMNS + 1; quad(a, b, a + 1, b + 1); }
      }
    }
    for (let s = 0; s < count; s++) {
      // Wide strands gather in the middle, hairlines stray to the outside.
      const u = count === 1 ? 0 : (s / (count - 1)) * 2 - 1;
      // The two edges of a road run true, so that its width can be read.
      const kerb = road && Math.abs(u) === 1, share = road ? u : Math.sign(u) * Math.pow(Math.abs(u), 1.25), stray = rng.range(-0.25, 0.25) * (kerb ? 0 : 1);
      const width = style.width[r] * (kerb ? 0.7 : Math.abs(u) > 0.72 ? rng.range(0.16, 0.3) : rng.range(0.55, 1.75));
      const phase = rng.range(0, 6.28), freq = rng.range(0.006, 0.014), seed = rng.next();
      for (let i = 0; i < pts.length; i++) {
        T.copy(along[i]);
        const d = i * 5, o = share * edge[i] + stray + Math.sin(d * freq + phase) * style.weave * (road ? 1 - Math.abs(u) : 0.4 + Math.abs(u));
        const x = pts[i].x - T.z * o, z = pts[i].z + T.x * o, y = field.heightAt(x, z) + style.lift;
        const base = v;
        for (const e of [-1, 1]) put(x, y, z, -T.z * e, T.x * e, width / 2, e, d, seed, Math.min(1, Math.min(i, pts.length - 1 - i) / 24));
        if (i < pts.length - 1) quad(base, base + 2, base + 1, base + 3);
      }
    }
  }
  const g = new THREE.BufferGeometry(), drop = function () { this.array = null; }; // the graphics card has it; no second copy is kept
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), FAR_HALF);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).onUpload(drop));
  g.setAttribute('aSide', new THREE.BufferAttribute(side, 4, true).onUpload(drop));
  g.setAttribute('aRun', new THREE.BufferAttribute(run, 1).onUpload(drop));
  g.setAttribute('aData', new THREE.BufferAttribute(data, 2, true).onUpload(drop));
  g.setIndex(new THREE.BufferAttribute(idx, 1).onUpload(drop));
  return g;
}

function createLineMaterial(tint) {
  return new THREE.ShaderMaterial({
    transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: { uTint: { value: new THREE.Color(tint) }, uTime: shared.uTime, uHaze: shared.uHaze, uFogDensity: shared.uFogDensity, uLine: shared.uLine, uMist: shared.uMist, uMistCool: shared.uMistCool, uMistWarm: shared.uMistWarm, uMistSun: shared.uSunDir },
    vertexShader: /* glsl */`
      attribute vec4 aSide; attribute float aRun; attribute vec2 aData; // direction, half width and place across; metres along; seed, fade
      varying vec4 vData; varying float vFade, vFog, vCore; varying vec3 vRay; uniform float uFogDensity;
      void main(){
        vec4 mv = viewMatrix * vec4(position, 1.);
        // Hold a minimum on-screen width; trade the difference for opacity.
        float want = aSide.z, w = max(want, -mv.z * .0017);
        vFade = clamp(want / w, .4, 1.);
        // Light spreads about a metre from each strand, and a few pixels at any distance.
        float reach = w + .9 + min(-mv.z, 900.) * .003; vCore = w / reach;
        vec3 p = position + vec3(aSide.x, 0., aSide.y) * reach;
        p.y += clamp(-mv.z * .0035, 0., 1.6); // keeps distant strands clear of the ground
        mv = viewMatrix * vec4(p, 1.);
        float f = uFogDensity * .75 * length(mv.xyz); vFog = 1. - exp(-f * f);
        vRay = p - cameraPosition;
        vData = vec4(aRun, aSide.w, aData);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying vec4 vData; varying float vFade, vFog, vCore; varying vec3 vRay; uniform float uTime; uniform vec3 uTint, uHaze, uLine; ${GLSL_MIST}
      void main(){
        float s = vData.x, seed = vData.z, e = abs(vData.y);
        if (seed < 0.) { // the light around the bundle, breathing slowly along it
          float lit = 1. - smoothstep(-seed * .35, 1., e), breath = .8 + .3 * sin(s * .009 - uTime * .7);
          vec3 glow = mix(uTint * uLine * vec3(.2, .95, 1.05), uHaze, vFog);
          if (uMist > .002) { vec4 veil = mistAlong(vRay, cameraPosition.y); glow = mix(glow, veil.rgb, veil.a * .85); }
          float a = lit * lit * .17 * breath * vData.w * (1. - .4 * vFog);
          gl_FragColor = vec4(glow * a, a * .35); // mostly added to the ground, as light is, and hardly covering it return;
        }
        float rim = max(fwidth(vData.y) * 1.5, vCore * .12), edge = 1. - smoothstep(vCore - rim, vCore, e), spill = max(0., 1. - (e - vCore) / (1. - vCore)); spill *= spill * spill;
        // Pulses travel along each strand at its own tempo: the "sound" in soundline.
        float pulse = pow(.5 + .5 * sin(s * .021 - uTime * (1.3 + seed) + seed * 40.), 10.);
        float hum = .82 + .18 * sin(s * .11 + seed * 90. + vData.y * 2. - uTime * 2.);
        vec3 col = mix(uTint * uLine * (.98 + pulse * .95), uHaze * 1.25, vFog);
        if (uMist > .002) { vec4 veil = mistAlong(vRay, cameraPosition.y); col = mix(col, veil.rgb * 1.12, veil.a * .85); } // the lines stay readable
        float a = vFade * hum * vData.w * (.8 + .2 * pulse), halo = spill * (1. - edge) * a * (.25 + .3 * pulse);
        gl_FragColor = vec4(col * a * edge + col * vec3(.55, 1., 1.05) * halo, a * edge + halo * .3);
      }`,
  });
}
