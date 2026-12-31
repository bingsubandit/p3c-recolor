import { describe, expect, it } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../color';
import modelJson from '../../../tests/fixtures/historical/model_cone.json';
import { fitFilament, type Observation } from './calibrate';
import { fitTimeoutMs } from './fitTestTimeout';
import { cloneModel, modelFromJson, predict, type Model } from './model';

const model = modelFromJson(modelJson);
const dE = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  deltaE00(linToLab([a[0], a[1], a[2]]), linToLab([b[0], b[1], b[2]]));

describe('fitFilament', () => {
  // Levenberg-Marquardt fits the Monte Carlo noise of few photons tightly, so the test uses 12000; planned photons need
  // no such choice
  it(
    'recovers a perturbed yellow from synthetic observations',
    () => {
      const truth = cloneModel(model);
      const m = model.filaments[2].mut; // truth keeps the original albedo; only mut is perturbed
      truth.filaments[2].mut = [m[0] * 2.5, m[1] * 0.4, m[2] * 0.4];
      const mk = (
        slots: number[],
        ratios: number[],
        angle: number,
        seed: number,
        n: number,
      ): Observation & { seed: number } => ({
        slots,
        ratios,
        angle,
        seed,
        measuredLin: predict(truth, slots, ratios, angle, n, seed) as RGB,
      });
      const train = [
        mk([2], [1], 90, 1, 20000),
        mk([2, 4], [0.5, 0.5], 90, 2, 20000),
        mk([0, 2], [0.5, 0.5], 90, 3, 20000),
        mk([1, 2], [0.4, 0.6], 60, 4, 20000),
      ];
      const held = [
        mk([2, 4], [0.7, 0.3], 90, 11, 15000),
        mk([0, 2], [0.7, 0.3], 60, 12, 15000),
        mk([1, 2], [0.6, 0.4], 90, 13, 15000),
        mk([0, 2, 4], [0.2, 0.4, 0.4], 30, 14, 15000),
      ];
      const res = fitFilament(model, 2, train, {
        photons: 12000,
        invertIters: 14,
      });
      const mean = (a: number[]) => a.reduce((x, y) => x + y) / a.length;
      expect(mean(res.after)).toBeLessThan(mean(res.before));
      // common random numbers (same seed as the truth) make this a parameter-recovery check
      const err = (md: Model) =>
        held.map((o) =>
          dE(
            predict(md, o.slots, o.ratios, o.angle, 15000, o.seed),
            o.measuredLin,
          ),
        );
      const e0 = err(model);
      const e1 = err(res.model);
      console.log(
        'train dE before',
        res.before.map((x) => x.toFixed(2)).join(' '),
        'after',
        res.after.map((x) => x.toFixed(2)).join(' '),
      );
      console.log(
        'held-out dE before',
        e0.map((x) => x.toFixed(2)).join(' '),
        'after',
        e1.map((x) => x.toFixed(2)).join(' '),
        'mut',
        res.optics!.mut.map((x) => x.toFixed(1)).join(','),
        'truth',
        truth.filaments[2].mut.map((x) => x.toFixed(1)).join(','),
      );
      expect(mean(e0)).toBeGreaterThan(2.5);
      expect(mean(e1)).toBeLessThan(2);
      expect(Math.max(...e1)).toBeLessThan(3);
    },
    fitTimeoutMs(163.278),
  );
});
