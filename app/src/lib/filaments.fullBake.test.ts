// The estimate an export waits for is the whole table: every recipe of the plan, baked from the set's optics with the
// plan's photon budget and seed. A bake is deterministic (each recipe is seeded by the seed alone), so the export's
// table is reproducible and the same however it was started.
import { describe, expect, it } from 'vitest';
import { buildSetTable, recipePlanFor, type FilamentSet } from './filaments';

const SET: FilamentSet = {
  id: 'full-bake',
  name: 'full-bake',
  filaments: [
    { slot: 1, brand: 'Test', name: 'Pale', hex: '#e8d9a0', td: 6 },
    { slot: 2, brand: 'Test', name: 'Teal', hex: '#2a9d8f', td: 3 },
    { slot: 3, brand: 'Test', name: 'Ink', hex: '#222a3a', td: 1.5 },
  ],
};
const OPTS = { photons: 300, workers: 0 } as const;
const keyOf = (c: number[], r: number[]) => `${c.join(',')}|${r.join(',')}`;

describe('the full bake is the whole plan and is reproducible', () => {
  it('holds every planned recipe, and a second bake gives identical entries (all angles)', async () => {
    const plan = recipePlanFor(SET);
    const a = await buildSetTable(SET, OPTS);
    const b = await buildSetTable(SET, OPTS);
    expect(a.table.recipes.length).toBe(plan.count);
    expect(new Set(a.table.recipes.map((r) => keyOf(r.c, r.r))).size).toBe(
      plan.count,
    );
    expect(a.table.prediction).toMatchObject({
      seed: b.table.prediction!.seed,
      photons: 300,
      recipes: plan.count,
    });
    expect(a.table.recipes.map((r) => r.lin)).toEqual(
      b.table.recipes.map((r) => r.lin),
    );
  }, 300_000);
});
