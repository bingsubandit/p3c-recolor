import { describe, expect, it } from 'vitest';
import { recipeKey } from '../optimizer';
import type { Recipe } from '../types';
import { fitTarget } from '../lightmodel/photonBudget';
import {
  assemble,
  coverageOf as coverageOfRule,
  duBiasOf,
  mmseDu,
  MU_PRIOR_SD,
  PHOTO_SD_DE00,
  SIGMA_MODEL_PRIOR,
  type CoverageInput,
  type RecipeRow,
} from './cardCoverage';
import {
  bandT,
  decideParams,
  DECISION_EPS,
  eliminate,
  flipBound,
  jackknifeBiasCorrected,
  jackknifeSd,
  studentCdf,
  logRatios,
  RIDGE,
  type Blocks,
} from './coverageDecision';
import { studentUpper } from './guards';

/** every test here runs the S5 rule, which is off by default in production */
const coverageOf = (
  rows: Parameters<typeof coverageOfRule>[0],
  inp: Parameters<typeof coverageOfRule>[1],
  noise: Parameters<typeof coverageOfRule>[2] = {},
) => coverageOfRule(rows, inp, { ...noise, rule: 's5' });
const sp = MU_PRIOR_SD ** 2;
const rec = (slots: number[], ratios: number[]): Recipe => ({ slots, ratios });
const rowsOf = (list: [Recipe, RecipeRow][]) =>
  new Map(list.map(([r, w]) => [recipeKey(r), w]));
const mats = [1, 2].map((s) => ({ slot: s, name: `M${s}` }));
const s2Of = (perFilament = 3) =>
  PHOTO_SD_DE00 ** 2 +
  fitTarget(perFilament) ** 2 +
  SIGMA_MODEL_PRIOR.sigma ** 2;
/** a pure observation (reproduced exactly) */
const pure = (s: number, extra: Partial<RecipeRow> = {}): RecipeRow => ({
  slots: [s - 1],
  g: [[0], [0], [0]],
  kappa: [1, 1, 1],
  duDtheta: [0, 0, 0],
  ...extra,
});
/** a mixture with the same effective derivative in the three channels */
const mixRow = (
  slots: number[],
  g: number[],
  extra: Partial<RecipeRow> = {},
): RecipeRow => ({
  slots: slots.map((s) => s - 1),
  g: [0, 1, 2].map(() => [...g]),
  kappa: [1, 1, 1],
  ...extra,
});
const input = (
  recipes: Recipe[],
  refs: CoverageInput['refs'] = {},
): CoverageInput => ({
  recipes,
  cells: recipes.filter((r) => r.slots.length > 1).length,
  stage: 'limited',
  materials: mats,
  refs,
});
const decisions = (c: ReturnType<typeof coverageOf>, ch = 0) =>
  c.materials.map((m) => m.mut[ch].decision);

