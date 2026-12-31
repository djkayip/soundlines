// How a body plan grows out of DNA. A trial, not part of the app.
// Two signals spread through the young stem, one down from the tip, one up from the foot, as growth substances do in real plants. Each is
// switched on or off by several genes together; where a signal is strong, dishes grow broad. What dishes do between them
// is left to the genes for measures that were there before. So a plan is nothing anybody chose from a list:
//   both off  tower (exactly the disc tree of today)    sky on  great head    ground on  great foot    both on  waist
// Every species has a tip and a foot, so the same two signals can shape any of them; only what grows broad differs.
import { weave } from './signals.js';
const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const PLANS = ['tower', 'head', 'foot', 'waist'], LIMIT = 0.59, STEEP = 40, HOLD = 6;

/**
 * Many small genes, one switch: their mean is the leaning, and a signal that feeds itself falls to one side or the other. Below the limit
 * genes may gather unseen for generations, until one change more turns the switch.
 */
export function signal(leaning) { let x = 0.5; const h = (leaning - LIMIT) * STEEP; for (let i = 0; i < 40; i++) x = 1 / (1 + Math.exp(-(h + HOLD * (x - 0.5)))); return clamp((x - 0.1) / 0.8); }
export const planOf = ({ sky = 0, ground = 0 }) => PLANS[(sky > 0.5 ? 1 : 0) + (ground > 0.5 ? 2 : 0)];

/** Sizes, leans and stems of the dishes, in numbers only: the pictures are built from it and life is judged by it. */
export function layout(g, rng) {
  const { sky = 0, ground = 0 } = g, p = Math.max(sky, ground), n = p < 0.02 ? Math.max(2, g.tiers) : Math.max(3, Math.min(6, Math.round(lerp(g.tiers, 3 + (g.tiers - 3) * 0.5, p)))), reach = lerp(0.14, 0.36, g.reach ?? 0.5), R = [], tilt = [];
  const answer = sky > 0.5 && ground < 0.5 && rng.next() < 0.6 ? Math.floor(rng.next() * (n - 1)) : -1; // below a great head often one broad dish
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), T = (i + 1) / n, tower = lerp(1, g.crown, T) * lerp(i % 2 ? 1 : 1 - g.alternate, 1, 0.12) * lerp(0.88, 1.14, rng.next());
    const low = i === answer ? lerp(0.8, 1.05, rng.next()) : lerp(0.24, 0.46, rng.next()), broad = low + (1.55 - low) * Math.max(sky * Math.exp(-(1 - t) / reach), ground * Math.exp(-t / reach) * lerp(1, 0.85, sky));
    R.push(g.radius * Math.exp(lerp(Math.log(tower), Math.log(broad), p)));
    const bow = 0.05 + t ** 0.75 * lerp(0.35, 0.78, clamp(g.tilt * 1.6)) * lerp(0.75, 1.1, rng.next()); tilt.push(lerp(g.tilt * (0.35 + 0.9 * T) * 0.875, bow * lerp(0.35, lerp(1, 0.7, ground), sky), p));
  }
  const top = g.radius, need = R.map((r, i) => lerp(1, 0.32 + 0.24 * r / top + 0.9 * Math.min(r, R[i - 1] ?? r) / top * Math.abs(tilt[i] - (tilt[i - 1] ?? 0)), p)), sum = need.reduce((a, b) => a + b); let y = 0;
  return { p, n, R, tilt, y: need.map((v) => (y += (g.height * v) / sum)), foot: g.radius * lerp(0.9, 1.35, ground), stem: g.waist * g.radius };
}

/** Put the dishes of StackedDisc.js where the plan wants them; what keeps them from cutting through each other comes after. A tower is left as it is. */
export function arrange(g, rng, dishes, heading) {
  if (g.waves ? !g.waves.length : Math.max(g.sky ?? 0, g.ground ?? 0) < 0.02) return; const l = g.waves ? weave(g, rng) : layout(g, rng); const head = heading + lerp(-0.3, 0.3, rng.next()); let x = 0, z = 0;
  while (dishes.length < l.n) { const d = dishes.at(-1); dishes.push({ ...d, at: d.at.clone(), tier: d.tier + 1 }); } dishes.length = l.n;
  dishes.forEach((d, i) => {
    const step = l.y[i] - (l.y[i - 1] ?? 0), side = i ? (rng.next() < 0.7 ? -1 : 1) * lerp(0.12, 0.42, rng.next()) * step * (l.side ?? lerp(0.3, 1, g.sky)) * l.p : 0, a = head + lerp(-0.22, 0.22, rng.next());
    x -= Math.sin(head) * side; z += Math.cos(head) * side; d.at.set(x, l.y[i], z); d.R = l.R[i]; d.thick = d.R * lerp(0.9, 1.3, rng.next()); d.lean = [Math.cos(a) * l.tilt[i], Math.sin(a) * l.tilt[i]]; d.amp *= lerp(1, 0.6, l.p);
  });
}
/** The one line that lets a copy of StackedDisc.js grow by plan; the app's own file stays untouched. */
export const graft = (code, from) => { const at = '    // A dish is never thicker than its storey.', out = code.replace(at, `    if (g.sky !== undefined) arrange(g, rng, dishes, heading);\n${at}`).replace('const base = g.radius * rng.range(0.75, 1.05);', 'const base = g.radius * rng.range(0.75, 1.05) * (1 + 0.45 * (g.ground ?? 0));').replace('broad = 0.8 *', 'broad = (0.8 - 0.42 * (g.loose ?? (g.ground ?? 0) * (1 - (g.sky ?? 0)))) *').replace('    dishes.forEach(({ at, R, thick, tier, amp, turn', '    globalThis.onDishes?.(dishes, base, g);\n    dishes.forEach(({ at, R, thick, tier, amp, turn'); if (out === code) throw new Error('StackedDisc.js has changed'); return `import { arrange } from '${from}'; import { cast } from '${from.replace('growth', 'cast')}';\n${out.replace('    const p = PALETTES[g.tint]', '    if (g.parts) return cast(g.parts, PALETTES[g.tint], detail, mb);\n    const p = PALETTES[g.tint]')}`; };
