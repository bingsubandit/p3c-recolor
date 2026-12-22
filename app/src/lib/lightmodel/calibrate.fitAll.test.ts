import { describe, expect, it } from 'vitest';
import { type RGB } from '../color';
import modelJson from '../../../tests/fixtures/historical/model_cone.json';
import {
  fitAll,
  fitFilament,
  solveMonotone,
  type Observation,
} from './calibrate';
import { planCard } from '../calibration/card';
import { engineModel, engineObs, engineRgb } from './engine';
import { fitTimeoutMs } from './fitTestTimeout';
import { cloneModel, modelFromJson, predict } from './model';

const model = modelFromJson(modelJson);

describe('S3 v2 fit options', () => {
  it(
    'pin holds a parameter, lmTolSeeds measures the objective noise and the tolerance stop is reported',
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
        measuredLin: predict(truth, slots, ratios, 90, 20000, i + 1) as RGB,
      }));
      const base = {
        search: 'lm' as const,
        photons: 8000,
        lmRounds: 2,
        lmIters: 3,
        lmLastIters: 20,
        laplace: true,
      };
      const pinTheta = Math.log(m[0]) + 0.7;
      const r = fitFilament(model, 2, train, {
        ...base,
        lmTolSeeds: 4,
        pin: [{ f: 2, c: 0, theta: pinTheta }],
      });
      expect(r.optics!.mut[0]).toBeCloseTo(Math.exp(pinTheta), 9);
      const l = r.laplace!;
      expect(l.p).toBe(2);
      expect(l.keys).toEqual([
        [2, 1],
        [2, 2],
      ]);
      expect(l.noise!.seeds).toBe(4);
      expect(l.noise!.pre).toBeGreaterThan(0);
      expect(l.noise!.tol).toBe(l.noise!.pre);
      expect(l.rounds[1].stop).not.toBe('cap');
      // box centre: a parameter cannot leave [centre / 32, centre x 32]
      const centre = Math.log(m[1]) - 5;
      const b = fitFilament(model, 2, train, {
        ...base,
        boxCentre: [0, 0, centre],
      });
      expect(b.optics!.mut[1]).toBeLessThanOrEqual(
        Math.exp(centre) * 32 * 1.0001,
      );
    },
    fitTimeoutMs(131.688),
  );
});

describe('freePairs (S5 v2, D-c): the fit frees (filament, channel) pairs', () => {
  it(
    'only the listed pairs move; the other channels of the same filament and every other filament keep their mu_t',
    () => {
      const truth = cloneModel(model);
      const m = model.filaments[2].mut;
      truth.filaments[2].mut = [m[0] * 2.5, m[1] * 0.4, m[2] * 0.4];
      const mk = (
        slots: number[],
        ratios: number[],
        seed: number,
      ): Observation => ({
        slots,
        ratios,
        angle: 90,
        measuredLin: predict(truth, slots, ratios, 90, 20000, seed) as RGB,
      });
      const train = [
        mk([2], [1], 1),
        mk([2, 4], [0.5, 0.5], 2),
        mk([0, 2], [0.5, 0.5], 3),
        mk([2, 3], [0.4, 0.6], 4),
      ];
      const res = fitAll(model, train, {
        search: 'coord',
        photons: 4000,
        rounds: 2,
        freePairs: [
          [2, 0],
          [2, 2],
        ],
      });
      const f = res.model.filaments;
      expect(f[2].mut[0]).not.toBe(model.filaments[2].mut[0]);
      expect(f[2].mut[2]).not.toBe(model.filaments[2].mut[2]);
      expect(f[2].mut[1]).toBe(model.filaments[2].mut[1]);
      for (const i of [0, 1, 3, 4])
        expect(f[i].mut).toEqual(model.filaments[i].mut);
      // the pinned channel still gets its albedo inverted from the pure observation at the unchanged mu_t
      expect(f[2].alb[1]).toBeGreaterThan(0);
    },
    fitTimeoutMs(18.904),
  );
  it(
    'without freePairs the whole filament is free (unchanged behaviour)',
    () => {
      const obs: Observation[] = [
        {
          slots: [2],
          ratios: [1],
          angle: 90,
          measuredLin: predict(model, [2], [1], 90, 20000, 1) as RGB,
        },
        {
          slots: [2, 4],
          ratios: [0.5, 0.5],
          angle: 90,
          measuredLin: predict(model, [2, 4], [0.5, 0.5], 90, 20000, 2) as RGB,
        },
      ];
      const res = fitAll(model, obs, {
        search: 'coord',
        photons: 3000,
        rounds: 1,
        free: [2],
      });
      for (const i of [0, 1, 3, 4])
        expect(res.model.filaments[i].mut).toEqual(model.filaments[i].mut);
    },
    fitTimeoutMs(11.995),
  );
});

describe('solveMonotone', () => {
  it('finds the root of a steep monotone function in few evaluations', () => {
    let n = 0;
    const x = solveMonotone(
      (u) => {
        n++;
        return 1 - Math.exp(-u) - 0.97;
      },
      0.5,
      0,
      11.5,
      () => 1e-3,
      14,
    );
    expect(x).toBeCloseTo(-Math.log(0.03), 1);
    expect(n).toBeLessThanOrEqual(10);
  });
  it('clamps at the bracket end when the target is out of reach', () => {
    const x = solveMonotone(
      (u) => u - 100,
      1,
      0,
      11.5,
      () => 1e-6,
      14,
    );
    expect(x).toBe(11.5);
  });
});

