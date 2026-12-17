import { describe, expect, it } from 'vitest';
import type { RGB } from '../color';
import { dE00Lin } from './calibratedArm';
import {
  MARGIN_M,
  analyse,
  benefit,
  bootstrapD,
  compareArms,
  decide,
  freeze,
  gateAndBranch,
  jackknife,
  niPValue,
  spreadPerRecipe,
  spreadReport,
  tCdf,
  tUpper,
  twoWay,
  type Arm,
  type ArmComparison,
  type Errors,
  type Gate,
  type Jackknife,
  type Predictions,
  type SpreadReport,
  type TwoWay,
} from './job1Analysis';

const close = (a: number, b: number, tol = 1e-3) =>
  expect(Math.abs(a - b)).toBeLessThan(tol);

describe('Student t', () => {
  it('quantiles and cdf match the tables', () => {
    close(tUpper(3, 0.05), 2.353, 2e-3);
    close(tUpper(10, 0.05), 1.812, 2e-3);
    close(tUpper(1e6, 0.05), 1.645, 2e-3);
    close(tCdf(5, 0), 0.5, 1e-9);
    close(tCdf(3, 2.353) + (1 - tCdf(3, 2.353)), 1, 1e-12);
    close(1 - tCdf(3, 2.353), 0.05, 1e-3);
    close(tCdf(3, -2.353), 0.05, 1e-3);
  });
});

describe('two-way layout and Satterthwaite', () => {
  it('additive data: no interaction, the sum (MS_R + MS_C - 0) / (n k), df finite', () => {
    const a = [0, 2, 4];
    const b = [0, 1];
    const t = twoWay(a.map((x) => b.map((y) => x + y)));
    expect(t.msRC).toBeCloseTo(0, 12);
    expect(t.fallback).toBe(false);
    close(t.est, 2.5, 1e-12);
    close(t.variance, (t.msR + t.msC) / 6, 1e-12);
    expect(t.df).toBeGreaterThan(0);
    expect(Number.isFinite(t.df)).toBe(true);
  });
  it('MS_RC fallback: when MS_R + MS_C - MS_RC is not positive, (MS_R + MS_C) / (n k) is used', () => {
    // pure interaction: MS_R = MS_C = 0, MS_RC > 0 (negative raw estimate)
    const t = twoWay([
      [1, -1],
      [-1, 1],
    ]);
    expect(t.msRC).toBeGreaterThan(0);
    expect(t.fallback).toBe(true);
    expect(t.variance).toBe(0);
    // a mixed case with a positive but small main effect, interaction larger than both: fallback, variance positive
    const u = twoWay([
      [1.1, -1, 0],
      [-1, 1.1, 0.2],
      [0, 0.3, -1],
      [0.5, -0.4, 1.2],
    ]);
    expect(u.msR + u.msC - u.msRC).toBeLessThan(0);
    expect(u.fallback).toBe(true);
    close(u.variance, (u.msR + u.msC) / 12, 1e-12);
  });
  it('NI p-value is monotone in the estimate', () => {
    const base: Pick<TwoWay, 'est' | 'se' | 'df'> = { est: 0, se: 0.2, df: 5 };
    expect(niPValue(base, 0.27)).toBeLessThan(
      niPValue({ ...base, est: 0.2 }, 0.27),
    );
    expect(niPValue({ ...base, est: 0.27 }, 0.27)).toBeCloseTo(0.5, 9);
  });
});

const rgb = (v: number): RGB => [v, v, v];
/** predictions[s][z][r] from a function of (s, z, r) */
const preds = (
  nS: number,
  nZ: number,
  nR: number,
  f: (s: number, z: number, r: number) => number,
): Predictions =>
  Array.from({ length: nS }, (_, s) =>
    Array.from({ length: nZ }, (_, z) =>
      Array.from({ length: nR }, (_, r) => rgb(f(s, z, r))),
    ),
  );

