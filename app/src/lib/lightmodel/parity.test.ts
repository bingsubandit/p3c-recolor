import { describe, expect, it } from 'vitest';
import { deltaE00, linToLab } from '../color';
import modelJson from '../../assets/model_cone.json';
import recipesJson from '../../assets/recipes.json';
import ref from '../../../../reference/mc/reference_outputs.json';
import {
  effectiveRatios,
  enumerateRecipes,
  modelFromJson,
  predict,
} from './model';

const model = modelFromJson(modelJson);
const dE = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  deltaE00(linToLab([a[0], a[1], a[2]]), linToLab([b[0], b[1], b[2]]));

describe('recipe enumeration', () => {
  it('matches bake_cone.py counts and the shipped table', () => {
    const all = enumerateRecipes();
    expect(all.length).toBe(1905);
    expect(all.length).toBe(recipesJson.recipes.length);
    for (const i of [0, 4, 5, 200, 1000, 1904]) {
      expect(all[i].comps.map((x) => x + 1)).toEqual(recipesJson.recipes[i].c);
      all[i].ratios.forEach((r, k) =>
        expect(r).toBeCloseTo(recipesJson.recipes[i].r[k], 4),
      );
    }
  });
  it('black patch', () => {
    expect(effectiveRatios([2, 3], [0.8, 0.2])[1]).toBeCloseTo(0.6);
    expect(effectiveRatios([3, 4], [0.2, 0.8])).toEqual([0.2, 0.8]);
    expect(effectiveRatios([2, 3], [0.98, 0.02])[1]).toBeCloseTo(0.15);
  });
});

describe('parity with Python reference_outputs.json', () => {
  // The Python values are themselves 2x40000-photon MC estimates; dark and near-white colors
  // amplify that noise in dE00 (the white case varies by +-2 dE00 between Python seeds).
  ref.cases.forEach((c, i) => {
    it(`case ${i} slots ${c.slots0} @${c.angle}`, () => {
      const dark = c.slots0.includes(3);
      const white = c.slots0.length === 1 && c.slots0[0] === 4;
      const p = predict(
        model,
        c.slots0,
        c.ratios,
        c.angle,
        dark ? 600000 : white ? 60000 : 50000,
        3,
        false,
      );
      const d = dE(p, c.lin);
      console.log(
        'parity case',
        i,
        c.slots0.join(),
        c.angle,
        'dE00',
        d.toFixed(2),
      );
      expect(d).toBeLessThan(dark || white ? 4.5 : 2.0);
    });
  });
});
