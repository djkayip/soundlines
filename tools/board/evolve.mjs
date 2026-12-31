// Two parents and their children, and three lines of descent, drawn with the real plant code: node tools/board/evolve.mjs <census.json> <out dir> <url of studio.html>
import fs from 'node:fs'; import { open } from './browser.mjs'; import { RNG } from '../../src/core/prng.js'; import { BODY, child, colour, genes, line, share, wild } from './dna.js';
const [census, out, url] = process.argv.slice(2), { trees } = JSON.parse(fs.readFileSync(census)), row = trees.find((t) => t.species === 'disc' && t.stage === 'grown').row.map((v, i) => (i < 2 ? 0 : i > 3 && i < 7 ? 1 : i === 7 ? 0 : v));
const page = await open('about:blank'); await page.send('Page.navigate', { url }); for (let i = 0; i < 100 && !(await page.eval('!!window.studio')); i++) await new Promise((r) => setTimeout(r, 100));
const shoot = async (name, o) => fs.writeFileSync(`${out}/${name}.webp`, Buffer.from((await page.eval(`studio.shoot(${JSON.stringify(o)})`)).split(',')[1], 'base64')), made = (d) => ({ species: 'disc', seed: d.seed, stage: 'grown', genes: genes(d) });
const r = new RNG(77), P = JSON.parse(fs.readFileSync(new URL('./disc.json', import.meta.url))).parents;
const parent = ({ seed, tint, ...h }) => ({ seed, tint, halves: Object.fromEntries(Object.entries(h).map(([n, v]) => [n, [v - 0.06, v + 0.06]])) }), A = parent(P.a), B = parent(P.b), kids = [], notes = [];
for (let k = 0; kids.length < 6 && k < 4000; k++) { const ch = [], d = child(A, B, r, ch), leap = ch.some((c) => Math.abs(c.by) > 0.3), want = kids.length < 4 ? !ch.length : kids.length === 4 ? ch.length === 1 && !leap && Math.abs(ch[0].by) > 0.18 : ch.length === 1 && leap; if (want && (kids.length !== 1 || colour(d) !== colour(kids[0]))) { kids.push(d); notes.push(ch); } }
for (const [n, d] of [['parent-a', A], ['parent-b', B], ...kids.map((d, i) => [`child-${i + 1}`, d])]) await shoot(n, { trees: [{ made: made(d), row }], view: { y: 47, high: 118 }, width: 420, height: 480 });
const start = Array.from({ length: 60 }, () => wild(r)), marks = [0, 3, 8, 16], LANDS = {
  station: (s) => 2.2 * s.height + 1.2 * s.tiers + 0.8 * s.crown - 0.8 * s.tilt - 0.5 * s.radius,                    // crowded: up into the light, upright, narrow
  slope: (s, c) => -2.4 * s.height - 1.2 * s.crown - 1.2 * s.tiers + 1.2 * s.waist - s.wander + 0.5 * (c === 1),       // wind: low, few, a small head, a stout stem
  water: (s, c) => 2 * s.radius + 1.2 * s.crown + 1.2 * s.tilt - 0.6 * s.tiers + 0.7 * (c === 2),                     // room and damp: broad dishes, leaning out
}, told = {};
for (const [n, fit] of Object.entries(LANDS)) { const l = line(start, fit, marks, new RNG(4242)); told[n] = marks.map((g) => ({ g, genes: genes(l[g].typical), tints: l[g].tints })); const gap = 104, high = (gap * 4 * 470) / 1500; await shoot(`line-${n}`, { trees: marks.map((g, i) => ({ made: made(l[g].typical), x: (i - 1.5) * gap, row })), view: { y: high * 0.45, high, from: 0, up: 5 }, width: 1500, height: 470 }); }
const weight = await page.eval(`studio.size(${JSON.stringify(made(A))})`);
fs.writeFileSync(`${out}/dna.json`, JSON.stringify({ A, B, kids, notes, told, shares: [A, B, ...kids].map((d) => Object.fromEntries(Object.keys(BODY).map((n) => [n, share(d, n)]))), weight }));
console.log(JSON.stringify(notes), kids.map(colour).join(), JSON.stringify(weight)); for (const [n, t] of Object.entries(told)) console.log(n, t.map((x) => `${x.g}: h${x.genes.height.toFixed(0)} t${x.genes.tiers} r${x.genes.radius.toFixed(0)} w${x.genes.waist.toFixed(2)} ${x.tints}`).join(' | '));
console.log('log', JSON.stringify(page.log).slice(0, 500)); process.exit(0);
