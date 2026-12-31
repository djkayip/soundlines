import { sproutMesh } from './sproutMesh.js';

self.onmessage = ({ data: { n, plant, detail } }) => {
  try { const form = sproutMesh(plant, detail); self.postMessage({ n, form }, [form.index.buffer, ...form.attributes.map((a) => a.array.buffer)]); } catch (err) { self.postMessage({ n, error: String(err?.stack ?? err) }); }
};