describe('S_a: cross-set pairs only', () => {
  it('a hand case: within-set differences do not enter', () => {
    // recipe 0: seeds differ within a set by a lot, sets agree pairwise on the multiset {0.2, 0.6}; recipe 1: sets 0,1 equal, set 2 apart
    const p = preds(3, 2, 2, (s, z, r) =>
      r === 0 ? (z === 0 ? 0.2 : 0.6) : s === 2 ? 0.5 : 0.3,
    );
    const per = spreadPerRecipe(p);
    // recipe 1: seeds identical within sets; cross pairs: (0,1) 4 pairs of 0, (0,2) and (1,2) 8 pairs of d
    const d = dE00Lin(rgb(0.3), rgb(0.5));
    close(per[1], d, 1e-12);
    // recipe 0: every cross-set pair is (0.2|0.6 vs 0.2|0.6): half the 12 pairs are 0, half are d2; median = d2 / 2 (even count, 6 + 6)
    const d2 = dE00Lin(rgb(0.2), rgb(0.6));
    close(per[0], d2 / 2, 1e-12);
    // the 150-pair count of the plan: 4 sets x 5 seeds -> 6 pairs x 25
    const q = preds(4, 5, 1, (s) => 0.3 + 0.01 * s);
    expect(spreadPerRecipe(q)).toHaveLength(1);
  });
  it('a restriction to a subset of sets', () => {
    const p = preds(3, 1, 1, (s) => [0.3, 0.3, 0.6][s]);
    expect(spreadPerRecipe(p, [0, 1])[0]).toBe(0);
    expect(spreadPerRecipe(p, [0, 2])[0]).toBeGreaterThan(0);
  });
});

describe('jackknife', () => {
  it('equals sd / sqrt(k) for a mean, t at k - 1 df', () => {
    const v = [1, 2, 4, 9];
    const j = jackknife(
      4,
      (sets) => sets.reduce((s, i) => s + v[i], 0) / sets.length,
    );
    const m = 4;
    const sd = Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / 3);
    close(j.se, sd / 2, 1e-12);
    expect(j.df).toBe(3);
    close(j.upper - j.est, 2.353 * j.se, 5e-3 * j.se);
  });
});

const jk = (est: number, upper = est): Jackknife => ({
  est,
  se: 0,
  df: 3,
  lower: est,
  upper,
});
const report = (
  S: [number, number, number],
  dsUpper: [number, number],
): SpreadReport => ({
  S: { coord: S[0], lmeb: S[1], lmmap: S[2] },
  jackknife: { coord: jk(S[0]), lmeb: jk(S[1]), lmmap: jk(S[2]) },
  dS: { lmeb: jk(S[1] - S[0], dsUpper[0]), lmmap: jk(S[2] - S[0], dsUpper[1]) },
});

describe('G, C and the branch of section 3.3', () => {
  it('branch 1: coord meets the gate', () => {
    expect(gateAndBranch(report([1.4, 1.2, 2], [1, 1])).branch).toBe(1);
  });
  it('branch 2: coord fails, an arm meets the gate', () => {
    const g = gateAndBranch(report([3, 1.5, 2], [1, 1]));
    expect(g.branch).toBe(2);
    expect(g.G).toEqual(['lmeb']);
  });
  it('branch 4: nobody meets the gate, a challenger is shown more repeatable', () => {
    const g = gateAndBranch(report([3, 2, 2.5], [-0.1, 0.2]));
    expect(g.branch).toBe(4);
    expect(g.C).toEqual(['lmeb']);
  });
  it('branch 5: nobody meets the gate, nobody shown more repeatable', () => {
    expect(gateAndBranch(report([3, 2, 2.5], [0.1, 0.2])).branch).toBe(5);
  });
  it('the spread report on synthetic predictions', () => {
    const mk = (amp: number) =>
      preds(4, 3, 3, (s, z, r) => 0.3 + amp * (s + 0.1 * z) + 0.02 * r);
    const r = spreadReport(
      { coord: mk(0.05), lmeb: mk(0.01), lmmap: mk(0.02) },
      [0, 1, 2],
    );
    expect(r.S.lmeb).toBeLessThan(r.S.lmmap);
    expect(r.S.lmmap).toBeLessThan(r.S.coord);
    expect(r.dS.lmeb.est).toBeLessThan(0);
    expect(r.jackknife.coord.df).toBe(3);
  });
});

const cmp = (
  est: number,
  se = 0.1,
  df = 8,
): Record<string, never> | ArmComparison => {
  const D = { est, se, df } as TwoWay;
  const q = 1.86; // t(0.95, 8), exact value is irrelevant here: bounds are set below
  return {
    D,
    lower: est - q * se,
    upper: est + q * se,
    pNI: niPValue(D, MARGIN_M),
  };
};
const gate = (G: Arm[], C: Arm[], branch: Gate['branch']): Gate => ({
  G,
  C,
  branch,
});
const both = (
  a: ArmComparison,
  b: ArmComparison,
): Record<'lmeb' | 'lmmap', ArmComparison> => ({ lmeb: a, lmmap: b });
const c = (e: number, se?: number) => cmp(e, se) as ArmComparison;

