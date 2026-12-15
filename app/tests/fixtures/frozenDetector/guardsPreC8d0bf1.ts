// FROZEN copy of src/lib/calibration/guards.ts at c8d0bf1^ (before "Gauss-Newton runs to convergence"): a dependency of the frozen detector
// cardDetectPreC8d0bf1.ts. Test-only. Do not edit, do not import from src. Its leaf imports (color.ts, stats.ts,
// photoDecode.ts: unchanged since c8d0bf1^, `git diff c8d0bf1^ HEAD` is empty for each) still come from src.
// Measurement guards G1-G6 (set N Amendment 5, project/test-prints/plate-A-prime/setN-predictions/AMENDMENT5.md).
// A box off its patch, a box straddling an edge, clipped data or photos that disagree is reported as a failed
// measurement, never used. This file holds the parts that do not depend on a camera model (shared by the plate v3
// pipeline, v3/registration.ts, and the card pipeline, cardGuards.ts): the quantiles, the generic tests G3 to G6 and a
// few small matrix helpers. Every threshold carries its derivation.
import { median } from '../../../src/lib/calibration/stats';

type Pt = { x: number; y: number };

/** Pixels per independent sample (demosaicing and the lens PSF correlate neighbours). The v3 light field's value. */
export const PIX_CORR = 6;

/** Click noise (px) of a corner placed by hand (unsnapped or manual): the registered value of clicks.ts clickSigma. */
export const HAND_CLICK_SIGMA_PX = 1.5;
/** Click noise (px) of a corner that snapped to an edge intersection (clicks.ts clickSigma). */
export const SNAPPED_CLICK_SIGMA_PX = 0.3;

/** Family-wise error rate of every guard family (a window family, or a photo's windows): 5 %. */
export const GUARD_ALPHA = 0.05;
/** Probability of the chi-square limits of G1 and G6: 1 %, the existing camera-fit block level (quality.ts CHI2_BLOCK_P). */
export const GUARD_CHI2_P = 0.01;
/**
 * Pixels of safety on top of the statistical inset of G3 (Amendment 5, "z u + 2 px"): the two pixels of the registered
 * readability gate of the plate measurement (a window pixel centre must lie 2 px inside its part), kept as the floor.
 */
export const CONTAIN_MARGIN_PX = 2;
/** Scale factor of the median absolute deviation to a normal sigma: 1 / Phi^-1(0.75) = 1 / 0.6745. */
export const MAD_TO_SIGMA = 1 / 0.6745;
/**
 * Standard error of a sample median over that of the mean for normal data: sqrt(pi / 2) (asymptotic efficiency of
 * the median, 2 / pi).
 */
export const MEDIAN_SE_FACTOR = Math.sqrt(Math.PI / 2);
/** Huber's tuning constant: 95 % efficiency at the normal, the textbook value (Huber 1981). */
export const HUBER_K = 1.345;

/**
 * Upper-tail quantile z of the standard normal, P(Z > z) = p, p in (0, 0.5]: Abramowitz and Stegun 26.2.23 (absolute
 * error below 4.5e-4, so below 0.5 % of a threshold of 3 or more).
 */
export function normalUpper(p: number): number {
  const t = Math.sqrt(-2 * Math.log(p));
  return (
    t -
    (2.515517 + 0.802853 * t + 0.010328 * t * t) /
      (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t)
  );
}

/**
 * Upper-tail critical value of the chi-square distribution with k degrees of freedom, P(X > c) = p, p in (0, 0.5).
 * Exact for k = 1 (the square of the two-sided normal quantile) and k = 2 (-2 ln p); Wilson-Hilferty for k >= 3
 * (relative error below 1 % from k = 3 at p = 0.01).
 */
export function chi2Upper(k: number, p: number): number {
  if (k <= 1) return normalUpper(p / 2) ** 2;
  if (k === 2) return -2 * Math.log(p);
  const z = normalUpper(p);
  const c = 2 / (9 * k);
  return k * (1 - c + z * Math.sqrt(c)) ** 3;
}

/** ln Gamma(x), x > 0: Lanczos approximation (g = 7, n = 9; relative error about 1e-15). */
function lnGamma(x: number): number {
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5)
    return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  x -= 1;
  let a = c[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  return (
    0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a)
  );
}

