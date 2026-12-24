// S6: declared constants and the statistics of the pass rules (no application imports, so the analysis runs under plain tsx).
import { lnGamma } from '../src/lib/calibration/guards';

/** Declared constants (the pre-declaration, sections 2 to 5). */
export const S6_CONFIG = {
  /** seed set k of the coverage and fit replicates: 900001 + 7919 k (never an earlier development or S5 seed) */
  seedOf: (k: number) => 900001 + 7919 * k,
  /** coverage-only seed sets per fixture (pass rule 3), in shards of 20 */
  covSets: 120,
  /** replicates with fits per fixture and truth arm */
  fitSets: 24,
  /** replicates (the first ones) refitted with two more fit seeds for the fit-to-fit spread */
  spreadSets: 4,
  /** S3 v2 DerSimonian-Laird sigma_p per channel R, G, B (E2, identified values), results-v2 table */
  dlSigma: [0.424, 0.151, 0.689],
  /** S3 v2 leave-one-out mean z^2 per channel (E2) */
  looZ2: [2.13, 3.02, 4.05],
  /** S3 v2 sigma_0 (dE00), the development residual of the fitting set */
  sigma0: 3.056,
  /** truth draws are redrawn when |z| exceeds this: ln mu_t then stays inside the fit's search box mu0 x [1/32, 32] for sigma_p up to ln 2 x 2 */
  zMax: 2.5,
  /** photons of one synthetic observation (per channel), of one target prediction */
  obsPhotons: 60000,
  targetPhotons: 24000,
  /** the margin of pass rule 1: T / 3 (L7) */
  margin: 5 / 3,
  /** eps of rule 3 and the confidence of its upper bound */
  eps: 0.01,
  conf: 0.95,
};

// ---- statistics of the pass rules -------------------------------------------------------------------------------

export const quantile = (v: readonly number[], q: number): number => {
  const s = [...v].sort((a, b) => a - b);
  if (!s.length) return NaN;
  const h = (s.length - 1) * q;
  const lo = Math.floor(h);
  return s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (h - lo);
};
export const mean = (v: readonly number[]): number =>
  v.reduce((a, b) => a + b, 0) / v.length;

/** P(Bin(n, p) <= x) */
export function binomCdf(x: number, n: number, p: number): number {
  if (x < 0) return 0;
  if (x >= n) return 1;
  let s = 0;
  for (let i = 0; i <= x; i++)
    s += Math.exp(
      lnGamma(n + 1) -
        lnGamma(i + 1) -
        lnGamma(n - i + 1) +
        i * Math.log(p) +
        (n - i) * Math.log1p(-p),
    );
  return Math.min(1, s);
}
/** Clopper-Pearson one-sided upper bound at confidence `conf` for x events in n trials (bisection on the binomial cdf). */
export function cpUpper(x: number, n: number, conf = S6_CONFIG.conf): number {
  if (x >= n) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (binomCdf(x, n, mid) > 1 - conf) lo = mid;
    else hi = mid;
  }
  return hi;
}
/** Exact two-sided 95 % acceptance interval [lo, hi] (counts) of Bin(n, p): the smallest lo with P(X < lo) <= 0.025 side by the cdf. */
export function binomInterval(
  n: number,
  p: number,
  level = 0.95,
): [number, number] {
  const a = (1 - level) / 2;
  let lo = 0;
  while (lo < n && binomCdf(lo, n, p) <= a) lo++;
  let hi = n;
  while (hi > 0 && 1 - binomCdf(hi - 1, n, p) <= a) hi--;
  return [lo, hi];
}
/** Regularised lower incomplete gamma P(a, x) (series for x < a + 1, continued fraction otherwise; Numerical Recipes 6.2). */
export function gammaP(a: number, x: number): number {
  if (x <= 0) return 0;
  const front = Math.exp(-x + a * Math.log(x) - lnGamma(a));
  if (x < a + 1) {
    let sum = 1 / a;
    let term = sum;
    for (let n = 1; n < 1000; n++) {
      term *= x / (a + n);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-15) break;
    }
    return sum * front;
  }
  let b = x + 1 - a;
  let c = 1 / 1e-300;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return 1 - front * h;
}
/** chi-square cdf with k degrees of freedom */
export const chi2Cdf = (k: number, x: number): number => gammaP(k / 2, x / 2);
/** chi-square quantile (bisection on the cdf) */
export function chi2Quantile(k: number, q: number): number {
  let lo = 0;
  let hi = Math.max(10, 4 * k);
  while (chi2Cdf(k, hi) < q) hi *= 2;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (chi2Cdf(k, mid) < q) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
/** Two-sided chi-square acceptance interval of a sum of n squared standard normals. */
export function chi2Interval(n: number, level = 0.95): [number, number] {
  const a = (1 - level) / 2;
  return [chi2Quantile(n, a), chi2Quantile(n, 1 - a)];
}
