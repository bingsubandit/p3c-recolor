// Stage 3B top recipe, flag on and off. The flag-on numbers are the adding-doubling predictions of the design note
// (project/research/s3b-tops-design-2026-12-17.md, job targets): top of R and of the restricted S against R's wall.
// these tests are about the old built-in spools: their set and its shipped table
import '../../tests/helpers/oldTable';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  basePredictedLin,
  predictedLin,
  slopeMixesFor,
  predictedLinPainted,
  predictedLinRegular,
  predictedLinTop,
  setSlopeColumn,
  recipeKey,
  resetTable,
  setTopColumn,
  topColumnReady,
  topMissing,
  topRecipeFor,
} from './optimizer';
import { ensureTopRecipes, shippedTopColumn } from './topRecipe';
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
  setTopColumn(null);
  setSlopeColumn(null);
  resetTable();
});

describe('top recipe without flat-top values', () => {
  it('chooses nothing and leaves every prediction as it was', () => {
    const [, r] = TARGETS[0];
    const before = [10, 20, 29.9, 30, 60, 90].map((a) => predictedLin(r, a));
    expect(topRecipeFor(r)).toBeUndefined();
    setTopColumn(new Map());
    expect(topRecipeFor(r)).toBeUndefined();
    const after = [10, 20, 29.9, 30, 60, 90].map((a) => predictedLin(r, a));
    expect(after).toEqual(before);
    expect(topColumnReady()).toBe(false);
  });

  it('chooses nothing until every candidate has a value', () => {
    const [, r] = TARGETS[0];
    const col = shippedTopColumn()!;
    const some = new Map([...col].filter(([k]) => k === recipeKey(r)));
    setTopColumn(some);
    expect(topMissing(r).length).toBeGreaterThan(0);
    expect(topRecipeFor(r)).toBeUndefined();
  });
});

describe('top recipe', () => {
  let col: ReadonlyMap<string, [number, number, number]>;
  beforeAll(() => {
    col = shippedTopColumn() as typeof col;
  });

  it('reproduces the predicted AD tops of the design note and picks its S', () => {
    setTopColumn(col);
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
    for (const [, r] of TARGETS) {
      const allowed = new Set([...r.slots, 5]);
      expect(topRecipeFor(r)!.recipe.slots.every((s) => allowed.has(s))).toBe(
        true,
      );
    }
  });

  it('predicts flat faces with S and, without a slope column, leaves the rest alone', () => {
    const [, r, s] = TARGETS[0];
    const off = [11.25, 45, 60, 90].map((a) => predictedLin(r, a));
    const offFlat = predictedLin(r, 0);
    setTopColumn(col);
    expect([11.25, 45, 60, 90].map((a) => predictedLin(r, a))).toEqual(off);
    const on = predictedLin(r, 0);
    expect(on).not.toEqual(offFlat);
    expect(on).toEqual(col.get(recipeKey(s)));
    expect(predictedLin(r, 11.1)).toEqual(predictedLinTop(r, 11.1));
    expect(predictedLin(r, 11.1)).not.toEqual(predictedLinRegular(r, 11.1));
    expect(predictedLin(r, 11.25)).toEqual(predictedLinRegular(r, 11.25));
    expect(basePredictedLin(r, 10)).toEqual(predictedLin(r, 10));
  });

  it('ensureTopRecipes installs the columns of the shipped table', async () => {
    await ensureTopRecipes([TARGETS[0][1]]);
    expect(topColumnReady()).toBe(true);
    expect(topRecipeFor(TARGETS[0][1])).toBeDefined();
    const r = TARGETS[0][1];
    const mixes = slopeMixesFor(r)!;
    expect(predictedLin(r, 45)).toEqual(
      predictedLinPainted(mixes[2].recipe, 45),
    );
    expect(predictedLin(r, 78.75)).toEqual(predictedLinRegular(r, 78.75));
  });
});
