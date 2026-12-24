import { describe, expect, it } from 'vitest';
import modelJson from '../../../tests/fixtures/historical/model_cone.json';
import { MIN_SUBLAYER_MM, recipeFeasible } from '../optimizer';
import {
  anchorRowsToSolve,
  bakeRecipesV2,
  fitAnchorCorrection,
  runBakeJobV2,
  topLinV2,
} from './bakeCoreV2';
import type { AnchorRow } from './v2/anchorGp';
import { printableSpecs } from './bakeSpecsV2';
import { modelFromJson } from './model';
import { bakeGeometry } from './v2/backing';
import { adPredict } from './v2/hybrid';
import { DEFAULT_DEPOSIT, v1ToV2 } from './v2/model';
import { predictRecipe } from './v2/predict';

const model = { ...v1ToV2(modelFromJson(modelJson)), deposit: DEFAULT_DEPOSIT };
const ANGLES = [90, 60, 30, 10];
const specs = [
  { comps: [0], ratios: [1] },
  { comps: [0, 4], ratios: [0.5, 0.5] },
  { comps: [1, 2, 3], ratios: [0.3, 0.3, 0.4] },
];

describe('printableSpecs', () => {
  it('counts 935 recipes for 5 filaments and 1791 for 6 at 0.2 mm', () => {
    expect(printableSpecs(5)).toHaveLength(935);
    expect(printableSpecs(6)).toHaveLength(1791);
  });
  it('has no infeasible recipe and no duplicate', () => {
    for (const layer of [0.2, 0.12]) {
      const s = printableSpecs(5, layer);
      const keys = new Set<string>();
      for (const sp of s) {
        keys.add(sp.comps.join() + '|' + sp.ratios.join());
        expect(
          recipeFeasible(
            { slots: sp.comps.map((c) => c + 1), ratios: sp.ratios } as never,
            layer,
            true,
          ),
        ).toBe(true);
        expect(Math.min(...sp.ratios) * layer).toBeGreaterThanOrEqual(
          MIN_SUBLAYER_MM - 1e-9,
        );
        expect(sp.ratios.reduce((a, x) => a + x, 0)).toBeCloseTo(1, 9);
      }
      expect(keys.size).toBe(s.length);
    }
  });
});

describe('bakeRecipesV2', () => {
  const opts = { photons: 1500, angles: ANGLES, seed: 5 };
  const out = bakeRecipesV2(model, specs, opts);

  it('matches the direct v2 predictions (walls MC, top by adding-doubling)', () => {
    out.forEach((rec, i) => {
      const { comps, ratios } = specs[i];
      expect(rec.c).toEqual(comps.map((c) => c + 1));
      ANGLES.forEach((a, k) => {
        const d = predictRecipe(model, comps, ratios, a, 1500, 5);
        rec.lin![k].forEach((v, ch) => expect(v).toBeCloseTo(d[ch], 4));
      });
      const g = { comps, ratios };
      const ad = adPredict(model, g, bakeGeometry(model, g, 'top')).value;
      rec.top_lin!.forEach((v, ch) => expect(v).toBeCloseTo(ad[ch], 4));
    });
  }, 60000);

  it('is deterministic for a seed and changes with another', () => {
    expect(bakeRecipesV2(model, specs, opts)).toEqual(out);
    const o2 = bakeRecipesV2(model, specs, { ...opts, seed: 6 });
    expect(o2[1].lin).not.toEqual(out[1].lin);
    // the top has no noise
    expect(o2[1].top_lin).toEqual(out[1].top_lin);
  }, 60000);

  it('the deposit changes mixed recipes, not single filaments', () => {
    const none = { ...model, deposit: 0 };
    const big = { ...model, deposit: 0.02 };
    const t = (m: typeof model, i: number) =>
      topLinV2(m, specs[i].comps, specs[i].ratios, 1500, 5);
    expect(t(none, 0)).toEqual(t(big, 0));
    // unequal ratios: equal d on a 50/50 recipe leaves the ratios unchanged
    const un = { comps: [0, 4], ratios: [0.2, 0.8] };
    const tt = (m: typeof model) => topLinV2(m, un.comps, un.ratios, 1500, 5);
    const a = tt(none);
    const b = tt(big);
    expect(Math.max(...a.map((x, ch) => Math.abs(x - b[ch])))).toBeGreaterThan(
      1e-3,
    );
  });

  it('applies the default deposit when the model has none', () => {
    const { deposit: _d, ...bare } = model;
    void _d;
    const a = topLinV2(
      { ...bare, deposit: DEFAULT_DEPOSIT },
      specs[1].comps,
      specs[1].ratios,
      1500,
      5,
    );
    const r = bakeRecipesV2(bare as typeof model, [specs[1]], opts);
    expect(r[0].top_lin).toEqual(a);
  }, 60000);
});

describe('anchor-recipe correction (opt-in)', () => {
  it('bakes walls as AD * exp(delta) with no Monte Carlo and keeps top_lin', () => {
    const m = { ...model, interior: { kind: 'cavity' as const } };
    const n = 3;
    const { design, rows } = anchorRowsToSolve(n, [90, 30]);
    const res = runBakeJobV2({
      kind: 'anchors',
      model: m,
      specs: design.specs,
      rows,
      cell: 'coarse',
    }) as { anchorRows: AnchorRow[] };
    const corr = fitAnchorCorrection(n, res.anchorRows, [90, 30]);
    const sp = [{ comps: [0, 1], ratios: [0.4, 0.6] }];
    const o = { photons: 1500, angles: [90, 30], seed: 5, correction: corr };
    const a = bakeRecipesV2(m, sp, o);
    const b = bakeRecipesV2(m, sp, { ...o, seed: 99 });
    expect(a[0]!.lin).toEqual(b[0]!.lin); // deterministic: the seed does not matter
    expect(a[0]!.top_lin).toBeDefined();
    const mc = predictRecipe(m, [0, 1], [0.4, 0.6], 90, 20000, 5);
    const wall = a[0]!.lin![0]!;
    for (let c = 0; c < 3; c++) {
      const ratio = wall[c]! / mc[c]!;
      expect(ratio).toBeGreaterThan(0.9);
      expect(ratio).toBeLessThan(1.1);
    }
  }, 120_000);
});
