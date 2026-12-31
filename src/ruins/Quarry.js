import { rough, sculpt } from './sculpt.js';

/**
 * Cuts ruins to shape on every spare core. Without workers (Node, or a browser that
 * refuses them) the same function runs here, one ruin at a time.
 */
export class Quarry {
  constructor(size = Math.min(4, Math.max(1, (globalThis.navigator?.hardwareConcurrency ?? 4) - 1))) { this.size = size; }

  /**
   * Four workers at most: each holds up to 90 MB, which the browser gives back only seconds later.
   * Meshes in the order of the jobs, the same however many workers there are.
   * If `onProgress` returns false the work is dropped and the result is null. With `onMesh` each is handed over as it is done, and none is kept.
   */
  async cut(jobs, onProgress = () => {}, onMesh) {
    const out = new Array(jobs.length); let next = 0, done = 0, dropped = false;
    const bulk = ({ genome: g }) => g.L * g.H, order = jobs.map((_, i) => i); if (!onMesh) order.sort((a, b) => bulk(jobs[b]) - bulk(jobs[a])); // largest first, so none is left for last
    const crew = this.#hire(Math.min(this.size, jobs.length));
    const work = async (worker) => {
      while (next < jobs.length) {
        const i = order[next++];
        out[i] = worker ? await ask(worker, i, jobs[i]).catch(() => { worker = null; return sculpt(jobs[i]); }) : sculpt(jobs[i]);
        if (onMesh) { if (!dropped) onMesh(i, out[i]); out[i] = null; }
        if (onProgress(++done, jobs.length) === false) { dropped = true; next = jobs.length; }
        if (!worker) await new Promise((r) => setTimeout(r));
      }
      worker?.terminate(); // no work left for this one: give its memory back at once
    };
    await Promise.all(crew.length ? crew.map(work) : [work(null)]);
    crew.forEach((w) => w.terminate()); // the next time hires again
    return dropped ? null : out;
  }

  /**
   * Light forms, in two goes: `points` resolves as soon as all have been cut roughly, which is all that trees need to know to
   * find their places, and `meshes` when they are finished, each by the hands that began it. Both null if dropped.
   * `more`: { jobs, onMesh, enough } to go on with at once, by the same hands: new ones would have to learn the work first, and hold memory while the old ones still do.
   */
  outline(jobs, onProgress = () => {}, more = null) {
    const points = new Array(jobs.length), meshes = new Array(jobs.length), bulk = ({ genome: g }) => g.L * g.H, order = jobs.map((_, i) => i).sort((a, b) => bulk(jobs[b]) - bulk(jobs[a]));
    let next = 0, done = 0, dropped = false, ready, made = 0, finish, onward = 0; const all = new Promise((r) => { ready = r; }), finished = new Promise((r) => { finish = r; }), crew = this.#hire(Math.min(this.size, jobs.length));
    if (!jobs.length) { ready(points); finish(meshes); }
    const work = async (worker) => {
      const mine = [];
      while (next < jobs.length && !dropped) {
        const i = order[next++], here = () => { const { points: p, rest } = rough(jobs[i]); mine.push([i, rest]); return p; };
        points[i] = worker ? await ask(worker, i, jobs[i], 'points').then((m) => { mine.push([i, null]); return m.points; }, () => { worker = null; return here(); }) : here();
        if (onProgress(++done, jobs.length) === false) { dropped = true; ready(null); } else if (done === jobs.length) ready(points);
        if (!worker) await new Promise((r) => setTimeout(r));
      }
      for (const [i, rest] of mine) {
        if (dropped) break;
        const again = () => { const { points: _, ...mesh } = sculpt(jobs[i]); return mesh; };
        meshes[i] = rest ? rest() : worker ? await ask(worker, i, null, 'rest').catch(() => { worker = null; return again(); }) : again();
        if (++made === jobs.length) finish(dropped ? null : meshes);
        if (!worker) await new Promise((r) => setTimeout(r));
      }
      while (more && onward < more.jobs.length && !dropped && !more.enough()) {
        const i = onward++, job = more.jobs[i];
        more.onMesh(i, worker ? await ask(worker, i, job).catch(() => { worker = null; return sculpt(job); }) : sculpt(job));
        if (!worker) await new Promise((r) => setTimeout(r));
      }
      worker?.terminate();
    };
    const gone = Promise.all(crew.length ? crew.map(work) : [work(null)]);
    gone.then(() => { crew.forEach((w) => w.terminate()); finish(dropped ? null : meshes); }, (err) => { const no = Promise.reject(err); ready(no); finish(no); });
    finished.catch(() => {});
    return { points: all, meshes: finished, gone, drop: () => { dropped = true; ready(null); finish(null); crew.forEach((w) => w.terminate()); } };
  }

  #hire(n) {
    if (typeof Worker === 'undefined' || typeof document === 'undefined') return [];
    try { return Array.from({ length: n }, () => new Worker(new URL('./sculptor.worker.js', import.meta.url), { type: 'module' })); } catch { return []; }
  }
}

const ask = (worker, id, job, part) => new Promise((resolve, reject) => {
  worker.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data.mesh));
  worker.onerror = (e) => reject(new Error(e.message));
  worker.postMessage({ id, job, part });
});