/** Regularised incomplete beta I_x(a, b): continued fraction of Numerical Recipes 6.4 (Lentz). */
function betaInc(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    lnGamma(a + b) -
      lnGamma(a) -
      lnGamma(b) +
      a * Math.log(x) +
      b * Math.log(1 - x),
  );
  const cf = (x: number, a: number, b: number) => {
    const tiny = 1e-300;
    let c = 1;
    let d = 1 - ((a + b) * x) / (a + 1);
    d = 1 / (Math.abs(d) < tiny ? tiny : d);
    let h = d;
    for (let m = 1; m <= 500; m++) {
      const m2 = 2 * m;
      let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
      d = 1 + aa * d;
      d = 1 / (Math.abs(d) < tiny ? tiny : d);
      c = 1 + aa / c;
      if (Math.abs(c) < tiny) c = tiny;
      h *= d * c;
      aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
      d = 1 + aa * d;
      d = 1 / (Math.abs(d) < tiny ? tiny : d);
      c = 1 + aa / c;
      if (Math.abs(c) < tiny) c = tiny;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < 1e-14) break;
    }
    return h;
  };
  return x < (a + 1) / (a + b + 2)
    ? (bt * cf(x, a, b)) / a
    : 1 - (bt * cf(1 - x, b, a)) / b;
}

/** Upper tail P(T > t) of Student's t with nu degrees of freedom, t >= 0. */
function studentTail(nu: number, t: number): number {
  return 0.5 * betaInc(nu / (nu + t * t), nu / 2, 0.5);
}

/** Upper tail P(F > f) of F(d1, d2). */
function fTail(d1: number, d2: number, f: number): number {
  return betaInc(d2 / (d2 + d1 * f), d2 / 2, d1 / 2);
}

/** Bisection of a decreasing tail function for the value whose tail is p (bracket grown by doubling). */
function invertTail(tail: (x: number) => number, p: number): number {
  let lo = 0;
  let hi = 1;
  while (tail(hi) > p && hi < 1e12) hi *= 2;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (tail(mid) > p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Upper-tail quantile of Student's t with nu degrees of freedom, P(T > t) = p, p in (0, 0.5]: the quantile of the
 * pivot (x - mu) / s when the variance behind s is estimated with nu degrees of freedom (Student 1908; Gosset's
 * correction). nu = Infinity is the normal quantile.
 */
export function studentUpper(nu: number, p: number): number {
  if (!Number.isFinite(nu)) return normalUpper(p);
  return invertTail((t) => studentTail(nu, t), p);
}

/**
 * Upper-tail quantile of F(d1, d2), P(F > f) = p: the quantile of (chi-square(d1) / d1) / (s^2 / sigma^2) when the
 * variance behind s^2 is estimated with d2 degrees of freedom. d2 = Infinity is chi2Upper(d1, p) / d1.
 */
export function fUpper(d1: number, d2: number, p: number): number {
  if (!Number.isFinite(d2)) return chi2Upper(d1, p) / d1;
  return invertTail((f) => fTail(d1, d2, f), p);
}

// ---- small matrix helpers -----------------------------------------------------------------------------------

/** Inverse of a small square matrix by Gauss-Jordan with partial pivoting; undefined when singular. */
export function invert(A: number[][]): number[][] | undefined {
  const n = A.length;
  const M = A.map((r, i) => [
    ...r,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++)
      if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-300) return undefined;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c];
    for (let k = 0; k < 2 * n; k++) M[c][k] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c];
      if (f) for (let k = 0; k < 2 * n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r) => r.slice(n));
}

/** J S J^T for a 2 x k Jacobian J and a k x k covariance S. */
export function propagate2(J: number[][], S: number[][]): number[][] {
  const JS = J.map((row) =>
    S[0].map((_, j) => row.reduce((s, v, k) => s + v * S[k][j], 0)),
  );
  return JS.map((a) => J.map((b) => a.reduce((s, v, k) => s + v * b[k], 0)));
}

