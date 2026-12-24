import { describe, expect, it } from 'vitest';
import { REPEAT_NOISE_DE00 } from '../onestep/testset';
import modelJson from '../../../tests/fixtures/historical/model_cone.json';
import { modelFromJson } from './model';
import { engineModel, engineObs, engineRgb } from './engine';
import {
  BAKE_TARGET_DE00,
  cappedTarget,
  fitTarget,
  MC_SHARE,
  MC_TARGET_DE00,
  mcSdDE00,
  PHOTO_NOISE_DE00,
  photonsFor,
} from './photonBudget';

describe('photon budget derivation', () => {
  it('the photo noise is the protocol repeat noise; the target is a third of it', () => {
    expect(PHOTO_NOISE_DE00).toBe(REPEAT_NOISE_DE00);
    expect(MC_TARGET_DE00).toBeCloseTo(1.3 / 3, 12);
    // MC noise adds in quadrature: a third of the photo noise inflates the total by 5.4 %
    expect(Math.sqrt(1 + MC_SHARE ** 2) - 1).toBeCloseTo(0.054, 3);
  });

  it('the fit target follows the leverage sqrt(n / p); the bake target is the rule at the cost of the v1 column', () => {
    expect(fitTarget(8)).toBeCloseTo(MC_TARGET_DE00 * 2, 12); // p = 2
    expect(fitTarget(1)).toBeCloseTo(MC_TARGET_DE00 * Math.sqrt(0.5), 12);
    expect(fitTarget(0)).toBe(fitTarget(1));
    // 610 cpu-s at the rule's target against 97 cpu-s of the v1 column (cost ~ 1 / target^2)
    expect(MC_TARGET_DE00 * Math.sqrt(610 / 97)).toBeCloseTo(1.09, 2);
    expect(BAKE_TARGET_DE00).toBe(1.1);
  });

  it('photonsFor follows variance ~ 1/N, rounds up to 100 and clamps', () => {
    // sd 2 dE00 at 1000 photons, target 0.5: 16x the photons
    expect(photonsFor(2, 1000, 0.5)).toBe(16000);
    expect(photonsFor(0.5, 1000, 0.5)).toBe(1000);
    expect(photonsFor(0.1, 1000, 0.5)).toBe(1000); // lower clamp
    expect(photonsFor(50, 1000, 0.5)).toBe(200000); // upper clamp
    expect(photonsFor(1.01, 1000, 1)).toBe(1100); // rounds up to 100
    expect(photonsFor(0, 1000, 1)).toBe(1000);
  });

  it('cappedTarget never goes below the target and grows as sqrt(cost) when the cap binds', () => {
    const sd = [1, 2];
    const cost = [1000, 1000];
    // total cost at target t: sum cost sd^2 / t^2 = 5000 / t^2
    expect(cappedTarget(sd, cost, 0.5, 1e9)).toBe(0.5);
    expect(cappedTarget(sd, cost, 0.5, 5000)).toBeCloseTo(1, 12);
    expect(cappedTarget(sd, cost, 0.5, 20000)).toBeCloseTo(0.5, 12);
    expect(cappedTarget(sd, cost, 0.1, 1250)).toBeCloseTo(2, 12);
  });

  it('the engine variance gives an sd that scales as 1/sqrt(photons) and predicts the noise between seeds', () => {
    const m = engineModel(modelFromJson(modelJson));
    const o = engineObs(m, [0, 3], [0.85, 0.15]); // a dark mix: the noisiest kind
    const n = 2000;
    const runs = Array.from({ length: 6 }, (_, s) =>
      engineRgb(m, o, n, 100 + 10 * s),
    );
    const sd = mcSdDE00(runs[0].value, runs[0].variance);
    const mean = [0, 1, 2].map(
      (c) => runs.reduce((a, r) => a + r.value[c], 0) / runs.length,
    );
    // the six runs' spread in units of the reported standard error: chi-square with 3 channels and 5 dof of mean
    const z = runs.map((r) =>
      [0, 1, 2].map(
        (c) => (r.value[c] - mean[c]) / Math.sqrt(runs[0].variance[c]),
      ),
    );
    const rms = Math.sqrt(
      z.flat().reduce((a, d) => a + d * d, 0) / (3 * (runs.length - 1)),
    );
    expect(rms).toBeGreaterThan(0.5);
    expect(rms).toBeLessThan(1.6);
    const big = engineRgb(m, o, 4 * n, 7);
    expect(mcSdDE00(big.value, big.variance) / sd).toBeGreaterThan(0.4);
    expect(mcSdDE00(big.value, big.variance) / sd).toBeLessThan(0.6);
    // the planned count reaches the target within sampling error
    const plan = photonsFor(sd, n, MC_TARGET_DE00);
    const at = engineRgb(m, o, plan, 9);
    expect(mcSdDE00(at.value, at.variance)).toBeLessThan(MC_TARGET_DE00 * 1.25);
  });
});
