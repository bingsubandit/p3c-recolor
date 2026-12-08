import { describe, expect, it } from 'vitest';
import { bsplineBasis, randomEffectMap, splineRandomColumns } from './pspline';

describe('penalised spline in mixed-model form', () => {
  it('B-splines are a partition of unity and reproduce straight lines', () => {
    const nseg = 10;
    const K = nseg + 3;
    // coefficients of the line x -> x at the Greville abscissae
    const h = 2.1 / nseg;
    const g = Array.from({ length: K }, (_, j) => -1.05 + (j - 3 + 2) * h);
    for (const u of [-1, -0.37, 0, 0.5, 0.99]) {
      const B = bsplineBasis(u, nseg);
      expect(B.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
      expect(B.reduce((a, b, j) => a + b * g[j], 0)).toBeCloseTo(u, 10);
    }
  });
  it('the random-effect columns are orthogonal to straight lines in coefficient space', () => {
    const K = 13;
    const Z = randomEffectMap(K);
    const m = K - 2;
    for (const f of [(k: number) => 1, (k: number) => k]) {
      for (let i = 0; i < m; i++) {
        let s = 0;
        for (let k = 0; k < K; k++) s += f(k) * Z[k * m + i];
        expect(Math.abs(s)).toBeLessThan(1e-9);
      }
    }
    expect(splineRandomColumns(0.2, 10, randomEffectMap(13)).length).toBe(11);
  });
});