/** Largest 1-sigma semi-axis (px) of a 2 x 2 covariance: the square root of its largest eigenvalue. */
export function maxSemiAxis(C: number[][]): number {
  const a = C[0][0],
    d = C[1][1],
    b = (C[0][1] + C[1][0]) / 2;
  const half = (a + d) / 2;
  const lam = half + Math.sqrt(((a - d) / 2) ** 2 + b * b);
  return Math.sqrt(Math.max(0, lam));
}

/** Distance (px) of a point inside a convex polygon to its nearest edge (negative outside). */
export function insetPx(q: Pt[], p: Pt): number {
  const area = q.reduce(
    (s, a, i) =>
      s + (a.x * q[(i + 1) % q.length].y - q[(i + 1) % q.length].x * a.y),
    0,
  );
  const sgn = area >= 0 ? 1 : -1;
  let m = Infinity;
  for (let i = 0; i < q.length; i++) {
    const a = q[i],
      b = q[(i + 1) % q.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    m = Math.min(
      m,
      (sgn * ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x))) / len,
    );
  }
  return m;
}

// ---- G3: containment ----------------------------------------------------------------------------------------

/**
 * z of G3: Phi^-1(1 - 0.05 / (4 N)). Derivation: a window passes only if each of its 4 corners is inside its part;
 * a Bonferroni split of the 5 % family-wise error over the 4 corners of N windows gives a one-sided level of
 * 0.05 / (4 N) per corner (a corner leaves the part through one edge).
 */
export function containmentZ(nWindows: number): number {
  return normalUpper(GUARD_ALPHA / (4 * Math.max(1, nWindows)));
}

export interface Containment {
  /** smallest distance (px) of a window corner inside its part (negative: outside) */
  inset: number;
  /** largest 1-sigma semi-axis (px) of a corner's propagated position error */
  u: number;
  /** inset needed: z u + CONTAIN_MARGIN_PX */
  need: number;
  pass: boolean;
}

/** G3 for one window: the inset must be at least z u + 2 px. */
export function containment(inset: number, u: number, z: number): Containment {
  const need = z * u + CONTAIN_MARGIN_PX;
  return { inset, u, need, pass: inset >= need };
}

// ---- G4: straddle / homogeneity -----------------------------------------------------------------------------

export interface Straddle {
  /** |median(ring) - median(core)| over its standard error */
  t: number;
  /** Bonferroni limit */
  z: number;
  pass: boolean;
}

/**
 * G4. A window lying on one homogeneous patch has the same median in its outer ring as in its core; a window that
 * straddles an edge has not. `ring` and `core` are values of the window's pixels (one scalar each, for example the
 * luminance), the ring the outer half of the pixels by distance to the window's edge and the core the inner half
 * (equal counts: the most powerful split for the same total n). The standard error of a median is
 * sqrt(pi / 2) sigma / sqrt(n_eff) with sigma = MAD / 0.6745 and n_eff = n / PIX_CORR (neighbouring pixels are
 * correlated); the difference's is the root of the two squares. The limit is the two-sided Bonferroni quantile
 * Phi^-1(1 - 0.05 / (2 nWindows nTests)). `pixelsPerSample` is the number of photo pixels each value stands for (1 for
 * pixels, more for a sparse grid). `lsb` is the quantisation step of the data (0 for float data): a median of quantised values is only known to
 * one level over sqrt(12) (the standard deviation of a uniform rounding error, Sheppard), however many pixels agree,
 * so that term is added to each median's error; without it a flat 8-bit window would call a one-level gradient an
 * edge. Fewer than 8 values in a group cannot be tested: the window is unreadable.
 */
export function straddleTest(
  ring: readonly number[],
  core: readonly number[],
  nWindows: number,
  pixelsPerSample = 1,
  lsb = 0,
  nTests = 1,
): Straddle {
  const z = normalUpper(GUARD_ALPHA / (2 * Math.max(1, nWindows) * nTests));
  if (ring.length < 8 || core.length < 8)
    return { t: Infinity, z, pass: false };
  // a median of quantised values cannot be known better than the rounding of one level (LSB / sqrt(12), Sheppard),
  // however many pixels agree: that term adds to the sampling error of the median
  const quant = lsb / Math.sqrt(12);
  const se = (v: readonly number[]) => {
    const m = median(v);
    const sigma = MAD_TO_SIGMA * median(v.map((x) => Math.abs(x - m)));
    return Math.hypot(
      (MEDIAN_SE_FACTOR * sigma) /
        Math.sqrt((v.length * pixelsPerSample) / PIX_CORR),
      quant,
    );
  };
  const s = Math.hypot(se(ring), se(core));
  const d = Math.abs(median(ring) - median(core));
  const t = s > 0 ? d / s : d > 0 ? Infinity : 0;
  return { t, z, pass: t <= z };
}