describe('decision, five branches', () => {
  it('branch 1: both pass NI, the smaller point D wins', () => {
    const d = decide(
      gate(['coord', 'lmeb', 'lmmap'], [], 1),
      both(c(-0.5), c(-0.8)),
    );
    expect(d.defaultArm).toBe('lmmap');
    expect(d.niPassed).toEqual({ lmeb: true, lmmap: true });
  });
  it('branch 1: Holm is stricter than each p <= 0.05', () => {
    const x = c(0.0);
    // choose estimates so both p are between 0.025 and 0.05 under the Holm threshold alpha / 2 = 0.025
    const p1 = c(0.27 - 2.1 * 0.1, 0.1);
    const p2 = c(0.27 - 1.95 * 0.1, 0.1);
    expect(p1.pNI).toBeLessThan(0.05);
    expect(p1.pNI).toBeGreaterThan(0.025);
    expect(p2.pNI).toBeLessThan(0.05);
    expect(p2.pNI).toBeGreaterThan(0.025);
    const d = decide(gate(['coord', 'lmeb', 'lmmap'], [], 1), both(p1, p2));
    expect(d.defaultArm).toBe('coord');
    // one clearly passes (p < 0.025), the other between 0.025 and 0.05: Holm rejects both (second at 0.05)
    const d2 = decide(gate(['coord', 'lmeb', 'lmmap'], [], 1), both(x, p2));
    expect(d2.niPassed).toEqual({ lmeb: true, lmmap: true });
    expect(d2.defaultArm).toBe('lmeb');
  });
  it('branch 1: a challenger outside G is not tested; exact tie goes to lmeb', () => {
    const d = decide(gate(['coord', 'lmeb'], [], 1), both(c(-0.5), c(-0.9)));
    expect(d.defaultArm).toBe('lmeb');
    expect(d.niPassed.lmmap).toBeUndefined();
    const t = decide(
      gate(['coord', 'lmeb', 'lmmap'], [], 1),
      both(c(-0.5), c(-0.5)),
    );
    expect(t.defaultArm).toBe('lmeb');
  });
  it('branch 2: harm guard inside G; without shown harm the smallest point D wins; coord fails the gate', () => {
    // lmeb has a worse point D but no harm shown (wide interval); lmmap is better and within G
    const d = decide(
      gate(['lmeb', 'lmmap'], [], 2),
      both(c(0.4, 0.5), c(0.1, 0.1)),
    );
    expect(d.harmShown).toEqual({ lmeb: false, lmmap: false });
    expect(d.defaultArm).toBe('lmmap');
    expect(d.gateMet).toBe(true);
    // harm shown: lower bound above m
    const h = decide(gate(['lmeb'], [], 2), both(c(1.5, 0.1), c(0)));
    expect(h.harmShown.lmeb).toBe(true);
    expect(h.defaultArm).toBe('coord');
    expect(h.gateMet).toBe(false);
  });
  it('branch 4: harm guard within C; the gate stays unmet', () => {
    const d = decide(
      gate([], ['lmeb', 'lmmap'], 4),
      both(c(0.3, 0.5), c(1.5, 0.1)),
    );
    expect(d.harmShown).toEqual({ lmeb: false, lmmap: true });
    expect(d.defaultArm).toBe('lmeb');
    expect(d.gateMet).toBe(false);
  });
  it('branch 5: coord stays, gate unmet', () => {
    const d = decide(gate([], [], 5), both(c(-1), c(-1)));
    expect(d.defaultArm).toBe('coord');
    expect(d.gateMet).toBe(false);
    expect(d.switched).toBe(false);
  });
});

// errors[r][s][z] filled by a function
const errs = (
  nR: number,
  nS: number,
  nZ: number,
  f: (r: number, s: number, z: number) => number,
): Errors =>
  Array.from({ length: nR }, (_, r) =>
    Array.from({ length: nS }, (_, s) =>
      Array.from({ length: nZ }, (_, z) => f(r, s, z)),
    ),
  );

describe('D and its bootstrap sensitivity', () => {
  it('a constant difference gives a zero-width interval; the bootstrap is deterministic', () => {
    const a = errs(24, 4, 5, (r) => 3 + 0.1 * r);
    const b = errs(24, 4, 5, (r) => 2 + 0.1 * r);
    const R = Array.from({ length: 24 }, (_, i) => i);
    const d = compareArms(a, b, R);
    close(d.D.est, 1, 1e-12);
    expect(d.lower).toBeCloseTo(1, 9);
    const b1 = bootstrapD(a, b, R, 200);
    const b2 = bootstrapD(a, b, R, 200);
    expect(b1).toEqual(b2);
  });
});

