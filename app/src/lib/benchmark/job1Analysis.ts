// The S10 / job-1 analysis (s9-amend-lmmap-arm-2026-12-17.md section 3.1 and Amendment 2; s9-amend-2b-benefit-2026-12-17.md
// section 2). Pure functions on given data; nothing here reads a photo, a measurement file or a locked set. Written
// and tested on synthetic inputs before any job-1 data exist. The rule (Amendment 2, A2.11): the arm with the lowest
// point estimate E ships, an exact tie goes to ARMS order; the confidence set, U, the optimism, S_a and the release
// gate are reported, never decisive. The seeds are the declared ones; none is tuned.
import type { RGB } from '../color';
import { dE00Lin, mulberry32 } from './calibratedArm';
import { fTail, fUpper } from './targetsV2';

/** The accuracy margin m = T (sqrt(10)/3 - 1) = 0.27 (part 2 section 2.1). */
export const MARGIN_M = 5 * (Math.sqrt(10) / 3 - 1);
/** The release gate on the spread statistic (release-plan-v2.md:416); reported only, not read by the selection. */
export const SPREAD_GATE_S = 1.5;
/** The release gate on the error: median and p90 over the primary recipes (release-plan-v2.md:416); reported only. */
export const RELEASE_MEDIAN = 5;
export const RELEASE_P90 = 8;
/** Confidence set for the best arm (Hsu's MCB, Bonferroni over the 2 other arms); reported only. */
export const MCB_ALPHA = 0.05;
/** Winner's-optimism bootstrap (Amendment 2, A2.6). */
export const OPTIMISM_BOOTSTRAP_SEED = 2026121704;
/** The bootstrap sensitivity of D (declared Dec 16) and the bootstrap of B (declared Dec 17). */
export const D_BOOTSTRAP_SEED = 2026121602;
export const B_BOOTSTRAP_SEED = 2026121703;
export const BOOTSTRAP_B = 10000;

/** The arms, in the order that breaks an exact tie in E (fewest declared constants first). */
export const ARMS = ['coord', 'lmeb', 'lmmap'] as const;
export type Arm = (typeof ARMS)[number];
export type Pair = 'lmeb-coord' | 'lmmap-coord' | 'lmmap-lmeb';
export const PAIRS: readonly Pair[] = [
  'lmeb-coord',
  'lmmap-coord',
  'lmmap-lmeb',
];
const pairArms = (p: Pair): [Arm, Arm] => p.split('-') as [Arm, Arm];

// ---- Student t ----------------------------------------------------------------------------------------------------

/** Upper-tail quantile of Student t(df): P(T > t) = p, for 0 < p < 0.5 (through F(1, df) = t^2). */
export function tUpper(df: number, p: number): number {
  return Math.sqrt(fUpper(1, df, 2 * p));
}
/** P(T <= x) for Student t(df). */
export function tCdf(df: number, x: number): number {
  const tail = 0.5 * fTail(1, df, x * x);
  return x < 0 ? tail : 1 - tail;
}

const median = (a: readonly number[]): number => {
  const s = [...a].sort((x, y) => x - y);
  const n = s.length;
  if (!n) return NaN;
  return n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2;
};
const mean = (a: readonly number[]): number =>
  a.reduce((s, x) => s + x, 0) / a.length;
/** Type 7 (linear interpolation) quantile of a sample. */
export function quantile7(a: readonly number[], p: number): number {
  const v = [...a].sort((x, y) => x - y);
  const x = (v.length - 1) * p;
  const i = Math.floor(x);
  return v[i] + (v[Math.min(i + 1, v.length - 1)] - v[i]) * (x - i);
}

// ---- two-way random effects, Satterthwaite ---------------------------------------------------------------------------

export interface TwoWay {
  n: number;
  k: number;
  /** grand mean of the recipe x set matrix */
  est: number;
  msR: number;
  msC: number;
  msRC: number;
  /** estimated Var(est) */
  variance: number;
  se: number;
  df: number;
  /** true when (MS_R + MS_C - MS_RC) / (n k) was not positive and (MS_R + MS_C) / (n k) was used */
  fallback: boolean;
}