describe('step 6 decision on given rows (no Monte Carlo): identifiable, unidentifiable, collinear, omitted variable', () => {
  const solos = [rec([1], [1]), rec([2], [1])];
  const mA = rec([1, 2], [0.5, 0.5]);
  const mB = rec([1, 2], [0.3, 0.7]);
  const build = (gA: number[], gB: number[]) =>
    coverageOf(
      rowsOf([
        [solos[0], pure(1)],
        [solos[1], pure(2)],
        [mA, mixRow([1, 2], gA)],
        [mB, mixRow([1, 2], gB)],
      ]),
      input([...solos, mA, mB]),
    );

  it('identifiable: separate sensitivities above the break-even are fitted, with D = ln(V / sigma_p^2) in closed form', () => {
    const g = 3;
    const c = build([g, 0], [0, g]);
    expect(decisions(c)).toEqual(['fit', 'fit']);
    const a = (3 * g * g) / s2Of();
    const p = c.materials[0].mut[0];
    expect(p.V).toBeCloseTo(1 / a, 6);
    expect(p.D).toBeCloseTo(Math.log(1 / a / sp), 6);
    expect(c.free).toContainEqual([0, 0]);
    expect(c.free).toHaveLength(6);
    expect(c.calibrated).toEqual([0, 1]);
    // below the break-even g* = sqrt(sigma_o^2 / 3) / ln 2 the estimate is the better of the two
    const gStar = Math.sqrt(s2Of() / 3) / Math.LN2;
    expect(decisions(build([gStar * 0.9, 0], [0, gStar * 0.9]))).toEqual([
      'keep',
      'keep',
    ]);
    expect(decisions(build([gStar * 1.1, 0], [0, gStar * 1.1]))).toEqual([
      'fit',
      'fit',
    ]);
  });

  it('unidentifiable: no sensitivity at all is kept, with D saturated by the numerical ridge, not infinite', () => {
    const c = build([3, 0], [3, 0]);
    expect(c.materials[1].mut[0].decision).toBe('keep');
    // V = 1 / (ridge in units of the prior information) = sigma_p^2 / RIDGE
    expect(c.materials[1].mut[0].D).toBeCloseTo(Math.log(1 / RIDGE), 3);
    expect(c.materials[0].mut[0].decision).toBe('fit');
  });

  it('collinear: one mixture with equal sensitivity to two filaments frees neither; a second mixture that separates them frees both', () => {
    const one = coverageOf(
      rowsOf([
        [solos[0], pure(1)],
        [solos[1], pure(2)],
        [mA, mixRow([1, 2], [50, 50])],
      ]),
      input([...solos, mA]),
    );
    expect(decisions(one)).toEqual(['keep', 'keep']);
    const two = build([50, 50], [50, -50]);
    expect(decisions(two)).toEqual(['fit', 'fit']);
    // the Schur complement is what the data say about one filament with the other unknown: (a (1 - r^2))^-1
    const m = 3 / s2Of();
    expect(two.materials[0].mut[0].V).toBeCloseTo(1 / (2 * m * 50 * 50), 9);
  });

  it('omitted variable: a parameter kept at the estimate passes its error to a correlated free one, V = 1/a11 + (a12/a11)^2 sigma_p^2', () => {
    const A = [
      [4, 3],
      [3, 4],
    ];
    const blocks: Blocks = {
      A,
      B: [
        [0, 0],
        [0, 0],
      ],
      S: [
        [0, 0],
        [0, 0],
      ],
    };
    const both = logRatios(blocks, [true, true], [true, true], [sp, sp]);
    expect(Math.exp(both[0]) * sp).toBeCloseTo(4 / (16 - 9), 5);
    const one = logRatios(blocks, [true, false], [true, true], [sp, sp]);
    expect(Math.exp(one[0]) * sp).toBeCloseTo(1 / 4 + (3 / 4) ** 2 * sp, 5);
    // the parameter that is out would see, if it joined, the same V as when both are free
    expect(one[1]).toBeCloseTo(both[1], 9);
    // elimination, a cascade: with both free V = (0.59, 0.61) > sigma_p^2 = 0.48, the worse one goes, and the other then
    // has V = 1/4 + (3/4)^2 sigma_p^2 = 0.52 > sigma_p^2 and goes too
    const cascade: Blocks = {
      ...blocks,
      A: [
        [4, 3],
        [3, 3.9],
      ],
    };
    expect(eliminate(cascade, [true, true], [sp, sp])).toEqual([false, false]);
    // one dropped parameter is enough when the other has information to spare: V = (0.50, 0.44), then 1/4.5 + (3/4.5)^2 sp = 0.44
    const stays: Blocks = {
      ...blocks,
      A: [
        [4, 3],
        [3, 4.5],
      ],
    };
    expect(eliminate(stays, [true, true], [sp, sp])).toEqual([false, true]);
  });

  it('a filament without an accepted pure observation is never a candidate, and its error is carried by the others', () => {
    const c = coverageOf(
      rowsOf([
        [solos[0], pure(1)],
        [mA, mixRow([1, 2], [6, 5])],
        [mB, mixRow([1, 2], [5, 6])],
      ]),
      input([solos[0], mA, mB]),
    );
    expect(c.materials[1].mut.map((p) => p.candidate)).toEqual([
      false,
      false,
      false,
    ]);
    expect(c.materials[1].mut.map((p) => p.decision)).toEqual([
      'keep',
      'keep',
      'keep',
    ]);
    // filament 1 is judged with filament 2 fixed at the estimate: its V is larger than the all-free marginal
    const free = coverageOf(
      rowsOf([
        [solos[0], pure(1)],
        [solos[1], pure(2)],
        [mA, mixRow([1, 2], [6, 5])],
        [mB, mixRow([1, 2], [5, 6])],
      ]),
      input([...solos, mA, mB]),
    );
    expect(c.materials[0].mut[0].V).toBeGreaterThan(free.materials[0].mut[0].V);
  });
});

