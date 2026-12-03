/**
 * Statistics helpers for the physics verification suite. Monte Carlo estimators are compared with
 * hypothesis tests over independent seeds, never with hand-tuned tolerances: a test fails only when the
 * evidence against "the two estimators agree" is stronger than the stated significance level.
 */

/** Natural log of the gamma function (Lanczos). */
export function lgamma(x: number): number {
  const c = [
    76.18009172947, -86.50532032942, 24.01409824083, -1.23173957245,
    0.1208650973866e-2, -0.5395239384953e-5,
  ];
  let y = x;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (const cj of c) ser += cj / ++y;
  return -tmp + Math.log((2.506628274631 * ser) / x);
}

/** Regularised lower incomplete gamma P(a, x). */
function gammaP(a: number, x: number): number {
  if (x <= 0) return 0;
  if (x < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 0; n < 1000; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-14) break;
    }
    return sum * Math.exp(-x + a * Math.log(x) - lgamma(a));
  }
  return 1 - gammaQcf(a, x);
}

function gammaQcf(a: number, x: number): number {
  const tiny = 1e-300;
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
}

/** Upper tail P(X >= x) of chi-squared with k degrees of freedom. */
export function chi2Sf(x: number, k: number): number {
  if (x <= 0) return 1;
  const a = k / 2;
  const xx = x / 2;
  return xx < a + 1 ? 1 - gammaP(a, xx) : gammaQcf(a, xx);
}

function betacf(a: number, b: number, x: number): number {
  const tiny = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 500; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return h;
}

/** Regularised incomplete beta I_x(a, b). */
function betaI(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    lgamma(a + b) -
      lgamma(a) -
      lgamma(b) +
      a * Math.log(x) +
      b * Math.log(1 - x),
  );
  return x < (a + 1) / (a + b + 2)
    ? (bt * betacf(a, b, x)) / a
    : 1 - (bt * betacf(b, a, 1 - x)) / b;
}

/** Two-sided p-value of Student's t with df degrees of freedom (df may be fractional). */
export function studentTTwoSided(t: number, df: number): number {
  return betaI(df / 2, 0.5, df / (df + t * t));
}

export function mean(a: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return s / a.length;
}

/** Unbiased sample variance. */
export function variance(a: ArrayLike<number>): number {
  const m = mean(a);
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - m) ** 2;
  return s / (a.length - 1);
}

export interface Summary {
  mean: number;
  /** Standard error of the mean from the spread across seeds. */
  se: number;
  n: number;
}

export function summarise(a: ArrayLike<number>): Summary {
  return { mean: mean(a), se: Math.sqrt(variance(a) / a.length), n: a.length };
}

export interface Comparison {
  a: Summary;
  b: Summary;
  diff: number;
  /** Welch t statistic. */
  t: number;
  df: number;
  /** Two-sided p-value of "equal means". */
  p: number;
}

/** Welch two-sample comparison of two sets of per-seed estimates. */
export function compare(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
): Comparison {
  const sa = summarise(a);
  const sb = summarise(b);
  const va = sa.se ** 2;
  const vb = sb.se ** 2;
  const diff = sa.mean - sb.mean;
  const v = va + vb;
  if (v === 0) {
    return {
      a: sa,
      b: sb,
      diff,
      t: diff === 0 ? 0 : Infinity,
      df: Infinity,
      p: diff === 0 ? 1 : 0,
    };
  }
  const t = diff / Math.sqrt(v);
  const df =
    (v * v) / ((va * va) / (a.length - 1) + (vb * vb) / (b.length - 1));
  return { a: sa, b: sb, diff, t, df, p: studentTTwoSided(t, df) };
}

/** One-sample comparison of per-seed estimates with an exactly known value. */
export function compareToValue(
  a: ArrayLike<number>,
  ref: number,
  /** Relative uncertainty of the reference itself (e.g. adding-doubling stream discretisation). */
  refRelErr = 0,
): Comparison {
  const sa = summarise(a);
  const se = Math.sqrt(sa.se ** 2 + (refRelErr * ref) ** 2);
  const t = (sa.mean - ref) / se;
  const df = a.length - 1;
  return {
    a: sa,
    b: { mean: ref, se: 0, n: Infinity },
    diff: sa.mean - ref,
    t,
    df,
    p: se === 0 ? (sa.mean === ref ? 1 : 0) : studentTTwoSided(t, df),
  };
}

/**
 * Combine independent p-values (Fisher): under the global null -2 sum ln p ~ chi2 with 2k dof. A small
 * combined p exposes a small systematic bias spread over many cases that no single case flags.
 */
export function fisherCombine(ps: number[]): number {
  let s = 0;
  for (const p of ps) s += -2 * Math.log(Math.max(p, 1e-300));
  return chi2Sf(s, 2 * ps.length);
}

/**
 * Chi-squared of a set of z-scores (sum of squares, k dof). Use when each z comes from a well-estimated
 * sigma (e.g. a deterministic reference against many photons).
 */
export function chi2OfZ(zs: number[]): { chi2: number; df: number; p: number } {
  const chi2 = zs.reduce((s, z) => s + z * z, 0);
  return { chi2, df: zs.length, p: chi2Sf(chi2, zs.length) };
}

/** Significance thresholds. Seeds are fixed, so a pass is reproducible; these bound the false-alarm rate. */
export const ALPHA_CASE = 1e-4;
export const ALPHA_COMBINED = 1e-3;

/** Run `f(seed)` for each seed and return the per-seed estimates. */
export function overSeeds(
  seeds: number[],
  f: (seed: number) => number,
): number[] {
  return seeds.map(f);
}

export const seedList = (n: number, start = 1): number[] =>
  Array.from({ length: n }, (_, i) => start + i);

/** True when the slow, high photon-count verification set is enabled (VERIFY_SLOW=1). */
export const SLOW = process.env.VERIFY_SLOW === '1';
