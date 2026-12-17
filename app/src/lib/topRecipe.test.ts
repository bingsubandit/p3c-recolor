// Stage 3B top recipe, flag on and off. The flag-on numbers are the adding-doubling predictions of the design note
// (project/research/s3b-tops-design-2026-12-17.md, job targets): top of R and of the restricted S against R's wall.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { BUILTIN_SET, modelFromSet } from './filaments';
import { ESTIMATE_SEED } from './genericOptics';
import { BAKE_TARGET_DE00 } from './lightmodel/photonBudget';
import {
  basePredictedLin,
  predictedLin,
  recipeKey,
  resetTable,
  setTopColumn,
  setTopRecipe,
  table,
  topColumnReady,
  topRecipeFor,
} from './optimizer';
import { bakeTopColumn, flatTopModel } from './topRecipe';
import type { Recipe } from './types';

const R = (parts: [number, number][]): Recipe => ({
  slots: parts.map((p) => p[0]),
  ratios: parts.map((p) => p[1]),
});

// label, R, S, dE00(AD top of R, wall of R), dE00(AD top of S, wall of R): job_predictions_draft.json
const TARGETS: [string, Recipe, Recipe, number, number][] = [
  [
    'C40M25K35',
    R([
      [1, 0.4],
      [2, 0.25],
      [4, 0.35],
    ]),
    R([
      [1, 0.7],
      [2, 0.15],
      [4, 0.15],
    ]),
    8.8364,
    2.8519,
  ],
  [
    'C20M15W65',
    R([
      [1, 0.2],
      [2, 0.15],
      [5, 0.65],
    ]),
    R([
      [1, 0.4],
      [2, 0.2],
      [5, 0.4],
    ]),
    7.1981,
    1.7746,
  ],
  [
    'C35M35Y30',
    R([
      [1, 0.35],
      [2, 0.35],
      [3, 0.3],
    ]),
    R([
      [1, 0.55],
      [2, 0.3],
      [3, 0.15],
    ]),
    12.3271,
    2.7106,
  ],
  [
    'C20M80',
    R([
      [1, 0.2],
      [2, 0.8],
    ]),
    R([
      [1, 0.3],
      [2, 0.7],
    ]),
    3.1061,
    1.5599,
  ],
];

afterEach(() => {
  setTopRecipe(false);
  setTopColumn(null);
  resetTable();
});

describe('top recipe, flag off (default)', () => {
  it('chooses nothing and leaves every prediction as it was', () => {
    const [, r] = TARGETS[0];
    const before = [10, 20, 29.9, 30, 60, 90].map((a) => predictedLin(r, a));
    expect(topRecipeFor(r)).toBeUndefined();
    // a column alone changes nothing while the flag is off
    setTopColumn(new Map());
    const after = [10, 20, 29.9, 30, 60, 90].map((a) => predictedLin(r, a));
    expect(after).toEqual(before);
    expect(topColumnReady()).toBe(false);
  });
});

describe('top recipe, flag on', () => {
  let col: Map<string, [number, number, number]>;
  beforeAll(() => {
    const v1 = modelFromSet(BUILTIN_SET, {
      kernel: 'engine',
      mcTarget: BAKE_TARGET_DE00,
      seed: ESTIMATE_SEED,
    });
    col = bakeTopColumn(flatTopModel(v1), table.recipes) as typeof col;
  }, 600_000);

  it('reproduces the predicted AD tops of the design note and picks its S', () => {
    setTopColumn(col);
    setTopRecipe(true);
    expect(topColumnReady()).toBe(true);
    for (const [label, r, s, deR, deS] of TARGETS) {
      const c = topRecipeFor(r)!;
      expect(recipeKey(c.recipe), label).toBe(recipeKey(s));
      expect(Math.abs(c.deR - deR), label + ' R').toBeLessThan(0.3);
      expect(Math.abs(c.de - deS), label + ' S').toBeLessThan(0.3);
      expect(c.de).toBeLessThanOrEqual(c.deR);
    }
  });

  it('S uses only the filaments of R plus white', () => {
    setTopColumn(col);
    setTopRecipe(true);
    for (const [, r] of TARGETS) {
      const allowed = new Set([...r.slots, 5]);
      expect(topRecipeFor(r)!.recipe.slots.every((s) => allowed.has(s))).toBe(
        true,
      );
    }
  });

  it('predicts faces flatter than 30 deg with the top of S and leaves the rest alone', () => {
    const [, r, s] = TARGETS[0];
    const off = [30, 45, 60, 90].map((a) => predictedLin(r, a));
    const offFlat = predictedLin(r, 10);
    setTopColumn(col);
    setTopRecipe(true);
    expect([30, 45, 60, 90].map((a) => predictedLin(r, a))).toEqual(off);
    const on = predictedLin(r, 10);
    expect(on).not.toEqual(offFlat);
    expect(on).toEqual(col.get(recipeKey(s)));
    expect(predictedLin(r, 29.9)).toEqual(on);
    expect(basePredictedLin(r, 10)).toEqual(on);
  });
});
