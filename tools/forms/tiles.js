/* Parts that say who may stand beside them (model synthesis, Merrell 2007; wave function collapse, Gumin 2016). */
/** tiles: [{ name, weight, faces: [+x, -x, +y, -y, +z, -z] }]: two may touch where their faces carry the same mark. `first(x, y, z, tile)` forbids. Starts anew if it runs into a dead end. */
export function assemble(size, tiles, rng, { first = () => true, tries = 40 } = {}) {
  const [nx, ny, nz] = size, T = tiles.length, D = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], id = (x, y, z) => x + nx * (y + ny * z), fits = D.map((_, d) => tiles.map((a) => tiles.map((b) => a.faces[d] === b.faces[d ^ 1])));
  for (let t = 0; t < tries; t++) {
    const can = Array.from({ length: nx * ny * nz }, (_, i) => { const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / nx / ny); return Uint8Array.from(tiles, (q, k) => (first(x, y, z, q) ? 1 : 0)); }), count = (i) => can[i].reduce((a, b) => a + b, 0); let dead = false;
    const spread = (from) => { const stack = [...from]; while (stack.length && !dead) { const i = stack.pop(), x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / nx / ny); D.forEach(([a, b, c], d) => { const X = x + a, Y = y + b, Z = z + c; if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) return; const j = id(X, Y, Z); let less = false; for (let q = 0; q < T; q++) if (can[j][q]) { let ok = false; for (let p = 0; p < T && !ok; p++) ok = can[i][p] && fits[d][p][q]; if (!ok) { can[j][q] = 0; less = true; } } if (less) { if (!count(j)) dead = true; stack.push(j); } }); } };
    spread(can.keys()); while (!dead) { let best = -1, least = Infinity; can.forEach((c, i) => { const n = count(i); if (n > 1 && n + rng.next() * 0.5 < least) { least = n; best = i; } }); if (best < 0) return { tries: t + 1, at: (x, y, z) => tiles[can[id(x, y, z)].indexOf(1)] }; let r = rng.next() * tiles.reduce((s, q, k) => s + can[best][k] * q.weight, 0), pick = -1; for (let k = 0; k < T && r >= 0; k++) if (can[best][k]) { r -= tiles[k].weight; pick = k; } can[best].fill(0); can[best][pick] = 1; spread([best]); }
  }
  return null;
}
