// What stands in a region, tree by tree, with the genes behind each: node tools/board/census.mjs <out.json> [region]
// The app's own survey, run in Node on a copy of src/ in which the few lines that only a bundler understands are replaced.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), [out, id = 'valley'] = process.argv.slice(2), dir = fs.mkdtempSync(path.join(process.env.SCRATCH ?? os.tmpdir(), 'census-'));
fs.cpSync(path.join(root, 'src'), path.join(dir, 'src'), { recursive: true }); fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules')); fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
const patch = (file, ...pairs) => { const p = path.join(dir, 'src', file); let s = fs.readFileSync(p, 'utf8'); for (const [a, b] of pairs) { const t = s.replace(a, b); if (t === s) throw new Error(`${file}: nothing like ${a}`); s = t; } fs.writeFileSync(p, s); };
patch('data/GeoDataLoader.js', [/const FILES = import\.meta\.glob\(.*?\);/, "const FILES = Object.fromEntries(['buildings.geojson','elevation.json','map.geojson'].map((f) => ['/data/' + f, async () => '/data/' + f]));"], [/const LANES = import\.meta\.glob\(.*?\);/, 'const LANES = {};']);
patch('flora/ForestPlan.js', // each form tells of whom it was made, each tree of its genes
  ['geometry = cut(full * drawn).build();', 'made = { species: species.id, genes: { ...genome.genes }, seed: genome.seed, stage, ...(way && { way: way.name, height: way.height, radius: way.radius, traits: way.traits }) }, geometry = cut(full * drawn).build(); geometry.userData.made = made;'],
  ['levels: g.userData.levels, index', 'made: g.userData.made, levels: g.userData.levels, index'],
  ['form: t.form, layer: t.layer,', 'genes: { ...t.genome.genes }, site: { slope: t.site.slope, track: t.site.track, water: t.site.water, hub: t.site.hub, y: t.site.y }, shape: t.genome.shapeVector(), form: t.form, layer: t.layer,']);
globalThis.fetch = async (u) => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(root + u)) });
const at = (f) => import(pathToFileURL(path.join(dir, 'src', f)));
const [{ survey }, { sculpt }, { RUINS }, { DECAY }] = await Promise.all(['open/survey.js', 'ruins/sculpt.js', 'config.js', 'ruins/decay.js'].map(at));
let far = null, life;
await survey({ id, seed: 5179, ruins: { threshold: RUINS.threshold, seed: 1, style: 'mixed', decay: { ...DECAY } }, detail: 1, land: false, far }, (n, p) => { if (n === 'life') life = p; }, async (jobs) => jobs.map((j) => sculpt({ ...j, light: true }).points));
const { list, forms, data } = life.trees, W = data.length / list.length;
fs.writeFileSync(out, JSON.stringify({
  forms: forms.map((f) => f.made),
  trees: list.map((t, i) => ({ species: t.species.id, stage: t.stage, form: t.form, height: t.height, foot: t.foot, track: t.track, phase: t.phase, period: t.period, position: t.position, matrix: [...t.matrix], sphere: t.sphere, light: t.light, genes: t.genes, site: t.site, shape: t.shape, row: [...data.slice(i * W, (i + 1) * W)] })),
}));
fs.rmSync(dir, { recursive: true }); console.log(id, list.length, 'trees', forms.length, 'forms');
