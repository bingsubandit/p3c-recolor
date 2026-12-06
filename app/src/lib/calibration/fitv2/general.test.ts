import { describe, expect, it } from 'vitest';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../../../../tests/helpers/simObsV3';
import { predictObs } from '../../lightmodel/v2/predict';
import type { ModelV2 } from '../../lightmodel/v2/types';
import { buildLayout, modelAt, startVector } from './params';
import { fitV2Sync, runFitV2 } from './run';

// General-model terms in the fit: deposit d (shared or per filament), rLayer, rLoop. Frozen by default.

const withGeneral = (m: ModelV2): ModelV2 => ({
  ...m,
  deposit: 0.02,
  rLayer: 0.25,
  rLoop: 0.2,
});

describe('general terms: frozen by default', () => {
  const prior = priorModel();
  const sim = simulateObs({
    truth: anchorWhite(drawTruth(prior, 3), 4, 6000),
    units: [1, 0, 10],
    groups: [0],
    photons: 2000,
  });
  it('the layout has no general parameter unless asked', () => {
    const lay = buildLayout(prior, sim.obs, { blackModel: 'patch', raw: {} });
    expect(lay.defs.some((d) => d.kind === 'general')).toBe(false);
    expect(lay.general).toEqual({});
    const lay2 = buildLayout(prior, sim.obs, {
      blackModel: 'patch',
      raw: {},
      general: {},
    });
    expect(lay2.defs.map((d) => d.key)).toEqual(lay.defs.map((d) => d.key));
  });
  it('a fit with general: {} equals one without it, bit for bit', () => {
    const o = {
      free: [0],
      blackModel: 'patch' as const,
      raw: { F: true, T: true },
      photons: 400,
      maxIter: 2,
    };
    const a = fitV2Sync(prior, sim.obs, o);
    const b = fitV2Sync(prior, sim.obs, { ...o, general: {} });
    expect(b.model).toEqual(a.model);
    expect(b.cost).toBe(a.cost);
    expect(a.model.deposit).toBeUndefined();
    expect(a.model.rLayer).toBeUndefined();
  });
  it('predictObs gradients keep their keys without opts.general', () => {
    const o = sim.obs.find((x) => x.recipe.comps.length > 1) ?? sim.obs[0];
    const p = predictObs(prior, o.recipe, o.geometry, {
      photons: 300,
      seed: 1,
      grad: true,
    });
    const keys = Object.keys(p.grad![0]);
    expect(keys.some((k) => /deposit|rLayer|rLoop/.test(k))).toBe(false);
  });
});