/** The estimate of an n x k matrix (recipes x capture sets, no replication) with its Satterthwaite degrees of freedom. */
export function twoWay(d: readonly (readonly number[])[]): TwoWay {
  const n = d.length;
  const k = d[0].length;
  const g = mean(d.flat());
  const row = d.map((r) => mean(r));
  const col = Array.from({ length: k }, (_, j) => mean(d.map((r) => r[j])));
  const ssR = k * row.reduce((s, v) => s + (v - g) ** 2, 0);
  const ssC = n * col.reduce((s, v) => s + (v - g) ** 2, 0);
  let ssRC = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < k; j++) ssRC += (d[i][j] - row[i] - col[j] + g) ** 2;
  const dfR = n - 1;
  const dfC = k - 1;
  const dfRC = dfR * dfC;
  const msR = ssR / dfR;
  const msC = ssC / dfC;
  const msRC = ssRC / dfRC;
  const nk = n * k;
  const full = (msR + msC - msRC) / nk;
  const fallback = !(full > 0);
  // Satterthwaite: df = (sum c_i MS_i)^2 / sum (c_i MS_i)^2 / df_i, with c = (1, 1, -1) / nk or (1, 1) / nk
  const terms: [number, number][] = fallback
    ? [
        [msR / nk, dfR],
        [msC / nk, dfC],
      ]
    : [
        [msR / nk, dfR],
        [msC / nk, dfC],
        [-msRC / nk, dfRC],
      ];
  const variance = fallback ? (msR + msC) / nk : full;
  const denom = terms.reduce((s, [v, f]) => s + (v * v) / f, 0);
  const df = denom > 0 ? variance ** 2 / denom : Infinity;
  return {
    n,
    k,
    est: g,
    msR,
    msC,
    msRC,
    variance,
    se: Math.sqrt(Math.max(0, variance)),
    df,
    fallback,
  };
}

/** One-sided 95 % bounds of a two-way estimate (t at its Satterthwaite df). */
export function bounds95(t: Pick<TwoWay, 'est' | 'se' | 'df'>): {
  lower: number;
  upper: number;
} {
  const q = t.se > 0 ? tUpper(Math.max(t.df, 1e-6), 0.05) : 0;
  return { lower: t.est - q * t.se, upper: t.est + q * t.se };
}

// ---- spread S_a and its jackknife -------------------------------------------------------------------------------------

/** predictions[s][z][r]: capture set s, fit seed z, recipe r (model-scale linear). */
export type Predictions = RGB[][][];

/** Per recipe: the median over the cross-set calibration pairs (s != s') of the dE00 between their predictions. */
export function spreadPerRecipe(
  pred: Predictions,
  sets: readonly number[] = pred.map((_, s) => s),
): number[] {
  const nR = pred[0][0].length;
  const out: number[] = [];
  for (let r = 0; r < nR; r++) {
    const d: number[] = [];
    for (let a = 0; a < sets.length; a++)
      for (let b = a + 1; b < sets.length; b++)
        for (const pa of pred[sets[a]])
          for (const pb of pred[sets[b]]) d.push(dE00Lin(pa[r], pb[r]));
    out.push(median(d));
  }
  return out;
}
/** S_a: the median over the primary recipes (indices) of the per-recipe spread. */
export function spreadS(
  pred: Predictions,
  recipes: readonly number[],
  sets?: readonly number[],
): number {
  const per = spreadPerRecipe(pred, sets);
  return median(recipes.map((r) => per[r]));
}

export interface Jackknife {
  est: number;
  se: number;
  df: number;
  lower: number;
  upper: number;
}
/** Delete-one-capture-set jackknife of a statistic of the set indices; t with k - 1 df. */
export function jackknife(
  k: number,
  stat: (sets: number[]) => number,
): Jackknife {
  const all = Array.from({ length: k }, (_, s) => s);
  const est = stat(all);
  const rep = all.map((j) => stat(all.filter((s) => s !== j)));
  const bar = mean(rep);
  const v = ((k - 1) / k) * rep.reduce((s, x) => s + (x - bar) ** 2, 0);
  const se = Math.sqrt(v);
  const q = se > 0 ? tUpper(k - 1, 0.05) : 0;
  return { est, se, df: k - 1, lower: est - q * se, upper: est + q * se };
}

