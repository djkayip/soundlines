import { SOWABLE } from '../seeds/sowing.js';
import { worldToLonLat } from '../data/projection.js';
import { snapshot } from './snapshot.js';
import { DATUM_M, EDITION, METERS_PER_UNIT, RUINS, VERTICAL } from '../config.js';
import { touch } from '../core/quality.js';
import { FLIGHT } from '../camera/FlightController.js';
import { DECAY, DECAY_PRESETS } from '../ruins/decay.js';
import { FORCES } from '../seeds/seedPhysics.js';
import { MiniMap } from './MiniMap.js';
import { SeedCounter } from './SeedCounter.js';
import { springs } from './press.js';
import { CompanyList } from './CompanyList.js';
import { DAY_SECONDS, PRESETS } from '../atmosphere/DayCycle.js';

const MODES = { fly: 'Flight', cinematic: 'Cinematic', walk: 'Walk' }; // menu order, and keys 1 to 3
const STYLE_NAMES = { mixed: 'Mixed', inverted: 'Inverted', cluster: 'Cluster', shell: 'Shell', sweep: 'Sweep' };
const DECAY_NAMES = { collapse: ['Collapse', 'How much has come down'], erosion: ['Erosion', 'Worn edges and fallen facing stone'], burial: ['Burial', 'Sunk and drifted over'], overgrowth: ['Overgrowth', 'Lichen, and trees rooted in the stone'] };
const HINTS = {
  cinematic: 'Gliding along the soundlines',
  walk: 'On a phone, out there: your real place and the way you look, shown in this world. Drag to set the direction right; walk up to a seed and touch it',
  orbit: 'Drag to orbit, scroll to zoom, right-drag to pan',
  fly: 'Drag to steer, - and + or scroll for speed down to hovering, Q and E to sink and rise, Shift to slow down',
};
/** The gear by which settings are known everywhere. */
const GEAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.97 4.68L10.27 1.95L13.73 1.95L14.03 4.68L15.75 5.39L17.89 3.67L20.33 6.11L18.61 8.25L19.32 9.97L22.05 10.27L22.05 13.73L19.32 14.03L18.61 15.75L20.33 17.89L17.89 20.33L15.75 18.61L14.03 19.32L13.73 22.05L10.27 22.05L9.97 19.32L8.25 18.61L6.11 20.33L3.67 17.89L5.39 15.75L4.68 14.03L1.95 13.73L1.95 10.27L4.68 9.97L5.39 8.25L3.67 6.11L6.11 3.67L8.25 5.39z"/><circle cx="12" cy="12" r="3.3"/></svg>';
const SHOT = { done: '화면을 사진으로 저장했어요.', failed: '화면을 저장하지 못했어요.' };
const SOWING = { // what is said on sowing
  none: '아직 씨앗이 없어요. 떠 있는 씨앗을 먼저 모아 주세요.',
  other: '이 씨앗은 아직 심을 수 없어요.',
  mode: '날거나 걸을 때 심을 수 있어요.', high: '조금 더 낮게 날면 심을 수 있어요.',
  aside: ({ aside: a, off }) => `앞에는 자리가 없어서 ${Math.abs(a) > 2.4 ? '뒤쪽' : a > 0 ? '오른쪽' : '왼쪽'} ${Math.round(off)} m 거리에 심었어요.`,
  grown: '여기에 뿌리를 내렸어요.',
};
const SKIES = { live: ['Live', 'As it is over the real valley now'], clear: ['Clear'], cloudy: ['Cloudy'], fog: ['Fog'], rain: ['Rain'], snow: ['Snow'] };
const FORCE_NAMES = { pull: ['Attraction', 'How strongly your craft draws the seeds'], swirl: ['Swirl', 'How far its field bends their way'], drag: ['Air drag', 'How firmly the air holds and turns them'] };
const LAYERS = [['ruins', 'Ruins'], ['road', 'Roads'], ['rail', 'Metro'], ['water', 'Streams'], ['mountains', 'Ridges'], ['undergrowth', 'Undergrowth'], ['wind', 'Wind streams'], ['falling', 'Rain and snow'], ['creatures', 'Gliders'], ['seeds', 'Seeds'], ['company', 'Visitors'], ['rings', 'Ring clouds'], ['contact', 'Contact shade']];