/** One pixel (or grid point) of a window: distance to the window's edge, offsets from its centre along its two axes, value. */
export interface WindowSample {
  d: number;
  s: number;
  t: number;
  l: number;
}

/**
 * G4 of one window from its samples: the outer ring against the core (Amendment 5); and, because an edge that runs
 * through the middle of the window puts the same mix of both sides in the ring and in the core (that test is blind to
 * it by symmetry), also a step detector along each axis of the window. The window's pixels are cut into four equal
 * strips along the axis; with m1..m4 the strips' medians, D = (3 m3 - 3 m2 + m1 - m4) / 2 is zero for any linear
 * ramp (a lighting gradient: m_i = a + r i) and equals the step for [a, a, b, b] (an edge through the middle). Its
 * standard error is sqrt(5) times that of one strip's median (the coefficients 1/2, -3/2, 3/2, -1/2 square-sum to 5).
 * Three comparisons per window, so the Bonferroni limit is Phi^-1(1 - 0.05 / (2 N 3)). Returns the largest t of the
 * three with that limit.
 */
export function homogeneity(
  samples: readonly WindowSample[],
  nWindows: number,
  pixelsPerSample = 1,
  lsb = 0,
): Straddle {
  const nTests = 3;
  const z = normalUpper(GUARD_ALPHA / (2 * Math.max(1, nWindows) * nTests));
  const ringCore = (() => {
    const o = [...samples].sort((a, b) => a.d - b.d);
    const h = o.length >> 1;
    return straddleTest(
      o.slice(0, h).map((p) => p.l),
      o.slice(h).map((p) => p.l),
      nWindows,
      pixelsPerSample,
      lsb,
      nTests,
    );
  })();
  const step = (key: 's' | 't') => {
    const o = [...samples].sort((a, b) => a[key] - b[key]);
    const q = o.length >> 2;
    if (q < 8) return Infinity;
    const g = [0, 1, 2, 3].map((i) =>
      o.slice(i * q, i === 3 ? o.length : (i + 1) * q).map((p) => p.l),
    );
    const quant = lsb / Math.sqrt(12);
    const m = g.map((v) => median(v));
    const se = g.map((v) => {
      const sigma =
        MAD_TO_SIGMA * median(v.map((x) => Math.abs(x - median(v))));
      return Math.hypot(
        (MEDIAN_SE_FACTOR * sigma) /
          Math.sqrt((v.length * pixelsPerSample) / PIX_CORR),
        quant,
      );
    });
    const D = (3 * m[2] - 3 * m[1] + m[0] - m[3]) / 2;
    const sd = Math.sqrt(
      (se[0] ** 2 + 9 * se[1] ** 2 + 9 * se[2] ** 2 + se[3] ** 2) / 4,
    );
    return sd > 0 ? Math.abs(D) / sd : Math.abs(D) > 0 ? Infinity : 0;
  };
  const t = Math.max(ringCore.t, step('s'), step('t'));
  return { t, z, pass: t <= z };
}

// ---- G5: clipping -------------------------------------------------------------------------------------------

export interface Clipping {
  clipFrac: number;
  /** largest clipped share that still leaves the q-quantile unclipped, with its sampling margin */
  limit: number;
  pass: boolean;
}

/**
 * G5. The statistic of a window is a quantile q of its pixels (0.5 for the median and for the 10th to 50th percentile
 * mean of p30). Clipped pixels sit at the top of the distribution, so the quantile is unclipped when the clipped
 * share is at most 1 - q; the share seen in n_eff independent samples has a binomial standard error
 * sqrt(q (1 - q) / n_eff), taken z times (z = Phi^-1(1 - 0.05 / nWindows), one-sided Bonferroni). A window with no
 * clipped pixel at all passes whatever its size.
 */
