import { RNG, hashSeed } from '../core/prng.js';
import { contour } from './contour.js';
import { breakDown, fateOf, gather, holesOf } from './decay.js';
import { cluster } from './forms/cluster.js';
import { FOOT, inverted } from './forms/inverted.js';
import { shell } from './forms/shell.js';
import { sweep } from './forms/sweep.js';
import { Field, KIND, plinth } from './solids.js';

/*
 * From a genome to a mesh. Plain data in, typed arrays out: runs in a worker or inline.
 */

export const STYLES = ['inverted', 'cluster', 'shell', 'sweep'];
/** Those added after the world stood: they take the places of some ruins and leave all others as they were (RuinPlan). */
export const LATER = ['sweep'];
const FORMS = { inverted: [inverted, KIND.brick], cluster: [cluster, KIND.panel], shell: [shell, KIND.tile], sweep: [sweep, KIND.deck] };
const FRESH = { collapse: 0, erosion: 0, burial: 0, overgrowth: 0 };

/** The numbers one ruin is grown from. Decay is not among them: it never changes the design. */
export function ruinGenome(site, ruinSeed, salt, style) {
  const seed = hashSeed(ruinSeed, site.id, salt, style), rng = new RNG(seed), a = rng.range(0, Math.PI * 2);
  return {
    seed, style, L: site.length, W: site.width, H: site.height * { inverted: 1.12, cluster: 1.22, shell: 1, sweep: 0.8 }[style],
    hand: rng.sign(), weak: [Math.cos(a), Math.sin(a)], tilt: rng.range(0.02, 0.09), lean: rng.next() * Math.PI * 2,
    deep: 60, outline: site.outline, shade: rng.range(-1, 1),
  };
}

/** How well a style suits a site: tall for its plan, broad and heavy, or long and low. */
export function suits(site, style) {
  const slim = site.width / site.length;
  return { inverted: 0.55 + 0.7 * (1 - site.tower) * Math.min(1, slim * 1.7), cluster: 0.45 + 0.9 * site.tower, shell: 0.6 + 0.4 * (1 - slim), sweep: 0.35 + 0.95 * (1 - site.tower) * Math.min(1, site.length / 150) * Math.min(1, slim * 1.5) }[style];
}

/** The mass as a field, before any mesh: `lay` describes the ground it stands on. */
export function assemble(genome, decay = FRESH, lay = null, voxel = 1.5) {
  const g = { ...genome, thin: voxel * 1.72 }; // no wall may be thinner than the mesher can hold
  const [form, kind] = FORMS[g.style], f = new Field(kind), rng = new RNG(g.seed ^ 0x51ab);
  f.late = [];
  form(f, g, rng, fateOf(g, decay), holesOf(g, decay));
  // A low platform keeps the outline of the real building.
  const ring = g.outline.map(([u, v]) => [u * g.L, v * g.W]);
  if (g.style !== 'sweep') f.add(plinth(ring, 0, 2.6, 0.22), { tone: 0.3 });
  f.grow([[-g.L * 0.5 - 2, 0, -g.W * 0.5 - 2], [g.L * 0.5 + 2, 3, g.W * 0.5 + 2]]);
  breakDown(f, g, decay);
  f.weather(decay.erosion, { inverted: 0.5, cluster: 0.35, shell: 0, sweep: 0.08 }[g.style]);
  if (lay) gather(f, g, decay, new RNG(g.seed ^ 0x7e11), { ...lay, edge: edgeOf(g) });
  return f;
}

/** Rough distance in plan from the walls where they meet the ground: an ellipse-cornered box. */
const edgeOf = (g) => (x, z) => { const under = g.style === 'inverted' ? FOOT * 1.5 : 0, a = g.L * (under || 0.4), b = g.W * (under || 0.38), qx = Math.abs(x) - a, qz = Math.abs(z) - b; return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0); };

/** Where the finished building meets the lowest `reach` units of air: enough to keep tracks clear of it. */
export function stance(f, heights, step = 8) {
  const { min, max } = f.box, out = [];
  for (let x = min[0]; x <= max[0] + step; x += step) for (let z = min[2]; z <= max[2] + step; z += step) for (const y of heights) if (f.at(x, y, z, f.root) < step * 0.55) out.push(x, y, z);
  return out;
}

const sampler = ({ x0, z0, step, nx, nz, data }) => (x, z) => {
  const u = Math.min(nx - 1.001, Math.max(0, (x - x0) / step)), v = Math.min(nz - 1.001, Math.max(0, (z - z0) / step)), i = Math.floor(u), j = Math.floor(v), k = j * nx + i, a = u - i, b = v - j;
  return (data[k] * (1 - a) + data[k + 1] * a) * (1 - b) + (data[k + nx] * (1 - a) + data[k + nx + 1] * a) * b;
};

