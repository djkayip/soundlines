import { sculpt } from './sculpt.js';

self.onmessage = ({ data: { id, job } }) => {
  try {
    const mesh = sculpt(job);
    self.postMessage({ id, mesh }, Object.values(mesh).filter(ArrayBuffer.isView).map((a) => a.buffer));
  } catch (err) { self.postMessage({ id, error: String(err?.message ?? err) }); }
};
