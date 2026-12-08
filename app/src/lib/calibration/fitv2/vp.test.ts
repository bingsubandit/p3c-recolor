// Variable projection (vp.ts): the exact Golub-Pereyra Jacobian against finite differences of the projected residual,
// and recovery of known nuisances from a smooth fake "kernel" R(theta) (no model, no Monte Carlo).
import { describe, expect, it } from 'vitest';
import { vpSolve, type ColumnKind, type PhotoBasis } from './vp';

const rng = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const NW = 40;
const N = 3;
/** Fake kernel: R_kc(theta) smooth in a few parameters. */
const Rfun = (th: number[], k: number, c: number): number =>
  0.2 +
  0.6 /
    (1 +
      Math.exp(
        -(
          th[0] * (1 + 0.3 * c) +
          th[1] * Math.sin(k + c) +
          0.5 * th[2] * (k % 3)
        ),
      ));
const dRfun = (th: number[], k: number, c: number): number[] => {
  const e = 1e-6;
  return th.map((_, j) => {
    const a = [...th],
      b = [...th];
    a[j] += e;
    b[j] -= e;
    return (Rfun(a, k, c) - Rfun(b, k, c)) / (2 * e);
  });
};

function basis(): PhotoBasis {
  // columns: field 1, u, u^2 (field), black, sheen(wall), sheen(roof)
  const kind: ColumnKind[] = [
    'field',
    'field',
    'field',
    'black',
    'sheen',
    'sheen',
  ];
  const p = kind.length;
  const phi = new Float64Array(NW * p);
  for (let k = 0; k < NW; k++) {
    const u = (k / (NW - 1)) * 2 - 1;
    phi.set([1, u, u * u, 1, k % 2 === 0 ? 1 : 0, k % 2 === 0 ? 0 : 1], k * p);
  }
  return { nw: NW, p, kind, phi, sd: [10, 0.6, 0.6, 0.15, 0.03, 0.03] };
}

function problem(th: number[], seed = 1) {
  const B = basis();
  const r = rng(seed);
  const trueNu = (c: number) => [
    0.31 + 0.02 * c,
    0.05,
    -0.03,
    0.01,
    0.004,
    -0.003,
  ];
  const R = new Float64Array(3 * NW);
  const dR = new Float64Array(3 * NW * N);
  const y = new Float64Array(3 * NW);
  const sigma = new Float64Array(3 * NW).fill(0.004);
  const truth = [0.4, -0.2, 0.3];
  for (let k = 0; k < NW; k++)
    for (let c = 0; c < 3; c++) {
      R[3 * k + c] = Rfun(th, k, c);
      dR.set(dRfun(th, k, c), (3 * k + c) * N);
      const nu = trueNu(c);
      let v = 0;
      for (let b = 0; b < B.p; b++)
        v +=
          nu[b] *
          B.phi[k * B.p + b] *
          (B.kind[b] === 'field' ? Rfun(truth, k, c) : 1);
      y[3 * k + c] = v + 0.002 * (r() - 0.5);
    }
  const w = Float64Array.from(
    { length: NW },
    (_, k) => 0.4 + (0.6 * ((k * 7) % 5)) / 5,
  );
  return {
    basis: B,
    scale: [0.35, 0.35, 0.35] as [number, number, number],
    R,
    y,
    sigma,
    w,
    dR,
    n: N,
  };
}

describe('variable projection', () => {
  it('Jacobian of the projected residual equals finite differences', () => {
    const th = [0.5, -0.1, 0.2];
    const base = vpSolve(problem(th), true);
    const rows = (o: ReturnType<typeof vpSolve>) => [...o.rw, ...o.rRidge];
    const r0 = rows(base);
    const J = [...base.Jdata!, ...base.Jridge!];
    // layout: data (3 nw x n) then ridge (3 p x n)
    for (let j = 0; j < N; j++) {
      const e = 1e-5;
      const tp = [...th],
        tm = [...th];
      tp[j] += e;
      tm[j] -= e;
      // same y: the problem() noise is seeded, only R changes
      const rp = rows(vpSolve(problem(tp), false));
      const rm = rows(vpSolve(problem(tm), false));
      let maxErr = 0,
        maxAbs = 0;
      for (let i = 0; i < r0.length; i++) {
        const fd = (rp[i] - rm[i]) / (2 * e);
        maxErr = Math.max(maxErr, Math.abs(fd - J[i * N + j]));
        maxAbs = Math.max(maxAbs, Math.abs(fd));
      }
      expect(maxErr / maxAbs).toBeLessThan(2e-4);
    }
  });

  it('recovers the nuisances when R is the truth', () => {
    const th = [0.4, -0.2, 0.3];
    const o = vpSolve(problem(th), false, true);
    const p = 6;
    // channel 1: field coefficients near the truth (0.33, 0.05, -0.03)
    expect(o.nu[p + 0]).toBeGreaterThan(0.3);
    expect(o.nu[p + 0]).toBeLessThan(0.36);
    expect(o.nu[p + 1]).toBeCloseTo(0.05, 1);
    // the field and black columns alone are identified; the sheen columns are collinear with black (ridge only)
    expect(o.eigNoSheen![0]).toBeGreaterThan(1e-5 * o.eigNoSheen!.at(-1)!);
    expect(o.eigAll![0]).toBeLessThan(1e-9 * o.eigAll!.at(-1)!);
    // residuals are at the noise level
    const rms = Math.sqrt(o.res.reduce((s, v) => s + v * v, 0) / o.res.length);
    expect(rms).toBeLessThan(1);
  });
});
