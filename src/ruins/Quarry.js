import { sculpt } from './sculpt.js';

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

  #hire(n) {
    if (typeof Worker === 'undefined' || typeof document === 'undefined') return [];
    try { return Array.from({ length: n }, () => new Worker(new URL('./sculptor.worker.js', import.meta.url), { type: 'module' })); } catch { return []; }
  }
}

const ask = (worker, id, job) => new Promise((resolve, reject) => {
  worker.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data.mesh));
  worker.onerror = (e) => reject(new Error(e.message));
  worker.postMessage({ id, job });
});