export interface SpreadReport {
  S: Record<Arm, number>;
  jackknife: Record<Arm, Jackknife>;
  /** dS = S_a - S_b for each of the 3 pairs, with its jackknife; reported only */
  dS: Record<Pair, Jackknife>;
}
export function spreadReport(
  preds: Record<Arm, Predictions>,
  recipes: readonly number[],
): SpreadReport {
  const k = preds.coord.length;
  const S = {} as SpreadReport['S'];
  const jk = {} as SpreadReport['jackknife'];
  for (const a of ARMS) {
    S[a] = spreadS(preds[a], recipes);
    jk[a] = jackknife(k, (sets) => spreadS(preds[a], recipes, sets));
  }
  const dS = {} as SpreadReport['dS'];
  for (const p of PAIRS) {
    const [a, b] = pairArms(p);
    dS[p] = jackknife(
      k,
      (sets) =>
        spreadS(preds[a], recipes, sets) - spreadS(preds[b], recipes, sets),
    );
  }
  return { S, jackknife: jk, dS };
}

export interface ArmComparison {
  /** D(a, b) = E_a - E_b: positive = a is less accurate */
  D: TwoWay;
  lower: number;
  upper: number;
}

// ---- errors: D, bootstrap, B -----------------------------------------------------------------------------------------

/** errors[r][s][z]: dE00 of calibration (set s, seed z) on recipe r against the job-1 measurement. */
export type Errors = number[][][];
const meanSeeds = (e: Errors): number[][] =>
  e.map((r) => r.map((s) => mean(s)));

/** D(a, b) over the given recipe indices: the two-way estimate of d_rs = mean over seeds of e_a - mean over seeds of e_b. */
export function compareArms(
  ea: Errors,
  eb: Errors,
  recipes: readonly number[],
): ArmComparison {
  const a = meanSeeds(ea);
  const b = meanSeeds(eb);
  const d = recipes.map((r) => a[r].map((v, s) => v - b[r][s]));
  const D = twoWay(d);
  const { lower, upper } = bounds95(D);
  return { D, lower, upper };
}

// ---- E_a, the pairwise differences and the selection (Amendment 2) ---------------------------------------------------

/** Per-recipe error E(a, r): the mean over the capture sets and seeds. */
const perRecipe = (e: Errors, recipes: readonly number[]): number[] =>
  recipes.map((r) => mean(e[r].map((s) => mean(s))));

/** E_a: the mean over the recipes of E(a, r), equal to the mean over calibrations of the mean over recipes (A2.2). */
export function meanError(e: Errors, recipes: readonly number[]): number {
  return mean(perRecipe(e, recipes));
}
/** E^med_a: the mean over calibrations of the median over recipes (sensitivity, decides nothing). */
export function medianErrorSensitivity(
  e: Errors,
  recipes: readonly number[],
): number {
  const cal: number[] = [];
  const k = e[recipes[0]].length;
  const z = e[recipes[0]][0].length;
  for (let s = 0; s < k; s++)
    for (let q = 0; q < z; q++)
      cal.push(median(recipes.map((r) => e[r][s][q])));
  return mean(cal);
}

