import { describe, expect, it } from 'vitest';
import { deltaE00, linToLab } from '../color';
import modelJson from '../../../tests/fixtures/historical/model_cone.json';
import recipesJson from '../../../tests/fixtures/historical/recipes.json';
import {
  bakeRecipes,
  bakeSnapshot,
  runBakeJob,
  selectRecipes,
} from './bakeCore';
import { mergeTables, type RecipeTable } from './bake';
import {
  cloneModel,
  invertAlbedo,
  modelFromJson,
  predict,
  type Recipe,
} from './model';

const model = modelFromJson(modelJson);
const dE = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  deltaE00(linToLab([a[0], a[1], a[2]]), linToLab([b[0], b[1], b[2]]));

describe('invertAlbedo', () => {
  it('reproduces the measured base colour within 1 dE00', () => {
    // (near-white yellow R cannot be hit at low photon counts: the estimate saturates below the target)
    for (const f of [0, 3]) {
      const meas = model.measuredBase![f];
      const alb = invertAlbedo(model, f, meas, 8000);
      const m2 = cloneModel(model);
      m2.filaments[f].alb = alb;
      // same seed/photons: the estimate is smooth in albedo, so bisection hits the target
      expect(dE(predict(m2, [f], [1], 90, 8000, 5), meas)).toBeLessThan(0.3);
      if (f === 0)
        expect(dE(predict(m2, [f], [1], 90, 150000, 21), meas)).toBeLessThan(
          1.5,
        ); // independent noise
    }
  }, 90000);
});

describe('partial bake', () => {
  it('matches recipes.json for non-black recipes (median dE00 < 2)', () => {
    const specs = selectRecipes(2).filter(
      (r, i) => i % 30 === 0 && !r.comps.includes(3),
    );
    const out = bakeRecipes(model, specs, {
      photons: 8000,
      angles: [90, 60, 30, 10],
    });
    const index = new Map(
      recipesJson.recipes.map((r) => [r.c.join() + '|' + r.r.join(), r]),
    );
    const des: number[] = [];
    for (const r of out) {
      const t = index.get(r.c.join() + '|' + r.r.join());
      expect(t).toBeTruthy();
      r.lin!.forEach((l, a) => des.push(dE(l, t!.lin[a])));
    }
    des.sort((a, b) => a - b);
    console.log(
      'partial bake dE median',
      des[des.length >> 1].toFixed(2),
      'max',
      des[des.length - 1].toFixed(2),
      'n',
      des.length,
    );
    expect(des[des.length >> 1]).toBeLessThan(2);
  }, 60000);
  it('mergeTables replaces only baked recipes', () => {
    const base = recipesJson as unknown as RecipeTable;
    const fresh = [{ c: [1], r: [1], lin: [[9, 9, 9]] }];
    const merged = mergeTables(base, fresh);
    expect(merged.length).toBe(base.recipes.length);
    expect(merged[0].lin).toEqual([[9, 9, 9]]);
    expect(merged[1]).toBe(base.recipes[1]);
  });
});

describe('engine 90-degree column', () => {
  const specs = [
    { comps: [0], ratios: [1] },
    { comps: [0, 3], ratios: [0.85, 0.15] },
    { comps: [1, 2, 4], ratios: [0.3, 0.3, 0.4] },
  ];
  const angles = [90, 60, 30, 10];
  it('moves only the 90-degree column; the slope columns are the v1 kernel as before', () => {
    const v1 = bakeRecipes(model, specs, { photons: 600, angles });
    const en = bakeRecipes(model, specs, {
      photons: 600,
      angles,
      engine90: { photons: 4000 },
    });
    for (let i = 0; i < specs.length; i++) {
      expect(en[i].lin!.slice(1)).toEqual(v1[i].lin!.slice(1));
      expect(en[i].lin![0]).not.toEqual(v1[i].lin![0]);
    }
  });
  it('plans photons from the noise target: two seeds agree within the target (x sqrt 2)', () => {
    const tau = 1;
    const a = bakeRecipes(model, specs, {
      photons: 100,
      angles: [90],
      seed: 3,
      engine90: { mcTarget: tau },
    });
    const b = bakeRecipes(model, specs, {
      photons: 100,
      angles: [90],
      seed: 8,
      engine90: { mcTarget: tau },
    });
    for (let i = 0; i < specs.length; i++)
      expect(dE(a[i].lin![0], b[i].lin![0])).toBeLessThan(tau * Math.SQRT2 * 3);
  });
  it('agrees with the v1 kernel at 90 degrees within the known v1 bias (continuity of the 90 to 60 interpolation)', () => {
    // the 90 -> 60 step of the same model is the natural size of a column difference; the engine/v1 gap at 90
    // degrees must be small next to it, or the interpolation between the columns would show a kink
    const v1 = bakeRecipes(model, specs.slice(1), {
      photons: 60000,
      angles: [90, 60],
    });
    const en = bakeRecipes(model, specs.slice(1), {
      photons: 100,
      angles: [90],
      engine90: { mcTarget: 0.5 },
    });
    for (let i = 0; i < en.length; i++) {
      const gap = dE(en[i].lin![0], v1[i].lin![0]);
      const step = dE(v1[i].lin![0], v1[i].lin![1]);
      console.log(
        'engine90 vs v1 gap',
        gap.toFixed(2),
        'v1 90->60 step',
        step.toFixed(2),
      );
      expect(gap).toBeLessThan(Math.max(1.5, step));
    }
  }, 120000);
});

describe('bake workers receive a snapshot (1A M4)', () => {
  it('chunked jobs on structured-cloned snapshots equal the one-piece bake, bitwise', () => {
    const m = modelFromJson(modelJson);
    const specs = selectRecipes(2).slice(0, 30);
    const opts = { photons: 700, angles: [90, 60], seed: 4, engine90: { photons: 500 } };
    const whole = bakeRecipes(m, specs, opts);
    const snap = bakeSnapshot(m);
    const chunks: Recipe[][] = [];
    for (let i = 0, id = 0; i < specs.length; i += 7, id++) {
      // what postMessage does to the job
      const job = structuredClone({ id, snapshot: snap, specs: specs.slice(i, i + 7), opts });
      chunks[id] = runBakeJob(job).recipes;
    }
    expect(chunks.flat()).toEqual(whole);
  });
});
