import { quality } from '../core/quality.js';

/**
 * Has a region worked out in a worker of its own, which is gone afterwards and gives its memory back. Where there are no
 * workers the same is done right here.
 */
export class Surveyor {
  /** @param {import('../ruins/Quarry.js').Quarry} quarry */
  constructor(quarry) { this.quarry = quarry; }

  /**
   * @param {object} job     see survey.js
   * @param {{onPart:(name:string, part:object)=>void, onProgress?:(done:number, of:number)=>boolean|void, known?:Float32Array[]}} o  if `onProgress` returns false, the work is dropped;
   *   `known`: the points of the same ruins, if they have been cut before
   * @returns {Promise<{jobs:object[], light:object[], points:Float32Array[]}|null>}  what each ruin is cut from, its form to be seen from afar, and points on it; null if dropped. With `known` there is no `light`
   */
  async run(job, { onPart, onProgress, known }) {
    const cuts = {};
    const cut = async (jobs) => {
      cuts.jobs = jobs; cuts.points = known;
      if (known) return known;
      const light = await this.quarry.cut(jobs.map((j) => ({ ...j, light: true })), onProgress);
      if (!light) return null;
      const points = light.map((m) => m.points); for (const m of light) delete m.points;
      cuts.light = light; cuts.points = points;
      return points;
    };
    const worker = hire();
    if (!worker) { const { survey } = await import('./survey.js'); await survey(job, onPart, async (jobs) => { const points = await cut(jobs); if (!points) throw DROPPED; return points; }).catch((err) => { if (err !== DROPPED) throw err; cuts.jobs = null; }); return cuts.jobs && cuts; }
    try {
      return await new Promise((resolve, reject) => {
        worker.onerror = (e) => reject(new Error(e.message || 'The surveying worker could not start'));
        worker.onmessage = async ({ data: { name, part } }) => {
          if (name === 'done') resolve(cuts);
          else if (name === 'error') reject(new Error(part));
          else if (name === 'cut') { const points = await cut(part); if (points) worker.postMessage({ points }); else resolve(null); } else if (onPart(name, part) === false) resolve(null);
        };
        worker.postMessage({ job, quality: { ...quality } });
      });
    } finally { worker.terminate(); }
  }
}
const DROPPED = new Error('dropped');

function hire() {
  if (typeof Worker === 'undefined' || typeof document === 'undefined') return null;
  try { return new Worker(new URL('./survey.worker.js', import.meta.url), { type: 'module' }); } catch { return null; }
}