describe('fitAll with planned photons (engine, 90 degrees)', () => {
  it(
    'recovers a perturbed truth within a bounded kernel cost',
    () => {
      // truth: yellow and black perturbed, observations from the engine at 100k photons
      const truth = cloneModel(model);
      truth.filaments[2].mut = truth.filaments[2].mut.map(
        (x) => x * 1.6,
      ) as RGB;
      truth.filaments[3].mut = truth.filaments[3].mut.map(
        (x) => x * 0.7,
      ) as RGB;
      const mt = engineModel(truth);
      const mk = (slots: number[], ratios: number[]): Observation => ({
        slots,
        ratios,
        angle: 90,
        measuredLin: engineRgb(mt, engineObs(mt, slots, ratios), 100000, 3)
          .value,
      });
      const train = [
        mk([2], [1]),
        mk([3], [1]),
        mk([4], [1]),
        mk([2, 4], [0.5, 0.5]),
        mk([2, 4], [0.25, 0.75]),
        mk([2, 3], [0.9, 0.1]),
        mk([2, 3], [0.85, 0.15]),
      ];
      const t0 = Date.now();
      const res = fitAll(model, train, { rounds: 2, mcTarget: 1.3, seed: 5 });
      const secs = (Date.now() - t0) / 1000;
      const mean = (a: number[]) => a.reduce((x, y) => x + y) / a.length;
      console.log(
        'planned fit',
        secs.toFixed(1),
        's, steps',
        res.steps,
        'before',
        mean(res.before).toFixed(2),
        'after',
        mean(res.after).toFixed(2),
      );
      expect(mean(res.after)).toBeLessThan(mean(res.before) / 2);
      expect(mean(res.after)).toBeLessThan(2);
      // cost is measured in kernel steps, not seconds: this fit spends 1.1e8 (6 s); the app's 18 nubs about 7e8 (40 s)
      expect(res.steps!).toBeLessThan(5e8);
    },
    fitTimeoutMs(55.674),
  );
});

describe('fit search from a far start', () => {
  it(
    'Levenberg-Marquardt reaches the optimum where the coordinate search stops short',
    () => {
      const truth = cloneModel(model);
      truth.filaments[2].mut = truth.filaments[2].mut.map((x) => x * 3) as RGB;
      truth.filaments[3].mut = truth.filaments[3].mut.map(
        (x) => x * 0.35,
      ) as RGB;
      const mt = engineModel(truth);
      const mk = (slots: number[], ratios: number[]): Observation => ({
        slots,
        ratios,
        angle: 90,
        measuredLin: engineRgb(mt, engineObs(mt, slots, ratios), 100000, 3)
          .value,
      });
      const train = [
        mk([2], [1]),
        mk([3], [1]),
        mk([4], [1]),
        mk([2, 4], [0.5, 0.5]),
        mk([2, 4], [0.25, 0.75]),
        mk([2, 3], [0.9, 0.1]),
        mk([2, 3], [0.85, 0.15]),
        mk([3, 4], [0.3, 0.7]),
      ];
      const mean = (a: number[]) => a.reduce((x, y) => x + y) / a.length;
      const run = (search: 'coord' | 'lm') =>
        mean(
          fitAll(model, train, { rounds: 2, mcTarget: 1.3, seed: 5, search })
            .after,
        );
      const coord = run('coord');
      const lm = run('lm');
      console.log(
        'far start mean dE00 after: coord',
        coord.toFixed(2),
        'lm',
        lm.toFixed(2),
      );
      expect(lm).toBeLessThan(2);
      expect(lm).toBeLessThan(coord);
    },
    fitTimeoutMs(119.132),
  );
});

describe('the card fit in the app', () => {
  it(
    'fits the 18-nub card of a perturbed truth within the kernel-step and time budget',
    () => {
      const truth = cloneModel(model);
      for (const f of truth.filaments)
        f.mut = f.mut.map((x) => x * 1.25) as RGB;
      const mt = engineModel(truth);
      const obs: Observation[] = planCard([1, 2, 3, 4, 5]).nubs.map((n) => {
        const slots = n.recipe.slots.map((s) => s - 1);
        return {
          slots,
          ratios: [...n.recipe.ratios],
          angle: 90,
          measuredLin: engineRgb(
            mt,
            engineObs(mt, slots, n.recipe.ratios),
            100000,
            3,
          ).value,
        };
      });
      const t0 = Date.now();
      // the app's settings: planned photons, 2 rounds
      const res = fitAll(model, obs, { rounds: 2 });
      const secs = (Date.now() - t0) / 1000;
      const mean = (a: number[]) => a.reduce((x, y) => x + y) / a.length;
      console.log(
        'card fit',
        obs.length,
        'obs',
        secs.toFixed(0),
        's, steps',
        res.steps,
        'target',
        res.mcTarget?.toFixed(2),
        'dE00 mean before',
        mean(res.before).toFixed(2),
        'after',
        mean(res.after).toFixed(2),
      );
      expect(mean(res.after)).toBeLessThan(mean(res.before));
      expect(mean(res.after)).toBeLessThan(2.5);
      // ~9e8 steps = 50 s on one core of the dev box; the bound is 3 minutes on a core 3x slower
      expect(res.steps!).toBeLessThan(3e9);
    },
    fitTimeoutMs(175.824),
  );
});
