// S1 acceptance (a), L8: the estimate table does not depend on the number of workers (the device).
import { describe, expect, it } from 'vitest';
import { buildSetTable, modelFromSet, type FilamentSet } from '../filaments';
import {
  bakeSnapshot,
  bakeSnapshotRecipes,
  type BakeOptions,
} from './bakeCore';
import { BAKE_TARGET_DE00 } from './photonBudget';

const SET: FilamentSet = {
  id: 'two',
  name: 'two',
  filaments: [
    { slot: 1, name: 'Black', hex: '#0D110E', td: 0.3 },
    { slot: 2, name: 'Blue', hex: '#1F4FBF' },
  ],
};

describe('estimate table without a dependence on the device', () => {
  it('the table, its photons and its record are identical for workers 1, 3 and 7', async () => {
    const built = await Promise.all(
      [1, 3, 7].map((workers) =>
        buildSetTable(SET, { workers, seed: 7 }).then((b) => ({
          ...b.table,
          // the version carries the build date only
          version: '',
        })),
      ),
    );
    expect(built[1]).toEqual(built[0]);
    expect(built[2]).toEqual(built[0]);
    expect(built[0].prediction).toMatchObject({
      photons: 4000,
      mcTargetDE00: BAKE_TARGET_DE00,
    });
  }, 300_000);

  it('chunks dealt to 1, 3 or 7 workers in any order give the same entries', () => {
    const model = modelFromSet(SET, { seed: 7 });
    const snap = bakeSnapshot(model);
    const specs = [
      { comps: [0], ratios: [1] },
      { comps: [1], ratios: [1] },
      { comps: [0, 1], ratios: [0.05, 0.95] },
      { comps: [0, 1], ratios: [0.5, 0.5] },
      { comps: [0, 1], ratios: [0.9, 0.1] },
      { comps: [0, 1], ratios: [0.25, 0.75] },
    ];
    const opts: BakeOptions = {
      photons: 1500,
      angles: [90, 60, 30, 10],
      seed: 7,
      engine90: { mcTarget: BAKE_TARGET_DE00 },
    };
    const whole = bakeSnapshotRecipes(snap, specs, opts);
    for (const w of [1, 3, 7]) {
      const out = new Array(specs.length);
      for (let k = w - 1; k >= 0; k--)
        specs.forEach((s, i) => {
          if (i % w !== k) return;
          out[i] = bakeSnapshotRecipes(snap, [s], opts)[0];
        });
      expect(out).toEqual(whole);
    }
  }, 300_000);
});