export function clippingTest(
  clipFrac: number,
  n: number,
  q: number,
  nWindows: number,
): Clipping {
  const z = normalUpper(GUARD_ALPHA / Math.max(1, nWindows));
  const nEff = Math.max(1, n / PIX_CORR);
  const limit = 1 - q - z * Math.sqrt((q * (1 - q)) / nEff);
  return { clipFrac, limit, pass: clipFrac === 0 || clipFrac <= limit };
}

// ---- G6: cross-photo agreement ------------------------------------------------------------------------------

export interface FrameAgreement {
  /** chi-square of the frames about their inverse-variance mean, with their own standard errors */
  chi2: number;
  dof: number;
  /** chi2 > chi2_0.99(n - 1): the frames disagree beyond their errors. Reported, never a reason to drop a frame. */
  flag: boolean;
}

/** G6 flag for n frames of one cell: values and their standard errors (same units). */
export function frameAgreement(
  values: readonly number[],
  ses: readonly number[],
): FrameAgreement {
  const n = values.length;
  if (n < 2) return { chi2: 0, dof: 0, flag: false };
  const w = ses.map((s) => 1 / Math.max(1e-12, s) ** 2);
  const ws = w.reduce((a, b) => a + b, 0);
  const mu = values.reduce((s, v, i) => s + w[i] * v, 0) / ws;
  const chi2 = values.reduce((s, v, i) => s + w[i] * (v - mu) ** 2, 0);
  return { chi2, dof: n - 1, flag: chi2 > chi2Upper(n - 1, GUARD_CHI2_P) };
}

/**
 * The value of a cell from its frames: the median (2 frames: their mean, the median of two); Huber's M-estimator of
 * location with MAD scale for 4 or more (95 % efficient at the normal, bounded influence of a bad frame). Never
 * drops a frame.
 */
export function frameCentre(values: readonly number[]): number {
  const n = values.length;
  if (n < 4) return median(values);
  const m = median(values);
  const s = MAD_TO_SIGMA * median(values.map((v) => Math.abs(v - m)));
  if (!(s > 0)) return m;
  let mu = m;
  for (let it = 0; it < 50; it++) {
    const next =
      mu +
      values.reduce((a, v) => {
        const r = (v - mu) / s;
        return a + s * Math.max(-HUBER_K, Math.min(HUBER_K, r));
      }, 0) /
        n;
    if (Math.abs(next - mu) < 1e-12 * Math.max(1, Math.abs(mu))) {
      mu = next;
      break;
    }
    mu = next;
  }
  return mu;
}

// ---- cross-photo error model, back light and glare (Dec 15) --------------------------------------------------
//
// Photos of one card differ by more than their pixel sampling errors (1 to 6 % per cell even between two front-lit
// photos, lighting_T1.md, the Dec 13 card), so G6 as written above flagged every cell. The model, per cell and channel c
// (everything in natural-log linear colour, where a lighting change is a multiplicative error and the error of the
// photos is close to normal):
//   y_pc = log t_c + e_pc,   e_pc ~ N(0, se_pc^2 + sigma_b^2)
// se_pc is the pixel standard error of the reading (relative: se / t), sigma_b the between-photo scatter that the
// photos share (lighting, white balance, the card's position in the frame). Weights are 1 / (se^2 + sigma_b^2).

/**
 * Smallest linear value taken before a logarithm, and the smallest sigma_b: 2^-16, the least significant bit of the
 * 16-bit linear data the photos decode to (a value cannot be told from zero below one bit).
 */
export const LIN_FLOOR = 2 ** -16;