/**
 * @param {{genome, decay, ground, room, voxel:number, tolerance:number, steps?:number[], light?:boolean}} job
 *   `steps`: cells of the coarser drawings, in voxels; `ground` and `room` are height grids in the ruin's frame;
 *   `light`: only its coarser drawings are wanted, to be seen from afar, along with `points`, what the rest of the world bumps into
 */
export function sculpt(job) {
  if (job.light) { const { points, rest } = rough(job); return { ...rest(), points }; }
  const { f, cells, tris } = cut(job), { shade, ...bare } = finish(f, cells, tris);
  return { ...withLevels(bare, job.voxel, job.steps), stone: shade() };
}

/** A light form in two goes: first `points`, for which the rest of the world waits, and whenever there is time `rest()`, the mesh. */
export function rough(job) {
  const { f, cells, tris, lie } = cut(job), points = touch(cells, tris, lie), at = new Float64Array(cells.length * 3), faces = Uint32Array.from(tris); // kept as small as can be meanwhile
  cells.forEach(({ p }, i) => at.set(p, i * 3));
  return { points, rest: () => {
    const { shade, ...bare } = finish(f, Array.from({ length: at.length / 3 }, (_, i) => ({ p: [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]] })), faces), { used, ...light } = lighter(withLevels(bare, job.voxel, job.steps));
    return { ...light, stone: shade(used) };
  } };
}

/** The mesh without its finest drawing, and without the vertices that only that one used; `used`: which are left. */
function lighter({ position, normal, index, levels }) {
  const kept = levels.length > 1 ? levels.slice(1) : levels, from = kept[0].start, idx = index.slice(from), at = new Int32Array(position.length / 3).fill(-1), used = [];
  for (let i = 0; i < idx.length; i++) { const v = idx[i]; if (at[v] < 0) at[v] = used.push(v) - 1; idx[i] = at[v]; }
  const pick = (a, size) => { const out = new a.constructor(used.length * size); used.forEach((v, i) => { for (let k = 0; k < size; k++) out[i * size + k] = a[v * size + k]; }); return out; };
  return { position: pick(position, 3), normal: pick(normal, 4), used, index: idx, levels: kept.map((l) => ({ ...l, start: l.start - from })) };
}

function cut(job) {
  const { genome: g, decay } = job, lie = sampler(job.ground), room = sampler(job.room), f = assemble(g, decay, { lie, room }, job.voxel);
  const spread = 12 + 0.55 * decay.collapse * g.H + decay.burial * 40, G = job.ground;
  const lowest = G.data.reduce((a, b) => Math.min(a, b), Infinity);
  const box = {
    min: [Math.max(G.x0, Math.min(f.box.min[0], -g.L / 2 - spread)) - 1, lowest - 3, Math.max(G.z0, Math.min(f.box.min[2], -g.W / 2 - spread)) - 1],
    max: [Math.min(G.x0 + (G.nx - 1) * G.step, Math.max(f.box.max[0], g.L / 2 + spread)) + 1, f.box.max[1] + 2, Math.min(G.z0 + (G.nz - 1) * G.step, Math.max(f.box.max[2], g.W / 2 + spread)) + 1],
  };
  const { cells, tris } = contour(f, box, job);
  return { f, cells, tris: standing(cells, tris, lie, job.voxel), lie };
}

/** Drop what hangs in the air after a collapse, and what the ground hides anyway. */
function standing(cells, tris, lie, voxel) {
  const parent = cells.map((_, i) => i), find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let i = 0; i < tris.length; i += 3) { const a = find(tris[i]); parent[find(tris[i + 1])] = a; parent[find(tris[i + 2])] = a; }
  const rooted = new Uint8Array(cells.length), above = cells.map(({ p }) => p[1] - lie(p[0], p[2]));
  above.forEach((h, i) => { if (h - cells[i].size * voxel * 0.5 < 0.3) rooted[find(i)] = 1; }); // a plain wall may be one large cell from the ground up
  const out = [];
  for (let i = 0; i < tris.length; i += 3) {
    const [a, b, c] = [tris[i], tris[i + 1], tris[i + 2]];
    if (rooted[find(a)] && Math.max(above[a], above[b], above[c]) > -2) out.push(a, b, c);
  }
  return out;
}