export class HUD {
  constructor({ world, rig, dataset, fixed, onSeed, onWind, onRuins }) {
    this.world = world; this.rig = rig;
    const species = world.species.filter((s) => !s.layer);
    const src = dataset.provenance;
    this.el = document.createElement('aside');
    this.el.id = 'hud';
    this.el.innerHTML = `
      <button class="toggle" aria-expanded="true" aria-controls="panel" aria-label="Settings" title="Settings (H)" data-press=".78">${GEAR}</button>
      <div id="panel">
        <div class="modes" role="group" aria-label="Camera mode">
          ${Object.entries(MODES).map(([m, label], i) => `<button data-mode="${m}" title="Key ${i + 1}">${label}</button>`).join('')}
        </div>
        <p class="hint"></p>
        <fieldset class="day"><legend>Time of Day<output class="clock"></output></legend>
          <div class="row"><button type="button" class="play" title="Key P"></button><input type="range" name="hour" min="0" max="24" step="any" aria-label="Hour of the day"></div>
          <div class="presets" role="group" aria-label="Jump to">${['dawn', 'day', 'sunset', 'night'].map((k) => `<button type="button" data-hour="${k}">${k[0].toUpperCase()}${k.slice(1)}</button>`).join('')}</div>
        </fieldset>
        <fieldset class="weather"><legend>Weather</legend>
          <p class="note sky" lang="ko"></p>
          <div class="presets skies" role="group" aria-label="Weather">${Object.entries(SKIES).map(([k, [l, t = 'For you alone']]) => `<button type="button" data-sky="${k}" title="${t}">${l}</button>`).join('')}</div>
        </fieldset>
        <label class="row">Wind<input type="range" name="wind" min="0" max="2.5" step="0.05" value="1"></label>
        <label class="row">Speed<input type="range" name="speed" min="0" max="3" step="0.05" value="1"></label>
        <label class="check"><input type="checkbox" name="invert">Inverted pitch (${touch ? 'drag up' : 'W'} noses down)</label>
        <form class="row seed"><label for="seed">Seed</label><input id="seed" inputmode="numeric" autocomplete="off"><button type="button" data-new>New</button></form>
        ${fixed ? '<p class="note">Everyone here shares one world, so its seed and ruins are fixed.</p>' : ''}
        <fieldset class="ruins"><legend>Ruins</legend>
          <label class="row">Building size<input type="range" name="size" min="${RUINS.thresholdRange[0] * 100}" max="${RUINS.thresholdRange[1] * 100}" step="1"><output class="size"></output></label>
          <p class="note ruin-note"></p>
          <div class="presets styles" role="group" aria-label="Ruin style">${Object.entries(STYLE_NAMES).map(([k, l]) => `<button type="button" data-style="${k}">${l}</button>`).join('')}</div>
          <div class="presets ages" role="group" aria-label="State of decay">${Object.keys(DECAY_PRESETS).map((k) => `<button type="button" data-age="${k}">${k}</button>`).join('')}</div>
          ${Object.entries(DECAY_NAMES).map(([k, [l, t]]) => `<label class="row" title="${t}">${l}<input type="range" data-decay="${k}" min="0" max="100" step="1"><output></output></label>`).join('')}
          <form class="row seed ruin-seed"><label for="ruin-seed">Ruin seed</label><input id="ruin-seed" inputmode="numeric" autocomplete="off"><button type="button" data-new-ruins title="Key T">New</button></form>
        </fieldset>
        <fieldset><legend>Seeds</legend>${Object.entries(FORCE_NAMES).map(([k, [l, t]]) => `<label class="row" title="${t}">${l}<input type="range" data-force="${k}" min="0" max="200" step="5"><output></output></label>`).join('')}</fieldset>
        <fieldset><legend>Species</legend>${species.map((s) => `<label class="check"><input type="checkbox" data-layer="${s.id}" checked><i style="background:${s.swatch}"></i>${s.label}<output data-count="${s.id}"></output></label>`).join('')}</fieldset>
        <fieldset class="two"><legend>Layers</legend>${LAYERS.map(([id, l]) => `<label class="check"><input type="checkbox" data-layer="${id}" ${id === 'contact' && !world.contact ? '' : 'checked'}>${l}</label>`).join('')}</fieldset>
        <dl><dt>Elevation</dt><dd data-src="elevation"></dd><dt>Lines</dt><dd data-src="lines"></dd><dt>Buildings</dt><dd data-src="buildings"></dd><dt>Frame rate</dt><dd class="fps"></dd></dl>
        <p class="credits data" hidden></p>
        <p class="credits">Weather data by <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>), turned into light, cloud, rain and snow here</p>
        <p class="warn" hidden></p>
      </div>`;
    this.place = document.createElement('div');
    this.place.id = 'place'; this.place.lang = 'ko';
    this.place.innerHTML = '<strong></strong><span></span><span class="sky"></span>';
    this.keys = document.createElement('div');
    this.keys.id = 'keys';
    this.keys.innerHTML = touch ? '' : '<span><kbd>WASD</kbd> or <kbd>Arrows</kbd> to fly</span><span><kbd class="space">Space<i></i></kbd> Turbo</span><span><kbd>−</kbd><kbd>+</kbd> <b class="pace"></b></span><span><kbd>O</kbd> Sow</span><span><kbd>R</kbd> Screenshot</span>';
    this.note = document.createElement('div');
    this.note.id = 'note'; this.note.lang = 'ko'; this.note.setAttribute('role', 'status'); this.note.hidden = true;
    this.note.onclick = (e) => { const does = e.target.dataset?.does; if (does) this.#answer(does, e.target); };
    this.map = new MiniMap(dataset);
    this.map.seeds = () => (world.seeds.visible ? world.seeds.list : []);
    this.seeds = new SeedCounter(); this.showHand();
    const { garden } = world;
    world.onCollect = (seed) => { this.seeds.gather(garden.hand.length, garden.hand[0]?.color, seed.color); if (!SOWABLE.includes(seed.speciesId) && !this.warned) { this.warned = true; this.word = { text: SOWING.other, until: performance.now() + 6000 }; } };
    this.seeds.onSow = () => {
      const { plant, why } = world.sow(rig);
      if (why) { if (SOWING[why]) this.word = { text: SOWING[why], until: performance.now() + 5000 }; return; }
      this.showHand(); this.map.mark(plant, plant.color);
      if (rig.mode === 'walk' && Math.abs(plant.aside) > 0.3) this.word = { text: SOWING.aside(plant), until: performance.now() + 6000 };
    };
    garden.onGrown = () => { this.word = { text: SOWING.grown, until: performance.now() + 7000 }; };
    this.map.plants = () => garden.plants;
    const { company } = world;
    this.company = new CompanyList(); this.map.others = () => (company.visible ? company.crowd : []);
    company.onChange = () => { const { crew } = company; this.company.show(crew); this.map.own = crew[0]?.color; }; company.onChange();
    company.onGift = (whose, color) => { this.company.gather(whose.color, color); this.map.mark(whose.track.at, color); };
    this.top = Object.assign(document.createElement('div'), { id: 'top' }); this.top.append(this.company.el, this.note); // who is here, and below them whatever is said
    document.body.append(this.top, this.el, this.place, this.keys, this.map.el, this.seeds.el);

    springs();
    const $ = (s) => this.el.querySelector(s);
    this.fps = $('.fps'); this.seedInput = $('#seed'); this.hint = $('.hint');
    // File names come from disk: set as text, never as markup.
    for (const k of ['elevation', 'lines', 'buildings']) $(`[data-src=${k}]`).textContent = src[k];
    if (src.credits.length) { const c = $('.credits.data'); c.hidden = false; c.textContent = src.credits.join('. '); }
    if (src.warnings.length) { const w = $('.warn'); w.hidden = false; w.textContent = `Skipped ${src.warnings.join('; ')}`; }

    const toggle = (open = this.el.classList.contains('closed')) => { this.el.classList.toggle('closed', !open); $('.toggle').setAttribute('aria-expanded', open); };
    $('.toggle').onclick = () => toggle();
    if (innerWidth < 700) toggle(false);
    this.el.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => { this.setMode(b.dataset.mode); if (b.dataset.mode === 'walk' && innerWidth < 700) toggle(false); }; });
    this.el.querySelectorAll('[data-layer]').forEach((c) => { c.onchange = () => world.setLayer(c.dataset.layer, c.checked); });
    // The weather of the real valley, or another for oneself. A hand on the wind slider keeps the wind; Live gives it back.
    const { weather } = world; this.wind = $('[name=wind]');
    this.wind.oninput = () => { weather.ownWind = true; onWind(+this.wind.value); };
    this.el.querySelectorAll('[data-sky]').forEach((b) => { b.onclick = () => { weather.ownWind = false; weather.choose(b.dataset.sky); }; });
    const told = $('.weather .sky'), sky = this.place.querySelector('.sky');
    weather.onChange = () => {
      const words = weather.words || (weather.kind === 'live' ? '날씨를 받지 못했어요' : ''); this.#press('sky', weather.kind);
      told.textContent = words; sky.textContent = [weather.words, weather.moon.name].filter(Boolean).join('  ·  ');
    };
    weather.onChange();
    $('[name=speed]').oninput = (e) => { rig.setSpeed(+e.target.value); };
    for (const f of this.el.querySelectorAll('[data-force]')) {
      f.oninput = () => { FORCES[f.dataset.force] = f.value / 100; f.nextElementSibling.textContent = `${f.value}%`; };
      f.value = FORCES[f.dataset.force] * 100; f.oninput();
    }
    this.pace = this.keys.querySelector('.pace');
    if (touch) { // a thumb's button: stand still in the air, or go on
      this.hover = Object.assign(document.createElement('button'), { id: 'hover', type: 'button', lang: 'ko' }); this.hover.dataset.press = '.8';
      this.hover.onclick = () => { this.hover.blur(); rig.hover(); }; document.body.append(this.hover);
    }
    const paced = (v) => { $('[name=speed]').value = v; if (this.hover) { this.hover.textContent = v ? '호버' : '출발'; this.hover.setAttribute('aria-label', v ? '공중에 멈추기' : '다시 날기'); this.hover.classList.toggle('still', !v); } };
    rig.onSpeed = paced; paced(rig.speed);
    const invert = $('[name=invert]');
    // Keys and mouse work like a stick; a finger leads the way it moves. Each remembers its own choice.
    const wish = touch ? 'invert-touch' : 'invert';
    invert.checked = rig.flight.invert = (recall(wish) ?? (touch ? '0' : '1')) !== '0';
    invert.onchange = () => { rig.flight.invert = invert.checked; recall(wish, invert.checked ? '1' : '0'); };