/** All 3 pairwise comparisons D(a, b), each with its own matrix and Satterthwaite df. */
export function pairwise(
  errors: Record<Arm, Errors>,
  recipes: readonly number[],
): Record<Pair, ArmComparison> {
  const out = {} as Record<Pair, ArmComparison>;
  for (const p of PAIRS) {
    const [a, b] = pairArms(p);
    out[p] = compareArms(errors[a], errors[b], recipes);
  }
  return out;
}
/** D(a, b) from the pair table: the reversed order flips the sign and keeps se and df. */
function diff(
  pairs: Record<Pair, ArmComparison>,
  a: Arm,
  b: Arm,
): { est: number; se: number; df: number } {
  const direct = `${a}-${b}` as Pair;
  if (direct in pairs) return pairs[direct].D;
  const rev = pairs[`${b}-${a}` as Pair].D;
  return { est: -rev.est, se: rev.se, df: rev.df };
}
const critical = (df: number, se: number, alpha: number): number =>
  se > 0 ? tUpper(Math.min(Math.max(df, 1e-6), 1e6), alpha / 2) : 0;

export interface Selection {
  /** the confidence set for the best arm (reported only) */
  A: Arm[];
  /** the arm with the lowest point E; an exact tie goes to ARMS order */
  chosen: Arm;
  decidedBy: 'error' | 'order';
  /** 95 % upper bound of how much worse the chosen arm can be than the true best (reported only) */
  U: number;
  /** t critical value used per pair (reported only) */
  crit: Record<Pair, number>;
}
/** Amendment 2: the lowest point E ships. Reads no spread, gate or margin. A and U are reported (Hsu's MCB). */
export function selectArm(
  E: Record<Arm, number>,
  pairs: Record<Pair, ArmComparison>,
  alpha = MCB_ALPHA,
): Selection {
  const crit = {} as Record<Pair, number>;
  for (const p of PAIRS)
    crit[p] = critical(pairs[p].D.df, pairs[p].D.se, alpha);
  const d = (a: Arm, b: Arm) => {
    const x = diff(pairs, a, b);
    const key = (`${a}-${b}` in pairs ? `${a}-${b}` : `${b}-${a}`) as Pair;
    return { est: x.est, margin: crit[key] * x.se };
  };
  const A = ARMS.filter((a) =>
    ARMS.every((b) => b === a || d(a, b).est - d(a, b).margin <= 0),
  );
  let chosen: Arm = ARMS[0];
  for (const a of ARMS) if (E[a] < E[chosen]) chosen = a;
  const lowest = ARMS.filter((a) => E[a] === E[chosen]);
  const U = Math.max(
    0,
    ...ARMS.filter((b) => b !== chosen).map((b) => {
      const x = d(chosen, b);
      return x.est + x.margin;
    }),
  );
  return {
    A: [...A],
    chosen,
    decidedBy: lowest.length > 1 ? 'order' : 'error',
    U,
    crit,
  };
}

export interface Optimism {
  /** mean over replicates of E_full(a_b) - E_boot(a_b) for the replicate's choice a_b */
  optimism: number;
  /** how often each arm was chosen in the replicates */
  chosenShare: Record<Arm, number>;
}
/** Winner's curse of the chosen arm's job-1 E: paired two-stage bootstrap, same indices for all arms (A2.6). */
export function selectionOptimism(
  errors: Record<Arm, Errors>,
  recipes: readonly number[],
  seed = OPTIMISM_BOOTSTRAP_SEED,
  B = BOOTSTRAP_B,
): Optimism {
  const mat = {} as Record<Arm, number[][]>;
  const full = {} as Record<Arm, number>;
  for (const a of ARMS) {
    mat[a] = meanSeeds(errors[a]).filter((_, r) => recipes.includes(r));
    full[a] = mean(mat[a].flat());
  }
  const rnd = mulberry32(seed);
  const n = recipes.length;
  const k = mat.coord[0].length;
  let sum = 0;
  const count: Record<Arm, number> = { coord: 0, lmeb: 0, lmmap: 0 };
  for (let b = 0; b < B; b++) {
    const rs = Array.from({ length: n }, () => Math.floor(rnd() * n));
    const cs = Array.from({ length: k }, () => Math.floor(rnd() * k));
    const E = {} as Record<Arm, number>;
    for (const a of ARMS)
      E[a] = mean(rs.flatMap((r) => cs.map((c) => mat[a][r][c])));
    let w: Arm = ARMS[0];
    for (const a of ARMS) if (E[a] < E[w]) w = a;
    sum += full[w] - E[w];
    count[w]++;
  }
  return {
    optimism: sum / B,
    chosenShare: {
      coord: count.coord / B,
      lmeb: count.lmeb / B,
      lmmap: count.lmmap / B,
    },
  };
}

