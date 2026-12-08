// The joint photometric likelihood on simulated raw windows with known nuisances (tests/helpers/simJointV3.ts).
import { describe, expect, it } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../../color';
import { predictObs } from '../../lightmodel/v2/predict';
import { bakeGeometry } from '../../lightmodel/v2/backing';
import { buildJointWindows } from '../v3/jointWindows';
import {
  anchorWhite,
  cmykwPlan,
  drawTruth,
  priorModel,
} from '../../../../tests/helpers/simObsV3';
import { simulateJoint } from '../../../../tests/helpers/simJointV3';
import { evalRequest } from './evalcore';
import { JointEngine, jointLayout } from './joint';
import { startVector } from './params';
import { fitV2Sync } from './run';

const slow = process.env.SLOW_TESTS ? it : it.skip;
const UNITS = [1, 7, 0, 10, 3, 12];

let cached: ReturnType<typeof build> | undefined;
const setup = () => (cached ??= build());

function build(seed = 3) {
  const plan = cmykwPlan();
  const prior = priorModel();
  const truth = anchorWhite(drawTruth(prior, seed), 4, 6000);
  const sim = simulateJoint({
    plan,
    truth,
    units: UNITS,
    groups: [0, 3],
    seed,
  });
  const jw = buildJointWindows(plan, sim.frames);
  return { plan, prior, truth, sim, jw };
}

function evaluate(
  eng: JointEngine,
  x: Float64Array,
  photons: number,
  grad = true,
) {
  const gen = eng.evaluate(x, photons, 0, grad, true);
  let s = gen.next();
  while (!s.done) s = gen.next(evalRequest(s.value));
  return s.value;
}

describe('joint windows', () => {
  it('has samples, W and K pins in every photo, the bleed regressor, and honours exclusions', () => {
    const { plan, sim, jw } = setup();
    // the units that were not simulated have no reading; nothing else is dropped
    expect(new Set(jw.dropped.map((d) => d.reason))).toEqual(
      new Set(['no reading']),
    );
    const roles = new Set(jw.windows.map((w) => `${w.photoKey}:${w.role}`));
    for (const k of ['F0.0', 'T0.0', 'F1.0', 'T1.0', 'T2.0'])
      for (const r of ['sample', 'W', 'K'])
        expect(roles.has(`${k}:${r}`)).toBe(true);
    // the W pins between units carry how dark their neighbours read
    const wpins = jw.windows.filter(
      (w) => w.role === 'W' && w.feature.startsWith('pin'),
    );
    expect(wpins.some((w) => w.dark && w.dark.some((d) => d > 0.05))).toBe(
      true,
    );
    // raw values are the central window of a pin and the whole window of a sample
    expect(jw.windows.length).toBeGreaterThan(80);
    const ex = buildJointWindows(plan, sim.frames, {
      exclude: [jw.windows[0].id],
    });
    expect(ex.windows.length).toBeLessThan(jw.windows.length);
    expect(ex.dropped.some((d) => /excluded/.test(d.reason))).toBe(true);
  });

  it('drops only lost data: clipped samples and clipped pins, not a glared window', () => {
    const { plan, sim } = setup();
    const m = sim.frames[0].m;
    const sample = m.readings.find((r) => r.id.includes('wall'))!;
    const pin = m.readings.find((r) => r.id.includes('pinMid'))!;
    sample.clipFrac = 0.8;
    pin.clipFrac = 0.2;
    if (pin.central) pin.central.clipFrac = 0.2;
    const glared = m.readings.find((r) => r.id.includes('roofF'))!;
    glared.lin = glared.lin.map((v) => v * 1.5) as RGB;
    const b = buildJointWindows(plan, sim.frames);
    expect(
      b.dropped
        .map((d) => d.reason)
        .filter((r) => r !== 'no reading')
        .sort(),
    ).toEqual(['clipped', 'clipped']);
  });
});