/** What the rest of the world bumps into: points on the surface, a few units apart. */
function touch(cells, tris, lie) {
  const points = [];
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => cells[tris[t + k]].p), ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const long = Math.sqrt(Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz)), s = Math.max(1, Math.ceil(long / 4));
    for (let i = 0; i < s; i++) for (let j = 0; i + j < s; j++) { const u = (i + 0.33) / s, v = (j + 0.33) / s, y = a[1] + uy * u + vy * v, x = a[0] + ux * u + vx * v, z = a[2] + uz * u + vz * v; if (y > lie(x, z) - 0.2) points.push(x, y, z); }
  }
  return new Float32Array(points);
}

/**
 * Normals creased at real edges, and what each face is made of. `shade(used)` reads the occlusion from the field, the
 * costliest part, for all vertices or only for those that will be drawn.
 */
function finish(f, cells, tris) {
  const n = tris.length / 3, face = new Float32Array(n * 3), kinds = new Uint8Array(n), tones = new Float32Array(n), makers = new Array(n), around = new Map(), paint = {}, near = bricks(f);
  const earth = cells.map(({ p }) => f.paint(p[0], p[1], p[2], near(p), paint).earth);
  for (let t = 0; t < n; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => cells[tris[t * 3 + k]].p), ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    face[t * 3] = uy * vz - uz * vy; face[t * 3 + 1] = uz * vx - ux * vz; face[t * 3 + 2] = ux * vy - uy * vx; // length = twice the area
    const m = [0, 1, 2].map((i) => (a[i] + b[i] + c[i]) / 3);
    kinds[t] = Math.min(earth[tris[t * 3]], earth[tris[t * 3 + 1]], earth[tris[t * 3 + 2]]) > 0.8 ? KIND.earth : f.paint(m[0], m[1], m[2], near(m), paint).kind;
    tones[t] = paint.tone; makers[t] = kinds[t] === KIND.earth ? null : paint.by; // whose lines run over it
    for (let k = 0; k < 3; k++) { const v = tris[t * 3 + k]; around.has(v) ? around.get(v).push(t) : around.set(v, [t]); }
  }
  const position = [], normal = [], owner = [], index = new Uint32Array(tris.length), CREASE = 0.8;
  for (const [v, list] of around) {
    const { p } = cells[v], groups = [];
    for (const t of list) {
      const l = Math.hypot(face[t * 3], face[t * 3 + 1], face[t * 3 + 2]) || 1e-9, u = [face[t * 3] / l, face[t * 3 + 1] / l, face[t * 3 + 2] / l];
      let home = null, best = CREASE;
      for (const o of groups) { if (o.kind !== kinds[t] || o.by !== makers[t]) continue; const d = (o.n[0] * u[0] + o.n[1] * u[1] + o.n[2] * u[2]) / (Math.hypot(...o.n) || 1); if (d > best) { best = d; home = o; } }
      if (!home) groups.push((home = { kind: kinds[t], by: makers[t], n: [0, 0, 0], tris: [] }));
      for (let i = 0; i < 3; i++) home.n[i] += u[i] * l;
      home.tris.push(t);
    }
    for (const o of groups) {
      const l = Math.hypot(...o.n) || 1, q = o.n.map((c) => c / l), id = position.length / 3;
      position.push(...p); normal.push(...q.map((c) => Math.round(c * 127)), 0);
      owner.push([p, q, o.kind * 32 + Math.round(earth[v] * 31), o.by ? o.by.tone(...p, q[1]) : o.kind === KIND.rib ? tones[o.tris[0]] : -1]); // what lies deep under an edge keeps its own tone up to that edge
      for (const t of o.tris) for (let k = 0; k < 3; k++) if (tris[t * 3 + k] === v) index[t * 3 + k] = id;
    }
  }
  const shade = (used = owner.keys()) => {
    const stone = [];
    for (const id of used) {
      const [p, q, kind, own] = owner[id]; let dark = 0, weight = 0;
      for (const [r, w] of [[1.6, 0.8], [4.2, 1], [8.5, 1.1], [15, 0.9]]) {
        const e = [p[0] + q[0] * r, p[1] + q[1] * r, p[2] + q[2] * r];
        dark += w * Math.min(1, Math.max(0, 1 - f.at(e[0], e[1], e[2], near(e)) / (r * 0.92))); weight += w;
      }
      const m = f.paint(p[0] - q[0] * 0.05, p[1] - q[1] * 0.05, p[2] - q[2] * 0.05, near(p), paint);
      stone.push(Math.round(255 * Math.max(0, 1 - (dark / weight) * 1.08)), Math.round(255 * m.core), kind, Math.round(255 * Math.min(1, Math.max(0, own < 0 ? m.tone : own))));
    }
    return new Uint8Array(stone);
  };
  return { position: new Float32Array(position), normal: new Int8Array(normal), index, shade };
}

