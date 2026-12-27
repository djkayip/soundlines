import * as THREE from 'three';
import { RNG, hashSeed } from '../core/prng.js';
import { GLSL_MIST } from '../atmosphere/mist.js';
import { addLevels, drawList, sealed } from '../core/drawList.js';
import { shared } from '../core/uniforms.js';
import { GLSL_NOISE } from '../core/noise.js';
import { GLSL_GLOW } from '../atmosphere/GlowField.js';
import { C, glslVec3 } from '../core/color.js';

const STYLE = {
  road: { width: [0.62, 0.5, 0.4], tint: '#ffffff', weave: 0.5, lift: 0.45 },
  rail: { strands: [6, 5, 4], spread: [2.6, 2.2, 2], width: [0.34, 0.3, 0.3], tint: '#fff3ea', weave: 0.05, lift: 1.1 },
  water: { strands: [0, 0, 0], spread: [10, 7, 5], bank: 0, lift: 0.3 }, // no strands: a surface with ripples running down it
};

const HALO = 7, COLUMNS = 6; // metres of light beyond each edge, and the strips it is drawn in

const TILE = 650, LOST = 2.8; // metres to a stretch of track that is drawn or left out as one; share of haze (distance x density) that hides a line

/**
 * Roads and rail drawn as bundles of luminous parallel strands; a road's bundle is as wide as the road.
 * Streams are something else: a glassy surface that holds the sky, crossed by ripples. One draw call for each kind.
 */
export class Soundlines extends THREE.Group {
  constructor(field) {
    super();
    this.name = 'soundlines';
    this.kinds = {}; this.fog = 0;
    for (const kind of ['road', 'rail', 'water']) {
      const parts = buildBundles(field, field.paths.filter((p) => p.kind === kind), STYLE[kind]), sum = (f) => parts.reduce((n, g) => n + f(g), 0);
      if (!parts.length) continue;
      const mesh = (this.kinds[kind] = new THREE.BatchedMesh(parts.length, sum((g) => g.attributes.position.count), sum((g) => g.index.count), kind === 'water' ? createWaterMaterial() : createLineMaterial(STYLE[kind].tint)));
      const items = parts.map((g) => { const { geometryId, levels } = addLevels(mesh, g); return { id: mesh.addInstance(geometryId), levels, sphere: g.boundingSphere }; });
      sealed(mesh).renderOrder = 3;
      mesh.onBeforeRender = (renderer, scene, camera) => drawList(mesh, items, renderer, camera, { skip: ({ sphere }, away) => (away - sphere.radius) * this.fog > LOST });
      this.add(mesh);
    }
  }
}

const ONE = 32767; // 1 in a normalised 16-bit attribute

/** A road has a strand every two metres or so, up to 18. */
function strandsOf({ kind, rank, points }, style) {
  return kind === 'road' ? Math.min(18, Math.max(4, Math.round(points.reduce((s, p) => s + p.half, 0) / points.length) + 2)) : style.strands[rank - 1];
}

/** One geometry per tile of land that a line of this kind crosses. */
function buildBundles(field, paths, style) {
  const tiles = new Map();
  for (const path of paths) {
    const { points: P } = path, tileOf = (i) => `${Math.floor(P[i].x / TILE)},${Math.floor(P[i].z / TILE)}`;
    for (let from = 0; from < P.length - 1;) {
      const key = tileOf(from); let to = from + 1;
      while (to < P.length - 1 && tileOf(to) === key) to++;
      if (!tiles.has(key)) tiles.set(key, []);
      tiles.get(key).push({ path, from, to }); from = to; // neighbours share the point where they meet
    }
  }
  return [...tiles.values()].map((runs) => buildBundle(field, runs, style));
}