describe('the band: jackknife over batches, the three-state Student multiplier t', () => {
  it('jackknife sd of a mean equals its standard error; a constant has none; non-finite replicates give none', () => {
    const x = [1, 2, 4, 8, 3, 5, 7, 6];
    const mean = x.reduce((a, b) => a + b, 0) / x.length;
    const se = Math.sqrt(
      x.reduce((a, b) => a + (b - mean) ** 2, 0) / (x.length - 1) / x.length,
    );
    const loo = x.map(
      (_, i) => (x.reduce((a, b) => a + b, 0) - x[i]) / (x.length - 1),
    );
    expect(jackknifeSd(loo)).toBeCloseTo(se, 12);
    expect(jackknifeSd([3, 3, 3, 3])).toBe(0);
    expect(jackknifeSd([1, NaN])).toBe(0);
  });

  // S5 v2 (Dec 16, independent review): t is no longer the Bonferroni quantile at eps / (2 m) (that bound was for two
  // states and over all decisions; D-d puts eps per decision). It is the smallest t whose three-state flip bound is eps.
  it('t solves the three-state flip bound per decision: the maximum over the true distance is at 0, 2 F(-t)^2 = eps, t = 1.657 at 7 df', () => {
    const t = bandT(7);
    expect(t).toBeCloseTo(1.6573, 3);
    expect(flipBound(t, 7)).toBeCloseTo(DECISION_EPS, 6);
    // the maximum over d is at d = 0: 2 alpha^2 with alpha = F(-t)
    const a = studentCdf(7, -t);
    expect(2 * a * a).toBeCloseTo(DECISION_EPS, 6);
    for (const d of [0.25, 0.5, 1, 2, 4, 8])
      expect(2 * studentCdf(7, -t - d) * studentCdf(7, -t + d)).toBeLessThan(
        DECISION_EPS,
      );
    // the two-state quantile at eps / 2 would be too wide for it: 2 alpha^2 is far below 2 alpha
    expect(t).toBeLessThan(studentUpper(7, DECISION_EPS / 2));
    // more batches, a smaller t; a stricter requirement, a larger t; no batches, no band
    expect(bandT(30)).toBeLessThan(bandT(7));
    expect(bandT(7, 0.001)).toBeGreaterThan(t);
    expect(bandT(0)).toBe(0);
    expect(bandT(7)).toBe(bandT(7));
  });

  it('student cdf: symmetric, 1/2 at 0, the table value at 7 df', () => {
    expect(studentCdf(7, 0)).toBeCloseTo(0.5, 12);
    expect(studentCdf(7, 1.5) + studentCdf(7, -1.5)).toBeCloseTo(1, 12);
    expect(studentCdf(7, studentUpper(7, 0.025))).toBeCloseTo(0.975, 6);
  });

  it('jackknife bias-corrected statistic: B D - (B - 1) mean of the leave-one-out values, exact for a statistic with O(1/B) bias', () => {
    // plug-in variance (1/B) sum (x - mean)^2 has bias -sigma^2 / B; its jackknife correction is the unbiased variance
    const x = [1, 2, 4, 8, 3, 5, 7, 6];
    const B = x.length;
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    const plug = (v: number[]) => {
      const m = mean(v);
      return mean(v.map((y) => (y - m) ** 2));
    };
    const loo = x.map((_, i) => plug(x.filter((__, j) => j !== i)));
    const unbiased = (plug(x) * B) / (B - 1);
    expect(jackknifeBiasCorrected(plug(x), loo)).toBeCloseTo(unbiased, 12);
    // without batches, or with a non-finite replicate, D itself
    expect(jackknifeBiasCorrected(2.5, [])).toBe(2.5);
    expect(jackknifeBiasCorrected(2.5, [1, NaN, 3])).toBe(2.5);
    // equal replicates leave D unchanged
    expect(jackknifeBiasCorrected(2.5, [2.5, 2.5, 2.5])).toBeCloseTo(2.5, 12);
  });

  /** rows with per-batch gradients: the mean, the cross-batch product and the batches themselves */
  const batched = (
    slots: number[],
    gb: number[][][],
    sUb?: number[][][],
  ): RecipeRow => {
    const B = gb[0].length;
    const k = slots.length;
    const g = gb.map((ch) =>
      Array.from({ length: k }, (_, a) => ch.reduce((s, b) => s + b[a], 0) / B),
    );
    const gg = gb.map((ch) =>
      Array.from({ length: k }, (_, a) =>
        Array.from({ length: k }, (__, d) => {
          const sa = ch.reduce((s, b) => s + b[a], 0);
          const sd = ch.reduce((s, b) => s + b[d], 0);
          const sq = ch.reduce((s, b) => s + b[a] * b[d], 0);
          return (sa * sd - sq) / (B * (B - 1));
        }),
      ),
    );
    return {
      slots: slots.map((s) => s - 1),
      g,
      gg,
      gB: gb,
      kappa: [1, 1, 1],
      ...(sUb
        ? {
            sU: sUb.map((ch) =>
              Array.from(
                { length: k },
                (_, a) => ch.reduce((s, b) => s + b[a], 0) / B,
              ),
            ),
            sUB: sUb,
          }
        : {}),
    };
  };
  const mA = rec([1, 2], [0.5, 0.5]);
  const mB = rec([1, 2], [0.3, 0.7]);
  const solos = [rec([1], [1]), rec([2], [1])];
  const batch = (first: boolean, spread: number, lvl: number) =>
    [0, 1, 2].map(() =>
      Array.from({ length: 8 }, (_, i) => {
        const v = lvl + (i % 2 ? spread : -spread);
        return first ? [v, 0] : [0, v];
      }),
    );
  const run = (spread: number, lvl = 3) =>
    coverageOf(
      rowsOf([
        [solos[0], pure(1)],
        [solos[1], pure(2)],
        [mA, batched([1, 2], batch(true, spread, lvl))],
        [mB, batched([1, 2], batch(false, spread, lvl))],
      ]),
      input([...solos, mA, mB]),
    );

  it('jackknife replicate equals the rows rebuilt from the other batches', () => {
    const gb = [0, 1, 2].map((c) =>
      Array.from({ length: 8 }, (_, b) => [
        3 + 0.4 * b - c * 0.1,
        1 + 0.2 * b * (c + 1),
      ]),
    );
    const sub = gb.map((ch) => ch.filter((_, b) => b !== 5));
    const full = rowsOf([
      [mA, batched([1, 2], gb)],
      [solos[0], pure(1)],
      [solos[1], pure(2)],
    ]);
    const part = rowsOf([
      [mA, batched([1, 2], sub)],
      [solos[0], pure(1)],
      [solos[1], pure(2)],
    ]);
    const inp = input([...solos, mA]);
    const a = assemble(full, inp, 1, new Set(), 5);
    const b = assemble(part, inp, 1, new Set());
    for (let i = 0; i < a.dim; i++)
      for (let j = 0; j < a.dim; j++)
        expect(a.A[i][j]).toBeCloseTo(b.A[i][j], 9);
  });

  it('a spread of the batches widens the band: a parameter just inside decisively fit with no spread becomes borderline with spread', () => {
    // mixture A fixes filament 1 at about 1.3 times the break-even; a spread makes D uncertain by more than its distance to 0
    const gStar = Math.sqrt(s2Of() / 3) / Math.LN2;
    const lvl = gStar * 1.3;
    const calm = run(0.0001, lvl);
    const noisy = run(lvl * 0.6, lvl);
    expect(calm.materials[0].mut[0].decision).toBe('fit');
    expect(noisy.materials[0].mut[0].sMc).toBeGreaterThan(
      calm.materials[0].mut[0].sMc,
    );
    expect(noisy.materials[0].mut[0].decision).toBe('borderline');
    expect(noisy.materials[0].mut[0].growth).toBe(true);
    // S5 v2: borderline is a label only. The action is the sign of g = D_J + s^2 / 2: this pair has g < 0 and is
    // fitted although it is labelled borderline (before v2 a borderline pair kept the estimate)
    expect(noisy.materials[0].mut[0].g).toBeLessThan(0);
    expect(noisy.free.some(([f, c]) => f === 0 && c === 0)).toBe(true);
  });

  it('the band can only turn a decision into borderline, never flip fit to keep: every decision is on the side of the sign of D', () => {
    for (const spread of [0.0001, 0.5, 1, 2])
      for (const lvl of [1, 3, 8]) {
        const c = run(spread, lvl);
        for (const m of c.materials)
          for (const p of m.mut) {
            if (!p.candidate) continue;
            if (p.decision === 'fit') expect(p.D).toBeLessThan(0);
            if (p.decision === 'keep') expect(p.D).toBeGreaterThan(0);
          }
      }
  });
});