/** Short lists of operations, one per 9-unit brick of space, for the many lookups made after meshing. */
function bricks(f) {
  const layer = (size, reach, from) => {
    const map = new Map(), r = size * 0.87 * 1.5 + reach;
    return (x, y, z) => {
      const i = Math.floor(x / size), j = Math.floor(y / size), k = Math.floor(z / size), key = (i + 512) * 1048576 + (j + 512) * 1024 + k + 512;
      let list = map.get(key);
      if (!list) { const cx = (i + 0.5) * size, cy = (j + 0.5) * size, cz = (k + 0.5) * size; map.set(key, (list = f.probe(cx, cy, cz, r, from(cx, cy, cz)).list)); }
      return list;
    };
  };
  const coarse = layer(36, 34, () => f.root), fine = layer(9, 16, coarse);
  return (p) => fine(p[0], p[1], p[2]);
}

/** The index holds the full mesh first, then a few coarser drawings of it for ruins far away. */
function withLevels(mesh, voxel, steps = [2.2, 4.5, 9]) {
  const levels = [{ start: 0, count: mesh.index.length, stray: 0 }], parts = [mesh.index];
  for (const step of steps) {
    const cell = step * voxel;
    const idx = coarser(mesh, cell), last = levels.at(-1);
    if (idx.length > last.count * 0.75) continue;
    levels.push({ start: last.start + last.count, count: idx.length, stray: cell * 0.75 }); parts.push(idx);
  }
  const index = new Uint32Array(parts.reduce((n, p) => n + p.length, 0));
  parts.forEach((p, i) => index.set(p, levels[i].start));
  return { ...mesh, index, levels };
}

/**
 * The same mesh from fewer of its own vertices: those within one cube of side `cell` gather at one
 * spot, preferably on an edge, where a vertex exists for each side of it. Faces that vanish are dropped.
 */
function coarser({ position: P, normal: N, index }, cell) {
  const count = P.length / 3, spot = new Uint32Array(count), first = []; // the copies of a vertex follow one another: a run of them is one spot
  for (let v = 0; v < count; v++) {
    const k = v * 3;
    if (!v || P[k] !== P[k - 3] || P[k + 1] !== P[k - 2] || P[k + 2] !== P[k - 1]) first.push(v);
    spot[v] = first.length - 1;
  }
  const spots = first.length, cube = new Uint32Array(spots), ids = new Map(), sums = [];
  first.push(count);
  for (let s = 0; s < spots; s++) {
    const k = first[s] * 3, x = P[k], y = P[k + 1], z = P[k + 2], key = ((Math.floor(x / cell) + 1024) * 2048 + Math.floor(y / cell) + 1024) * 2048 + Math.floor(z / cell) + 1024;
    let id = ids.get(key);
    if (id === undefined) { ids.set(key, (id = ids.size)); sums.push(0, 0, 0, 0); }
    cube[s] = id; sums[id * 4] += x; sums[id * 4 + 1] += y; sums[id * 4 + 2] += z; sums[id * 4 + 3]++;
  }
  const chosen = new Uint32Array(ids.size), least = new Float64Array(ids.size).fill(Infinity);
  for (let s = 0; s < spots; s++) {
    const k = first[s] * 3, c = cube[s], n = sums[c * 4 + 3], off = Math.hypot(P[k] - sums[c * 4] / n, P[k + 1] - sums[c * 4 + 1] / n, P[k + 2] - sums[c * 4 + 2] / n) - (first[s + 1] - first[s]) * cell;
    if (off < least[c]) { least[c] = off; chosen[c] = s; }
  }
  // Of the copies at the chosen spot, each vertex goes to the one that faces its way.
  const heir = (v) => {
    const s = chosen[cube[spot[v]]]; let best = first[s], most = -Infinity;
    for (let h = first[s]; h < first[s + 1]; h++) { const d = N[h * 4] * N[v * 4] + N[h * 4 + 1] * N[v * 4 + 1] + N[h * 4 + 2] * N[v * 4 + 2]; if (d > most) { most = d; best = h; } }
    return best;
  };
  const out = [];
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t], b = index[t + 1], c = index[t + 2], i = cube[spot[a]], j = cube[spot[b]], k = cube[spot[c]];
    if (i !== j && j !== k && i !== k) out.push(heir(a), heir(b), heir(c));
  }
  return out;
}