/** The index holds every point first, then two coarser drawings of the same strips. */
function buildBundle(field, runs, style) {
  const T = new THREE.Vector3(), strands = (path) => strandsOf(path, style);
  const EVERY = [3, 6];
  let verts = 0, faces = 0; const far = EVERY.map(() => 0);
  for (const { path, from, to } of runs) { const n = to - from + 1, c = strands(path); verts += n * (c * 2 + COLUMNS + 1); faces += (n - 1) * (c + COLUMNS) * 2; EVERY.forEach((e, k) => { far[k] += Math.ceil((n - 1) / e) * (c + COLUMNS) * 2; }); }
  // Packed small: these are the longest things in the world.
  const pos = new Float32Array(verts * 3), side = new Int16Array(verts * 4), run = new Float32Array(verts), data = new Int16Array(verts * 2), idx = new Uint32Array((faces + far[0] + far[1]) * 3);
  let v = 0, t = 0; const ends = [faces * 3, (faces + far[0]) * 3], levels = [{ start: 0, count: faces * 3, stray: 0 }, { start: ends[0], count: far[0] * 3, stray: 0.55 }, { start: ends[1], count: far[1] * 3, stray: 1.7 }];
  const put = (x, y, z, sx, sz, width, across, along, seed, fade) => { pos.set([x, y, z], v * 3); side.set([sx * ONE, sz * ONE, width * ONE, across * ONE], v * 4); run[v] = along; data.set([seed * ONE, fade * ONE], v * 2); return v++; };
  const quad = (a, b, c, d) => { idx.set([a, b, c, c, b, d], t); t += 6; };
  /** The same strip between columns `a` and `b` from fewer of its `n` rows, `row` vertices apart. */
  const sparse = (first, n, row, a, b) => EVERY.forEach((e, k) => { for (let i = 0; i < n - 1; i += e) { const p = first + i * row, q = first + Math.min(i + e, n - 1) * row; idx.set([p + a, q + a, p + b, p + b, q + a, q + b], ends[k]); ends[k] += 6; } });
  for (const { path, from, to } of runs) {
    const rng = new RNG(hashSeed('line', path.name, path.points.length)), r = path.rank - 1, pts = path.points;
    const along = pts.map((_, i) => T.subVectors(pts[Math.min(i + 2, pts.length - 1)], pts[Math.max(i - 2, 0)]).setY(0).normalize().clone());
    const road = path.kind === 'road', edge = pts.map((p) => (road ? p.half : style.spread[r]));
    const count = strands(path), last = pts.length - 1, fade = (i) => Math.min(1, path.loose[0] ? i / 24 : 1, path.loose[1] ? (last - i) / 24 : 1); // where another track goes on, so does the light
    const wet = path.kind === 'water';
    // The light the bundle lies in, drawn first. Its negative seed marks it for the shader and holds the lit share.
    const halo = v, n = to - from + 1;
    for (let i = from; i <= to; i++) {
      const base = v, wide = edge[i] + (style.bank ?? HALO);
      for (let k = 0; k <= COLUMNS; k++) {
        const u = (k / COLUMNS) * 2 - 1, x = pts[i].x - along[i].z * u * wide, z = pts[i].z + along[i].x * u * wide;
        put(x, field.heightAt(x, z) + style.lift - 0.1, z, wet ? along[i].x : 0, wet ? along[i].z : 0, 0, u, i * 5, wet ? edge[i] / 40 : -edge[i] / wide, fade(i));
        if (k && i < to) { const a = base + k - 1, b = a + COLUMNS + 1; quad(a, b, a + 1, b + 1); }
      }
    }
    for (let k = 0; k < COLUMNS; k++) sparse(halo, n, COLUMNS + 1, k, k + 1);
    for (let s = 0; s < count; s++) {
      // Wide strands gather in the middle, hairlines stray to the outside.
      const u = count === 1 ? 0 : (s / (count - 1)) * 2 - 1;
      // The two edges of a road run true, so that its width can be read.
      const kerb = road && Math.abs(u) === 1, share = road ? u : Math.sign(u) * Math.pow(Math.abs(u), 1.25), stray = rng.range(-0.25, 0.25) * (kerb ? 0 : 1);
      const width = style.width[r] * (kerb ? 0.7 : Math.abs(u) > 0.72 ? rng.range(0.16, 0.3) : rng.range(0.55, 1.75));
      const phase = rng.range(0, 6.28), freq = rng.range(0.006, 0.014), seed = rng.next(), first = v;
      for (let i = from; i <= to; i++) {
        T.copy(along[i]);
        const d = i * 5, o = share * edge[i] + stray + Math.sin(d * freq + phase) * style.weave * (road ? 1 - Math.abs(u) : 0.4 + Math.abs(u));
        const x = pts[i].x - T.z * o, z = pts[i].z + T.x * o, y = field.heightAt(x, z) + style.lift;
        const base = v;
        for (const e of [-1, 1]) put(x, y, z, -T.z * e, T.x * e, width / 2, e, d, seed, fade(i));
        if (i < to) quad(base, base + 2, base + 1, base + 3);
      }
      sparse(first, n, 2, 0, 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.boundingSphere = new THREE.Box3().setFromArray(pos).expandByScalar(4).getBoundingSphere(new THREE.Sphere());
  // Where the land rolls, leaving out points sinks a line into it: such stretches stay fine for longer.
  for (const { path, from, to } of runs) {
    const y = path.points.slice(from, to + 1).map((q) => field.heightAt(q.x, q.z));
    EVERY.forEach((e, k) => { for (let i = 0; i < y.length; i++) { const a = i - (i % e), b = Math.min(a + e, y.length - 1), miss = y[i] - (y[a] + ((y[b] - y[a]) * (i - a)) / Math.max(1, b - a)); levels[k + 1].stray = Math.max(levels[k + 1].stray, miss * 1.5); } });
  }
  g.userData = { levels };
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSide', new THREE.BufferAttribute(side, 4, true));
  g.setAttribute('aRun', new THREE.BufferAttribute(run, 1));
  g.setAttribute('aData', new THREE.BufferAttribute(data, 2, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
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
        p.y += clamp(-mv.z * .0035, 0., 5.); // keeps distant strands clear of the ground, both being drawn from fewer points there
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

/**
 * Water holds the sky: pink and gold low down, aqua from above. Bow-shaped ripples of 7 m, 2.2 m
 * and 60 cm run down it, each left out before it is smaller than a pixel, and its banks wander.
 */
function createWaterMaterial() {
  const uniforms = { uTime: shared.uTime, uHaze: shared.uHaze, uFogDensity: shared.uFogDensity, uLine: shared.uLine, uFill: shared.uFill, uSky: shared.uSky, uGlow: shared.uGlow, uGlowMap: shared.uGlowMap, uMist: shared.uMist, uMistCool: shared.uMistCool, uMistWarm: shared.uMistWarm, uMistSun: shared.uSunDir };
  return new THREE.ShaderMaterial({
    transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, uniforms,
    vertexShader: /* glsl */`
      attribute vec4 aSide; attribute float aRun; attribute vec2 aData; // downstream direction, place across; metres along; half width / 40, fade
      varying vec4 vData; varying vec2 vDown; varying vec3 vAt;
      void main(){
        vec3 p = position; p.y += clamp(length(p - cameraPosition) * .0035, 0., 5.);
        vData = vec4(aRun, aSide.w, aData.x * 40., aData.y); vDown = aSide.xy; vAt = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: /* glsl */`
      varying vec4 vData; varying vec2 vDown; varying vec3 vAt;
      uniform float uTime, uFogDensity, uFill, uGlow; uniform vec3 uHaze, uLine, uSky[6]; ${GLSL_NOISE} ${GLSL_GLOW} ${GLSL_MIST}
      /** x = crest, y = slope of a train of bow-shaped ripples "size" metres apart; broken into short arcs. */
      vec2 train(vec2 q, float size, float speed, float px) {
        float seen = 1. - smoothstep(.18, .5, px / size); if (seen < .01) return vec2(0.);
        float w = (q.x - uTime * speed + q.y * q.y / (size * 3.) + slNoise(q / size * vec2(.3, .8)) * size * 2.4) * 6.2832 / size;
        float broken = smoothstep(.5, .74, slNoise(vec2((q.x - uTime * speed * .6) * .5, q.y * 1.5) / size + size));
        return vec2(pow(.5 + .5 * sin(w), 14.) * broken, cos(w) * (.3 + .7 * broken)) * seen;
      }
      void main(){
        float s = vData.x, half_ = vData.z, u = vData.y, e = abs(u), side = sign(u) * 31.;
        float bank = (.5 + .5 * slNoise(vec2(s * .04, side)) - .1 * slNoise(vec2(s * .31, side + 9.))) * smoothstep(0., .7, vData.w);
        float soft = max(fwidth(u) * 1.2, .5 / half_), inside = 1. - smoothstep(bank - soft, bank, e);
        if (inside < .004) discard;
        vec3 ray = vAt - cameraPosition; float dist = length(ray), px = max(fwidth(s), fwidth(u) * half_); vec3 V = -ray / dist;
        vec2 q = vec2(s, u * half_), a = train(q, 7., 1.7, px), b = train(q + 40., 2.2, 1.1, px), c = train(q + 90., .6, .6, px);
        float tilt = a.y * .1 + b.y * .09 + c.y * .06;
        vec3 n = normalize(vec3(vDown.x * tilt, 1., vDown.y * tilt)), R = reflect(-V, n);
        float up = clamp(R.y, 0., 1.) * 4.99, facing = max(dot(V, n), 0.); int k = int(up);
        vec3 sky = mix(uSky[k], uSky[k + 1], fract(up)), deep = ${glslVec3(C('#22b9d2'))} * (.04 + .96 * uFill);
        vec3 col = mix(deep, sky, .16 + .74 * pow(1. - facing, 2.6));
        col += glowLight(vAt, vec3(0., 1., 0.)) * .5;
        float calm = 1. - smoothstep(.45, .95, e / bank), crest = (a.x * .7 + b.x * .55 + c.x * .4) * calm, brim = (.25 + .75 * slNoise(vec2(s * .05, side + 50.))) * smoothstep(bank - soft - max(.35, px * 1.2) / half_, bank - soft, e);
        col += uLine * ${glslVec3(C('#aef3ff'))} * (crest * .9 + brim * .38 + .16 * uGlow * (1. - e * e));
        float f = uFogDensity * .75 * dist; col = mix(col, uHaze, 1. - exp(-f * f));
        if (uMist > .002) { vec4 veil = mistAlong(ray, cameraPosition.y); col = mix(col, veil.rgb, veil.a); }
        float cover = inside * (.8 + .2 * min(1., crest + brim));
        gl_FragColor = vec4(col * cover, cover);
      }`,
  });
}
