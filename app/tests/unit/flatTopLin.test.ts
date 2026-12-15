// Candidate (c): the shipped optics in the v2 engine with every v2-only term at its null value
// (scripts/flat_top_lin.ts). Parity at the cheapest level: its 90 degree wall is the v1 wall within Monte Carlo noise
// (same estimator comparison as the v1 equivalence test of lightmodel/v2/predict.test.ts, but with the 'physical'
// black model and no deposit instead of the patch), and its flat top is exact (adding-doubling) and deterministic.
import { describe, expect, it } from 'vitest';
import { flatTopModel } from '../../scripts/flat_top_lin';
import { deltaE00, linToLab, type RGB } from '../../src/lib/color';
import { builtinModel } from '../../src/lib/historical/ownerFit';
import { predict } from '../../src/lib/lightmodel/model';
import { bakeGeometry } from '../../src/lib/lightmodel/v2/backing';
import { adPredict } from '../../src/lib/lightmodel/v2/hybrid';
import { NO_BLACK } from '../../src/lib/lightmodel/v2/materials';
import { predictRecipe } from '../../src/lib/lightmodel/v2/predict';
import { topLinV2 } from '../../src/lib/lightmodel/bakeCoreV2';

const de = (a: RGB, b: RGB) => deltaE00(linToLab(a), linToLab(b));
const RECIPES: [number[], number[]][] = [
  [[0], [1]],
  [[2], [1]],
  [[4], [1]],
  [
    [0, 4],
    [0.5, 0.5],
  ],
  [
    [1, 2],
    [0.4, 0.6],
  ],
  [
    [2, 4],
    [0.3, 0.7],
  ],
  [
    [0, 3],
    [0.95, 0.05],
  ],
  [
    [3, 4],
    [0.1, 0.9],
  ],
  [
    [0, 1, 2],
    [0.2, 0.3, 0.5],
  ],
  [
    [0, 3, 4],
    [0.4, 0.1, 0.5],
  ],
  [
    [1, 2, 4],
    [0.1, 0.45, 0.45],
  ],
  [
    [0, 1, 3],
    [0.1, 0.85, 0.05],
  ],
];

describe('candidate (c) model', () => {
  it('has every v2-only term at its null value', () => {
    const m = flatTopModel();
    expect(m.blackModel).toBe('physical');
    expect(m.black).toEqual(NO_BLACK);
    expect(m.deposit).toBe(0);
    expect(m.rLayer ?? 0).toBe(0);
    expect(m.rLoop ?? 0).toBe(0);
    expect(m.filaments.every((f) => f.g === 0)).toBe(true);
  });

  it('walls at 90 degrees equal the v1 walls within the Monte Carlo floor', () => {
    const v1 = builtinModel();
    const m = flatTopModel();
    const N = 4000;
    let cross = 0;
    let floor1 = 0;
    let floor2 = 0;
    for (const [c, r] of RECIPES) {
      const a = predict(v1, c, r, 90, N, 101);
      const b = predict(v1, c, r, 90, N, 202);
      const x = predictRecipe(m, c, r, 90, N, 303);
      const y = predictRecipe(m, c, r, 90, N, 404);
      cross += de(a, x) + de(b, y);
      floor1 += de(a, b);
      floor2 += de(x, y);
    }
    const n = RECIPES.length;
    cross /= 2 * n;
    floor1 /= n;
    floor2 /= n;
    expect(cross).toBeLessThan(Math.max(floor1, floor2) * 1.5);
  });

  it('the flat top is exact and deterministic (adding-doubling, no photons)', () => {
    const m = flatTopModel();
    for (const [c, r] of RECIPES) {
      const ad = adPredict(
        m,
        { comps: c, ratios: r },
        bakeGeometry(m, { comps: c, ratios: r }, 'top'),
      );
      expect(ad.exact).toBe(true);
      const t1 = topLinV2(m, c, r, 100, 1);
      const t2 = topLinV2(m, c, r, 100, 2);
      expect(t1).toEqual(t2);
    }
  });
});
