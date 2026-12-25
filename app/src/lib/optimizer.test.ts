import { afterEach, describe, expect, it } from 'vitest';
import { linToHex } from './color';
import {
  DEFAULT_LAYER_HEIGHT_MM,
  MIN_SUBLAYER_MM,
  candidateRecipes,
  minFractionAt,
  optimizeAll,
  mixesBlackWithColour,
  optimizeColor,
  predictedLin,
  predictedLinRegular,
  recipeFeasible,
  resetTable,
  setPrintProcess,
  setTable,
  type Table,
  snapRatios,
  table,
  toDisplayHex,
} from './optimizer';

describe('optimizer', () => {
  it('picks the entry whose colour equals the target (penalty 0)', () => {
    // a recipe the minimum sub-layer rule allows (the first 3-color one has a 5% component)
    const t = table.recipes.find(
      (r) =>
        r.c.length === 3 &&
        !r.c.includes(4) &&
        recipeFeasible({ slots: r.c, ratios: r.r }),
    )!;
    const hex = toDisplayHex(t.lin[0] as [number, number, number]);
    const res = optimizeColor(hex, { simplicityPenalty: 0 });
    expect(res.best.de).toBeLessThan(0.5);
    expect(res.best.previewHex).toBe(hex);
  });
  it('treats black as an ordinary filament: black+colour mixes are candidates and can win', () => {
    const kColour = (r: { slots: number[] }) =>
      r.slots.includes(4) && r.slots.some((s) => s <= 3);
    expect(candidateRecipes().some((c) => kColour(c.recipe))).toBe(true);
    const navy = optimizeColor('#1F2A55');
    expect(navy.alternatives.some((a) => kColour(a.recipe))).toBe(true);
    expect(
      candidateRecipes().every(
        (c) => mixesBlackWithColour(c.recipe) === kColour(c.recipe),
      ),
    ).toBe(true);
    const k = table.recipes.find((r) => r.c.length === 1 && r.c[0] === 4)!;
    expect(
      optimizeColor(linToHex(k.lin[0] as [number, number, number])).best.recipe
        .slots,
    ).toEqual([4]);
  });
  it('mixesBlackWithColour flags only black+colour recipes, not grays', () => {
    expect(mixesBlackWithColour({ slots: [4, 5], ratios: [0.5, 0.5] })).toBe(
      false,
    );
    expect(mixesBlackWithColour({ slots: [4], ratios: [1] })).toBe(false);
    const k = candidateRecipes().find(
      (c) => c.recipe.slots.includes(4) && c.recipe.slots.some((s) => s <= 3),
    )!;
    expect(mixesBlackWithColour(k.recipe)).toBe(true);
  });
  it('ignores the removed black-rule params (old callers) without changing results', () => {
    const old = { blackInColors: false, maxBlack: 0.05 } as never;
    expect(optimizeColor('#1F2A55', old).best.recipe).toEqual(
      optimizeColor('#1F2A55').best.recipe,
    );
  });
  it('interpolates and clamps angles', () => {
    const r = { slots: [3], ratios: [1] };
    expect(predictedLin(r, 120)).toEqual(predictedLin(r, 90));
    expect(predictedLin(r, 0)).toEqual(predictedLin(r, 10));
    const mid = predictedLin(r, 75);
    expect(mid[0]).toBeGreaterThan(
      Math.min(predictedLin(r, 90)[0], predictedLin(r, 60)[0]) - 1e-9,
    );
  });
  it('flags out of reach and returns 12 alternatives', () => {
    const [a] = optimizeAll([{ sourceExtruder: 1, hex: '#00FF00' }]);
    expect(a.de).toBeGreaterThan(0);
    expect(optimizeColor('#808080').alternatives.length).toBe(12);
  });
});

