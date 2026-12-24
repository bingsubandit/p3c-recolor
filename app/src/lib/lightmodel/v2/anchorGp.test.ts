import { describe, expect, it } from 'vitest';
import {
  anchorDesign,
  compositionOf,
  fitCorrection,
  fitGp,
  predictGp,
  solveAnchorRows,
  correctedLin,
  ANCHOR_ANGLES,
} from './anchorGp';
import { bakeModelV2 } from '../bakeCoreV2';
import { CELL_COARSE } from './hybrid';
import { v1ToV2 } from './model';
import { builtinModel } from '../../../../tests/fixtures/historical/ownerFit';

describe('anchor design', () => {
  it('has 115 anchors for 5 filaments and 201 for 6, all printable', () => {
    for (const [n, total] of [
      [5, 115],
      [6, 201],
    ]) {
      const d = anchorDesign(n);
      expect(d.specs.length).toBe(total);
      for (const s of d.specs) {
        expect(s.ratios.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
        if (s.comps.length > 1)
          for (const r of s.ratios)
            expect(r).toBeGreaterThanOrEqual(0.15 - 1e-12);
      }
      expect(d.level.filter((l) => l === 0).length).toBe(n);
    }
  });
});

describe('Gaussian process', () => {
  it('interpolates a smooth function of the composition and is exact at the anchors', () => {
    const d = anchorDesign(4);
    const f = (x: number[]) =>
      0.3 * Math.sin(3 * x[0]) - 0.5 * x[1] * x[2] + 0.2 * x[3];
    const X = d.specs.map((s) => compositionOf(4, s));
    const g = fitGp(X, X.map(f));
    for (const i of [0, 7, 20])
      expect(predictGp(g, X[i])).toBeCloseTo(f(X[i]), 4);
    const q = [0.3, 0.25, 0.3, 0.15];
    expect(Math.abs(predictGp(g, q) - f(q))).toBeLessThan(0.02);
  });
  it('estimates rho of a log-linear relation', () => {
    const d = anchorDesign(3);
    const X = d.specs.map((s) => compositionOf(3, s));
    const z = X.map((x) => -1 - 2 * x[0] + x[1]);
    const y = z.map((v, i) => 0.2 * v + 0.1 * X[i][2]);
    const g = fitGp(X, y, z);
    expect(1 + g.beta[1]).toBeCloseTo(1.2, 1);
  });
});

describe('correction on the shipped model (coarse cell, 3 filaments)', () => {
  it('reproduces the cell at an anchor and gives zero delta for singles at 90 degrees', () => {
    const v2 = v1ToV2(builtinModel());
    v2.interior = { kind: 'cavity' };
    const m = bakeModelV2(v2);
    const d = anchorDesign(3);
    const rows = ANCHOR_ANGLES.flatMap((a) =>
      d.specs.map((_, i) => ({ spec: i, angle: a })),
    );
    const solved = solveAnchorRows(
      m,
      d.specs,
      rows.filter((r) => r.angle !== 60),
      CELL_COARSE,
    );
    expect(solved[0].delta).toEqual([0, 0, 0]);
    const corr = fitCorrection(3, d.specs, solved, [90, 30]);
    const k = 5;
    const lin = correctedLin(m, corr, d.specs[k], 90);
    const row = solved.find((r) => r.spec === k && r.angle === 90)!;
    expect(Math.log(lin[1])).toBeCloseTo(row.logAD[1] + row.delta[1], 4);
  }, 120_000);
});
