import { quality } from '../core/quality.js';
import { AT_ONCE, whole } from '../ruins/Ruins.js';
import { aside } from '../ruins/RuinPlan.js';

/**
 * Has a region worked out in a worker of its own, which is gone afterwards and gives its memory back. Where there are no
 * workers the same is done right here.
 */
export class Surveyor {
  /** @param {import('../ruins/Quarry.js').Quarry} quarry */
  constructor(quarry) { this.quarry = quarry; }

  /**
   * @param {object} job     see survey.js
   * @param {{onPart:(name:string, part:object)=>void, onProgress?:(done:number, of:number)=>boolean|void, known?:Float32Array[], from?:{x:number, z:number}|null}} o  if `onProgress` returns false, the work is dropped;
   *   `known`: the points of the same ruins, if they have been cut before; `from`: where the visit begins, so that ruins near it are cut in full while the trees are still growing
   * @returns {Promise<{jobs:object[], light:object[], points:Float32Array[]}|null>}  what each ruin is cut from, its form to be seen from afar, and points on it; null if dropped. With `known` there is no `light`
   */
  async run(job, { onPart, onProgress, known, from }) {
    const cuts = {}; let drop = () => {};
    const cut = async (jobs) => {
      const real = jobs.filter((j) => !j.draft); cuts.jobs = real; cuts.points = known;
      if (known) return known;
      let more = null, given;
      if (from) { // whatever is missing of these is cut when it is wanted
        const away = (i) => aside(jobs[i], from.x, from.z) - jobs[i].reach, near = real.map((_, i) => i).filter((i) => away(i) < quality.whole * AT_ONCE).sort((a, b) => away(a) - away(b));
        given = new Map(); cuts.early = new Map(near.map((i) => [i, new Promise((r) => given.set(i, r))])); more = { jobs: near.map((i) => whole(jobs[i])), enough: () => !!cuts.early.enough, onMesh: (k, mesh) => given.get(near[k])(mesh) };
      }
      const work = this.quarry.outline(jobs.map((j) => ({ ...j, light: true })), onProgress, more); cuts.light = work.meshes.then((m) => m && m.slice(0, real.length)); drop = work.drop;
      if (more) work.gone.catch(() => {}).then(() => { for (const r of given.values()) r(null); });
      return (cuts.points = await work.points);
    };
    const all = async () => { if (!cuts.jobs) return cuts.jobs === undefined ? cuts : null; if (cuts.light) { cuts.light = await cuts.light; if (!cuts.light) return null; } return cuts; };
    const worker = hire();
    if (!worker) { const { survey } = await import('./survey.js'); await survey(job, onPart, async (jobs) => { const points = await cut(jobs); if (!points) throw DROPPED; return points; }).catch((err) => { if (err !== DROPPED) throw err; cuts.jobs = null; }); return all(); }
    try {
      const kept = await new Promise((resolve, reject) => {
        worker.onerror = (e) => reject(new Error(e.message || 'The surveying worker could not start'));
        worker.onmessage = async ({ data: { name, part } }) => {
          if (name === 'done') resolve(cuts);
          else if (name === 'error') reject(new Error(part));
          else if (name === 'cut') { try { const points = await cut(part); if (points) worker.postMessage({ points }); else resolve(null); } catch (err) { reject(err); } } else if (onPart(name, part) === false) resolve(null);
        };
        worker.postMessage({ job, quality: { ...quality } });
      });
      if (!kept) { drop(); return null; }
      return await all();
    } finally { worker.terminate(); }
  }
}
const DROPPED = new Error('dropped');

function hire() {
  if (typeof Worker === 'undefined' || typeof document === 'undefined') return null;
  try { return new Worker(new URL('./survey.worker.js', import.meta.url), { type: 'module' }); } catch { return null; }
}
