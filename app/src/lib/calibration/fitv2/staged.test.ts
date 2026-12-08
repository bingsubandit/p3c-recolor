import { describe, expect, it } from 'vitest';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../../../../tests/helpers/simObsV3';
import { mcWeights, weightRows, type Evaluated } from './engine';
import { fitV2Sync } from './run';
import { E1_STAGES, type FitV2Options } from './types';

function small() {
  const prior = priorModel();
  const truth = anchorWhite(drawTruth(prior, 7), 4, 6000);
  const sim = simulateObs({
    truth,
    units: [1, 0, 10], // C, W, K
    groups: [0],
    photons: 3000,
  });
  return { prior, obs: sim.obs };
}
const base: FitV2Options = {
  free: [0],
  blackModel: 'patch',
  raw: { F: true, T: true },
  photons: 500,
  maxIter: 2,
};

describe('staged photons (opt-in retrospective approximation)', () => {
  it('weights rows by 1 / sqrt(1 + rowVar) and scales J and rowVar with them', () => {
    const rowVar = Float64Array.from([0, 3, 8]);
    const w = mcWeights(rowVar);
    expect(Array.from(w)).toEqual([1, 0.5, 1 / 3]);
    const ev = {
      r: Float64Array.from([1, 2, 3]),
      J: Float64Array.from([1, 1, 2, 2, 3, 3]),
      rowVar,
    } as unknown as Evaluated;
    const out = weightRows(ev, w, 2);
    expect(Array.from(out.r)).toEqual([1, 1, 1]);
    expect(Array.from(out.J)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(out.rowVar![1]).toBeCloseTo(3 * 0.25, 12);
    expect(out.rowVar![2]).toBeCloseTo(8 / 9, 12);
  });

  it('default off: a single stage that mirrors photons, maxIter and rejects gives the unstaged fit exactly', () => {
    const { prior, obs } = small();
    const a = fitV2Sync(prior, obs, base);
    const b = fitV2Sync(prior, obs, {
      ...base,
      staged: {
        stages: [{ photons: 500, maxIter: 2, seedOffset: 0 }],
        stageRejects: 8,
      },
      hybrid: false, // the staged default is now the cell route; this test is about the staging itself
    });
    expect(b.model).toEqual(a.model);
    expect(b.cost).toBe(a.cost);
    expect(b.work).toEqual(a.work);
  });

  it('runs the stages in order with a warm start, uses the last photons for the re-score and records the work', () => {
    const { prior, obs } = small();
    const stages = [
      { photons: 300, maxIter: 1, seedOffset: 0 },
      { photons: 600, maxIter: 1, seedOffset: 1299709 },
    ];
    const a = fitV2Sync(prior, obs, { ...base, staged: { stages } });
    const hi = fitV2Sync(prior, obs, {
      ...base,
      photons: 600,
      maxIter: 2,
    });
    expect(a.fitWork!.passes).toBeGreaterThanOrEqual(4);
    expect(a.fitWork!.photonSteps).toBeLessThan(hi.fitWork!.photonSteps * 1.2);
    expect(Number.isFinite(a.cost)).toBe(true);
    expect(a.model.filaments[0]).not.toEqual(prior.filaments[0]);
    const again = fitV2Sync(prior, obs, { ...base, staged: { stages } });
    expect(again.model).toEqual(a.model);
    // the re-score ran at 3 x the last stage's photons: one extra pair of passes
    expect(a.work.passes).toBe(a.fitWork!.passes + 2);
  });

  it('weightMc runs and changes the cost scale (rows are down-weighted)', () => {
    const { prior, obs } = small();
    const stages = [{ photons: 300, maxIter: 1, seedOffset: 0 }];
    const plain = fitV2Sync(prior, obs, { ...base, staged: { stages } });
    const wtd = fitV2Sync(prior, obs, {
      ...base,
      staged: { stages, weightMc: true },
    });
    expect(Number.isFinite(wtd.cost)).toBe(true);
    expect(wtd.cost).toBeLessThan(plain.cost!);
  });

  it('the E1 schedule is 4000 / 12000 / 40000 photons with distinct offsets', () => {
    expect(E1_STAGES.map((s) => s.photons)).toEqual([4000, 12000, 40000]);
    expect(new Set(E1_STAGES.map((s) => s.seedOffset)).size).toBe(3);
  });
});