export interface ReleaseGateRow {
  median: number;
  p90: number;
  S: number;
  meetsMedian: boolean;
  meetsP90: boolean;
  meetsSpread: boolean;
}
/** The release gate per arm (release-plan-v2.md:416), reported only: median and p90 of E(a, r) and S_a. */
export function releaseGateReport(
  errors: Record<Arm, Errors>,
  recipes: readonly number[],
  S: Record<Arm, number>,
): Record<Arm, ReleaseGateRow> {
  const out = {} as Record<Arm, ReleaseGateRow>;
  for (const a of ARMS) {
    const per = perRecipe(errors[a], recipes);
    const med = median(per);
    const p90 = quantile7(per, 0.9);
    out[a] = {
      median: med,
      p90,
      S: S[a],
      meetsMedian: med <= RELEASE_MEDIAN,
      meetsP90: p90 <= RELEASE_P90,
      meetsSpread: S[a] <= SPREAD_GATE_S,
    };
  }
  return out;
}

/** Two-stage bootstrap (recipes, then capture sets) of a statistic of the resampled matrix [recipe][set]. */
export function twoStageBootstrap(
  mat: readonly (readonly number[])[],
  stat: (resampled: number[][]) => number,
  seed: number,
  B = BOOTSTRAP_B,
): number[] {
  const rnd = mulberry32(seed);
  const n = mat.length;
  const k = mat[0].length;
  const out: number[] = [];
  for (let b = 0; b < B; b++) {
    const rs = Array.from({ length: n }, () => Math.floor(rnd() * n));
    const cs = Array.from({ length: k }, () => Math.floor(rnd() * k));
    out.push(stat(rs.map((r) => cs.map((c) => mat[r][c]))));
  }
  return out;
}

/** The bootstrap sensitivity of D (percentile 90 % interval, seed 2026121602). */
export function bootstrapD(
  ea: Errors,
  eb: Errors,
  recipes: readonly number[],
  B = BOOTSTRAP_B,
): { lower: number; upper: number } {
  const a = meanSeeds(ea);
  const b = meanSeeds(eb);
  const d = recipes.map((r) => a[r].map((v, s) => v - b[r][s]));
  const x = twoStageBootstrap(d, (m) => mean(m.flat()), D_BOOTSTRAP_SEED, B);
  return { lower: quantile7(x, 0.05), upper: quantile7(x, 0.95) };
}

export interface BenefitInput {
  /** e_est,r over the recipes (the estimate has no capture-set component) */
  estimate: readonly number[];
  /** calibrated arm errors [r][s][z] */
  calibrated: Errors;
  /** recipe indices holding black (slot 4), listed at S10 */
  dark: readonly number[];
}
export interface BenefitResult {
  B: number;
  /** 5th percentile of the two-stage bootstrap (one-sided 95 % lower bound) */
  lower: number;
  R: number;
  /** "earns its cost" only if lower > R */
  earnsItsCost: boolean;
  /** lower > 0: calibration lowers the expected error at all; reported only, never read by earnsItsCost */
  lowerAboveZero: boolean;
  verdict: string;
  dark: {
    B: TwoWay;
    upper: number;
    /** harm shown: upper bound below -m */
    regression: boolean;
  };
  /** p90 route: reported only, never read by the verdict */
  p90: {
    estimate: number;
    calibrated: number;
    diff: number;
    lower: number;
    upper: number;
  };
}

