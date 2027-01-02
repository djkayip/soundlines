/* Many designs from one set of relations, the best of every kind kept (MAP-Elites, Mouret and Clune 2015): a map to choose from instead of one winner. */
/** @param make rng → numbers  @param vary (numbers, rng) → numbers  @param judge numbers → { kind: [0..1, 0..1], good } */
export function atlas({ make, vary, judge, rng, cells = [6, 6], first = 200, then = 1000 }) {
  const map = new Map(); let asked = 0; const put = (g) => { const r = judge(g); asked++; if (!r || !(r.good > -Infinity)) return; const k = r.kind.map((v, i) => Math.min(cells[i] - 1, Math.max(0, Math.floor(v * cells[i])))).join(), had = map.get(k); if (!had || r.good > had.good) map.set(k, { ...r, genes: g }); };
  for (let i = 0; i < first; i++) put(make(rng)); for (let i = 0; i < then; i++) { const all = [...map.values()]; put(vary(all[Math.floor(rng.next() * all.length)].genes, rng)); } return { map, asked };
}
