import * as THREE from 'three';
import { GeoDataLoader } from './data/GeoDataLoader.js';
import { World } from './World.js';
import { CameraRig } from './camera/CameraRig.js';
import { PostFX } from './post/PostFX.js';
import { TurboStreaks } from './post/TurboStreaks.js';
import { HUD } from './ui/HUD.js';
import { ONE_WORLD, RUINS } from './config.js';
import { DECAY } from './ruins/decay.js';
import { STYLES } from './ruins/sculpt.js';
import { shared } from './core/uniforms.js';
import { quality } from './core/quality.js';
import { Pace } from './core/Pace.js';
import { drawOnce } from './core/drawOnce.js';
import { Readout } from './ui/Readout.js';

const params = new URLSearchParams(location.search);
const veil = document.getElementById('veil'), stage = document.getElementById('stage');
/** Update the loading line and let it paint before heavy synchronous work. */
const step = (text) => { stage.textContent = text; return new Promise((r) => setTimeout(r, 30)); };

async function start() {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // applied by OutputPass
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false; // drawn when frame() says so
  renderer.info.autoReset = false; // a frame is several renders
  document.body.prepend(renderer.domElement);
  const camera = new THREE.PerspectiveCamera(52, 1, 1, 17000);

  const dataset = await new GeoDataLoader().load();
  await step('Raising ridges');
  const world = new World(dataset);
  await step('Uncovering ruins');
  const fixed = ONE_WORLD && !!world.company.link.url && params.get('perf') !== 'test'; // everyone in the same world: what would shape another is left aside
  const num = (key, fallback) => (Number.isFinite(parseFloat(params.get(key))) ? parseFloat(params.get(key)) : fallback);
  const decay = Object.fromEntries(Object.entries(DECAY).map(([k, v]) => [k, fixed ? v : Math.min(1, Math.max(0, num(k, v * 100) / 100))])); // ?collapse=0..100 and so on
  await world.raiseRuins(
    fixed ? { threshold: RUINS.threshold, seed: 1, style: 'mixed', decay } : { threshold: num('size', RUINS.threshold * 100) / 100, seed: num('ruins', 1) >>> 0, style: STYLES.includes(params.get('style')) ? params.get('style') : 'mixed', decay },
    (n, of) => { stage.textContent = `Uncovering ruins, ${n} of ${of}`; },
  );
  if (params.has('time')) { world.cycle.seek(num('time', 11)); world.cycle.playing = false; } // a fixed hour for captures
  await step('Growing trees');
  world.regenerate(fixed ? 5179 : num('seed', 5179) >>> 0);
  await step('Tuning the lines');

  const rig = new CameraRig(camera, renderer.domElement, world.field, (x, z, y) => world.surfaceAt(x, z, y), (x, z, y) => world.soffitAt(x, z, y), (x, z, near) => world.openAt(x, z, near));
  const streaks = new TurboStreaks();
  world.scene.add(streaks);
  const post = new PostFX(renderer, world.scene, camera);
  if (params.has('route') || params.has('d')) rig.seek(Math.max(0, num('route', 0)), num('d', 60));

  const finest = Math.min(devicePixelRatio, quality.ratio);
  let ratio = finest;
  const resize = () => {
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight, false);
    post.resize(innerWidth, innerHeight, ratio);
  };
  addEventListener('resize', resize); resize();

  const hud = new HUD({ world, rig, dataset, fixed, onSeed: (s) => world.regenerate(s >>> 0), onRuins: async (o, onProgress) => { const done = await world.raiseRuins(o, onProgress); if (done) world.regenerate(); return done; }, onWind: (w) => { shared.uWind.value = w; } });
  // Flight is the front door; a link to a point on a route opens the flythrough, and reduced motion a still view.
  const asked = params.get('mode'), linked = params.has('route') || params.has('d');
  const mode = ['fly', 'cinematic', 'walk', 'orbit'].includes(asked) ? asked : linked ? 'cinematic' : matchMedia('(prefers-reduced-motion: reduce)').matches ? 'orbit' : 'fly';
  if (params.get('perf') !== 'test') await world.company.join();
  if (mode !== 'cinematic' && !linked) { rig.takeOff(world.landmarks()); world.company.makeRoom(camera, (x, z) => world.surfaceAt(x, z)); }
  hud.setMode(mode);
  document.body.classList.toggle('bare', params.get('hud') === '0');

  const setRatio = (share, least = 0.7) => { ratio = Math.max(least, finest * share); resize(); };
  const pace = new Pace(quality, setRatio);
  const readout = params.get('perf') === '1' ? new Readout() : null; // ?perf=1: frame rate and what is being drawn
  const frame = (dt, elapsed = dt) => {
    renderer.info.reset();
    rig.update(dt); world.company.afoot = rig.mode === 'walk'; world.company.secret = world.company.afoot && !rig.walk.share; world.update(dt, camera, elapsed, rig.motion.boost); streaks.update(dt, rig.motion, camera.aspect);
    world.castLight(renderer);
    post.render(world.time, rig.fade, rig.motion.boost); hud.update(camera);
  };
  if (params.get('perf') === 'test') { // ?perf=test: what this device spends its time on
    veil.classList.add('gone');
    const { selfTest } = await import('./ui/SelfTest.js');
    frame(0); await selfTest({ renderer, world, post, camera, quality, setRatio: (share) => setRatio(share, 0) });
    return;
  }
  const gl = renderer.getContext(), pixel = new Uint8Array(4);
  // The first picture sends the whole world to the graphics chip. Anything new drawn before that has settled made it keep 400 MB twice.
  const settle = () => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); return new Promise((r) => setTimeout(r, 300)); };
  frame(0); await settle();
  drawOnce(world.scene, () => { world.castLight(renderer); post.render(world.time, 0, 1); }); await settle();
  await pace.measure(() => { frame(0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); });
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const ms = now - last;
    if (pace.waits(ms)) return;
    last = now; pace.note(ms);
    const from = performance.now();
    frame(Math.min(Math.max(ms, 0) / 1000, 0.05), Math.min(Math.max(ms, 0) / 1000, 1));
    readout?.note(ms, performance.now() - from, { pace, canvas: renderer.domElement, render: renderer.info.render, forest: world.forest });
  });
  veil.classList.add('gone');
  if (import.meta.env.DEV) window.soundlines = { renderer, world, rig, post, camera, dataset, frame, quality, THREE };
}

start().catch((err) => {
  console.error(err);
  stage.textContent = `Could not start: ${err.message}`;
});
