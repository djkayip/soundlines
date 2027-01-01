import * as THREE from 'three';
import { Ambience } from '../../src/atmosphere/Ambience.js';
import { DayCycle } from '../../src/atmosphere/DayCycle.js';
import { GlowField, GLSL_GLOW } from '../../src/atmosphere/GlowField.js';
import { C } from '../../src/core/color.js';
import { quality } from '../../src/core/quality.js';
import { softenShadows } from '../../src/core/softShadows.js';
import { shared } from '../../src/core/uniforms.js';
import { Forest } from '../../src/flora/Forest.js';
import { MeshBuilder } from '../../src/flora/MeshBuilder.js';
import { TreeGenome } from '../../src/flora/TreeGenome.js';
import { createSpecies } from '../../src/flora/species/index.js';
import { Ruins, whole } from '../../src/ruins/Ruins.js';
import { DECAY, settling } from '../../src/ruins/decay.js';
import { ruinGenome, sculpt } from '../../src/ruins/sculpt.js';
import { Weather } from '../../src/weather/Weather.js';
import { PostFX } from '../../src/post/PostFX.js';

/**
 * A photographer's studio for the plants of this world: the same meshes, materials, light, hours and film as in the app,
 * before a plain ground that shows only shadows. `studio.shoot()` takes one picture. Driven by shoot.mjs.
 */
const DETAIL = { sapling: 0.12, grown: 1, great: 1.15, giant: 1.45, colossus: 1.8 }; // as STATURE in ForestPlan.js
quality.ratio = 1; quality.shadowMap = 4096; quality.stray = 0.25;
softenShadows();
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.AgXToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false; renderer.info.autoReset = false;
document.body.append(renderer.domElement);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(12, 1, 1, 30000), sun = new THREE.DirectionalLight(0xffffff, 1);
scene.fog = new THREE.FogExp2(0xffffff, 0); shared.uFogDensity.value = 0; shared.uWind.value = 1;
sun.castShadow = true; sun.shadow.mapSize.setScalar(quality.shadowMap); sun.shadow.radius = 3; sun.shadow.bias = -0.00028; sun.shadow.intensity = 0.92; scene.add(sun, sun.target);
const glow = new GlowField(), ambience = new Ambience(scene), cycle = new DayCycle({ light: sun, scene, weather: new Weather() }), post = new PostFX(renderer, scene, camera);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: C('#3d3a6b'), opacity: 0.34, fog: false })); floor.receiveShadow = true;
const pool = new THREE.Mesh(floor.geometry, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, uniforms: { uGlowMap: shared.uGlowMap, uGlowAt: shared.uGlowAt, uGlow: shared.uGlow },
  vertexShader: 'varying vec3 vAt; void main(){ vec4 p = modelMatrix * vec4(position, 1.); vAt = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }', fragmentShader: `varying vec3 vAt; uniform float uGlow; ${GLSL_GLOW}\nvoid main(){ gl_FragColor = vec4(glowLight(vAt, vec3(0., 1., 0.)) * uGlow * .22, 1.); }` }));
const under = new THREE.Mesh(floor.geometry, new THREE.MeshBasicMaterial({ colorWrite: false })); under.renderOrder = -5; // what is below ground stays unseen
scene.add(under, floor, pool);
const species = Object.fromEntries(createSpecies().map((s) => [s.id, s])), cuts = new Map();

/** The mesh of one form, cut as the forest cuts it. */
function cut({ species: id, genes, seed, stage, way, height, radius, traits }) {
  const key = JSON.stringify([id, genes, seed, stage, way, traits]);
  if (!cuts.has(key)) {
    const mb = new MeshBuilder(), sp = species[id], genome = Object.assign(Object.create(TreeGenome.prototype), { species: sp, seed, genes: { ...genes } });
    if (way && (way !== 'tower' || traits)) mb.way = { name: way, seed: () => genome.rng(4), height, radius, traits };
    sp.build(genome.genes, genome.rng(1), DETAIL[stage], mb);
    const g = mb.build(); cuts.set(key, { top: g.userData.height, radius: g.userData.radius, levels: g.userData.levels, index: Uint32Array.from(g.index.array), attributes: Object.entries(g.attributes).map(([name, a]) => ({ name, size: a.itemSize, array: a.array })) });
  }
  return cuts.get(key);
}