describe('joint evaluation', () => {
  it(
    'at the truth the projection recovers the field and the cost is far below the prior start',
    { timeout: 300_000 },
    () => {
      const { truth, prior, jw } = setup();
      const opts = { windows: jw.windows };
      const lt = jointLayout(
        truth,
        { blackModel: 'patch', free: [0, 1, 2, 3, 4] },
        opts,
      );
      const engT = new JointEngine(truth, lt, opts);
      const xT = startVector(lt);
      const evT = evaluate(engT, xT, 6000);
      const lp = jointLayout(
        prior,
        { blackModel: 'patch', free: [0, 1, 2, 3, 4] },
        opts,
      );
      const engP = new JointEngine(prior, lp, opts);
      const evP = evaluate(engP, startVector(lp), 6000);
      // the field- and offset-corrected windows against the prediction: the truth explains them, the prior does not
      const med = (v: number[]) => [...v].sort((p, q) => p - q)[v.length >> 1];
      expect(med(evT.dE00)).toBeLessThan(3);
      expect(med(evP.dE00)).toBeGreaterThan(1.5 * med(evT.dE00));
      // the wall group of the front photo of piece 0: the field there is gain (0.34, green) x (1 + 0.15 u - 0.1 u^2);
      // the projection recovers the shape relative to the constant
      const nu = evT.diag.nuisance;
      const c0 = nu['field0.1:F0.0:1'];
      expect(c0).toBeGreaterThan(0.3);
      expect(c0).toBeLessThan(0.39);
      expect(nu['field0.u:F0.0:1'] / c0).toBeGreaterThan(0.08);
      expect(nu['field0.u:F0.0:1'] / c0).toBeLessThan(0.22);
      // identifiability: field and black columns have a full-rank Gram; every photo reports it
      for (const [, e] of Object.entries(evT.diag.eig)) {
        expect(e.noSheen[0]).toBeGreaterThan(1e-9 * e.noSheen.at(-1)!);
      }
      expect(Object.keys(evT.diag.eig).length).toBe(5);
      // Jacobian rows: data, ridge, prior, anchor
      expect(evT.r.length).toBe(engT.m);
      expect(evT.J.length).toBe(engT.m * lt.defs.length);
    },
  );
});

describe('joint evaluation with a spline field and discrepancy gains', () => {
  it(
    'adds ridge columns per photo and estimates their variance components by EM',
    { timeout: 300_000 },
    () => {
      const { truth, jw } = setup();
      const opts = {
        windows: jw.windows,
        fieldSpline: { nseg: 6 },
        discrepancy: 0.03,
      };
      const lt = jointLayout(
        truth,
        { blackModel: 'patch', free: [0, 1, 2, 3, 4] },
        opts,
      );
      const eng = new JointEngine(truth, lt, opts);
      expect(eng.estimateRidge).toBe(true);
      const ev = evaluate(eng, startVector(lt), 3000);
      const names = Object.keys(ev.diag.nuisance);
      expect(names.some((k) => k.startsWith('spline0.0:F0.0'))).toBe(true);
      expect(names.some((k) => k.startsWith('disc.'))).toBe(true);
      expect(ev.diag.ridge.get('spline')!.n).toBeGreaterThan(30);
      const med = (v: number[]) => [...v].sort((p, q) => p - q)[v.length >> 1];
      expect(med(ev.dE00)).toBeLessThan(3);
      const sd = eng.updateRidge(ev.diag);
      for (const k of ['spline', 'disc']) {
        expect(sd[k]).toBeGreaterThanOrEqual(1e-3);
        expect(sd[k]).toBeLessThanOrEqual(2);
      }
      // the data are smooth (quadratic field): the spline's random part is estimated small against its start
      expect(sd.spline).toBeLessThan(0.1);
      // the updated sds enter the next evaluation
      expect(eng.groups[0].basis.sd.includes(sd.disc)).toBe(true);
    },
  );
});

describe('joint fit', () => {
  slow(
    'recovers the optics from raw windows with a field, a black level, sheen and a gain per photo',
    { timeout: 3_000_000 },
    () => {
      const { prior, truth, jw } = setup();
      const res = fitV2Sync(prior, [], {
        blackModel: 'patch',
        free: [0, 1, 2, 3, 4],
        photons: 3000,
        maxIter: 8,
        joint: { windows: jw.windows },
      });
      const grid = [90, 30, 'top'] as (number | 'top')[];
      const recipes = [
        { comps: [0, 1], ratios: [0.5, 0.5] },
        { comps: [2, 4], ratios: [0.3, 0.7] },
        { comps: [1, 3], ratios: [0.9, 0.1] },
      ];
      const de = recipes.flatMap((recipe) =>
        grid.map((a) => {
          const g = bakeGeometry(truth, recipe, a);
          const at = (m: typeof truth) =>
            linToLab(
              predictObs(m, recipe, g, { photons: 40000, seed: 99 }).value,
            );
          return deltaE00(at(res.model), at(truth));
        }),
      );
      const med = [...de].sort((a, b) => a - b)[de.length >> 1];
      expect(med).toBeLessThan(4);
      expect(res.joint?.nWindows).toBe(jw.windows.length);
      expect(Object.keys(res.posteriorSd).length).toBeGreaterThan(20);
    },
  );
});