describe('P2: the benefit rule', () => {
  const n = 28;
  const R28 = Array.from({ length: n }, (_, i) => i);
  const dark = [0, 1, 2, 3];
  it('the verdict flips exactly where the lower bound equals R', () => {
    const inp = {
      estimate: Array(n).fill(6),
      calibrated: errs(n, 4, 5, () => 2),
      dark,
    };
    const r = benefit(inp, 3.9999, MARGIN_M, 200);
    close(r.lower, 4, 1e-12);
    expect(r.earnsItsCost).toBe(true);
    expect(benefit(inp, 4, MARGIN_M, 200).earnsItsCost).toBe(false);
    expect(benefit(inp, 4.0001, MARGIN_M, 200).verdict).toBe(
      'benefit beyond repeatability not shown',
    );
  });
  it('dark regression only when the upper bound is below -m', () => {
    const mk = (darkB: number) => ({
      estimate: Array(n).fill(6),
      calibrated: errs(n, 4, 5, (r) =>
        R28.slice(0, 4).includes(r) ? 6 - darkB : 2,
      ),
      dark,
    });
    expect(benefit(mk(-0.5), 0, MARGIN_M, 200).dark.regression).toBe(true);
    expect(benefit(mk(-0.5), 0, MARGIN_M, 200).verdict).toBe(
      'earns its cost, except a shown regression in dark mixes',
    );
    expect(benefit(mk(-0.2), 0, MARGIN_M, 200).dark.regression).toBe(false);
    expect(benefit(mk(1), 0, MARGIN_M, 200).dark.regression).toBe(false);
  });
  it('the p90 route never changes the verdict', () => {
    // four recipes with a huge gain, the rest no gain: the median B is 0, the p90 difference is large
    const est = Array.from({ length: n }, (_, r) => (r < 4 ? 20 : 3));
    const cal = errs(n, 4, 5, (r) => (r < 4 ? 2 : 3));
    const r = benefit(
      { estimate: est, calibrated: cal, dark },
      1,
      MARGIN_M,
      300,
    );
    expect(r.p90.diff).toBeGreaterThan(5);
    expect(r.earnsItsCost).toBe(false);
    expect(r.verdict).toBe('benefit beyond repeatability not shown');
  });
});

describe('the two phases on synthetic inputs', () => {
  const nR = 28;
  const idx24 = Array.from({ length: 24 }, (_, i) => i + 4);
  const dark = [0, 1, 2, 3, 4];
  it('freeze: S_a, gate, branch, R and the power line from predictions alone', () => {
    const mk = (amp: number) =>
      preds(4, 5, nR, (s, z, r) => 0.3 + amp * s + 0.001 * z + 0.002 * r);
    const f = freeze({
      predictions: { coord: mk(0.03), lmeb: mk(0.005), lmmap: mk(0.01) },
      seeded24: idx24,
      dark,
    });
    expect(f.R.coord).toBe(f.spread.S.coord);
    expect(f.gate.branch).toBe(
      f.spread.S.coord <= 1.5
        ? 1
        : f.gate.G.length
          ? 2
          : f.gate.C.length
            ? 4
            : 5,
    );
    close(f.mde, 2.486475 * Math.sqrt(25 / 28 + 1.21 / 4), 1e-5);
    close(f.neededTrueB, f.R.coord + f.mde, 1e-12);
  });
  it('analyse: runs every part, deterministic, and reads the frozen branch', () => {
    const e = (base: number) =>
      errs(nR, 4, 5, (r, s, z) => base + 0.05 * r + 0.1 * s + 0.01 * z);
    const input = {
      errors: { coord: e(3), lmeb: e(2.9), lmmap: e(3.4) },
      estimate: Array.from({ length: nR }, (_, r) => 6 + 0.05 * r),
      seeded24: idx24,
      dark,
      frozen: {
        gate: {
          G: ['coord', 'lmeb', 'lmmap'] as Arm[],
          C: [],
          branch: 1 as const,
        },
        R: { coord: 1, lmeb: 1, lmmap: 1 },
      },
    };
    const a = analyse(input);
    expect(a.decision.branch).toBe(1);
    expect(a.comparison.lmeb.D.est).toBeLessThan(0);
    expect(a.comparison28.lmmap.D.est).toBeGreaterThan(0);
    expect(a.benefit.coord.earnsItsCost).toBe(true);
    expect(a.benefitCoord24.B).toBeGreaterThan(0);
    expect(analyse(input)).toEqual(a);
  });
});