describe('general terms: layout, model and Jacobian columns', () => {
  const prior = priorModel();
  const truth = withGeneral(anchorWhite(drawTruth(prior, 3), 4, 6000));
  const sim = simulateObs({
    truth,
    units: [10, 12, 3],
    groups: [0],
    photons: 2000,
  });
  const m0 = { ...truth, deposit: 0.015, rLayer: 0.15, rLoop: 0.1 };
  it('keys, bounds, start values and modelAt', () => {
    const lay = buildLayout(m0, sim.obs, {
      blackModel: 'patch',
      raw: {},
      free: [0, 3],
      general: { deposit: 'perFilament', rLayer: true, rLoop: true },
    });
    const g = lay.defs.filter((d) => d.kind === 'general');
    expect(g.map((d) => d.key)).toEqual([
      'deposit:0',
      'deposit:3',
      'rLayer',
      'rLoop',
    ]);
    expect(g.map((d) => [d.ulo, d.uhi])).toEqual([
      [0, 0.05],
      [0, 0.05],
      [0.005, 0.5],
      [0.005, 0.5],
    ]);
    const x = startVector(lay);
    const m = modelAt(m0, lay, x);
    // the model's shared 0.015 fills every filament; the free ones start from it
    expect(m.deposit).toEqual([0.015, 0.015, 0.015, 0.015, 0.015]);
    expect(m.rLayer).toBeCloseTo(0.15, 12);
    expect(m.rLoop).toBeCloseTo(0.1, 12);
    const sh = buildLayout(m0, sim.obs, {
      blackModel: 'patch',
      raw: {},
      general: { deposit: 'shared' },
    });
    expect(modelAt(m0, sh, startVector(sh)).deposit).toBe(0.015);
  });
  it(
    'predictObs gradients of deposit, rLayer and rLoop match common-random-number differences',
    { timeout: 300_000 },
    () => {
      const wall = sim.obs.find(
        (o) => o.recipe.comps.length > 1 && o.geometry.mode !== 'top',
      )!;
      const top = sim.obs.find(
        (o) => o.recipe.comps.length > 1 && o.geometry.mode === 'top',
      );
      for (const o of [wall, ...(top ? [top] : [])]) {
        const opts = { photons: 30000, seed: 4 };
        const g = predictObs(m0, o.recipe, o.geometry, {
          ...opts,
          grad: true,
          general: {
            deposit: 'shared',
            rLayer: true,
            rLoop: true,
          },
        });
        const at = (m: ModelV2) =>
          predictObs(m, o.recipe, o.geometry, opts).value;
        const fd = (patch: Partial<ModelV2>, h: number, key: string) => {
          const lo = at({ ...m0, [key]: (m0 as never)[key] - h, ...patch });
          const hi = at({ ...m0, [key]: (m0 as never)[key] + h, ...patch });
          return [0, 1, 2].map((c) => (hi[c] - lo[c]) / (2 * h));
        };
        const check = (key: 'deposit' | 'rLayer' | 'rLoop', h: number) => {
          const f = fd({}, h, key);
          const an = [0, 1, 2].map((c) => g.grad![c][key]);
          let dot = 0;
          let na = 0;
          let nf = 0;
          for (let c = 0; c < 3; c++) {
            dot += an[c] * f[c];
            na += an[c] ** 2;
            nf += f[c] ** 2;
          }
          // same sign and magnitude within the Monte Carlo noise of a score-function / difference pair
          expect(dot, key).toBeGreaterThan(0);
          expect(Math.sqrt(na / nf), key).toBeGreaterThan(0.5);
          expect(Math.sqrt(na / nf), key).toBeLessThan(2);
        };
        check('deposit', 0.004);
        check('rLayer', 0.08);
        // a face has loop planes; a top (loop planes only in its lateral direction) also, but weakly
        if (o.geometry.mode !== 'top') check('rLoop', 0.08);
      }
    },
  );
});

describe('general terms: recovery from a synthetic truth (slow)', () => {
  // Minutes of kernel time: runs with SLOW_TESTS; the full-size recovery is app/sims/general_terms_recovery.sim.ts
  const slow = process.env.SLOW_TESTS ? it : it.skip;
  slow(
    'a truth with d > 0, rLayer > 0 and rLoop > 0 is recovered within noise',
    { timeout: 900_000 },
    async () => {
      const prior = priorModel();
      const truth = withGeneral(anchorWhite(drawTruth(prior, 5), 4, 6000));
      const sim = simulateObs({
        truth,
        units: [10, 12, 3, 2],
        groups: [0, 3],
        photons: 3000,
        noise: 0.003,
      });
      // start from the truth's optics with the general terms at 0 and fit only those three
      const start: ModelV2 = { ...truth };
      delete start.deposit;
      delete start.rLayer;
      delete start.rLoop;
      const res = await runFitV2(start, sim.obs, {
        free: [],
        blackModel: 'patch',
        raw: { F: true, T: true },
        photons: 3000,
        maxIter: 12,
        workers: 4,
        general: { deposit: 'shared', rLayer: true, rLoop: true },
      });
      const p = res.params!;
      const sd = res.posteriorSd;
      // within 3 posterior sd, with a floor for the Monte Carlo noise of 3000-photon fits
      expect(Math.abs(p.deposit - 0.02)).toBeLessThan(
        Math.max(3 * sd.deposit, 0.006),
      );
      expect(Math.abs(p.rLayer - 0.25)).toBeLessThan(
        Math.max(3 * sd.rLayer, 0.08),
      );
      expect(Math.abs(p.rLoop - 0.2)).toBeLessThan(
        Math.max(3 * sd.rLoop, 0.12),
      );
    },
  );
});
