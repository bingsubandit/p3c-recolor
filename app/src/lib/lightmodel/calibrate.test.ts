import { describe, expect, it } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../color';
import modelJson from '../../../tests/fixtures/historical/model_cone.json';
import {
  fitAll,
  fitFilament,
  solveMonotone,
  type Observation,
} from './calibrate';
import { planCard } from '../calibration/card';
import { engineModel, engineObs, engineRgb } from './engine';
import { cloneModel, modelFromJson, predict, type Model } from './model';

const model = modelFromJson(modelJson);
const dE = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  deltaE00(linToLab([a[0], a[1], a[2]]), linToLab([b[0], b[1], b[2]]));

describe('fitFilament', () => {
  // the old coordinate search at 4000 photons, and the default Levenberg-Marquardt search (which fits the Monte Carlo
  // noise of 4000 photons more tightly, so it gets 3x the photons here; planned photons need no such choice)
  it.each([
    ['coord', 4000],
    ['lm', 12000],
    ['lmmap', 12000],
    ['lmeb', 12000],
  ] as const)(
    'recovers a perturbed yellow from synthetic observations (%s search, %i photons)',
    (search, photons) => {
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
        search,
        ...(search === 'lmeb' ? { alpha: [2.08, 2.08, 2.08] } : {}),
        photons,
        invertIters: 14,
        rounds: 2,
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
    120000,
  );
});

describe('lmmap prior', () => {
  it('a very tight prior keeps mu_t at the starting estimate; the default prior does not', () => {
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
  }, 120000);
});

describe('lmeb prior', () => {
  it('a very strong prior keeps mu_t at the starting estimate; a weak one does not; the evidence is reported', () => {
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
  }, 180000);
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
  it('leaves the fit untouched and reports the Gauss-Newton information of the accepted point', () => {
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
    expect(Array.from(lap.optics!.mut)).toEqual(Array.from(plain.optics!.mut));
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
  }, 180000);
});

describe('S3 v2 fit options', () => {
  it('pin holds a parameter, lmTolSeeds measures the objective noise and the tolerance stop is reported', () => {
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
  }, 300000);
});

describe('freePairs (S5 v2, D-c): the fit frees (filament, channel) pairs', () => {
  it('only the listed pairs move; the other channels of the same filament and every other filament keep their mu_t', () => {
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
  }, 120000);
  it('without freePairs the whole filament is free (unchanged behaviour)', () => {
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
  }, 120000);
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
  it('recovers a perturbed truth within a bounded kernel cost', () => {
    // truth: yellow and black perturbed, observations from the engine at 100k photons
    const truth = cloneModel(model);
    truth.filaments[2].mut = truth.filaments[2].mut.map((x) => x * 1.6) as RGB;
    truth.filaments[3].mut = truth.filaments[3].mut.map((x) => x * 0.7) as RGB;
    const mt = engineModel(truth);
    const mk = (slots: number[], ratios: number[]): Observation => ({
      slots,
      ratios,
      angle: 90,
      measuredLin: engineRgb(mt, engineObs(mt, slots, ratios), 100000, 3).value,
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
  }, 300000);
});

describe('fit search from a far start', () => {
  it('Levenberg-Marquardt reaches the optimum where the coordinate search stops short', () => {
    const truth = cloneModel(model);
    truth.filaments[2].mut = truth.filaments[2].mut.map((x) => x * 3) as RGB;
    truth.filaments[3].mut = truth.filaments[3].mut.map((x) => x * 0.35) as RGB;
    const mt = engineModel(truth);
    const mk = (slots: number[], ratios: number[]): Observation => ({
      slots,
      ratios,
      angle: 90,
      measuredLin: engineRgb(mt, engineObs(mt, slots, ratios), 100000, 3).value,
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
  }, 300000);
});

describe('the card fit in the app', () => {
  it('fits the 18-nub card of a perturbed truth within the kernel-step and time budget', () => {
    const truth = cloneModel(model);
    for (const f of truth.filaments) f.mut = f.mut.map((x) => x * 1.25) as RGB;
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
  }, 300000);
});
