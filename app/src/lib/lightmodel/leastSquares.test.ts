import { describe, expect, it } from 'vitest';
import {
  cmaes,
  evidenceGamma,
  levenbergMarquardt,
  solveSpd,
} from './leastSquares';

// Known problem: y = a exp(-b t) + c with true (a, b, c) = (2, 0.7, 0.3) on 12 points, fitted in log parameters
// (the positive-parameter form the calibration uses). Residuals are smooth and deterministic (common random
// numbers), optionally with a fixed pseudo-random perturbation that is the same on every call.
const ts = Array.from({ length: 12 }, (_, i) => i * 0.4);
const truth = [2, 0.7, 0.3];
const model = (lx: number[], t: number) =>
  Math.exp(lx[0]) * Math.exp(-Math.exp(lx[1]) * t) + Math.exp(lx[2]);
const ys = ts.map((t) => model(truth.map(Math.log), t));
const residual = (x: number[]) => ts.map((t, i) => model(x, t) - ys[i]);
const lx0 = [Math.log(0.4), Math.log(3), Math.log(2)];
const lo = truth.map((v) => Math.log(v) - Math.log(32));
const hi = truth.map((v) => Math.log(v) + Math.log(32));

describe('solveSpd', () => {
  it('solves a small SPD system and rejects an indefinite one', () => {
    const x = solveSpd(
      [
        [4, 1],
        [1, 3],
      ],
      [1, 2],
    )!;
    expect(x[0]).toBeCloseTo(1 / 11, 10);
    expect(x[1]).toBeCloseTo(7 / 11, 10);
    expect(
      solveSpd(
        [
          [1, 2],
          [2, 1],
        ],
        [1, 1],
      ),
    ).toBeUndefined();
  });
});

describe('levenbergMarquardt', () => {
  it('recovers the parameters of an exponential decay from a far start', () => {
    const r = levenbergMarquardt(lx0, { lo, hi, residual, maxIter: 40 });
    expect(r.cost).toBeLessThan(1e-6);
    truth.forEach((v, k) => expect(Math.exp(r.x[k])).toBeCloseTo(v, 2));
  });
  it('stops on a predicted decrease below the tolerance, and reports why it stopped', () => {
    const tight = levenbergMarquardt(lx0, {
      lo,
      hi,
      residual,
      maxIter: 40,
      predTol: 1e-9,
    });
    const loose = levenbergMarquardt(lx0, {
      lo,
      hi,
      residual,
      maxIter: 40,
      predTol: 1e-2,
    });
    expect(loose.stop).toBe('tolerance');
    expect(loose.iterations).toBeLessThan(tight.iterations);
    expect(loose.cost).toBeGreaterThanOrEqual(tight.cost);
    const capped = levenbergMarquardt(lx0, { lo, hi, residual, maxIter: 1 });
    expect(capped.stop).toBe('cap');
  });
  it('stays inside the box and stops at the bound when the optimum is outside', () => {
    const tightHi = [Math.log(1.5), hi[1], hi[2]];
    const r = levenbergMarquardt(lx0, {
      lo,
      hi: tightHi,
      residual,
      maxIter: 40,
    });
    expect(r.x[0]).toBeLessThanOrEqual(tightHi[0] + 1e-12);
    expect(r.x[0]).toBeGreaterThan(tightHi[0] - 1e-6);
    expect(r.cost).toBeGreaterThan(1e-6);
  });
  it('is robust to a fixed (common random numbers) perturbation of the data', () => {
    let s = 5;
    const eps = ts.map(() => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return 0.01 * (s / 4294967296 - 0.5);
    });
    const noisy = (x: number[]) =>
      ts.map((t, i) => model(x, t) - ys[i] - eps[i]);
    const r = levenbergMarquardt(lx0, { lo, hi, residual: noisy, maxIter: 40 });
    expect(r.cost).toBeLessThan(1e-4);
    truth.forEach((v, k) => expect(Math.exp(r.x[k]) / v).toBeCloseTo(1, 1));
  });
  it('accepts a custom Jacobian', () => {
    let calls = 0;
    const r = levenbergMarquardt(lx0, {
      lo,
      hi,
      residual,
      maxIter: 40,
      jacobian: (x, r0) => {
        calls++;
        return r0.map((_, i) =>
          x.map((_, k) => {
            const xp = x.slice();
            xp[k] += 1e-6;
            return (residual(xp)[i] - r0[i]) / 1e-6;
          }),
        );
      },
    });
    expect(calls).toBeGreaterThan(0);
    expect(r.cost).toBeLessThan(1e-6);
  });
});

