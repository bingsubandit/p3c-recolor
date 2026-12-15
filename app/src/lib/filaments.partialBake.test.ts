// A partial bake (BuildTableOptions.only) is the same numbers as those recipes of a full bake: each recipe is seeded
// by the seed alone, and the photon budget, optics and model come from the full plan.
import { describe, expect, it } from 'vitest';
import { buildSetTable, recipePlanFor, type FilamentSet } from './filaments';

const SET: FilamentSet = {
  id: 'partial-bake',
  name: 'partial-bake',
  filaments: [
    { slot: 1, brand: 'Test', name: 'Pale', hex: '#e8d9a0', td: 6 },
    { slot: 2, brand: 'Test', name: 'Teal', hex: '#2a9d8f', td: 3 },
    { slot: 3, brand: 'Test', name: 'Ink', hex: '#222a3a', td: 1.5 },
    { slot: 4, brand: 'Test', name: 'Rose', hex: '#c0507a', td: 2 },
  ],
};
const OPTS = { photons: 300, workers: 0 } as const;
const specKey = (sp: { comps: number[]; ratios: number[] }) =>
  keyOf(
    sp.comps.map((c) => c + 1),
    sp.ratios,
  );
const keyOf = (c: number[], r: number[]) => `${c.join(',')}|${r.join(',')}`;

describe('partial bake equals the same recipes of a full bake', () => {
  it('every entry (all angles) is identical, whatever the other recipes in the table', async () => {
    const full = await buildSetTable(SET, OPTS);
    const plan = recipePlanFor(SET);
    expect(full.table.recipes.length).toBe(plan.count);
    // a spread: singles, pairs, triples, the last recipe (order in the table is irrelevant to the result)
    const pick = new Set(
      [0, 3, 9, 25, 80, Math.floor(plan.count / 2), plan.count - 1]
        .filter((i) => i < plan.count)
        .map((i) => specKey(plan.specs[i])),
    );
    const part = await buildSetTable(SET, {
      ...OPTS,
      only: (sp) => pick.has(specKey(sp)),
    });
    expect(part.table.recipes.length).toBe(pick.size);
    expect(part.table.prediction).toMatchObject({
      seed: full.table.prediction!.seed,
      photons: full.table.prediction!.photons,
    });
    const byKey = new Map(
      full.table.recipes.map((r) => [keyOf(r.c, r.r), r] as const),
    );
    for (const r of part.table.recipes) {
      const f = byKey.get(keyOf(r.c, r.r));
      expect(f).toBeDefined();
      expect(r.lin).toEqual(f!.lin);
    }
  }, 300_000);
});
