import { describe, expect, it } from 'vitest';
import { type RGB } from '../color';
import modelJson from '../../../tests/fixtures/historical/model_cone.json';
import { fitFilament } from './calibrate';
import { fitTimeoutMs } from './fitTestTimeout';
import { cloneModel, modelFromJson, predict } from './model';

const model = modelFromJson(modelJson);

describe('lmmap prior', () => {
  it(
    'a very tight prior keeps mu_t at the starting estimate; the default prior does not',
    () => {
      const truth = cloneModel(model);
      const m = model.filaments[2].mut;
      truth.filaments[2].mut = [m[0] * 2.5, m[1] * 0.4, m[2] * 0.4];
      const train = [
        [[2], [1]],
        [
          [2, 4],
          [0.5, 0.5],
        ],
        [
          [0, 2],
          [0.5, 0.5],
        ],
      ].map(([slots, ratios], i) => ({
        slots,
        ratios,
        angle: 90,
        seed: i + 1,
        measuredLin: predict(truth, slots, ratios, 90, 20000, i + 1) as RGB,
      }));
      const fit = (priorSigma?: number) =>
        fitFilament(model, 2, train, {
          search: 'lmmap',
          priorSigma,
          photons: 12000,
          invertIters: 14,
          rounds: 2,
        }).optics!.mut;
      const lnShift = (mut: ArrayLike<number>) =>
        Math.max(...Array.from(mut, (v, c) => Math.abs(Math.log(v / m[c]))));
      expect(lnShift(fit(1e-3))).toBeLessThan(0.02);
      expect(lnShift(fit())).toBeGreaterThan(0.3);
    },
    fitTimeoutMs(161.356),
  );
});

describe('lmeb prior', () => {
  it(
    'a very strong prior keeps mu_t at the starting estimate; a weak one does not; the evidence is reported',
    () => {
      const truth = cloneModel(model);
      const m = model.filaments[2].mut;
      truth.filaments[2].mut = [m[0] * 2.5, m[1] * 0.4, m[2] * 0.4];
      const train = [
        [[2], [1]],
        [
          [2, 4],
          [0.5, 0.5],
        ],
        [
          [0, 2],
          [0.5, 0.5],
        ],
      ].map(([slots, ratios], i) => ({
        slots,
        ratios,
        angle: 90,
        seed: i + 1,
        measuredLin: predict(truth, slots, ratios, 90, 20000, i + 1) as RGB,
      }));
      const fit = (a: number) =>
        fitFilament(model, 2, train, {
          search: 'lmeb',
          alpha: [a, a, a],
          photons: 12000,
          invertIters: 14,
          rounds: 2,
        });
      const lnShift = (mut: ArrayLike<number>) =>
        Math.max(...Array.from(mut, (v, c) => Math.abs(Math.log(v / m[c]))));
      expect(lnShift(fit(1e8).optics!.mut)).toBeLessThan(0.02);
      const weak = fit(1e-3);
      expect(lnShift(weak.optics!.mut)).toBeGreaterThan(0.3);
      const ev = weak.evidence!;
      expect(ev.params).toEqual([1, 1, 1]);
      expect(ev.nEff).toBe(6);
      expect(ev.beta).toBeGreaterThan(0);
      // a nearly flat prior leaves every parameter to the data
      for (const g of ev.gamma) expect(g).toBeGreaterThan(0.9);
    },
    fitTimeoutMs(177.355),
  );
  it('throws without alpha', () => {
    expect(() =>
      fitFilament(
        model,
        2,
        [
          {
            slots: [2],
            ratios: [1],
            angle: 90,
            measuredLin: [0.5, 0.5, 0.1] as RGB,
          },
        ],
        { search: 'lmeb', photons: 2000, rounds: 1 },
      ),
    ).toThrow(/alpha/);
  });
});

describe('laplace diagnostic (S3)', () => {
  it(
    'leaves the fit untouched and reports the Gauss-Newton information of the accepted point',
    () => {
      const truth = cloneModel(model);
      const m = model.filaments[2].mut;
      truth.filaments[2].mut = [m[0] * 2.5, m[1] * 0.4, m[2] * 0.4];
      const train = [
        [[2], [1]],
        [
          [2, 4],
          [0.5, 0.5],
        ],
        [
          [0, 2],
          [0.5, 0.5],
        ],
        [
          [2, 4],
          [0.3, 0.7],
        ],
      ].map(([slots, ratios], i) => ({
        slots,
        ratios,
        angle: 90,
        seed: i + 1,
        measuredLin: predict(truth, slots, ratios, 90, 20000, i + 1) as RGB,
      }));
      const opts = {
        search: 'lm' as const,
        photons: 12000,
        invertIters: 14,
        lmRounds: 2,
        lmIters: 4,
      };
      const plain = fitFilament(model, 2, train, opts);
      const lap = fitFilament(model, 2, train, { ...opts, laplace: true });
      expect(Array.from(lap.optics!.mut)).toEqual(
        Array.from(plain.optics!.mut),
      );
      expect(plain.laplace).toBeUndefined();
      const l = lap.laplace!;
      expect(l.keys).toEqual([
        [2, 0],
        [2, 1],
        [2, 2],
      ]);
      expect(l.p).toBe(3);
      // three non-pure observations: nEff = 9, nu = 9 - 3
      expect(l.nEff).toBe(9);
      expect(l.nu).toBe(6);
      expect(l.rounds).toHaveLength(2);
      for (const v of l.invDiag) expect(v).toBeGreaterThan(0);
      for (const v of l.invDiag) expect(Number.isFinite(v)).toBe(true);
      expect(l.atBound.some(Boolean)).toBe(false);
      expect(l.rss).toBeCloseTo(
        l.rows.reduce((q, r) => q + r.sq, 0),
        9,
      );
      l.theta.forEach((t, k) =>
        expect(t).toBeCloseTo(Math.log(plain.optics!.mut[k]), 12),
      );
    },
    fitTimeoutMs(282.15),
  );
});
