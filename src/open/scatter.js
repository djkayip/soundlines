import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

const TILT = 10000, SIZE = 16 / 65535, SHADE = 200; // steps to a radian, metres to a step of size, steps to a shade of 1

/** Collects small things by tiles of land and packs them: 25 bytes for each instead of the 80 that the graphics card is given. */
export class Scatter {
  constructor() { this.tiles = new Map(); this.total = 0; }

  /** @param {string} kind  what sort of tile it goes to  @param {number} size  metres across that tile */
  put(kind, size, x, y, z, turn, scale, tone, shade, form) {
    const i = Math.floor(x / size), j = Math.floor(z / size), key = `${kind},${i},${j}`;
    let t = this.tiles.get(key); if (!t) this.tiles.set(key, (t = { kind, size, x: i * size, z: j * size, y: [], at: [], turn: [], scale: [], look: [] }));
    t.y.push(y); t.at.push(((x - t.x) / size) * 65535, ((z - t.z) / size) * 65535);
    for (const v of turn) t.turn.push(Math.round((v > Math.PI ? v - Math.PI * 2 : v) * TILT)); for (const v of scale) t.scale.push(v / SIZE);
    t.look.push(tone, shade * SHADE, form); this.total++;
  }

  pack() { return { total: this.total, tiles: [...this.tiles.values()].map(({ y, at, turn, scale, look, ...t }) => ({ ...t, count: y.length, level: y.reduce((s, v) => s + v, 0) / y.length, y: new Float32Array(y), at: new Uint16Array(at), turn: new Int16Array(turn), scale: new Uint16Array(scale), look: new Uint8Array(look) })) }; }
}

const M = new Matrix4(), q = new Quaternion(), e = new Euler(), p = new Vector3(), s = new Vector3();
/** One tile as an InstancedMesh wants it. @param {{r:number, g:number, b:number}[]} tones */
export function unpack({ count, size, x, z, y, at, turn, scale, look }, tones) {
  const matrix = new Float32Array(count * 16), color = new Float32Array(count * 3), form = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const a = i * 3, tone = tones[look[a]], v = look[a + 1] / SHADE;
    e.set(turn[a] / TILT, turn[a + 1] / TILT, turn[a + 2] / TILT);
    M.compose(p.set(x + (at[i * 2] / 65535) * size, y[i], z + (at[i * 2 + 1] / 65535) * size), q.setFromEuler(e), s.set(scale[a] * SIZE, scale[a + 1] * SIZE, scale[a + 2] * SIZE)).toArray(matrix, i * 16);
    color[a] = tone.r * v; color[a + 1] = tone.g * v; color[a + 2] = tone.b * v; form[i] = look[a + 2];
  }
  return { matrix, color, form };
}