/** The P2 benefit rule for one calibrated arm: B (median over recipes of e_est - mean e_cal) against R = S_a. */
export function benefit(
  inp: BenefitInput,
  R: number,
  m = MARGIN_M,
  B = BOOTSTRAP_B,
): BenefitResult {
  const cal = meanSeeds(inp.calibrated); // [r][s]
  const all = inp.estimate.map((_, r) => r);
  const stat = median(all.map((r) => inp.estimate[r] - mean(cal[r])));
  // resample matrix of b_rs = e_est,r - (set s mean); B = median over recipes of e_est - mean over sets
  const bm = all.map((r) => cal[r].map((c) => inp.estimate[r] - c));
  const boot = twoStageBootstrap(
    bm,
    (x) => median(x.map((row) => mean(row))),
    B_BOOTSTRAP_SEED,
    B,
  );
  const lower = quantile7(boot, 0.05);
  const earns = lower > R;
  const dm = twoWay(inp.dark.map((r) => bm[r]));
  const du = bounds95(dm).upper;
  // p90 route, reported only
  const p90e = quantile7(inp.estimate, 0.9);
  const p90c = quantile7(
    all.map((r) => mean(cal[r])),
    0.9,
  );
  const p90boot = p90Bootstrap(inp.estimate, cal, B);
  return {
    B: stat,
    lower,
    R,
    earnsItsCost: earns,
    lowerAboveZero: lower > 0,
    verdict: earns
      ? du < -m
        ? 'earns its cost, except a shown regression in dark mixes'
        : 'earns its cost'
      : 'benefit beyond repeatability not shown',
    dark: { B: dm, upper: du, regression: du < -m },
    p90: {
      estimate: p90e,
      calibrated: p90c,
      diff: p90e - p90c,
      lower: quantile7(p90boot, 0.05),
      upper: quantile7(p90boot, 0.95),
    },
  };
}

/** Two-stage bootstrap of p90(e_est) - p90(per-recipe mean e_cal), for the reported-only p90 line. */
function p90Bootstrap(
  est: readonly number[],
  cal: readonly (readonly number[])[],
  B: number,
): number[] {
  const rnd = mulberry32(B_BOOTSTRAP_SEED + 1);
  const n = est.length;
  const k = cal[0].length;
  const out: number[] = [];
  for (let b = 0; b < B; b++) {
    const rs = Array.from({ length: n }, () => Math.floor(rnd() * n));
    const cs = Array.from({ length: k }, () => Math.floor(rnd() * k));
    out.push(
      quantile7(
        rs.map((r) => est[r]),
        0.9,
      ) -
        quantile7(
          rs.map((r) => mean(cs.map((c) => cal[r][c]))),
          0.9,
        ),
    );
  }
  return out;
}

// ---- the two phases of S10 ----------------------------------------------------------------------------------------

/** MDE of a one-sided 5 % test at power 0.8 (z = 1.644854 + 0.841621 = 2.486) for se = sqrt(sd_d^2 / n + sd_c^2 / k) (S9 part 1). */
export function mainTestMde(n: number, k: number, sdD = 5, sdC = 1.1): number {
  return (1.644854 + 0.841621) * Math.sqrt((sdD * sdD) / n + (sdC * sdC) / k);
}

export interface FreezeInput {
  predictions: Record<Arm, Predictions>;
  /** indices of the 24 seeded recipes (the primary set of the arm comparison) in the recipe order of the predictions */
  seeded24: readonly number[];
  /** indices of the recipes that contain black, listed at S10 */
  dark: readonly number[];
}
export interface FreezeOutput {
  spread: SpreadReport;
  /** S_a against the release gate, reported only; nothing selects on it */
  spreadGate: Record<Arm, { S: number; meets: boolean }>;
  /** R_a = S_a: the repeatability bar of the benefit rule, committed with the predictions */
  R: Record<Arm, number>;
  darkRecipes: readonly number[];
  /** MDE of the main B test (n = 28), and the true B the claim needs at R_coord */
  mde: number;
  neededTrueB: number;
}
/** S10, before any photo: S_a with jackknife, the reported spread gate, R_a, the dark list and the power line. */
export function freeze(input: FreezeInput): FreezeOutput {
  const spread = spreadReport(input.predictions, input.seeded24);
  const spreadGate = {} as FreezeOutput['spreadGate'];
  for (const a of ARMS)
    spreadGate[a] = { S: spread.S[a], meets: spread.S[a] <= SPREAD_GATE_S };
  const mde = mainTestMde(28, input.predictions.coord.length);
  return {
    spread,
    spreadGate,
    R: spread.S,
    darkRecipes: input.dark,
    mde,
    neededTrueB: spread.S.coord + mde,
  };
}