/**
 * Prior for sigma_b with 2 photos (3 or more estimate it from the cells themselves, `pooledSigmaB`): 0.13, from the
 * six-photo lighting study of the T1 print (`project/test-prints/lighting/lighting_T1.json`, 12 units x 6 photos, the
 * dE00 of each photo's K/W-normalised colour to the across-photo median: pooled median 2.88). Derivation, reproduced by
 * `app/scripts/sigma_b_prior.ts`: each photo's value is the unit's median colour times exp(e), e ~ N(0, sigma^2)
 * independent per channel and photo; six photos per unit are simulated, the per-channel median taken and the pooled
 * median dE00 of the photos to it compared with 2.88; bisection on sigma gives 0.1299. Caveats: T1 is a different print
 * (caps and tiles, not the card) photographed with six lightings and angles up to 50 degrees from the normal, so this
 * is an upper-side value (the four front-lit Dec 13 card photos give 0.065 by the pooled estimate); it makes the
 * two-photo tests conservative (few false alarms, less power), never the reverse. Not fitted to any card photo.
 */
export const SIGMA_B_PRIOR = 0.13;

/** One photo's reading of one cell, in natural-log linear colour: values and their variances (relative standard error squared). */
export interface LogReading {
  y: number[];
  s2: number[];
}

/** A linear reading (and its standard error, when known) as a log reading; values below one standard error or one bit are floored there. */
export function logReading(
  lin: readonly number[],
  se?: readonly number[],
): LogReading {
  const x = lin.map((v, c) => Math.max(v, se?.[c] ?? 0, LIN_FLOOR));
  return {
    y: x.map((v) => Math.log(v)),
    s2: x.map((v, c) => ((se?.[c] ?? 0) / v) ** 2),
  };
}

/** Median of chi-square(k) over k, the factor that makes a median of sample variances consistent for sigma^2 (exact for k = 1, 2). */
const chi2MedianOverK = (k: number) => chi2Upper(k, 0.5) / k;

/**
 * Between-photo sigma_b from the cells' own scatter, for 3 or more photos. Per cell and channel the unbiased sample
 * variance s^2 of its K log readings has the expectation sigma_b^2 + mean(se^2) and the distribution
 * (sigma^2 / (K - 1)) chi-square(K - 1); dividing by the median of chi-square(K - 1) / (K - 1) makes it median-consistent
 * for normal data. The median over cells and channels is robust to the cells that carry a back-light or glare error
 * (they are a minority; the breakdown point is 50 %), and the mean se^2 is subtracted. Undefined without a cell of 2 or
 * more readings.
 */
export function pooledSigmaB(
  cells: readonly LogReading[][],
): number | undefined {
  const vals: number[] = [];
  for (const rs of cells) {
    const K = rs.length;
    if (K < 2) continue;
    for (let c = 0; c < 3; c++) {
      const m = rs.reduce((s, r) => s + r.y[c], 0) / K;
      const s2 = rs.reduce((s, r) => s + (r.y[c] - m) ** 2, 0) / (K - 1);
      const se2 = rs.reduce((s, r) => s + r.s2[c], 0) / K;
      vals.push(s2 / chi2MedianOverK(K - 1) - se2);
    }
  }
  return vals.length
    ? Math.max(LIN_FLOOR, Math.sqrt(Math.max(0, median(vals))))
    : undefined;
}

/**
 * Effective degrees of freedom nu of the pooled sigma_b^2 estimate, so that the estimate behaves like sigma^2
 * chi-square(nu) / nu: nu = 2 / Var(estimate / sigma^2). The estimate is the median of n = 3 (cells) values
 * V = chi-square(k) / (k m_k), k = K - 1, m_k the median of chi-square(k) / k, each of median 1 (the per-channel
 * variances of one cell, taken independent). The sample median of n independent values with density f at their median
 * has asymptotic variance 1 / (4 n f^2) (Serfling 1980, Thm 2.3.3; Stuart and Ord 1994, 10.8); for values of mixed k,
 * f is the mean of the densities at 1, f_V(1) = k m_k g_k(k m_k) with g_k the chi-square(k) density. So
 * nu = 8 n f(1)^2: nu = 0.96 n for k = 2 (3 photos; 46 for 16 cells), 1.2 n for k = 3 (the median of a chi-square(1)
 * nu = 8 n f(1)^2 (nu = 2 / Var). For k = 2 (3 photos) f(1) = ln2 / 2 and nu = 0.96 n: 46 for the 16 cells of a card
 * (48 values), against 2 n for the mean of the same values, an efficiency of 0.48. The variance of the estimate is
 * asymptotic (n large); scripts/false_alarm_study.ts checks the finite-sample behaviour. The three channels of a cell
 * are taken independent, as they are in the synthetic cards. Infinity when no cell has 2 readings.
 */
