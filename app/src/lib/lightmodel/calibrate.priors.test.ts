import { describe, expect, it } from 'vitest';
import { type RGB } from '../color';
import modelJson from '../../../tests/fixtures/historical/model_cone.json';
import { fitFilament } from './calibrate';
import { fitTimeoutMs } from './fitTestTimeout';
import { cloneModel, modelFromJson, predict } from './model';

const model = modelFromJson(modelJson);

describe('fit prior', () => {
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
          priorSigma,
          photons: 12000,
          invertIters: 14,
        }).optics!.mut;
      const lnShift = (mut: ArrayLike<number>) =>
        Math.max(...Array.from(mut, (v, c) => Math.abs(Math.log(v / m[c]))));
      expect(lnShift(fit(1e-3))).toBeLessThan(0.02);
      expect(lnShift(fit())).toBeGreaterThan(0.3);
    },
    fitTimeoutMs(161.356),
  );
});
