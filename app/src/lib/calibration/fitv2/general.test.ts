import { describe, expect, it } from 'vitest';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../../../../tests/helpers/simObsV3';
import { predictObs } from '../../lightmodel/v2/predict';
import type { ModelV2 } from '../../lightmodel/v2/types';
import { Engine } from './engine';
import { evalRequest } from './evalcore';
import { buildLayout, modelAt, startVector } from './params';
import { fitV2Sync } from './run';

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
    units: [1, 0, 10, 12, 3],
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
      [0, 0.5],
      [0, 0.5],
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
  it('Jacobian columns of deposit, rLayer and rLoop match finite differences', () => {
    const lay = buildLayout(m0, sim.obs, {
      blackModel: 'patch',
      raw: { F: true, T: true },
      free: [],
      general: { deposit: 'shared', rLayer: true, rLoop: true },
    });
    const eng = new Engine(m0, sim.obs, lay);
    const run = (x: Float64Array, grad: boolean) => {
      const g = eng.evaluate(x, 12000, 0, grad);
      const s = g.next();
      if (s.done) throw new Error('no request');
      const r = g.next(evalRequest(s.value));
      if (!r.done) throw new Error('unexpected request');
      return r.value;
    };
    const x0 = startVector(lay);
    const base = run(x0, true);
    const n = lay.defs.length;
    // rLoop: the score-function derivative sums over every loop crossing and is the noisiest column
    for (const [key, h, minCorr] of [
      ['deposit', 0.004, 0.8],
      ['rLayer', 0.08, 0.8],
      ['rLoop', 0.08, 0.5],
    ] as const) {
      const j = lay.index.get(key)!;
      const a = Float64Array.from(x0);
      const b = Float64Array.from(x0);
      a[j] += h;
      b[j] -= h;
      const ra = run(a, false).r;
      const rb = run(b, false).r;
      let dot = 0;
      let na = 0;
      let nf = 0;
      for (let i = 0; i < base.r.length; i++) {
        const fd = (ra[i] - rb[i]) / (2 * h);
        const an = base.J[i * n + j];
        dot += an * fd;
        na += an * an;
        nf += fd * fd;
      }
      expect(nf, key).toBeGreaterThan(0);
      expect(dot / Math.sqrt(na * nf), key).toBeGreaterThan(minCorr);
    }
  });
});

describe('general terms: recovery from a synthetic truth', () => {
  it(
    'a truth with d > 0, rLayer > 0 and rLoop > 0 is recovered within noise',
    { timeout: 900_000 },
    () => {
      const prior = priorModel();
      const truth = withGeneral(anchorWhite(drawTruth(prior, 5), 4, 6000));
      const sim = simulateObs({
        truth,
        units: [1, 7, 0, 10, 3, 12, 2, 13, 14],
        groups: [0, 3],
        photons: 20000,
        noise: 0.003,
      });
      // start from the truth's optics with the general terms at 0 and fit only those three
      const start: ModelV2 = { ...truth };
      delete start.deposit;
      delete start.rLayer;
      delete start.rLoop;
      const res = fitV2Sync(start, sim.obs, {
        free: [],
        blackModel: 'patch',
        raw: { F: true, T: true },
        photons: 12000,
        maxIter: 12,
        general: { deposit: 'shared', rLayer: true, rLoop: true },
      });
      const p = res.params!;
      console.log(
        'recovery',
        JSON.stringify({
          deposit: p.deposit,
          rLayer: p.rLayer,
          rLoop: p.rLoop,
          sd: [
            res.posteriorSd.deposit,
            res.posteriorSd.rLayer,
            res.posteriorSd.rLoop,
          ],
          iterations: res.iterations,
          cost: res.cost,
        }),
      );
      expect(Math.abs(p.deposit - 0.02)).toBeLessThan(
        Math.max(3 * res.posteriorSd.deposit, 0.005),
      );
      expect(Math.abs(p.rLayer - 0.25)).toBeLessThan(
        Math.max(3 * res.posteriorSd.rLayer, 0.08),
      );
      expect(Math.abs(p.rLoop - 0.2)).toBeLessThan(
        Math.max(3 * res.posteriorSd.rLoop, 0.08),
      );
    },
  );
});