export function pooledSigmaBDof(cells: readonly LogReading[][]): number {
  let n = 0;
  let f = 0;
  for (const rs of cells) {
    const k = rs.length - 1;
    if (k < 1) continue;
    const m = chi2Upper(k, 0.5) / k;
    const x = k * m;
    const g = Math.exp(
      (k / 2 - 1) * Math.log(x) - x / 2 - (k / 2) * Math.LN2 - lnGamma(k / 2),
    );
    n += 3;
    f += 3 * x * g;
  }
  return n ? 8 * n * (f / n) ** 2 : Infinity;
}

/**
 * Huber's M-estimator of location with known per-value variances (the scales are known here, so no MAD): minimises
 * sum rho_k(r_i / s_i) with the Huber function and k = 1.345 (HUBER_K, 95 % efficiency at the normal, Huber 1981),
 * by iteratively reweighted least squares from the inverse-variance mean; the criterion is convex, so the start does
 * not matter (but with 2 values that differ by more than 2 k standard deviations the criterion is flat between them and
 * has no single minimum: below 3 values the inverse-variance mean is returned, the median of two). `variance` is that
 * of the weighted mean, 1 / sum(1 / v): a lower bound for the estimator's.
 */
export function huberCentre(
  y: readonly number[],
  v: readonly number[],
): { mu: number; variance: number } {
  const w0 = v.map((x) => 1 / Math.max(x, 1e-300));
  const sw = w0.reduce((a, b) => a + b, 0);
  let mu = y.reduce((s, a, i) => s + w0[i] * a, 0) / sw;
  for (let it = 0; y.length >= 3 && it < 100; it++) {
    const w = y.map((a, i) => {
      const u = Math.abs(a - mu) / Math.sqrt(v[i]);
      return w0[i] * (u > HUBER_K ? HUBER_K / u : 1);
    });
    const next =
      y.reduce((s, a, i) => s + w[i] * a, 0) / w.reduce((a, b) => a + b, 0);
    if (Math.abs(next - mu) < 1e-12) {
      mu = next;
      break;
    }
    mu = next;
  }
  return { mu, variance: 1 / sw };
}

/** Per channel Huber centre and variance of a cell's readings, each with its own variance s2 + sigma_b^2. */
export function cellCentre(
  rs: readonly LogReading[],
  sigmaB: number,
): { y: number[]; variance: number[] } {
  const hs = [0, 1, 2].map((c) =>
    huberCentre(
      rs.map((r) => r.y[c]),
      rs.map((r) => r.s2[c] + sigmaB ** 2),
    ),
  );
  return { y: hs.map((h) => h.mu), variance: hs.map((h) => h.variance) };
}

/**
 * G6 for one cell's readings: chi-square of the log readings about their inverse-variance mean with variances
 * se^2 + sigma_b^2, 3 (K - 1) degrees of freedom, against the upper quantile at GUARD_ALPHA / nCells (Bonferroni over the
 * cells tested: the family-wise error of the guard family is GUARD_ALPHA). The flag is reported, nothing is dropped.
 * sigma_b is itself an estimate with `nu` degrees of freedom (pooledSigmaBDof; Infinity for the fixed prior): the
 * statistic chi2 / dof then follows F(dof, nu), not chi-square(dof) / dof, and the limit is the F quantile.
 */
export function crossPhotoAgreement(
  rs: readonly LogReading[],
  sigmaB: number,
  nCells: number,
  nu = Infinity,
): FrameAgreement {
  const K = rs.length;
  if (K < 2) return { chi2: 0, dof: 0, flag: false };
  let chi2 = 0;
  for (let c = 0; c < 3; c++) {
    const w = rs.map((r) => 1 / (r.s2[c] + sigmaB ** 2));
    const sw = w.reduce((a, b) => a + b, 0);
    const mu = rs.reduce((s, r, i) => s + w[i] * r.y[c], 0) / sw;
    chi2 += rs.reduce((s, r, i) => s + w[i] * (r.y[c] - mu) ** 2, 0);
  }
  const dof = 3 * (K - 1);
  return {
    chi2,
    dof,
    flag: chi2 > dof * fUpper(dof, nu, GUARD_ALPHA / Math.max(1, nCells)),
  };
}