describe('root mean square error of the albedo follow-up du/dtheta (shrinkage bias) and the Fieller set', () => {
  it('the bias of the Wiener estimate follows from the MMSE formula: -rho v / (mU^2 + v), and its simulation agrees', () => {
    // the closed form against the estimator itself on one draw
    const mT = 0.7;
    const mU = 1.9;
    const v = 0.8;
    expect(mmseDu(mT, mU, v) - -mT / mU).toBeCloseTo(
      duBiasOf(-mT / mU, mU, v),
      12,
    );
    // simulation: T = -rho U, mT ~ N(T, sT^2), mU ~ N(U, v); E[mmseDu] is about kappa rho with kappa = U^2 / (U^2 + v)
    let st = 20261216;
    const u = () => {
      st = (st + 0x6d2b79f5) | 0;
      let t = Math.imul(st ^ (st >>> 15), 1 | st);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const normal = () =>
      Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
    const rho = -0.9;
    const U = 2.5;
    const V = 0.5 ** 2;
    const reps = 40000;
    let sum = 0;
    for (let i = 0; i < reps; i++)
      sum += mmseDu(-rho * U + 0.1 * normal(), U + Math.sqrt(V) * normal(), V);
    const expectedBias = duBiasOf(rho, U, V);
    expect(sum / reps - rho).toBeCloseTo(expectedBias, 1);
    // no variance in mU: no bias; a saturated wall (mU = 0): everything is shrunk away
    expect(duBiasOf(1.2, 3, 0)).toBeCloseTo(0, 12);
    expect(duBiasOf(1.2, 0, 0)).toBeCloseTo(0, 12);
  });

  const solos = [rec([1], [1]), rec([2], [1])];
  const mA = rec([1, 2], [0.5, 0.5]);
  const mB = rec([1, 2], [0.3, 0.7]);
  const withBias = (bias: number, bounded: boolean) =>
    coverageOf(
      rowsOf([
        [
          solos[0],
          pure(1, {
            dRdu: [0.5, 0.5, 0.5],
            duBias: [bias, bias, bias],
            duBounded: [bounded, bounded, bounded],
          }),
        ],
        [solos[1], pure(2, { dRdu: [0.5, 0.5, 0.5] })],
        [mA, mixRow([1, 2], [3, 0], { sU: [0, 1, 2].map(() => [0.8, 0]) })],
        [mB, mixRow([1, 2], [0, 3])],
      ]),
      input([...solos, mA, mB]),
    );
  // given rows have no batches (no Monte Carlo band): only the bias widens it. A bias of du shifts g by sU * bias.
  // S5 v2: the shrinkage bias of du is not in the band (a bias shared by two runs cannot flip them, a known bias is
  // corrected and it is small). The band is the jackknife sd alone; the bias of du changes neither the band nor the action.
  it('the band no longer carries the shrinkage bias of du: it is the jackknife sd, with or without a bias', () => {
    const none = withBias(0, true).materials[0].mut[0];
    const some = withBias(-0.4, true).materials[0].mut[0];
    expect(some.band).toBe(some.sMc);
    expect(none.band).toBe(none.sMc);
    expect(some.D).toBe(none.D);
    expect(some.decision).toBe(none.decision);
    // the assembly can still shift the albedo's follow-up (the effect exists, it is just not widened into the band)
    const inp = input([...solos, mA, mB]);
    const rows = rowsOf([
      [solos[0], pure(1, { dRdu: [0.5, 0.5, 0.5] })],
      [solos[1], pure(2, { dRdu: [0.5, 0.5, 0.5] })],
      [mA, mixRow([1, 2], [3, 0], { sU: [0, 1, 2].map(() => [0.8, 0]) })],
      [mB, mixRow([1, 2], [0, 3])],
    ]);
    const base = assemble(rows, inp, SIGMA_MODEL_PRIOR.sigma, new Set());
    const shifted = assemble(
      rows,
      inp,
      SIGMA_MODEL_PRIOR.sigma,
      new Set(),
      undefined,
      (_c, f0) => (f0 === 0 ? 0.4 : 0),
    );
    const all = [true, true, true, true, true, true];
    const sps = new Array<number>(6).fill(sp);
    const d0 = logRatios(base, all, all, sps)[0];
    const d1 = logRatios(shifted, all, all, sps)[0];
    expect(d1).not.toBeCloseTo(d0, 3);
  });

  it("an unbounded Fieller set of the filament's own du leaves its parameter borderline however strong the data", () => {
    const open = withBias(0, false).materials[0].mut[0];
    expect(open.decision).toBe('borderline');
    expect(open.band).toBe(Infinity);
    expect(withBias(0, true).materials[0].mut[0].decision).toBe('fit');
  });
});

describe('reference role (L3): the K or W pure reading is the normalisation, its albedo is fixed by the convention', () => {
  const solos = [rec([1], [1]), rec([2], [1])];
  const mA = rec([1, 2], [0.5, 0.5]);
  const mB = rec([1, 2], [0.3, 0.7]);
  const rows = rowsOf([
    [solos[0], pure(1, { dRdu: [0.5, 0.5, 0.5] })],
    [solos[1], pure(2, { dRdu: [0.5, 0.5, 0.5] })],
    [mA, mixRow([1, 2], [3, 0], { sU: [0, 1, 2].map(() => [0.8, 0]) })],
    [mB, mixRow([1, 2], [0, 3], { sU: [0, 1, 2].map(() => [0, 0.8]) })],
  ]);
  it('a reference filament carries no albedo noise from its pure reading, a colour filament does; its mu_t is decided like any other', () => {
    const plain = coverageOf(rows, input([...solos, mA, mB]));
    const ref = coverageOf(rows, input([...solos, mA, mB], { black: 2 }));
    expect(ref.materials[1].reference).toBe(true);
    expect(plain.materials[1].reference).toBe(false);
    // filament 2 as the reference: its own V loses the albedo term; filament 1 keeps its albedo term
    expect(ref.materials[1].mut[0].V).toBeLessThan(plain.materials[1].mut[0].V);
    expect(ref.materials[0].mut[0].V).toBeCloseTo(
      plain.materials[0].mut[0].V,
      9,
    );
    // and with the albedo term gone its V is the plain 1/a
    expect(ref.materials[1].mut[0].V).toBeCloseTo(s2Of() / (3 * 9), 6);
    expect(ref.materials[1].mut[0].decision).toBe('fit');
  });
});

describe('decideParams', () => {
  it('without batches the band is empty and the decision is the sign of D', () => {
    const blocks: Blocks = { A: [[1 / sp + 0.01]], B: [[0]], S: [[0]] };
    const out = decideParams({
      blocks,
      replicates: [],
      cand: [true],
      sp2: [sp],
    });
    expect(out[0].decision).toBe('fit');
    const weak: Blocks = { A: [[1 / sp - 0.01]], B: [[0]], S: [[0]] };
    expect(
      decideParams({ blocks: weak, replicates: [], cand: [true], sp2: [sp] })[0]
        .decision,
    ).toBe('keep');
  });
});
