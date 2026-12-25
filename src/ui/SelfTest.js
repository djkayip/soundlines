const ROUNDS = 3, FRAMES = 4, TOGETHER = 2; // rounds over all cases, measurements in each, frames drawn for one measurement

/**
 * Finds out what this device spends its time on (?perf=test): draws the first view again and again,
 * each time without one of its parts, and lists the milliseconds a frame takes. What costs nothing
 * to leave out is not what makes it slow. A pixel is read back after every measurement, so the
 * graphics chip has really finished; the refresh rate and any 30 fps limit play no part.
 */
export async function selfTest({ renderer, world, post, camera, quality, setRatio }) {
  const el = Object.assign(document.createElement('div'), { id: 'perf', className: 'test' }), gl = renderer.getContext(), pixel = new Uint8Array(4), { scene, forest } = world;
  document.body.append(el); document.body.classList.add('bare');
  const parts = scene.children.filter((o) => o.name && o.visible), { stray } = quality, { samples } = post.target;
  const antialias = (n) => { post.target.samples = n; post.target.dispose(); };
  const without = (...gone) => [() => gone.forEach((o) => { o.visible = false; }), () => gone.forEach((o) => { o.visible = true; })];
  let shadows = true, effects = true, speck = false, beat = 0;
  for (const hook of ['onBeforeRender', 'onBeforeShadow']) {
    const list = forest.mesh[hook];
    forest.mesh[hook] = function (...a) { list.apply(this, a); if (speck) this._multiDrawCounts.fill(3, 0, this._multiDrawCount); };
  }
  const cases = {
    'everything': [() => {}, () => {}],
    'half the resolution': [() => setRatio(0.5), () => setRatio(1)],
    'a fifth of the resolution': [() => setRatio(0.2), () => setRatio(1)],
    'coarser far away': [() => { quality.stray = stray * 5; }, () => { quality.stray = stray; }],
    'trees of one triangle': [() => { speck = true; }, () => { speck = false; }],
    'no antialiasing': [() => antialias(0), () => antialias(samples)],
    'no shadows drawn': [() => { shadows = false; }, () => { shadows = true; }],
    'no bloom or grade': [() => { effects = false; }, () => { effects = true; }],
    ...Object.fromEntries(parts.map((o) => [`no ${o.name}`, without(o)])),
    'nothing but effects': without(...parts),
  };
  const draw = () => {
    renderer.shadowMap.needsUpdate = shadows && beat++ % quality.shadowEvery === 0;
    world.update(1e-4, camera, 1e-4); world.castGlow(renderer);
    if (effects) post.render(20, 0, 0); else { renderer.setRenderTarget(null); renderer.render(scene, camera); }
  };
  const refresh = () => new Promise((done) => requestAnimationFrame(done));
  const measure = async (n) => {
    let ms = 0, script = 0;
    for (let i = 0; i < n; i++) {
      const from = performance.now();
      for (let k = 0; k < TOGETHER; k++) draw();
      script += performance.now() - from;
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      ms += performance.now() - from;
      await refresh();
    }
    return [ms / n / TOGETHER, script / n / TOGETHER];
  };
  const names = Object.keys(cases), found = names.map(() => []), middle = (list, i) => list.map((r) => r[i]).sort((a, b) => a - b)[list.length >> 1];
  await measure(6); // warm up
  for (let round = 0; round < ROUNDS; round++) for (const [i, name] of names.entries()) {
    el.textContent = `측정 중 ${Math.round((100 * (round * names.length + i)) / (ROUNDS * names.length))}%  그대로 두세요`;
    const [set, reset] = cases[name];
    set(); await measure(1); found[i].push(await measure(FRAMES)); reset();
  }
  const [all] = found, whole = middle(all, 0);
  el.textContent = [`ms per frame (script)   ${renderer.domElement.width}x${renderer.domElement.height}  ${quality.name}  first ${all[0][0].toFixed(1)}  last ${all.at(-1)[0].toFixed(1)}`,
    ...names.map((name, i) => { const ms = middle(found[i], 0); return `${ms.toFixed(1).padStart(6)} (${middle(found[i], 1).toFixed(1)})  ${i ? `${Math.round((100 * (ms - whole)) / whole)}%`.padStart(5) : '     '}  ${name}`; })].join('\n');
}
