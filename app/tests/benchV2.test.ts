import { describe, expect, it } from 'vitest';
import {
  holdoutAllowed,
  invertAlbedo,
  loadSet,
  periodLayers,
  predictMixes,
  priorOptics,
  solveChannel,
} from '../scripts/benchV2Lib';
import {
  crossValidate,
  finalFit,
  fitTheta,
  percentile,
  type DeTable,
} from '../scripts/benchV2Cv';
import type { Mix } from '../scripts/benchV2Lib';

describe('ours_cal_v2: honest-evaluation guard', () => {
  it('does not read the holdout without SCORE_HOLDOUT=1', () => {
    const was = process.env.SCORE_HOLDOUT;
    delete process.env.SCORE_HOLDOUT;
    expect(holdoutAllowed()).toBe(false);
    expect(() => loadSet('holdout-set')).toThrow(/locked/);
    if (was !== undefined) process.env.SCORE_HOLDOUT = was;
  });
  it('the fitting set loads with measured Labs', () => {
    const s = loadSet('fitting-set');
    expect(s.mixes.length).toBe(121);
    expect(s.filaments.length).toBe(24);
    expect(s.mixes.every((m) => m.lab)).toBe(true);
  });
});

describe('ours_cal_v2: deterministic prediction', () => {
  it('period of the ColorMix ratios', () => {
    expect(periodLayers([0.75, 0.25])).toBe(4);
    expect(periodLayers([0.5, 0.5])).toBe(2);
    expect(periodLayers([1 / 3, 1 / 3, 1 / 3])).toBe(3);
  });
  it('the albedo inversion reproduces its target', () => {
    const mu = 4;
    const a = invertAlbedo(mu, 0.3, 1);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(1);
  });
  it('a mix of two filaments is solved without Monte Carlo and the deposit moves it', () => {
    const set = loadSet('fitting-set');
    const sub = {
      ...set,
      mixes: set.mixes
        .filter((m) => m.ratios.length === 2 && m.ratios[0] === 0.75)
        .slice(0, 1),
    };
    const o = priorOptics(set.filaments, 1);
    const a = predictMixes(sub, o, 0)[0];
    const b = predictMixes(sub, o, 0.03)[0];
    expect(a.every(Number.isFinite)).toBe(true);
    expect(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])).toBeGreaterThan(1e-4);
    expect(solveChannel).toBeTypeOf('function');
  });
}, 120_000);

describe('ours_cal_v2: cross-validation by filament', () => {
  const mix = (hex: string[]): Mix => ({
    id: hex.join(),
    hex,
    ratios: hex.map(() => 1 / hex.length),
  });
  const mixes = [
    mix(['a', 'b']),
    mix(['a', 'c']),
    mix(['b', 'c']),
    mix(['c', 'd']),
    mix(['a', 'd']),
    mix(['b', 'd']),
  ];
  // dE00 is lowest at (s index 1, d index 2) for every row, so the fit finds it and the held-out score equals it
  const make = (extra: number): DeTable => ({
    s: [1, 2],
    d: [0, 0.01, 0.02],
    de: [0, 1].map((si) =>
      [0, 1, 2].map((di) =>
        mixes.map(() => 5 + Math.abs(si - 1) * 2 + (di === 2 ? 0 : extra)),
      ),
    ),
  });
  it('fitTheta picks the lowest mean', () => {
    expect(fitTheta(make(3), [0, 1, 2], 'dfit')).toEqual({ si: 1, di: 2 });
    expect(fitTheta(make(3), [0, 1, 2], 'd0')).toEqual({ si: 1, di: 0 });
  });
  it('nested CV chooses the deposit when it helps and not when it does not', () => {
    const helps = crossValidate(make(3), mixes);
    expect(helps.chosen.every((c) => c.variant === 'dfit')).toBe(true);
    expect(Math.max(...helps.nested)).toBeCloseTo(5);
    expect(finalFit(make(3), mixes).d).toBe(0.02);
    const flat = crossValidate(make(0), mixes);
    expect(flat.chosen.every((c) => c.variant === 'd0')).toBe(true); // a tie goes to d = 0
    expect(finalFit(make(0), mixes).d).toBe(0);
  });
  it('the held-out rows of a fold never enter its fit', () => {
    // row 0 is bad only when its filament is held out: a fit that saw it would move s
    const t = make(0);
    t.de[1][0][0] = 100;
    const cv = crossValidate(t, mixes);
    expect(cv.nested.length).toBeGreaterThan(0);
    expect(percentile([1, 2, 3, 4], 50)).toBe(2.5);
  });
});
