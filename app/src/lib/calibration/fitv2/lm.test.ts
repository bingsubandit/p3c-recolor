import { describe, expect, it } from 'vitest';
import {
  covariance,
  crossNormal,
  invertSPD,
  lmSolve,
  normalMatrix,
  solveSPD,
  symEig,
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

describe('noisy Jacobians', () => {
  it('symEig reconstructs a symmetric matrix', () => {
    const n = 4;
    const A = Float64Array.of(
      4,
      1,
      0.5,
      0,
      1,
      3,
      0.2,
      0.1,
      0.5,
      0.2,
      2,
      -0.3,
      0,
      0.1,
      -0.3,
      1,
    );
    const { values, vectors } = symEig(A, n);
    for (let a = 0; a < n; a++)
      for (let b = 0; b < n; b++) {
        let s = 0;
        for (let k = 0; k < n; k++)
          s += vectors[a * n + k] * values[k] * vectors[b * n + k];
        expect(s).toBeCloseTo(A[a * n + b], 10);
      }
  });

  it("the cross product of two independent noisy Jacobians is unbiased; J'J is inflated", () => {
    // one informative column, one with zero true sensitivity: noise alone makes J'J claim information on it
    const m = 400,
      n = 2;
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const gauss = () =>
      Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
    const noisy = () =>
      Float64Array.from(
        { length: m * n },
        (_, q) => (q % n === 0 ? 1 : 0) + 0.3 * gauss(),
      );
    let naive = 0,
      cross = 0;
    for (let rep = 0; rep < 20; rep++) {
      const Ja = noisy(),
        Jb = noisy();
      const J = Float64Array.from(Ja, (v, q) => (v + Jb[q]) / 2);
      naive += normalMatrix(J, m, n)[3] / 20;
      cross += crossNormal(Ja, Jb, m, n)[3] / 20;
    }
    // true information on the second column is 0; J'J of the mean Jacobian has m * 0.3^2 / 2 = 18 from noise
    expect(naive).toBeGreaterThan(15);
    expect(cross).toBeLessThan(3);
  });
});

describe('noise stop (noiseZ)', () => {
  const m = 24;
  const sd = 0.05;
  // x - t_i plus an evaluation-dependent pseudo-random error of sd `sd` (Jacobian noise too), as a Monte Carlo
  // kernel gives it; rowVar is the declared variance of that error
  const noisy =
    (amp: number) =>
    (x: Float64Array) => {
      const r = new Float64Array(m);
      const J = new Float64Array(m);
      for (let i = 0; i < m; i++) {
        const u = Math.sin(7919 * (i + 1) * x[0] + 13 * i) * 43758.5453;
        const e = (u - Math.floor(u) - 0.5) * Math.sqrt(12) * amp;
        r[i] = x[0] - 1 - 0.01 * (i % 3) + e;
        J[i] = 1 + e;
      }
      return { r, J, rowVar: new Float64Array(m).fill(amp * amp) } as LmEval;
    };

  it('stops at the noise floor with fewer passes, at the same cost within noise', () => {
    const f = noisy(sd);
    const off = lmSolve(f, Float64Array.of(0.4), { maxIter: 20 });
    const on = lmSolve(f, Float64Array.of(0.4), { maxIter: 20, noiseZ: 2 });
    expect(off.passes - on.passes).toBeGreaterThanOrEqual(3);
    expect(on.noiseStopped).toBe(true);
    // the cost sd at the optimum: sqrt(sum r^2 var) with r ~ sd
    const sigma = Math.sqrt(m) * sd * sd;
    expect(on.cost - off.cost).toBeLessThanOrEqual(2 * sigma);
  });

  it('still converges on a clean problem (zero declared variance)', () => {
    const f = (x: Float64Array): LmEval => ({
      r: Float64Array.of(10 * (x[1] - x[0] * x[0]), 1 - x[0]),
      J: Float64Array.of(-20 * x[0], 10, -1, 0),
      rowVar: new Float64Array(2),
    });
    const out = lmSolve(f, Float64Array.of(-1.2, 1), {
      maxIter: 200,
      tolRel: 1e-14,
      minDecrease: 0,
      noiseZ: 2,
    });
    expect(out.noiseStopped).toBe(false);
    expect(out.x[0]).toBeCloseTo(1, 5);
    expect(out.cost).toBeLessThan(1e-10);
  });

  it('never stops on a rejected step whose predicted gain is large against the noise', () => {
    // tiny noise, start far away with a big first lambda mismatch: rejections must not trigger the stop
    const f = (x: Float64Array): LmEval => ({
      r: Float64Array.of(10 * (x[1] - x[0] * x[0]), 1 - x[0]),
      J: Float64Array.of(-20 * x[0], 10, -1, 0),
      rowVar: Float64Array.of(1e-12, 1e-12),
    });
    const on = lmSolve(f, Float64Array.of(-1.2, 1), {
      maxIter: 200,
      tolRel: 1e-14,
      minDecrease: 0,
      lambda0: 1e-9,
      noiseZ: 2,
    });
    // a stop is allowed only once the cost itself is down at the noise (r * 1e-6), never earlier
    expect(on.cost).toBeLessThan(1e-10);
    expect(on.x[0]).toBeCloseTo(1, 4);
  });
});

describe('noise stop rule 2 (accepted)', () => {
  const m = 24;
  const sd = 0.05;
  const noisy = (x: Float64Array) => {
    const r = new Float64Array(m);
    const J = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      const u = Math.sin(7919 * (i + 1) * x[0] + 13 * i) * 43758.5453;
      const e = (u - Math.floor(u) - 0.5) * Math.sqrt(12) * sd;
      r[i] = x[0] - 1 - 0.01 * (i % 3) + e;
      J[i] = 1 + e;
    }
    return { r, J, rowVar: new Float64Array(m).fill(sd * sd) } as LmEval;
  };
  const opts = { maxIter: 20, noiseZ: 2, noiseRule: 'accepted' as const };

  it('stops on noise with fewer passes than the unguarded loop', () => {
    const off = lmSolve(noisy, Float64Array.of(0.4), { maxIter: 20 });
    const on = lmSolve(noisy, Float64Array.of(0.4), opts);
    expect(on.noiseStopped).toBe(true);
    expect(on.passes).toBeLessThan(off.passes);
  });

  it('still converges on a clean problem', () => {
    const f = (x: Float64Array): LmEval => ({
      r: Float64Array.of(10 * (x[1] - x[0] * x[0]), 1 - x[0]),
      J: Float64Array.of(-20 * x[0], 10, -1, 0),
      rowVar: new Float64Array(2),
    });
    const out = lmSolve(f, Float64Array.of(-1.2, 1), {
      ...opts,
      maxIter: 200,
      tolRel: 1e-14,
      minDecrease: 0,
    });
    expect(out.cost).toBeLessThan(1e-10);
  });

  it('never stops while accepted steps gain more than noise, or before any accept', () => {
    const f = (x: Float64Array): LmEval => ({
      r: Float64Array.of(10 * (x[1] - x[0] * x[0]), 1 - x[0]),
      J: Float64Array.of(-20 * x[0], 10, -1, 0),
      rowVar: Float64Array.of(1e-6, 1e-6),
    });
    const out = lmSolve(f, Float64Array.of(-1.2, 1), {
      ...opts,
      maxIter: 200,
      tolRel: 1e-14,
      minDecrease: 0,
      lambda0: 1e-9,
    });
    expect(out.cost).toBeLessThan(1e-4);
  });
});

