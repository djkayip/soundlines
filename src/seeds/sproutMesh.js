import { TreeGenome } from '../flora/TreeGenome.js';
import { MeshBuilder } from '../flora/MeshBuilder.js';
import { StackedDisc } from '../flora/species/StackedDisc.js';

const PLAIN = 0.45; // how finely its room is measured, on every device alike
const kinds = { disc: new StackedDisc() };

/** Cuts the mesh of a plant that was sown: its own form, worn by no other tree, in the way of growing that its place asks for. */
export function sproutMesh({ species, seed, genes, site }, detail) {
  const sp = kinds[species], genome = Object.assign(Object.create(TreeGenome.prototype), { species: sp, seed: seed >>> 0, genes: { ...genes } });
  const cut = (fine, way) => { const mb = new MeshBuilder(); mb.way = way; sp.build(genome.genes, genome.rng(1), fine, mb); return mb; };
  const { stands: height, radius } = cut(PLAIN).measure(), rng = genome.rng(5);
  const wish = sp.wishes(site).map((v) => v / -Math.log(rng.range(1e-6, 1 - 1e-6))), way = wish.indexOf(Math.max(...wish)), traits = sp.traits(sp.ways[way], genome.rng(20 + way));
  const g = cut(detail, way || traits ? { name: sp.ways[way], seed: () => genome.rng(4), height, radius, traits } : undefined).build();
  return { way: sp.ways[way], height: g.userData.height, radius: g.userData.radius, levels: g.userData.levels, index: Uint32Array.from(g.index.array), attributes: Object.entries(g.attributes).map(([name, a]) => ({ name, size: a.itemSize, array: a.array })) };
}