export interface AnalyseInput {
  /** errors[r][s][z] over the 28 recipes, per arm */
  errors: Record<Arm, Errors>;
  /** e_est,r over the 28 recipes */
  estimate: readonly number[];
  seeded24: readonly number[];
  dark: readonly number[];
  /** R = S_a, committed at S10; used for the benefit bar and the reported spread */
  frozen: Pick<FreezeOutput, 'R'>;
}
export interface AnalyseOutput {
  /** E_a on the 24 seeded recipes (primary) */
  E: Record<Arm, number>;
  /** E^med_a, sensitivity */
  Emedian: Record<Arm, number>;
  /** the 3 pairwise D on the 24 (primary) and on all 28 (sensitivity) */
  pairwise: Record<Pair, ArmComparison>;
  pairwise28: Record<Pair, ArmComparison>;
  bootstrapD: Record<Pair, { lower: number; upper: number }>;
  /** the choice: the lowest point E (A, U reported) */
  selection: Selection;
  selection28: Selection;
  optimism: Optimism;
  releaseGate: Record<Arm, ReleaseGateRow>;
  /** B per arm against its own R_a; the coord one is the main 2B verdict, the others are reported only */
  benefit: Record<Arm, BenefitResult>;
  /** B of coord on the 24 seeded recipes against the same R (sensitivity) */
  benefitCoord24: BenefitResult;
  /** the shipped arm's B, labelled: 'clean' only for coord, otherwise used for selection */
  benefitShipped: { arm: Arm; label: 'clean' | 'used for selection' };
}
const forArms = <T>(f: (a: Arm) => T): Record<Arm, T> => ({
  coord: f('coord'),
  lmeb: f('lmeb'),
  lmmap: f('lmmap'),
});
/** S10, after the photos: E, the choice (lowest E), the reported set A, U, optimism and gates, B and the benefit rule. Frozen inputs are read, never refit. */
export function analyse(input: AnalyseInput): AnalyseOutput {
  const all = input.estimate.map((_, r) => r);
  const E = forArms((a) => meanError(input.errors[a], input.seeded24));
  const E28 = forArms((a) => meanError(input.errors[a], all));
  const pw = pairwise(input.errors, input.seeded24);
  const pw28 = pairwise(input.errors, all);
  const sens = {} as AnalyseOutput['bootstrapD'];
  for (const p of PAIRS) {
    const [a, b] = pairArms(p);
    sens[p] = bootstrapD(input.errors[a], input.errors[b], input.seeded24);
  }
  const ben = forArms((a) =>
    benefit(
      {
        estimate: input.estimate,
        calibrated: input.errors[a],
        dark: input.dark,
      },
      input.frozen.R[a],
    ),
  );
  const sub = (idx: readonly number[]) => ({
    estimate: idx.map((r) => input.estimate[r]),
    calibrated: idx.map((r) => input.errors.coord[r]),
    dark: input.dark.map((r) => idx.indexOf(r)).filter((i) => i >= 0),
  });
  const selection = selectArm(E, pw);
  return {
    E,
    Emedian: forArms((a) =>
      medianErrorSensitivity(input.errors[a], input.seeded24),
    ),
    pairwise: pw,
    pairwise28: pw28,
    bootstrapD: sens,
    selection,
    selection28: selectArm(E28, pw28),
    optimism: selectionOptimism(input.errors, input.seeded24),
    releaseGate: releaseGateReport(
      input.errors,
      input.seeded24,
      input.frozen.R,
    ),
    benefit: ben,
    benefitCoord24: benefit(sub(input.seeded24), input.frozen.R.coord),
    benefitShipped: {
      arm: selection.chosen,
      label: selection.chosen === 'coord' ? 'clean' : 'used for selection',
    },
  };
}
