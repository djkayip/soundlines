import * as THREE from 'three';
import { GeoDataLoader } from './data/GeoDataLoader.js';
import { World } from './World.js';
import { CameraRig } from './camera/CameraRig.js';
import { PostFX } from './post/PostFX.js';
import { TurboStreaks } from './post/TurboStreaks.js';
import { HUD } from './ui/HUD.js';
import { RUINS } from './config.js';
import { DECAY } from './ruins/decay.js';
import { STYLES } from './ruins/sculpt.js';
import { shared } from './core/uniforms.js';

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
  renderer.info.autoReset = false; // composer renders several times per frame
  document.body.prepend(renderer.domElement);
  const camera = new THREE.PerspectiveCamera(52, 1, 0.6, 17000);

  const dataset = await new GeoDataLoader().load();
  await step('Raising ridges');
  const world = new World(dataset, { detail: matchMedia('(pointer: coarse)').matches ? 0.45 : 1 }); // lighter meshes on phones
  await step('Uncovering ruins');
  const num = (key, fallback) => (Number.isFinite(parseFloat(params.get(key))) ? parseFloat(params.get(key)) : fallback);
  const decay = Object.fromEntries(Object.entries(DECAY).map(([k, v]) => [k, Math.min(1, Math.max(0, num(k, v * 100) / 100))])); // ?collapse=0..100 and so on
  await world.raiseRuins(
    { threshold: num('size', RUINS.threshold * 100) / 100, seed: num('ruins', 1) >>> 0, style: STYLES.includes(params.get('style')) ? params.get('style') : 'mixed', decay },
    (n, of) => { stage.textContent = `Uncovering ruins, ${n} of ${of}`; },
  );
  if (params.has('time')) { world.cycle.seek(num('time', 11)); world.cycle.playing = false; } // a fixed hour for captures
  await step('Growing trees');
  world.regenerate(num('seed', 5179) >>> 0);
  await step('Tuning the lines');

  const rig = new CameraRig(camera, renderer.domElement, world.field, (x, z, y) => world.surfaceAt(x, z, y), (x, z, y) => world.soffitAt(x, z, y));
  const streaks = new TurboStreaks();
  world.scene.add(streaks);
  const post = new PostFX(renderer, world.scene, camera);
  if (params.has('route') || params.has('d')) rig.seek(Math.max(0, num('route', 0)), num('d', 60));

  let ratio = Math.min(devicePixelRatio, 1.75);
  const resize = () => {
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight, false);
    post.resize(innerWidth, innerHeight, ratio);
  };
  addEventListener('resize', resize); resize();

  const hud = new HUD({ world, rig, dataset, onSeed: (s) => world.regenerate(s >>> 0), onRuins: async (o, onProgress) => { const done = await world.raiseRuins(o, onProgress); if (done) world.regenerate(); return done; }, onWind: (w) => { shared.uWind.value = w; } });
  // Flight is the front door; a link to a point on a route opens the flythrough, and reduced motion a still view.
  const asked = params.get('mode'), linked = params.has('route') || params.has('d');
  const mode = ['fly', 'cinematic', 'orbit'].includes(asked) ? asked : linked ? 'cinematic' : matchMedia('(prefers-reduced-motion: reduce)').matches ? 'orbit' : 'fly';
  if (mode !== 'cinematic' && !linked) rig.takeOff(world.landmarks());
  hud.setMode(mode);
  document.body.classList.toggle('bare', params.get('hud') === '0');

  // Trade resolution for frame rate when the GPU cannot keep up.
  let slow = 0, frames = 0, spent = 0, last = performance.now(), trial = null, settled = false;
  const adapt = (ms) => {
    if (settled || ms > 250) return; // long gaps: hidden tab or a seed rebuild
    frames++; spent += ms; if (ms > 21) slow++;
    if (frames < 90) return;
    const mean = spent / frames;
    if (trial && mean > trial.mean * 0.92) {
      // Fewer pixels did not help, so the limit is elsewhere (30 Hz display, CPU).
      ratio = trial.ratio; settled = true; resize();
    } else if (slow > 50 && ratio > 0.7) {
      trial = { ratio, mean }; ratio = Math.max(0.7, ratio * 0.8); resize();
    } else trial = null;
    frames = slow = spent = 0;
  };

  const frame = (dt, elapsed = dt) => {
    renderer.info.reset();
    rig.update(dt); world.update(dt, camera, elapsed); streaks.update(dt, rig.motion, camera.aspect);
    world.castGlow(renderer);
    post.render(world.time, rig.fade, rig.motion.boost); hud.update(camera);
  };
  renderer.setAnimationLoop((now) => {
    const ms = now - last; last = now;
    adapt(ms); frame(Math.min(Math.max(ms, 0) / 1000, 0.05), Math.min(Math.max(ms, 0) / 1000, 1));
  });
  veil.classList.add('gone');
  if (import.meta.env.DEV) window.soundlines = { renderer, world, rig, post, camera, dataset, frame, THREE };
}

start().catch((err) => {
  console.error(err);
  stage.textContent = `Could not start: ${err.message}`;
});