describe('top_lin', () => {
  afterEach(() => resetTable());
  const withTop = (top: number[]): Table => ({
    ...table,
    recipes: table.recipes.map((r) => ({ ...r, top_lin: top })),
  });
  it('v1 table: no top_lin leaves every angle unchanged', () => {
    const r = { slots: [1], ratios: [1] };
    const before = [5, 10, 20, 30, 60, 90].map((a) => predictedLin(r, a));
    setTable({ ...table });
    expect([5, 10, 20, 30, 60, 90].map((a) => predictedLin(r, a))).toEqual(
      before,
    );
  });
  it('uses top_lin for horizontal faces, blends to the wall, walls unchanged', () => {
    const r = { slots: [1], ratios: [1] };
    const wall = predictedLin(r, 90);
    const legacyTop = predictedLin(r, 5);
    const legacy11 = predictedLin(r, 11);
    const top = [0.123, 0.234, 0.345];
    setTable(withTop(top));
    expect(predictedLin(r, 5)).toEqual(top);
    expect(predictedLin(r, 10)).toEqual(top);
    expect(predictedLin(r, 5)).not.toEqual(legacyTop);
    expect(predictedLin(r, 90)).toEqual(wall);
    expect(predictedLin(r, 30)).toEqual(wall);
    // a face under 30 deg takes the top recipe (here R itself: every recipe has the same top_lin)
    expect(predictedLin(r, 20)).toEqual(top);
    // kept in the wall recipe (thin roof): 10..30 deg straight from top_lin to the wall, without the 30 and 60 deg entries
    predictedLinRegular(r, 20).forEach((v, c) =>
      expect(v).toBeCloseTo((top[c] + wall[c]) / 2, 12),
    );
    expect(predictedLinRegular(r, 11)).not.toEqual(legacy11);
  });
});

describe('minimum sub-layer', () => {
  afterEach(() => setPrintProcess(DEFAULT_LAYER_HEIGHT_MM, true));
  const smallest = (rs: { ratios: number[] }[]) =>
    Math.min(...rs.flatMap((r) => r.ratios));
  const colors = ['#1F2A55', '#808080', '#E8D5B0', '#00FF00', '#F2B6C8'];

  it('is 12% at 0.2 mm and 20% at 0.12 mm', () => {
    expect(minFractionAt(0.2)).toBeCloseTo(0.12, 12);
    expect(minFractionAt(0.12)).toBeCloseTo(0.2, 12);
    expect(MIN_SUBLAYER_MM).toBe(0.024);
  });
  it('leaves no component below 12% at 0.2 mm, in candidates and picks', () => {
    setPrintProcess(0.2, true);
    expect(
      smallest(candidateRecipes().map((c) => c.recipe)),
    ).toBeGreaterThanOrEqual(0.12 - 1e-9);
    for (const hex of colors)
      for (const a of optimizeColor(hex).alternatives)
        expect(smallest([a.recipe])).toBeGreaterThanOrEqual(0.12 - 1e-9);
  });
  it('leaves no component below 20% at 0.12 mm', () => {
    setPrintProcess(0.12, true);
    expect(
      smallest(candidateRecipes().map((c) => c.recipe)),
    ).toBeGreaterThanOrEqual(0.2 - 1e-9);
    for (const hex of colors)
      for (const a of optimizeColor(hex).alternatives)
        expect(smallest([a.recipe])).toBeGreaterThanOrEqual(0.2 - 1e-9);
  });
  it('a target needing less than the minimum gets the best feasible recipe', () => {
    // a recipe with a 5% or 10% component, and its exact color as the target
    const thin = table.recipes.find(
      (r) =>
        r.c.length === 2 && !r.c.includes(4) && Math.min(...r.r) <= 0.1 + 1e-9,
    )!;
    const hex = linToHex(thin.lin[0] as [number, number, number]);
    setPrintProcess(0.2, true);
    const best = optimizeColor(hex, { simplicityPenalty: 0 }).best;
    expect(recipeFeasible(best.recipe)).toBe(true);
    // every feasible candidate scores no better than the pick
    for (const c of optimizeColor(hex, { simplicityPenalty: 0 }).alternatives)
      expect(c.cost).toBeGreaterThanOrEqual(best.cost);
    expect(smallest([best.recipe])).toBeGreaterThanOrEqual(0.12 - 1e-9);
  });
  it('sub-layer off: the p/q snapped ratios must clear the minimum too', () => {
    expect(snapRatios([0.15, 0.85])).toEqual([1 / 7, 6 / 7]);
    expect(snapRatios([0.1, 0.9])).toEqual([0.1, 0.9]);
    expect(snapRatios([0.05, 0.95])).toEqual([0, 1]);
    expect(
      recipeFeasible({ slots: [1, 5], ratios: [0.15, 0.85] }, 0.2, false),
    ).toBe(true);
    expect(
      recipeFeasible({ slots: [1, 5], ratios: [0.1, 0.9] }, 0.2, false),
    ).toBe(false);
    expect(
      recipeFeasible({ slots: [1, 5], ratios: [0.05, 0.95] }, 0.2, false),
    ).toBe(false);
    setPrintProcess(0.2, false);
    for (const hex of colors)
      for (const a of optimizeColor(hex).alternatives)
        for (const f of snapRatios(a.recipe.ratios))
          expect(f).toBeGreaterThanOrEqual(0.12 - 1e-9);
  });
});