describe('stop reasons and the active set', () => {
  const quad = (x: Float64Array): LmEval => ({
    r: Float64Array.of(x[0] + 0.9 * x[1] - 4, x[1] - 0.5, 0.1 * x[0]),
    J: Float64Array.of(1, 0.9, 0, 1, 0.1, 0),
  });

  it('freezes a variable at a bound with an outward gradient and solves the rest exactly', () => {
    const out = lmSolve(quad, Float64Array.of(0, 0), {
      lo: Float64Array.of(-10, -10),
      hi: Float64Array.of(1, 10),
      maxIter: 50,
      tolRel: 1e-12,
      minDecrease: 0,
    });
    expect(out.x[0]).toBe(1);
    expect(out.x[1]).toBeCloseTo((2.7 + 0.5) / 1.81, 8);
    expect(out.active).toEqual([true, false]);
    expect(out.converged).toBe(true);
    expect(out.stopReason).toBe('converged');
  });

  it('reports converged on a gradient test even when no accepted step is small', () => {
    // started at the optimum: nothing to improve, the Newton decrement is zero
    const out = lmSolve(quad, Float64Array.of(1.0, (2.7 + 0.5) / 1.81), {
      lo: Float64Array.of(-10, -10),
      hi: Float64Array.of(1, 10),
    });
    expect(out.converged).toBe(true);
    expect(out.iterations).toBe(0);
  });

  it('reports the iteration cap as stopped, not converged', () => {
    const f = (x: Float64Array): LmEval => ({
      r: Float64Array.of(10 * (x[1] - x[0] * x[0]), 1 - x[0]),
      J: Float64Array.of(-20 * x[0], 10, -1, 0),
    });
    const out = lmSolve(f, Float64Array.of(-1.2, 1), { maxIter: 2 });
    expect(out.converged).toBe(false);
    expect(out.stopReason).toBe('maxIter');
  });

  it('reports repeated rejections as stopped, not converged', () => {
    // a residual that never improves: every trial costs more
    let calls = 0;
    const f = (x: Float64Array): LmEval => ({
      r: Float64Array.of(calls++ === 0 ? 1 : 2 + Math.abs(x[0])),
      J: Float64Array.of(1),
    });
    const out = lmSolve(f, Float64Array.of(0), { maxReject: 2, tolRel: 1e-30 });
    expect(out.converged).toBe(false);
    expect(out.stopReason).toBe('rejects');
  });
});
