import { afterEach, describe, expect, it } from 'vitest';
import * as Sets from '../sets';
import { modelFromSet } from '../filaments';
import { ESTIMATE_SEED, PREBAKED_PHOTONS } from '../genericOptics';
import { planCard } from './card';
import { cleanEstimate, readingSes, runCoverage } from './cardCoverageRun';
import { applyCalibration, currentModel, currentTable } from './store';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
afterEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests();
});

describe('the coverage is evaluated at the clean estimate, not at the current calibration', () => {
  it('cleanEstimate is the set estimate, and a different current model leaves the coverage unchanged', async () => {
    const set = Sets.activeSet();
    const clean = await cleanEstimate(set);
    expect(clean).toEqual(
      modelFromSet(set, { photons: PREBAKED_PHOTONS, seed: ESTIMATE_SEED }),
    );
    const plan = planCard();
    const all = new Set(plan.nubs.map((n) => n.index));
    const before = await runCoverage(clean, plan, all, ['limited'], undefined);
    // a previous fit that moved the optics: the current model is now another one
    const moved = currentModel();
    moved.filaments[0].mut = moved.filaments[0].mut.map(
      (v) => v * 2,
    ) as (typeof moved.filaments)[0]['mut'];
    await applyCalibration(
      { model: moved, table: currentTable(), meta: { fittedAt: 'x' } },
      false,
    );
    expect(currentModel().filaments[0].mut).toEqual(moved.filaments[0].mut);
    const after = await runCoverage(
      await cleanEstimate(Sets.activeSet()),
      plan,
      all,
      ['limited'],
      undefined,
    );
    expect(after).toEqual(before);
  }, 240000);

  it('readingSes puts the relative standard error on the model scale (white base minus black base)', () => {
    const out = readingSes([
      {
        index: 3,
        relSe: [0.01, 0.02, 0.03],
        whiteBase: [0.8, 0.8, 0.8],
        blackBase: [0, 0, 0],
      },
      { index: 4 },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0][0]).toBe(3);
    [0.008, 0.016, 0.024].forEach((v, c) =>
      expect(out[0][1][c]).toBeCloseTo(v, 12),
    );
  });
});
