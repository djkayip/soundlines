import { turns } from '../core/drawList.js';

const ROUNDS = 4, TOGETHER = 4, FRAMES = 2; // rounds over all cases; frames drawn for one reading (one of them with new shadows), readings in one measurement

/**
 * Finds out what this device spends its time on (?perf=test): draws the first view again and again,
 * each time without one of its parts, and lists how much shorter a frame becomes. What costs nothing
 * to leave out is not what makes it slow. A pixel is read back after every reading, so the
 * graphics chip has really finished; the refresh rate and any 30 fps limit play no part.
 *
 * A phone changes its own speed by half within seconds, as it warms up or saves power. So every
 * case is compared only with the full picture drawn just before and just after it, and the
 * spread between rounds (±) tells how far to trust the figure.
 */
export async function selfTest({ renderer, world, post, camera, quality, setRatio }) {
  const el = Object.assign(document.createElement('div'), { id: 'perf', className: 'test' }), gl = renderer.getContext(), pixel = new Uint8Array(4), { scene, forest } = world, { target, bloom } = post;
  document.body.append(el); document.body.classList.add('bare');
  const parts = scene.children.filter((o) => o.name && o.visible), { stray, shadowEvery } = quality, { samples } = target, { type } = target.texture, blur = bloom.from;
  const remake = (o, type) => { target.samples = o; target.texture.type = type; target.dispose(); };
  const without = (...gone) => [() => gone.forEach((o) => { o.visible = false; }), () => gone.forEach((o) => { o.visible = true; })];
  const every = (n) => () => { quality.shadowEvery = n; world.beat = -1; };
  let effects = true, speck = false;
  for (const hook of ['onBeforeRender', 'onBeforeShadow']) {
    const list = forest.mesh[hook];
    forest.mesh[hook] = function (...a) { list.apply(this, a); if (speck) this._multiDrawCounts.fill(3, 0, this._multiDrawCount); };
  }
  const cases = {
    'a fifth of the resolution': [() => setRatio(0.2), () => setRatio(1)],
    'coarser far away': [() => { quality.stray = stray * 5; }, () => { quality.stray = stray; }],
    'trees of one triangle': [() => { speck = true; }, () => { speck = false; }],
    'no antialiasing': [() => remake(0, type), () => remake(samples, type)],
    'plain 8-bit colour': [() => remake(samples, 1009), () => remake(samples, type)], // THREE.UnsignedByteType
    'lists written in place': [() => { turns.of = 1; }, () => { turns.of = 8; }],
    'no new shadows': [() => { quality.shadowEvery = Infinity; world.beat = 0; }, every(shadowEvery)],
    'new shadows every frame': [every(1), every(shadowEvery)],
    'no bloom': [() => { bloom.from = () => {}; }, () => { bloom.from = blur; }],
    'no bloom or grade': [() => { effects = false; }, () => { effects = true; }],
    ...Object.fromEntries(parts.map((o) => [`no ${o.name}`, without(o)])),
    'nothing but effects': without(...parts),
  };
  const draw = () => {
    world.update(1e-4, camera, 1e-4); world.castLight(renderer);
    if (effects) post.render(20, 0, 0); else { renderer.setRenderTarget(null); renderer.render(scene, camera); }
  };
  const refresh = () => new Promise((done) => requestAnimationFrame(done));
  let script = 0, drawn = 0;
  const measure = async (count = FRAMES, together = TOGETHER) => {
    let ms = 0;
    for (let i = 0; i < count; i++) {
      const from = performance.now();
      for (let k = 0; k < together; k++) draw();
      script += performance.now() - from; drawn += together;
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      ms += performance.now() - from;
      await refresh();
    }
    return ms / count / together;
  };
  const names = Object.keys(cases), found = names.map(() => []), full = [];
  for (let i = 0; i < 3; i++) await measure(); // warm up
  script = drawn = 0;
  let before = await measure();
  full.push(before);
  const own = script / drawn;
  for (let round = 0; round < ROUNDS; round++) for (let k = 0; k < names.length; k++) {
    el.textContent = `측정 중 ${Math.round((100 * (round * names.length + k)) / (ROUNDS * names.length))}%  그대로 두세요`;
    const i = (k + round * 5) % names.length, [set, reset] = cases[names[i]];
    set(); await measure(1, 1); world.beat = -1; if (quality.shadowEvery === Infinity) world.beat = 0;
    const ms = await measure();
    reset(); await measure(1, 1); world.beat = -1;
    const after = await measure();
    found[i].push((200 * ms) / (before + after) - 100); full.push(before = after);
  }
  const at = (list, share) => list[Math.round((list.length - 1) * share)], signed = (v) => `${v > 0 ? '+' : ''}${Math.round(v)}%`;
  const rows = names.map((name, i) => { const s = found[i].sort((a, b) => a - b); return { name, change: (s[1] + s[2]) / 2, spread: (s[3] - s[0]) / 2 }; }).sort((a, b) => a.change - b.change);
  const sorted = [...full].sort((a, b) => a - b);
  el.textContent = [
    `everything: ${at(sorted, 0.5).toFixed(1)} ms a frame (script ${own.toFixed(1)})`,
    `first ${full[0].toFixed(0)}  last ${full.at(-1).toFixed(0)}  quickest ${sorted[0].toFixed(0)}  slowest ${sorted.at(-1).toFixed(0)}`,
    `${renderer.domElement.width}x${renderer.domElement.height}  ${quality.name}`, '',
    ...rows.map(({ name, change, spread }) => `${signed(change).padStart(5)} ${`±${Math.round(spread)}`.padStart(4)}  ${name}`),
  ].join('\n');
}
