import { describe, expect, it } from 'vitest';
import { cmaes, levenbergMarquardt, solveSpd } from './leastSquares';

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
