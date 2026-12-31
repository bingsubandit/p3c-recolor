import { describe, expect, it } from 'vitest';
import { deltaE00, linToLab } from '../color';
import modelJson from '../../../tests/fixtures/historical/model_cone.json';
import recipesJson from '../../../tests/fixtures/historical/recipes.json';
import ref from '../../../../reference/mc/reference_outputs.json';
import { enumerateRecipes, modelFromJson, predict } from './model';

const model = modelFromJson(modelJson);
const dE = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  deltaE00(linToLab([a[0], a[1], a[2]]), linToLab([b[0], b[1], b[2]]));

describe('recipe enumeration', () => {
  it('matches bake_cone.py (commit 68a8b26e) counts and the shipped table', () => {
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
  it('treats black like any other filament (no black-specific scaling)', () => {
    // slot 4 gets black's optics: the same recipe with black at slot 3 or at slot 4 (same stack order)
    // must give the identical colour. With a black-only dose rule, only slot 3 would be boosted.
    const m = modelFromJson(modelJson);
    m.filaments[4] = { ...m.filaments[3] };
    for (const k of [0.02, 0.2]) {
      const a = predict(m, [2, 3], [1 - k, k], 90, 20000, 5);
      const b = predict(m, [2, 4], [1 - k, k], 90, 20000, 5);
      expect(b).toEqual(a);
    }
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
