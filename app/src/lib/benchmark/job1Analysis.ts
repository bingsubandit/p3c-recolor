// The S10 / job-1 analysis (s9-amend-lmmap-arm-2026-12-17.md sections 3.1 to 3.3; s9-amend-2b-benefit-2026-12-17.md
// section 2). Pure functions on given data; nothing here reads a photo, a measurement file or a locked set. Written
// and tested on synthetic inputs before any job-1 data exist. The rules (m, margins, seeds, branches) are the declared
// ones; none is tuned.
import type { RGB } from '../color';
import { dE00Lin, mulberry32 } from './calibratedArm';
import { fTail, fUpper } from './targetsV2';

/** The accuracy margin m = T (sqrt(10)/3 - 1) = 0.27 (part 2 section 2.1). */
export const MARGIN_M = 5 * (Math.sqrt(10) / 3 - 1);
/** The release gate on the spread statistic (release-plan-v2.md:416). */
export const SPREAD_GATE_S = 1.5;
/** The bootstrap sensitivity of D (declared Dec 16) and the bootstrap of B (declared Dec 17). */
export const D_BOOTSTRAP_SEED = 2026121602;
export const B_BOOTSTRAP_SEED = 2026121703;
export const BOOTSTRAP_B = 10000;

export type Arm = 'coord' | 'lmeb' | 'lmmap';
/** Tie-break order for equal point D: lmeb, then lmmap. */
const TIE_ORDER: Arm[] = ['lmeb', 'lmmap'];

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

/** p-value of the non-inferiority null H0: D >= m (one-sided t). */
export function niPValue(
  t: Pick<TwoWay, 'est' | 'se' | 'df'>,
  m: number,
): number {
  if (!(t.se > 0)) return t.est < m ? 0 : 1;
  return tCdf(Math.max(t.df, 1e-6), (t.est - m) / t.se);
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
  /** dS_a = S_a - S_coord with its jackknife (lmeb, lmmap) */
  dS: Record<'lmeb' | 'lmmap', Jackknife>;
}
export function spreadReport(
  preds: Record<Arm, Predictions>,
  recipes: readonly number[],
): SpreadReport {
  const k = preds.coord.length;
  const S = {} as SpreadReport['S'];
  const jk = {} as SpreadReport['jackknife'];
  for (const a of ['coord', 'lmeb', 'lmmap'] as const) {
    S[a] = spreadS(preds[a], recipes);
    jk[a] = jackknife(k, (sets) => spreadS(preds[a], recipes, sets));
  }
  const dS = {} as SpreadReport['dS'];
  for (const a of ['lmeb', 'lmmap'] as const)
    dS[a] = jackknife(
      k,
      (sets) =>
        spreadS(preds[a], recipes, sets) - spreadS(preds.coord, recipes, sets),
    );
  return { S, jackknife: jk, dS };
}

// ---- the branch of section 3.3 --------------------------------------------------------------------------------------

export type Branch = 1 | 2 | 4 | 5;
export interface Gate {
  G: Arm[];
  /** challengers shown more repeatable than coord (dS upper bound below 0) */
  C: Arm[];
  branch: Branch;
}
/** G, C and the branch that applies, from the spreads alone (committed at S10, before any job-1 photo). */
export function gateAndBranch(r: SpreadReport, gate = SPREAD_GATE_S): Gate {
  const G = (['coord', 'lmeb', 'lmmap'] as const).filter((a) => r.S[a] <= gate);
  const C = (['lmeb', 'lmmap'] as const).filter((a) => r.dS[a].upper < 0);
  const branch: Branch = G.includes('coord')
    ? 1
    : G.length
      ? 2
      : C.length
        ? 4
        : 5;
  return { G, C, branch };
}

export interface ArmComparison {
  /** D(a, coord): positive = a is less accurate */
  D: TwoWay;
  lower: number;
  upper: number;
  pNI: number;
}
export interface Decision {
  branch: Branch;
  defaultArm: Arm;
  switched: boolean;
  /** NI passed (branch 1) or harm shown (branches 2 and 4) per challenger, for the report */
  niPassed: Partial<Record<Arm, boolean>>;
  harmShown: Partial<Record<Arm, boolean>>;
  gateMet: boolean;
  note: string;
}

const byPointD = (
  arms: readonly Arm[],
  cmp: Record<'lmeb' | 'lmmap', ArmComparison>,
): Arm | null => {
  let best: Arm | null = null;
  for (const a of TIE_ORDER) {
    if (!arms.includes(a)) continue;
    const c = a as 'lmeb' | 'lmmap';
    if (best === null || cmp[c].D.est < cmp[best as 'lmeb' | 'lmmap'].D.est)
      best = a;
  }
  return best;
};

