import { describe, expect, it } from 'vitest';
import {
  covariance,
  invertSPD,
  lmSolve,
  normalMatrix,
  solveSPD,
  type LmEval,
} from './lm';

describe('LM core', () => {
  it('solves Rosenbrock', () => {
    const f = (x: Float64Array): LmEval => ({
      r: Float64Array.of(10 * (x[1] - x[0] * x[0]), 1 - x[0]),
      J: Float64Array.of(-20 * x[0], 10, -1, 0),
    });
    const out = lmSolve(f, Float64Array.of(-1.2, 1), {
      maxIter: 200,
      tolRel: 1e-14,
      minDecrease: 0,
    });
    expect(out.x[0]).toBeCloseTo(1, 5);
    expect(out.x[1]).toBeCloseTo(1, 5);
    expect(out.cost).toBeLessThan(1e-10);
  });

  it('solves a linear problem with priors exactly, and reports the covariance', () => {
    // y = a + b t, prior on (a, b) = (0, 0) with sd (2, 1), noise sd 0.5
    const t = [0, 1, 2, 3, 4];
    const y = [1.1, 2.9, 5.2, 7.1, 8.8];
    const s = 0.5;
    const m = t.length + 2,
      n = 2;
    const J = new Float64Array(m * n);
    const f = (x: Float64Array): LmEval => {
      const r = new Float64Array(m);
      t.forEach((ti, i) => {
        r[i] = (x[0] + x[1] * ti - y[i]) / s;
        J[i * n] = 1 / s;
        J[i * n + 1] = ti / s;
      });
      r[5] = x[0] / 2;
      J[5 * n] = 1 / 2;
      r[6] = x[1] / 1;
      J[6 * n + 1] = 1;
      return { r, J: Float64Array.from(J) };
    };
    const out = lmSolve(f, Float64Array.of(5, -3), {
      maxIter: 60,
      tolRel: 1e-14,
      minDecrease: 0,
    });
    // normal equations
    const { J: J0 } = f(Float64Array.of(0, 0));
    const A = normalMatrix(J0, m, n);
    const b = new Float64Array(2);
    for (let i = 0; i < t.length; i++) {
      b[0] += y[i] / s / s;
      b[1] += (t[i] * y[i]) / s / s;
    }
    const exact = solveSPD(A, b, n);
    expect(out.x[0]).toBeCloseTo(exact[0], 6);
    expect(out.x[1]).toBeCloseTo(exact[1], 6);
    const cov = covariance(out.J, m, n);
    const inv = invertSPD(A, n);
    for (let i = 0; i < 4; i++) expect(cov[i]).toBeCloseTo(inv[i], 10);
    // analytic: var(b) with the data only is s^2 / Sxx = 0.25/10 = 0.025; the priors shrink it
    expect(cov[3]).toBeLessThan(0.025);
  });

  it('rejects steps that do not lower the cost and respects bounds', () => {
    const f = (x: Float64Array): LmEval => ({
      r: Float64Array.of(x[0] - 5),
      J: Float64Array.of(1),
    });
    const out = lmSolve(f, Float64Array.of(0), {
      lo: Float64Array.of(-1),
      hi: Float64Array.of(2),
      maxIter: 10,
    });
    expect(out.x[0]).toBe(2);
  });
});
