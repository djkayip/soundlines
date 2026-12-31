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
import { softenShadows } from './core/softShadows.js';
import { drawOnce } from './core/drawOnce.js';
import { regionOf, regions } from './open/Region.js';
import { Progress } from './ui/Progress.js';
import { Readout } from './ui/Readout.js';

const params = new URLSearchParams(location.search);
const veil = document.getElementById('veil'), stage = document.getElementById('stage'), progress = new Progress(document.getElementById('progress'));
/** Update the loading line and let it paint before heavy synchronous work. */
const step = (text) => { stage.textContent = text; return new Promise((r) => setTimeout(r, 30)); };

async function start() {
  softenShadows();
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.AgXToneMapping; // put on by PostFX with the look of core/color.js; exposure follows the hour
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false; // drawn when frame() says so
  renderer.info.autoReset = false; // a frame is several renders
  document.body.prepend(renderer.domElement);
  const camera = new THREE.PerspectiveCamera(52, 1, 1, 17000);

  const start = regionOf(params.get('start')) ?? regions[0]; // ?start=seobuk
  await step('Raising ridges');
  const world = new World(), news = params.get('perf') === 'test' ? null : world.weather.begin(); // the weather over the real valley
  const fixed = ONE_WORLD && !!world.company.link.url && params.get('perf') !== 'test'; // everyone in the same world: what would shape another is left aside
  const num = (key, fallback) => (Number.isFinite(parseFloat(params.get(key))) ? parseFloat(params.get(key)) : fallback);
  const decay = Object.fromEntries(Object.entries(DECAY).map(([k, v]) => [k, fixed ? v : Math.min(1, Math.max(0, num(k, v * 100) / 100))])); // ?collapse=0..100 and so on
  await world.remake({
    seed: fixed ? 5179 : num('seed', 5179) >>> 0,
    ruins: fixed ? { threshold: RUINS.threshold, seed: 1, style: 'mixed', decay } : { threshold: num('size', RUINS.threshold * 100) / 100, seed: num('ruins', 1) >>> 0, style: STYLES.includes(params.get('style')) ? params.get('style') : 'mixed', decay },
  });
  if (params.has('time')) { world.cycle.seek(num('time', 11)); world.cycle.playing = false; } // a fixed hour for captures
  const tell = (text, part, share) => { stage.textContent = text; progress.part(part, share); };
  await world.open(start, tell);
  const dataset = await new GeoDataLoader().load(); // the map in the corner reads the same files as the worker did, from the browser's store; sooner, they only fill the memory
  progress.part('near'); await step('Tuning the lines');
  await news;

  const rig = new CameraRig(camera, renderer.domElement, world);
  const streaks = new TurboStreaks();
  world.scene.add(streaks);
  const post = new PostFX(renderer, world.scene, camera);
  world.ambience.update(renderer, world.cycle.hour, world.weather.pulse); // the first by itself, the others when all else of a frame is drawn: between shadows and scene they had the chip keep 440 MB twice
  post.after = () => world.ambience.update(renderer, world.cycle.hour, world.weather.pulse);
  camera.position.set(start.start.x, 0, start.start.z); // the flythrough follows the tracks of the region the camera is in
  if (params.has('route') || params.has('d')) rig.seek(Math.max(0, num('route', 0)), num('d', 60));

  const finest = Math.min(devicePixelRatio, quality.ratio);
  let ratio = finest;
  const resize = () => {
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight, false);
    post.resize(innerWidth, innerHeight, ratio);
  };
  addEventListener('resize', resize); resize();

  const hud = new HUD({ world, rig, dataset, fixed, onSeed: (s) => world.remake({ seed: s >>> 0 }), onRuins: (o, onProgress) => world.remake({ ruins: o }, onProgress), onWind: (w) => { shared.uWind.value = w; } });
  if (params.has('sow')) { world.garden.fill(Math.min(20, num('sow', 3))); world.harvest = world.garden.hand.length; hud.seeds.show(world.harvest); hud.seeds.offer(world.harvest); } // ?sow=3: seeds in the hand, for trials
  // Flight is the front door; a link to a point on a route opens the flythrough, and reduced motion a still view.
  const asked = params.get('mode'), linked = params.has('route') || params.has('d');
  const mode = ['fly', 'cinematic', 'walk', 'orbit'].includes(asked) ? asked : linked ? 'cinematic' : matchMedia('(prefers-reduced-motion: reduce)').matches ? 'orbit' : 'fly';
  if (params.get('perf') !== 'test') await world.company.join();
  if (mode !== 'cinematic' && !linked) { rig.takeOff(start); world.company.makeRoom(camera, (x, z) => world.surfaceAt(x, z)); }
  hud.setMode(mode);
  document.body.classList.toggle('bare', params.get('hud') === '0');

  const setRatio = (share, least = 0.7) => { ratio = Math.max(least, finest * share); resize(); };
  const pace = new Pace(quality, setRatio);
  const readout = params.get('perf') === '1' ? new Readout() : null; // ?perf=1: frame rate and what is being drawn
  const frame = (dt, elapsed = dt) => {
    renderer.info.reset();
    rig.update(dt); world.company.go(rig.mode === 'walk', rig.walk.share); world.update(dt, camera, elapsed, rig.motion.boost); streaks.update(dt, rig.motion, camera.aspect);
    world.castLight(renderer);
    post.contact = world.contact; post.render(world.time, rig.fade, rig.motion.boost); if (hud.shoot) hud.keep(renderer.domElement, camera); hud.update(camera);
  };
  if (params.get('perf') === 'test') { // ?perf=test: what this device spends its time on
    progress.done(); veil.classList.add('gone');
    const { selfTest } = await import('./ui/SelfTest.js');
    rig.update(0); await world.arrive(camera); frame(0); await selfTest({ renderer, world, post, camera, quality, setRatio: (share) => setRatio(share, 0) });
    return;
  }
  const gl = renderer.getContext(), pixel = new Uint8Array(4);
  // The first picture sends the whole world to the graphics chip. Anything new drawn before that has settled made it keep 400 MB twice.
  const settle = () => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); return new Promise((r) => setTimeout(r, 300)); };
  rig.update(0); await world.arrive(camera, tell); progress.part('picture');
  frame(0); await settle();
  drawOnce(world.scene, () => { world.castLight(renderer); post.render(world.time, 0, 1); }); await settle();
  await pace.measure(() => { frame(0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); });
  world.running = true; // from now on what is new is put up a step a frame
  world.quarry.size = Math.min(2, world.quarry.size); // and worked out by fewer hands: flight must stay smooth, and each holds memory
  // While something new goes to the chip, a frame waits until the one before it is finished. Where two overlapped, the chip took
  // its 440 MB of working space twice. Not always, or a frame just too long for one refresh would cost two.
  let last = performance.now(), fresh = 120, things = 0, fence = null, calm = false;
  const sync = () => { fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); };
  const drawing = () => {
    if (!fence && !calm && world.todo.length) sync(); // the next frame brings something large
    if (!fence) return false;
    if (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() - last < 600) return true;
    gl.deleteSync(fence); fence = null; calm = true; return false;
  };
  renderer.setAnimationLoop((now) => {
    const ms = now - last;
    if (pace.waits(ms) || drawing()) return;
    last = now; calm = false; pace.note(ms);
    const from = performance.now();
    frame(Math.min(Math.max(ms, 0) / 1000, 0.05), Math.min(Math.max(ms, 0) / 1000, 1));
    const { geometries } = renderer.info.memory;
    if (geometries > things) fresh = Math.max(fresh, 4);
    things = geometries;
    if (fresh > 0) { fresh--; sync(); }
    readout?.note(ms, performance.now() - from, { pace, canvas: renderer.domElement, render: renderer.info.render, drawn: world.drawn });
  });
  progress.done(); veil.classList.add('gone');
  if (import.meta.env.DEV) window.soundlines = { renderer, world, rig, post, camera, dataset, frame, quality, THREE };
}

start().catch((err) => {
  console.error(err); progress.over = true;
  stage.textContent = `Could not start: ${err.message}`;
});
