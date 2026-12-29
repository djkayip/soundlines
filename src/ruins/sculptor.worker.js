import { rough, sculpt } from './sculpt.js';

const begun = new Map(); // light forms of which only the points have been handed over

self.onmessage = ({ data: { id, job, part } }) => {
  try {
    let mesh;
    if (part === 'points') { const { points, rest } = rough(job); begun.set(id, rest); mesh = { points }; } else if (part === 'rest') { mesh = begun.get(id)(); begun.delete(id); } else mesh = sculpt(job);
    self.postMessage({ id, mesh }, Object.values(mesh).filter(ArrayBuffer.isView).map((a) => a.buffer));
  } catch (err) { self.postMessage({ id, error: String(err?.message ?? err) }); }
};
