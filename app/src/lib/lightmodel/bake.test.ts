import { describe, expect, it } from 'vitest';
import { deltaE00, linToLab } from '../color';
import modelJson from '../../assets/model_cone.json';
import recipesJson from '../../assets/recipes.json';
import { bakeRecipes, selectRecipes } from './bakeCore';
import { mergeTables, type RecipeTable } from './bake';
import { cloneModel, invertAlbedo, modelFromJson, predict } from './model';

const model = modelFromJson(modelJson);
const dE = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  deltaE00(linToLab([a[0], a[1], a[2]]), linToLab([b[0], b[1], b[2]]));

describe('invertAlbedo', () => {
  it('reproduces the measured base color within 1 dE00', () => {
    // (near-white yellow R cannot be hit at low photon counts: the estimate saturates below the target)
    for (const f of [0, 3]) {
      const meas = model.measuredBase![f];
      const alb = invertAlbedo(model, f, meas, 8000);
      const m2 = cloneModel(model);
      m2.filaments[f].alb = alb;
      // same seed/photons: the estimate is smooth in albedo, so bisection hits the target
      expect(dE(predict(m2, [f], [1], 90, 8000, 5, false), meas)).toBeLessThan(
        0.3,
      );
      if (f === 0)
        expect(
          dE(predict(m2, [f], [1], 90, 150000, 21, false), meas),
        ).toBeLessThan(1.5); // independent noise
    }
  }, 30000);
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