describe('cmaes', () => {
  it('finds the least-squares optimum of the same problem without derivatives', () => {
    const f = (x: number[]) => residual(x).reduce((s, v) => s + v * v, 0);
    const r = cmaes(f, lx0, { lo, hi, sigma0: 0.5, maxEvals: 3000, seed: 3 });
    expect(r.cost).toBeLessThan(1e-4);
    expect(r.evals).toBeLessThanOrEqual(3000);
    truth.forEach((v, k) => expect(Math.exp(r.x[k]) / v).toBeCloseTo(1, 1));
  });
  it('respects the box', () => {
    const r = cmaes((x) => x.reduce((s, v) => s + v, 0), [0, 0], {
      lo: [-1, -2],
      hi: [1, 2],
      sigma0: 1,
      maxEvals: 600,
      seed: 1,
    });
    expect(r.x[0]).toBeGreaterThanOrEqual(-1);
    expect(r.x[1]).toBeGreaterThanOrEqual(-2);
    expect(r.x[0]).toBeLessThan(-0.99);
  });
});

describe('evidence fixed point (MacKay 1992), linear Gaussian case', () => {
  // y = X theta + e with theta_k ~ N(0, 1/alpha_g(k)) in three groups and e ~ N(0, 1/beta): iterating
  // alpha_g <- gamma_g / |theta_g|^2 and beta <- (N - gamma) / |r|^2 at the MAP must recover the known alpha_g and beta
  it('recovers known alpha per group and beta', () => {
    let st = 12345;
    const u = () =>
      (st = (Math.imul(st, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const gauss = () =>
      Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
    const aTrue = [1, 0.4, 0.16];
    const betaTrue = 2;
    const per = 40;
    const P = 3 * per;
    const N = 1500;
    const group = Array.from({ length: P }, (_, k) => Math.floor(k / per));
    const theta = group.map((g) => gauss() / Math.sqrt(aTrue[g]));
    const X = Array.from({ length: N }, () =>
      Array.from({ length: P }, () => 0.05 * gauss()),
    );
    const y = X.map(
      (row) =>
        row.reduce((s, v, k) => s + v * theta[k], 0) +
        gauss() / Math.sqrt(betaTrue),
    );
    let alpha = [1, 1, 1];
    let beta = 1;
    let g = [0, 0, 0];
    for (let it = 0; it < 25; it++) {
      // MAP: (beta X'X + diag(alpha)) th = beta X'y
      const A = Array.from({ length: P }, (_, a) =>
        Array.from({ length: P }, (_, b) => {
          let t = 0;
          for (const row of X) t += row[a] * row[b];
          return beta * t + (a === b ? alpha[group[a]] : 0);
        }),
      );
      const rhs = Array.from({ length: P }, (_, a) => {
        let t = 0;
        for (let i = 0; i < N; i++) t += X[i][a] * y[i];
        return beta * t;
      });
      const th = solveSpd(A, rhs)!;
      const rss = X.reduce(
        (s, row, i) =>
          s + (y[i] - row.reduce((q, v, k) => q + v * th[k], 0)) ** 2,
        0,
      );
      g = evidenceGamma(X, group, alpha, beta).gamma;
      const sh = [0, 0, 0];
      th.forEach((v, k) => (sh[group[k]] += v * v));
      alpha = g.map((gg, c) => gg / sh[c]);
      beta = (N - (g[0] + g[1] + g[2])) / rss;
    }
    alpha.forEach((a, c) =>
      expect(Math.abs(a / aTrue[c] - 1)).toBeLessThan(0.5),
    );
    expect(Math.abs(beta / betaTrue - 1)).toBeLessThan(0.1);
    // gamma_g lies between 0 and the group size and falls with alpha_g
    g.forEach((v) => {
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(per);
    });
    expect(g[0]).toBeLessThan(g[2]);
  }, 120000);
});