export interface ReadingZ {
  /** coloured part of the reading's departure, along the cell's own colour (positive: lighter where the cell is coloured), in standard errors */
  back: number;
  /** colourless part (equal in R, G and B), in standard errors; the sign says lighter or darker */
  grey: number;
}

/**
 * Back light and glare, from one photo's reading against the others'. Back light shines through a translucent cell
 * and adds light of the cell's own colour (in t = (raw - K) / (W - K): t = t0 (1 + beta tau_c / rho'_c) / (1 + beta
 * tau_W / rho'_W), which is largest in the channels the cell passes; opaque cells and cells with black or white agree
 * within 3 %). Glare or sheen on a reference strip or the cell adds the same light to R, G and B. So the departure
 * d = y - mu of the reading from the leave-one-out centre mu of the others is turned to linear light, D_c = t_c d_c
 * (t = exp(mu), variance t_c^2 (s_c^2 + sigma_b^2 + var mu_c)), and regressed by generalised least squares on two
 * directions: the grey axis (1, 1, 1) and the cell's own colour u = t - mean(t) (its t vector minus the grey axis,
 * orthogonal to it). The estimates a (colourless) and b (coloured) are returned as z-scores, a/sd(a) and b/sd(b); the
 * caller tests b one-sided (only added light is back light) and a two-sided. A grey cell has no colour direction: b is 0.
 * From photos alone back light cannot be told from the cell's reflectance if every photo has it: only a disagreement
 * between photos is seen.
 */
export function readingZ(
  r: LogReading,
  others: readonly LogReading[],
  sigmaB: number,
): ReadingZ {
  const mu: number[] = [];
  const varMu: number[] = [];
  for (let c = 0; c < 3; c++) {
    const w = others.map((o) => 1 / (o.s2[c] + sigmaB ** 2));
    const sw = w.reduce((a, b) => a + b, 0);
    mu.push(others.reduce((s, o, i) => s + w[i] * o.y[c], 0) / sw);
    varMu.push(1 / sw);
  }
  const t = mu.map((m) => Math.exp(m));
  const tbar = (t[0] + t[1] + t[2]) / 3;
  const D = t.map((tc, c) => tc * (r.y[c] - mu[c]));
  const W = t.map(
    (tc, c) => 1 / (tc * tc * (r.s2[c] + sigmaB ** 2 + varMu[c])),
  );
  const A = t.map((tc) => [1, tc - tbar]);
  const N = [0, 1].map((i) =>
    [0, 1].map((j) => A.reduce((s, a, c) => s + W[c] * a[i] * a[j], 0)),
  );
  const cov = invert(N);
  if (!cov || !(cov[1][1] > 0)) {
    const sw = W.reduce((a, b) => a + b, 0);
    const a = D.reduce((s, d, c) => s + W[c] * d, 0) / sw;
    return { back: 0, grey: a * Math.sqrt(sw) };
  }
  const rhs = [0, 1].map((i) =>
    A.reduce((s, a, c) => s + W[c] * a[i] * D[c], 0),
  );
  const est = [0, 1].map((i) => cov[i][0] * rhs[0] + cov[i][1] * rhs[1]);
  return {
    grey: est[0] / Math.sqrt(cov[0][0]),
    back: est[1] / Math.sqrt(cov[1][1]),
  };
}

/** One-sided z limit of the back-light test and two-sided z limit of the glare test, each a Bonferroni family over `nReadings` readings sharing GUARD_ALPHA between them; Student-t quantiles with `nu` degrees of freedom of sigma_b (normal for the fixed prior). */
export function backGlareLimits(
  nReadings: number,
  nu = Infinity,
): {
  back: number;
  grey: number;
} {
  const m = Math.max(1, nReadings);
  return {
    back: studentUpper(nu, GUARD_ALPHA / (2 * m)),
    grey: studentUpper(nu, GUARD_ALPHA / (4 * m)),
  };
}
