// S3 statistics (pre-declaration: project/research/s3-prior-prereg-2026-12-16.md). Pure functions, no I/O.
// Model: y_f = theta_hat_f - ln mu_est_f = b + eta_f + e_f, eta_f ~ N(0, tau^2), e_f ~ N(0, v_f) with v_f known.

/** mulberry32 */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface MomentEstimate {
  /** random-effects mean (the shift b_c) */
  b: number;
  /** its standard error, 1 / sqrt(sum w*) */
  seB: number;
  /** between-material variance (prior variance sigma_p^2), truncated at 0 */
  tau2: number;
  /** untruncated moment value */
  tau2Raw: number;
  /** Cochran Q of the fixed-effect fit, and the number of materials */
  q: number;
  k: number;
}

/**
 * DerSimonian and Laird (1986, Controlled Clinical Trials 7:177) method of moments; the same estimator as the
 * empirical-Bayes moment estimate of Morris (1983, JASA 78:47). Weights w = 1/v; tau^2 = (Q - (k - 1)) / (sum w -
 * sum w^2 / sum w), truncated at 0; the mean uses w* = 1 / (tau^2 + v).
 */
export function dersimonianLaird(y: number[], v: number[]): MomentEstimate {
  const k = y.length;
  const w = v.map((x) => 1 / x);
  const sw = w.reduce((a, b) => a + b, 0);
  const sw2 = w.reduce((a, b) => a + b * b, 0);
  const yw = y.reduce((a, yi, i) => a + w[i] * yi, 0) / sw;
  const q = y.reduce((a, yi, i) => a + w[i] * (yi - yw) ** 2, 0);
  const c = sw - sw2 / sw;
  const tau2Raw = (q - (k - 1)) / c;
  const tau2 = Math.max(0, tau2Raw);
  const ws = v.map((x) => 1 / (tau2 + x));
  const sws = ws.reduce((a, b) => a + b, 0);
  const b = y.reduce((a, yi, i) => a + ws[i] * yi, 0) / sws;
  return { b, seB: 1 / Math.sqrt(sws), tau2, tau2Raw, q, k };
}

/** The plain moment estimate: mean of y, and the variance of y minus the mean sampling variance (truncated at 0). */
export function unweightedMoment(
  y: number[],
  v: number[],
): { b: number; tau2: number; tau2Raw: number; k: number } {
  const k = y.length;
  const b = y.reduce((a, x) => a + x, 0) / k;
  const s2 = y.reduce((a, x) => a + (x - b) ** 2, 0) / (k - 1);
  const mv = v.reduce((a, x) => a + x, 0) / k;
  return { b, tau2: Math.max(0, s2 - mv), tau2Raw: s2 - mv, k };
}

/** quantile by linear interpolation between order statistics (type 7) */
export function quantile(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  const h = (s.length - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return s[lo] + (s[hi] - s[lo]) * (h - lo);
}

export interface Interval {
  lo: number;
  hi: number;
}
export const percentileInterval = (xs: number[], level = 0.95): Interval => ({
  lo: quantile(xs, (1 - level) / 2),
  hi: quantile(xs, 1 - (1 - level) / 2),
});

/**
 * Bootstrap over clusters. `cluster[i]` is the cluster of item i (materials: each its own cluster; products: the
 * materials of one product). Each replicate draws as many clusters as there are, with replacement, and passes the
 * items of the drawn clusters (a cluster drawn twice counts twice) to `stat`.
 */
export function clusterBootstrap<T>(
  cluster: number[],
  B: number,
  seed: number,
  stat: (items: number[]) => T,
): T[] {
  const ids = [...new Set(cluster)];
  const members = ids.map((id) =>
    cluster.map((c, i) => (c === id ? i : -1)).filter((i) => i >= 0),
  );
  const r = rng(seed);
  const out: T[] = [];
  for (let b = 0; b < B; b++) {
    const items: number[] = [];
    for (let j = 0; j < ids.length; j++)
      items.push(...members[Math.floor(r() * ids.length)]);
    out.push(stat(items));
  }
  return out;
}

export const mean = (xs: number[]): number =>
  xs.reduce((a, b) => a + b, 0) / xs.length;
export const median = (xs: number[]): number => quantile(xs, 0.5);