    // Time of day. Scrubbing holds the clock; letting go hands it back to the cycle if that was running.
    const { cycle } = world;
    this.cycle = cycle; this.hour = $('[name=hour]'); this.clock = $('.clock'); this.play = $('.play'); this.scrubbing = false;
    this.play.onclick = () => { cycle.playing = !cycle.playing; cycle.target = null; cycle.own = false; }; // running again, it goes with the hour all share
    this.hour.oninput = () => { this.scrubbing = cycle.held = cycle.own = true; cycle.seek(+this.hour.value); };
    const release = () => { this.scrubbing = cycle.held = false; };
    this.hour.onchange = release; this.hour.addEventListener('pointerup', release); this.hour.addEventListener('pointercancel', release); this.hour.addEventListener('blur', release);
    this.el.querySelectorAll('[data-hour]').forEach((b) => { b.onclick = () => { cycle.own = true; cycle.seek(PRESETS[b.dataset.hour], true); }; });

    // Dragging only previews the number; the ruins are recut once, on release, while the old ones stay up.
    this.size = $('[name=size]'); this.ruinSeed = $('#ruin-seed'); this.decay = [...this.el.querySelectorAll('[data-decay]')];
    const recut = async (options) => {
      const note = $('.ruin-note'), mine = (this.recut = (this.recut ?? 0) + 1);
      note.textContent = 'Recutting the ruins';
      if (await onRuins(options, (n, of) => { note.textContent = `Recutting the ruins, ${n} of ${of}`; }) && mine === this.recut) this.syncSeed();
    };
    this.size.oninput = () => { $('.size').textContent = `Top ${this.size.value}%`; };
    this.size.onchange = () => recut({ threshold: this.size.value / 100 });
    for (const d of this.decay) {
      d.oninput = () => { d.nextElementSibling.textContent = `${d.value}%`; };
      d.onchange = () => { this.#age(); recut({ decay: this.#decay() }); };
    }
    this.el.querySelectorAll('[data-age]').forEach((b) => { b.onclick = () => { this.#showDecay(DECAY_PRESETS[b.dataset.age]); recut({ decay: this.#decay() }); }; });
    this.el.querySelectorAll('[data-style]').forEach((b) => { b.onclick = () => { this.#press('style', b.dataset.style); recut({ style: b.dataset.style }); }; });
    const reruin = (seed) => { this.ruinSeed.value = seed; recut({ seed }); };
    $('.ruin-seed').onsubmit = (e) => { e.preventDefault(); reruin((parseInt(this.ruinSeed.value, 10) || 0) >>> 0); this.ruinSeed.blur(); };
    const newRuins = () => !fixed && reruin(Math.floor(Math.random() * 1e6));
    $('[data-new-ruins]').onclick = newRuins;

    // After a click, hand the keyboard back to the aircraft. Tab focus is left alone.
    this.map.el.addEventListener('pointerup', () => setTimeout(() => this.map.el.blur()));
    this.el.addEventListener('pointerup', () => setTimeout(() => { const f = document.activeElement; if (this.el.contains(f) && !/numeric/.test(f.inputMode)) f.blur(); }));
    const reseed = async (s) => { this.seedInput.value = s; if (await onSeed(s)) this.syncSeed(); };
    $('.seed:not(.ruin-seed)').onsubmit = (e) => { e.preventDefault(); reseed(parseInt(this.seedInput.value, 10) || 0); this.seedInput.blur(); };
    const random = () => !fixed && reseed(Math.floor(Math.random() * 1e6));
    $('[data-new]').onclick = random;
    addEventListener('keydown', (e) => { // - and + may be held down
      const step = e.code === 'NumpadAdd' || e.key === '+' || e.code === 'Equal' ? 1 : e.code === 'NumpadSubtract' || e.key === '-' || e.code === 'Minus' ? -1 : 0;
      if (step && rig.mode === 'fly' && !/numeric/.test(e.target.inputMode) && !e.metaKey && !e.ctrlKey && !e.altKey) { rig.faster(step); return; }
      if (/numeric/.test(e.target.inputMode) || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const mode = Object.keys(MODES)[['Digit1', 'Digit2', 'Digit3'].indexOf(e.code)];
      if (mode) this.setMode(mode);
      else if (e.code === 'KeyH') toggle();
      else if (e.code === 'KeyM') this.map.el.click();
      else if (e.code === 'KeyO' || e.code === 'KeyF') this.seeds.press();
      else if (e.code === 'KeyR') this.shoot = true; // main.js takes it as soon as the next picture is drawn
      else if (e.code === 'KeyT') newRuins();
      else if (e.code === 'KeyP') this.play.click();
    });
    this.#showDecay({ ...DECAY, ...world.plan.decay }); this.#press('style', world.plan.style); world.onOpen = () => this.syncSeed();
    this.setMode(rig.mode); this.syncSeed();
    if (fixed) { $('fieldset.ruins').disabled = true; for (const el of $('.seed:not(.ruin-seed)').elements) el.disabled = true; }
    this.frames = 0; this.since = performance.now();
  }

  setMode(mode) {
    this.rig.setMode(mode);
    this.hint.textContent = HINTS[mode];
    this.map.afoot = mode === 'walk';
    this.keys.classList.toggle('on', mode === 'fly'); if (this.hover) this.hover.hidden = mode !== 'fly';
    this.el.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === mode));
  }

  /** The seeds in the hand, on their button. */
  showHand() { const { hand } = this.world.garden; this.seeds.show(hand.length, hand[0]?.color); }

  #press(kind, value) { this.el.querySelectorAll(`[data-${kind}]`).forEach((b) => b.setAttribute('aria-pressed', b.dataset[kind] === value)); }
  #decay() { return Object.fromEntries(this.decay.map((d) => [d.dataset.decay, d.value / 100])); }
  #showDecay(values) { for (const d of this.decay) { d.value = Math.round(values[d.dataset.decay] * 100); d.oninput(); } this.#age(); }
  /** Light up the preset whose numbers the sliders match, if any. */
  #age() { const now = this.#decay(); this.#press('age', Object.keys(DECAY_PRESETS).find((k) => Object.entries(DECAY_PRESETS[k]).every(([n, v]) => Math.abs(now[n] - v) < 0.006))); }

  syncSeed() {
    const { plan } = this.world, { standing, major, footprints, minArea, minHeight } = this.world.placeNear(this.rig.camera.position).ruins.stats;
    this.seedInput.value = this.world.seed; this.ruinSeed.value = plan.seed;
    this.size.value = Math.round(plan.threshold * 100); this.size.oninput();
    this.el.querySelector('.ruin-note').textContent = footprints
      ? `${standing} ruins from ${major.toLocaleString('en')} major buildings: over ${Math.round(minArea).toLocaleString('en')} m²${Number.isFinite(minHeight) ? ` or ${Math.round(minHeight)} m tall` : ''}, out of ${footprints.toLocaleString('en')}`
      : `${standing} ruins at procedural sites. No footprints in data/`;
    this.el.querySelectorAll('[data-count]').forEach((o) => { o.textContent = this.world.countOf(o.dataset.count); });
  }

  /** Words to one on foot: a line, or at length with steps and buttons (src/onsite/help.js). */
  #tell({ title, text, steps, press, buttons = press ? [['retry', '걷기 시작']] : [] }) {
    const make = (tag, textContent, more) => Object.assign(document.createElement(tag), { textContent }, more), list = steps && document.createElement('ol'), row = make('div', '', { className: 'row' });
    list?.append(...steps.map((s) => make('li', s)));
    for (const [does, name] of buttons) { const b = make('button', name, { type: 'button' }); b.dataset.does = does; row.append(b); }
    this.note.classList.toggle('help', !!title); this.note.replaceChildren(...[title && make('h2', title), text && make('p', text), list, buttons.length && row].filter(Boolean));
  }

  async #answer(does, button) {
    if (does === 'retry') this.setMode('walk');
    else if (does === 'stay') this.rig.walk.dismiss();
    else if (does === 'reload') { const url = new URL(location.href); url.searchParams.set('mode', 'walk'); if (url.href === location.href) location.reload(); else location.replace(url); }
    else if (does === 'copy') {
      let done = false; try { await navigator.clipboard.writeText(location.href); done = true; } catch { /* some apps do not let a page do so */ }
      if (done) button.textContent = '복사했어요'; else this.note.querySelector('p').replaceChildren('아래 주소를 길게 눌러 복사해 주세요.', Object.assign(document.createElement('span'), { className: 'address', textContent: location.href }));
    }
  }

  /** Keeps the picture just drawn, with what one needs to find the place again. */
  async keep(canvas, camera) {
    this.shoot = false;
    const { world, rig } = this, { x, y, z } = camera.position, e = camera.matrixWorld.elements, turn = (v) => Math.round((v * 180) / Math.PI), now = new Date(), [title, sub] = this.place.children;
    const lines = [
      ['소리숲길', now.toLocaleString('ko-KR'), title.textContent, sub.textContent.trim().replace(/ {2,}/g, ' · ')],
      [MODES[rig.mode] ?? rig.mode, `방향 ${(turn(Math.atan2(-e[8], e[10])) + 360) % 360}°`, `위아래 ${turn(Math.asin(Math.max(-1, Math.min(1, -e[9]))))}°`, `땅에서 ${(y - world.field.heightAt(x, z)).toFixed(1)} m`, `x ${x.toFixed(1)}, y ${y.toFixed(1)}, z ${z.toFixed(1)}`, `세계 시각 ${world.cycle.clock}`, world.weather.kind === 'live' ? world.weather.words : world.weather.kind, `seed ${world.seed}/${world.plan.seed}, edition ${EDITION}`, this.fps.textContent],
    ].map((l) => l.filter(Boolean).join('  ·  '));
    let text = SHOT.done; try { await snapshot(canvas, lines, now); } catch (err) { console.error(err); text = SHOT.failed; }
    this.word = { text, until: performance.now() + 2500 };
  }

  /** The speed one really has, turbo and gathering way included; steady, the one that was set. */
  #paceNow() {
    const { rig } = this, now = rig.motion.speed * 3.6, set = FLIGHT.cruise * rig.speed * 3.6, steady = rig.motion.boost < 0.02 && Math.abs(now - set) < Math.max(3, set * 0.04), v = Math.round(steady ? set : now);
    if (v !== this.shownPace) { this.shownPace = v; this.pace.textContent = v < 3 ? 'Hover' : `${v} km/h`; }
  }

  update(camera) {
    this.frames++;
    const e = camera.matrixWorld.elements; this.map.update(camera.position, Math.atan2(-e[8], e[10])); // it looks along its own -z
    if (this.word && performance.now() > this.word.until) this.word = null;
    const say = this.rig.walk.note ?? this.word;
    if (say !== this.said) { this.said = say; this.note.hidden = !say; if (say) { const low = say.title || say.press || say.buttons ? document.body : this.top; if (this.note.parentNode !== low) low.append(this.note); this.#tell(say); } } // what wants an answer stands below, near the thumb
    const { boost } = this.rig.motion;
    if (boost !== this.shownBoost) { this.shownBoost = boost; this.keys.style.setProperty('--boost', boost.toFixed(3)); }
    if (this.pace && performance.now() - (this.paced ?? 0) > 100) { this.paced = performance.now(); this.#paceNow(); }
    const { cycle } = this;
    if (cycle.clock !== this.shownClock) this.clock.textContent = this.shownClock = cycle.clock;
    if (!this.scrubbing) this.hour.value = cycle.hour;
    if (!this.world.weather.ownWind) this.wind.value = this.world.weather.now.breeze;
    if (cycle.playing !== this.shownPlay) {
      this.shownPlay = cycle.playing;
      this.play.textContent = cycle.playing ? 'Pause' : 'Play';
      this.play.setAttribute('aria-label', cycle.playing ? 'Pause the day' : `Play the day, 24 hours in ${DAY_SECONDS} seconds`);
    }
    const now = performance.now();
    if (now - this.since < 500) return;
    this.fps.textContent = `${Math.round((this.frames * 1000) / (now - this.since))} fps`;
    this.frames = 0; this.since = now;
    const { x, z } = camera.position, [lon, lat] = worldToLonLat(x, z), f = this.world.field;
    const hub = f.hubs.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
    const [title, sub] = this.place.children;
    title.textContent = this.rig.mode === 'cinematic' && this.rig.routeName ? this.rig.routeName : `${hub.nameKo ?? hub.name}${hub.place ? '' : '역'} 근처${this.rig.mode === 'walk' && this.world.seeds.visible && this.world.seeds.nearest() < 1000 ? `  ·  씨앗까지 ${Math.round(this.world.seeds.nearest())} m` : ''}`;
    sub.textContent = `북위 ${lat.toFixed(4)}°  동경 ${lon.toFixed(4)}°  해발 ${Math.round(f.heightAt(x, z) / VERTICAL + DATUM_M)} m${this.rig.mode === 'fly' ? `  ${Math.round((this.rig.motion.speed * METERS_PER_UNIT * 3.6) / 10) * 10} km/h` : this.rig.mode === 'walk' && this.rig.walk.footing.fixed > 0 && !this.rig.walk.away ? `  오차 ±${Math.round(this.rig.walk.footing.accuracy)} m` : ''}`;
  }
}

/** Small preference store; private windows may refuse it, which is fine. */
function recall(key, value) {
  try { return value === undefined ? localStorage.getItem(`soundlines.${key}`) : localStorage.setItem(`soundlines.${key}`, value); } catch { return null; }
}
