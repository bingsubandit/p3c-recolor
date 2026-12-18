import { describe, expect, it } from 'vitest';
import type { RGB } from '../color';
import { dE00Lin } from './calibratedArm';
import { mulberry32 } from './calibratedArm';
import {
  ARMS,
  MARGIN_M,
  PAIRS,
  SPREAD_GATE_S,
  analyse,
  benefit,
  bootstrapD,
  compareArms,
  freeze,
  jackknife,
  meanError,
  medianErrorSensitivity,
  pairwise,
  releaseGateReport,
  selectArm,
  selectionOptimism,
  spreadPerRecipe,
  spreadReport,
  tCdf,
  tUpper,
  twoWay,
  type Arm,
  type ArmComparison,
  type Errors,
  type Pair,
  type Predictions,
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

describe('the spread report', () => {
  it('the spread report on synthetic predictions', () => {
    const mk = (amp: number) =>
      preds(4, 3, 3, (s, z, r) => 0.3 + amp * (s + 0.1 * z) + 0.02 * r);
    const r = spreadReport(
      { coord: mk(0.05), lmeb: mk(0.01), lmmap: mk(0.02) },
      [0, 1, 2],
    );
    expect(r.S.lmeb).toBeLessThan(r.S.lmmap);
    expect(r.S.lmmap).toBeLessThan(r.S.coord);
    expect(r.dS['lmeb-coord'].est).toBeLessThan(0);
    expect(Object.keys(r.dS)).toEqual([
      'lmeb-coord',
      'lmmap-coord',
      'lmmap-lmeb',
    ]);
    expect(r.dS['lmmap-lmeb'].est).toBeGreaterThan(0);
    expect(r.jackknife.coord.df).toBe(3);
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

// ---- Amendment 2: the lowest point E ships ---------------------------------------------------------------------------

/** A pair table from hand values: D(a, b) = E_a - E_b with a common se and df (df large: t(0.025) = 1.960). */
const handPairs = (
  E: Record<Arm, number>,
  se = 0.1,
  df = 1e6,
): Record<Pair, ArmComparison> => {
  const out = {} as Record<Pair, ArmComparison>;
  for (const p of PAIRS) {
    const [a, b] = p.split('-') as [Arm, Arm];
    out[p] = {
      D: { est: E[a] - E[b], se, df } as TwoWay,
      lower: 0,
      upper: 0,
    };
  }
  return out;
};
const T = 1.96;

describe('selectArm: the lowest point E ships (Amendment 2)', () => {
  it('the point-best arm is always in A, and is chosen', () => {
    for (const E of [
      { coord: 3, lmeb: 2.9, lmmap: 3.1 },
      { coord: 3, lmeb: 3.4, lmmap: 2.2 },
      { coord: 2, lmeb: 2.01, lmmap: 2.02 },
    ]) {
      const s = selectArm(E, handPairs(E));
      const best = ARMS.reduce((x, y) => (E[y] < E[x] ? y : x));
      expect(s.chosen).toBe(best);
      expect(s.A).toContain(best);
      expect(s.decidedBy).toBe('error');
    }
  });
  it('an arm leaves A exactly where its Bonferroni lower bound passes 0 (hand t, both sides)', () => {
    // lmmap vs lmeb: D = E_lmmap - E_lmeb, margin T * se = 0.196
    const mk = (gap: number) => {
      const E = { coord: 9, lmeb: 3, lmmap: 3 + gap };
      return selectArm(E, handPairs(E));
    };
    expect(mk(0.19).A).toContain('lmmap');
    expect(mk(0.2).A).not.toContain('lmmap');
    // coord (E = 9) is excluded in both
    expect(mk(0.19).A).not.toContain('coord');
    // the critical value is t(0.025) at the pair's df
    expect(Math.abs(mk(0.19).crit['lmmap-lmeb'] - T)).toBeLessThan(2e-3);
  });
  it('the lowest E wins when the set has several members, whatever the spread', () => {
    const E = { coord: 3, lmeb: 2.95, lmmap: 3.05 };
    const s = selectArm(E, handPairs(E, 0.5));
    expect(s.A).toEqual(['coord', 'lmeb', 'lmmap']);
    expect(s.chosen).toBe('lmeb');
  });
  it('an exact tie goes to coord, then lmeb, then lmmap', () => {
    const t = (E: Record<Arm, number>) => selectArm(E, handPairs(E));
    const all = t({ coord: 3, lmeb: 3, lmmap: 3 });
    expect(all.chosen).toBe('coord');
    expect(all.decidedBy).toBe('order');
    expect(t({ coord: 4, lmeb: 3, lmmap: 3 }).chosen).toBe('lmeb');
    expect(t({ coord: 4, lmeb: 3, lmmap: 3 }).decidedBy).toBe('order');
    expect(t({ coord: 3, lmeb: 4, lmmap: 3 }).chosen).toBe('coord');
    expect(t({ coord: 4, lmeb: 5, lmmap: 3 }).decidedBy).toBe('error');
  });
  it('U on a hand case', () => {
    const E = { coord: 3, lmeb: 2.9, lmmap: 3.1 };
    const s = selectArm(E, handPairs(E));
    expect(s.chosen).toBe('lmeb');
    // max(0, -0.1 + 0.196, -0.2 + 0.196)
    expect(Math.abs(s.U - 0.096)).toBeLessThan(2e-3);
    // a clear winner: U is 0
    const W = { coord: 9, lmeb: 3, lmmap: 9 };
    expect(selectArm(W, handPairs(W)).U).toBe(0);
  });
  it('E_a - E_b equals compareArms D.est to 1e-12, for all 3 pairs', () => {
    const rnd = mulberry32(7);
    const e = (off: number) =>
      errs(24, 4, 5, (r, s, z) => off + 0.3 * r + rnd() + 0.1 * s + 0.01 * z);
    const errors = { coord: e(3), lmeb: e(2.5), lmmap: e(2.8) };
    const R = Array.from({ length: 24 }, (_, i) => i);
    const pw = pairwise(errors, R);
    for (const p of PAIRS) {
      const [a, b] = p.split('-') as [Arm, Arm];
      expect(
        Math.abs(
          meanError(errors[a], R) -
            meanError(errors[b], R) -
            compareArms(errors[a], errors[b], R).D.est,
        ),
      ).toBeLessThan(1e-12);
      expect(pw[p].D.est).toBe(compareArms(errors[a], errors[b], R).D.est);
    }
  });
  it('the median sensitivity: mean over calibrations of the median over recipes', () => {
    // recipe errors 1, 2, 10 for every calibration: median 2
    const e = errs(3, 2, 2, (r) => [1, 2, 10][r]);
    expect(medianErrorSensitivity(e, [0, 1, 2])).toBe(2);
    expect(meanError(e, [0, 1, 2])).toBeCloseTo(13 / 3, 12);
  });
});

describe('the selection reads no spread or gate', () => {
  const nR = 28;
  const idx24 = Array.from({ length: 24 }, (_, i) => i + 4);
  const e = (base: number) =>
    errs(nR, 4, 5, (r, s, z) => base + 0.05 * r + 0.1 * s + 0.01 * z);
  const input = (R: Record<Arm, number>) => ({
    errors: { coord: e(3), lmeb: e(2.9), lmmap: e(3.4) },
    estimate: Array.from({ length: nR }, (_, r) => 6 + 0.05 * r),
    seeded24: idx24,
    dark: [0, 1, 2, 3, 4],
    frozen: { R },
  });
  it('S_a above or below 1.5 never changes the choice; a larger spread does not stop the lowest E', () => {
    const low = analyse(input({ coord: 1, lmeb: 1, lmmap: 1 }));
    const high = analyse(input({ coord: 1, lmeb: 9, lmmap: 0.2 }));
    expect(low.selection).toEqual(high.selection);
    expect(low.selection.chosen).toBe('lmeb');
    expect(high.releaseGate.lmeb.meetsSpread).toBe(false);
    expect(low.releaseGate.lmeb.meetsSpread).toBe(true);
    expect(SPREAD_GATE_S).toBe(1.5);
  });
  it('analyse outputs E, the choice, A, U, the optimism and the D table; deterministic', () => {
    const a = analyse(input({ coord: 1, lmeb: 1, lmmap: 1 }));
    expect(a.E.lmeb).toBeLessThan(a.E.coord);
    expect(a.selection.chosen).toBe('lmeb');
    expect(a.selection28.chosen).toBe('lmeb');
    expect(Object.keys(a.pairwise).sort()).toEqual([...PAIRS].sort());
    expect(Object.keys(a.bootstrapD).sort()).toEqual([...PAIRS].sort());
    expect(a.pairwise['lmeb-coord'].D.est).toBeLessThan(0);
    expect(a.pairwise28['lmmap-coord'].D.est).toBeGreaterThan(0);
    expect(a.benefitShipped).toEqual({
      arm: 'lmeb',
      label: 'used for selection',
    });
    expect(a.benefit.coord.lowerAboveZero).toBe(true);
    expect(analyse(input({ coord: 1, lmeb: 1, lmmap: 1 }))).toEqual(a);
  });
  it('the coord choice is labelled clean', () => {
    const inp = input({ coord: 1, lmeb: 1, lmmap: 1 });
    inp.errors.coord = e(1);
    expect(analyse(inp).benefitShipped).toEqual({
      arm: 'coord',
      label: 'clean',
    });
  });
});

describe('release gate report', () => {
  it('median, p90 and S_a against 5, 8 and 1.5; reported only', () => {
    const flat = (v: number) => errs(10, 2, 2, (r) => v + (r === 9 ? 10 : 0));
    const g = releaseGateReport(
      { coord: flat(1), lmeb: flat(6), lmmap: flat(1) },
      Array.from({ length: 10 }, (_, i) => i),
      { coord: 1.4, lmeb: 1.5, lmmap: 1.6 },
    );
    expect(g.coord.median).toBe(1);
    expect(g.coord.meetsMedian).toBe(true);
    expect(g.lmeb.meetsMedian).toBe(false);
    expect(g.lmeb.p90).toBeCloseTo(7, 9);
    expect(g.lmeb.meetsP90).toBe(true);
    expect(g.coord.meetsSpread).toBe(true);
    expect(g.lmeb.meetsSpread).toBe(true);
    expect(g.lmmap.meetsSpread).toBe(false);
  });
});

describe('selection optimism and the coverage of A', () => {
  const R24 = Array.from({ length: 24 }, (_, i) => i);
  it('is deterministic for its seed and near 0 when one arm dominates', () => {
    const rnd = mulberry32(11);
    const noise = errs(24, 4, 3, () => rnd());
    const mk = (off: number): Errors =>
      noise.map((r) => r.map((s) => s.map((v) => v + off)));
    const errors = { coord: mk(3), lmeb: mk(8), lmmap: mk(8) };
    const a = selectionOptimism(errors, R24, 2026121704, 300);
    expect(selectionOptimism(errors, R24, 2026121704, 300)).toEqual(a);
    expect(Math.abs(a.optimism)).toBeLessThan(0.05);
    expect(a.chosenShare.coord).toBe(1);
  });
  it('is positive when three arms are nearly equal (winner curse)', () => {
    const rnd = mulberry32(5);
    const mk = (): Errors => {
      const rec = Array.from({ length: 24 }, () => rnd());
      const set = Array.from({ length: 4 }, () => rnd());
      return errs(24, 4, 3, (r, s) => 3 + rec[r] + set[s] + 0.5 * rnd());
    };
    const a = selectionOptimism(
      { coord: mk(), lmeb: mk(), lmmap: mk() },
      R24,
      2026121704,
      400,
    );
    expect(a.optimism).toBeGreaterThan(0);
  });
  it('A contains the true best at about the nominal level in a seeded simulation', () => {
    const rnd = mulberry32(2026121704);
    const gauss = () =>
      Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
    const mu: Record<Arm, number> = { coord: 3.0, lmeb: 3.1, lmmap: 3.1 };
    const reps = 400;
    let hit = 0;
    for (let i = 0; i < reps; i++) {
      const rec = Array.from({ length: 24 }, () => 1 * gauss());
      const set = Array.from({ length: 4 }, () => 0.3 * gauss());
      const arm = (a: Arm): Errors => {
        const inter = Array.from({ length: 24 }, () =>
          Array.from({ length: 4 }, () => 0.3 * gauss()),
        );
        return errs(24, 4, 1, (r, s) => mu[a] + rec[r] + set[s] + inter[r][s]);
      };
      const errors = {
        coord: arm('coord'),
        lmeb: arm('lmeb'),
        lmmap: arm('lmmap'),
      };
      const E = {
        coord: meanError(errors.coord, R24),
        lmeb: meanError(errors.lmeb, R24),
        lmmap: meanError(errors.lmmap, R24),
      };
      if (selectArm(E, pairwise(errors, R24)).A.includes('coord')) hit++;
    }
    // reported: the coverage of the confidence set for the true best (coord); nominal 0.95
    expect(hit / reps).toBeGreaterThanOrEqual(0.93);
  });
});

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
  it('lowerAboveZero is reported and never changes earnsItsCost', () => {
    const inp = {
      estimate: Array(n).fill(6),
      calibrated: errs(n, 4, 5, () => 2),
      dark,
    };
    const hi = benefit(inp, 3.9999, MARGIN_M, 200);
    expect(hi.lowerAboveZero).toBe(true);
    expect(hi.earnsItsCost).toBe(true);
    // lower = 4 > 0 but R = 4: not earned, yet lowerAboveZero stays true
    const edge = benefit(inp, 4, MARGIN_M, 200);
    expect(edge.lowerAboveZero).toBe(true);
    expect(edge.earnsItsCost).toBe(false);
    // no gain at all: lower = 0, so lowerAboveZero is false; with R = -1 it still earns its cost
    const flat = benefit(
      { estimate: Array(n).fill(2), calibrated: errs(n, 4, 5, () => 2), dark },
      -1,
      MARGIN_M,
      200,
    );
    expect(flat.lowerAboveZero).toBe(false);
    expect(flat.earnsItsCost).toBe(true);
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
  it('freeze: S_a, the reported spread gate, R and the power line from predictions alone', () => {
    const mk = (amp: number) =>
      preds(4, 5, nR, (s, z, r) => 0.3 + amp * s + 0.001 * z + 0.002 * r);
    const f = freeze({
      predictions: { coord: mk(0.03), lmeb: mk(0.005), lmmap: mk(0.01) },
      seeded24: idx24,
      dark,
    });
    expect(f.R.coord).toBe(f.spread.S.coord);
    expect('gate' in f).toBe(false);
    expect('tieBreakOrder' in f).toBe(false);
    for (const a of ARMS)
      expect(f.spreadGate[a]).toEqual({
        S: f.spread.S[a],
        meets: f.spread.S[a] <= 1.5,
      });
    close(f.mde, 2.486475 * Math.sqrt(25 / 28 + 1.21 / 4), 1e-5);
    close(f.neededTrueB, f.R.coord + f.mde, 1e-12);
  });
  it('analyse: reads only R from the freeze, runs every part, deterministic', () => {
    const e = (base: number) =>
      errs(nR, 4, 5, (r, s, z) => base + 0.05 * r + 0.1 * s + 0.01 * z);
    const input = {
      errors: { coord: e(3), lmeb: e(2.9), lmmap: e(3.4) },
      estimate: Array.from({ length: nR }, (_, r) => 6 + 0.05 * r),
      seeded24: idx24,
      dark,
      frozen: { R: { coord: 1, lmeb: 1, lmmap: 1 } },
    };
    const a = analyse(input);
    expect(a.selection.chosen).toBe('lmeb');
    expect(a.pairwise['lmmap-coord'].D.est).toBeGreaterThan(0);
    expect(a.benefit.coord.earnsItsCost).toBe(true);
    expect(a.benefitCoord24.B).toBeGreaterThan(0);
    expect(analyse(input)).toEqual(a);
  });
});