/** The five branches of section 3.3. Strict inequalities as declared: NI if upper bound < m, harm if lower bound > m. */
export function decide(
  gate: Gate,
  cmp: Record<'lmeb' | 'lmmap', ArmComparison>,
  m = MARGIN_M,
  alpha = 0.05,
): Decision {
  const niPassed: Decision['niPassed'] = {};
  const harmShown: Decision['harmShown'] = {};
  const result = (
    defaultArm: Arm,
    gateMet: boolean,
    note: string,
  ): Decision => ({
    branch: gate.branch,
    defaultArm,
    switched: defaultArm !== 'coord',
    niPassed,
    harmShown,
    gateMet,
    note,
  });
  if (gate.branch === 1) {
    // Holm over the challengers in G
    const tested = (['lmeb', 'lmmap'] as const)
      .filter((a) => gate.G.includes(a))
      .map((a) => ({ a, p: cmp[a].pNI }))
      .sort((x, y) => x.p - y.p);
    let reject = true;
    tested.forEach(({ a, p }, i) => {
      reject = reject && p <= alpha / (tested.length - i);
      niPassed[a] = reject;
    });
    const winner = byPointD(
      tested.map((x) => x.a).filter((a) => niPassed[a]),
      cmp,
    );
    return winner
      ? result(winner, true, `${winner} shows non-inferiority (Holm)`)
      : result(
          'coord',
          true,
          'coord stays: no challenger shows non-inferiority',
        );
  }
  if (gate.branch === 5)
    return result(
      'coord',
      false,
      'no arm meets the gate and none is more repeatable: coord stays, gate unmet',
    );
  const pool = gate.branch === 2 ? gate.G : gate.C;
  for (const a of pool) harmShown[a] = cmp[a as 'lmeb' | 'lmmap'].lower > m;
  const ok = pool.filter((a) => !harmShown[a]);
  const winner = byPointD(ok, cmp);
  const gateMet = gate.branch === 2 && winner !== null;
  return winner
    ? result(winner, gateMet, `${winner}: smallest point D without harm shown`)
    : result(
        'coord',
        false,
        'every candidate shows harm: nothing switches, the gate stays unmet, the owner decides',
      );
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
  m = MARGIN_M,
): ArmComparison {
  const a = meanSeeds(ea);
  const b = meanSeeds(eb);
  const d = recipes.map((r) => a[r].map((v, s) => v - b[r][s]));
  const D = twoWay(d);
  const { lower, upper } = bounds95(D);
  return { D, lower, upper, pNI: niPValue(D, m) };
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
  const perRecipe = (idx: readonly number[]) =>
    idx.map((r) => inp.estimate[r] - mean(cal[r]));
  const all = inp.estimate.map((_, r) => r);
  const stat = median(perRecipe(all));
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
  gate: Gate;
  /** R_a = S_a: the repeatability bar of the benefit rule, committed with the predictions */
  R: Record<Arm, number>;
  darkRecipes: readonly number[];
  /** MDE of the main B test (n = 28), and the true B the claim needs at R_coord */
  mde: number;
  neededTrueB: number;
}
/** S10, before any photo: S_a with jackknife, G, C, the branch that will apply, R_a, the dark list and the power line. */
export function freeze(input: FreezeInput): FreezeOutput {
  const spread = spreadReport(input.predictions, input.seeded24);
  const gate = gateAndBranch(spread);
  const mde = mainTestMde(28, input.predictions.coord.length);
  return {
    spread,
    gate,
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
  frozen: Pick<FreezeOutput, 'gate' | 'R'>;
}
export interface AnalyseOutput {
  /** primary: the 24 seeded recipes */
  comparison: Record<'lmeb' | 'lmmap', ArmComparison>;
  /** sensitivity: all 28 recipes */
  comparison28: Record<'lmeb' | 'lmmap', ArmComparison>;
  bootstrapD: Record<'lmeb' | 'lmmap', { lower: number; upper: number }>;
  decision: Decision;
  /** B per arm against its own R_a; the coord one is the main 2B verdict, the others are reported only */
  benefit: Record<Arm, BenefitResult>;
  /** B of coord on the 24 seeded recipes against the same R (sensitivity) */
  benefitCoord24: BenefitResult;
}
/** S10, after the photos: D, the decision of section 3.3, B and the benefit rule. Frozen inputs are read, never refit. */
export function analyse(input: AnalyseInput): AnalyseOutput {
  const all = input.estimate.map((_, r) => r);
  const mk = (idx: readonly number[]) => {
    const out = {} as Record<'lmeb' | 'lmmap', ArmComparison>;
    for (const a of ['lmeb', 'lmmap'] as const)
      out[a] = compareArms(input.errors[a], input.errors.coord, idx);
    return out;
  };
  const comparison = mk(input.seeded24);
  const sens = {} as AnalyseOutput['bootstrapD'];
  for (const a of ['lmeb', 'lmmap'] as const)
    sens[a] = bootstrapD(input.errors[a], input.errors.coord, input.seeded24);
  const ben = {} as AnalyseOutput['benefit'];
  for (const a of ['coord', 'lmeb', 'lmmap'] as const)
    ben[a] = benefit(
      {
        estimate: input.estimate,
        calibrated: input.errors[a],
        dark: input.dark,
      },
      input.frozen.R[a],
    );
  const sub = (idx: readonly number[]) => ({
    estimate: idx.map((r) => input.estimate[r]),
    calibrated: idx.map((r) => input.errors.coord[r]),
    dark: input.dark.map((r) => idx.indexOf(r)).filter((i) => i >= 0),
  });
  return {
    comparison,
    comparison28: mk(all),
    bootstrapD: sens,
    decision: decide(input.frozen.gate, comparison),
    benefit: ben,
    benefitCoord24: benefit(sub(input.seeded24), input.frozen.R.coord),
  };
}