/** Ruins on level ground, cut as near the visitor: `{ site, style, seed, salt, decay, x, z, yaw, full }`. All in one picture share the decay of the first for their surface. */
function stand(ruins) {
  const even = (v) => ({ x0: -300, z0: -300, step: 25, nx: 25, nz: 25, data: new Float32Array(625).fill(v) }), meshes = [], list = ruins.map(({ site, style, seed = 1, salt = 0, decay, x = 0, z = 0, yaw = 0, full = true }) => {
    const d = { ...DECAY, ...decay }, genome = ruinGenome(site, seed, salt, style), { sink, tilt } = settling(genome, d), axis = new THREE.Vector3(Math.cos(genome.lean), 0, Math.sin(genome.lean));
    const job = { genome, decay: d, ground: even(sink), room: even(300), voxel: 2.2, tolerance: 0.2, steps: [1.5, 2.2, 4.5, 9] }; meshes.push(sculpt(full ? whole(job) : job));
    return { style, seed: genome.seed, shade: 0, tall: genome.H, x, z, reach: genome.L / 2, ground: 0, matrix: new THREE.Matrix4().makeRotationY(yaw).multiply(new THREE.Matrix4().makeRotationAxis(axis, tilt)).setPosition(x, -sink, z).toArray() };
  });
  const group = new Ruins({ nx: 1, nz: 1, region: {} }, { list, stats: {} }, [], meshes, null, { ...DECAY, ...ruins[0].decay }), free = group.dispose.bind(group);
  group.dispose = () => { free(); group.triangles = 0; }; group.triangles = meshes.map((m) => m.levels[0].count / 3);
  return group;
}

/**
 * @param {object} o
 * @param {{made:object, x?:number, z?:number, yaw?:number, sx?:number, sy?:number, row:number[], light?:number[]}[]} o.trees  `row`: a tree's data as the census gives it
 * @param {{x?:number, y:number, z?:number, high:number, from?:number, up?:number}} o.view  middle of the picture, metres from its foot to its top, heading and pitch of the eye in degrees
 */
async function shoot({ trees = [], ruins = null, view, hour = 11, time = 20, width, height, ground = '#f1e6e6', shade = 1, keep = null }) {
  const forms = [], list = trees.map(({ made, x = 0, z = 0, yaw = 0, y: y0 = 0, sx = 1, sy = sx, light = [0, 0, 0], row }) => {
    const f = cut(made), form = forms.includes(f) ? forms.indexOf(f) : forms.push(f) - 1, tall = f.top * sy;
    return { form, layer: made.species, species: { id: made.species }, stage: made.stage, height: tall, phase: row[20], period: row[21], light, position: [x, y0, z], sphere: [x, tall / 2, z, Math.hypot(f.radius * sx, tall / 2) * 1.4 + 1],
      matrix: new THREE.Matrix4().compose(new THREE.Vector3(x, y0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(sx, sy, sx)).toArray() };
  });
  const forest = ruins ? stand(ruins) : new Forest({ forms, data: Float32Array.from(trees.flatMap((t) => [...t.row])), list }); scene.add(forest);
  const { x = 0, y, z = 0, high, from = 25, up = 8 } = view, a = (from * Math.PI) / 180, e = (up * Math.PI) / 180, away = high / 2 / Math.tan((camera.fov * Math.PI) / 360), wide = (high * width) / height;
  camera.aspect = width / height; camera.near = away * 0.2; camera.far = away * 4; camera.updateProjectionMatrix();
  camera.position.set(x + Math.sin(a) * Math.cos(e) * away, y + Math.sin(e) * away, z + Math.cos(a) * Math.cos(e) * away); camera.lookAt(x, y, z); camera.updateMatrixWorld();
  renderer.setPixelRatio(1); renderer.setSize(width, height, false); post.resize(width, height, 1);
  cycle.seek(hour); shared.uMist.value = 0; shared.uTime.value = time; scene.background = C(ground, 1); scene.fog.color.copy(scene.background);
  const half = Math.max(high, wide) * 0.75, reach = half * 6;
  sun.target.position.set(x, y * 0.6, z); sun.position.copy(sun.target.position).addScaledVector(cycle.lightDir, reach); Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: reach * 0.05, far: reach * 2 }); sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = ((half * 2) / quality.shadowMap) * 2.4; sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
  for (const m of [under, floor, pool]) { m.scale.set(high * 60, 1, high * 60); m.position.set(x, m === under ? 0 : high * 0.0004, z); m.updateMatrixWorld(); } floor.material.opacity = 0.34 * shade; pool.visible = shared.uGlow.value > 0.01;
  glow.setPools(forest.pools?.() ?? []); ambience.map = null; ambience.update(renderer, hour); scene.environmentRotation.set(0, 0, 0);
  const shots = [];
  for (const t of keep ?? [time]) {
    shared.uTime.value = t;
    for (let k = 0; k < 2; k++) { renderer.info.reset(); glow.render(renderer, { x, z }); renderer.shadowMap.needsUpdate = true; post.render(0, 0, 0); await new Promise((r) => requestAnimationFrame(r)); }
    shots.push(await new Promise((r) => renderer.domElement.toBlob((b) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }, 'image/webp', 0.9)));
  }
  scene.remove(forest); forest.dispose(); ambience.map?.dispose?.();
  return keep ? shots : shots[0];
}
window.studio = { shoot, size: (made) => { const { top, radius, index, attributes } = cut(made); return { top, radius, triangles: index.length / 3, bytes: index.byteLength + attributes.reduce((n, a) => n + a.array.byteLength, 0) }; }, forget: () => cuts.clear() };
