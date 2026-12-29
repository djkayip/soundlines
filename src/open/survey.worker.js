import { quality } from '../core/quality.js';
import { survey } from './survey.js';

let cuts;
self.onmessage = ({ data }) => {
  if (data.points) { cuts(data.points); return; }
  Object.assign(quality, data.quality); // a worker cannot tell what it runs on
  const tell = (name, part) => self.postMessage({ name, part }, buffers(part));
  survey(data.job, tell, (jobs) => { const back = new Promise((r) => { cuts = r; }); self.postMessage({ name: 'cut', part: jobs }); return back; })
    .then(() => self.postMessage({ name: 'done' }), (err) => self.postMessage({ name: 'error', part: String(err?.stack ?? err) }));
};

/** Everything large in it is handed over, not copied, but for what is needed here again. */
function buffers(part, found = new Set(), kept = part.floor ? new Set([part.positions.buffer, part.peak.buffer, part.floor.y.buffer]) : new Set()) {
  if (ArrayBuffer.isView(part)) { if (!kept.has(part.buffer)) found.add(part.buffer); } else if (part && typeof part === 'object') for (const v of Object.values(part)) buffers(v, found, kept);
  return [...found];
}
