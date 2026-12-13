// Measurement guards G1-G6 (set N Amendment 5, project/test-prints/plate-A-prime/setN-predictions/AMENDMENT5.md).
// A box off its patch, a box straddling an edge, clipped data or photos that disagree is reported as a failed
// measurement, never used. This file holds the parts that do not depend on a camera model (shared by the plate v3
// pipeline, v3/registration.ts, and the card pipeline, cardGuards.ts): the quantiles, the generic tests G3 to G6 and a
// few small matrix helpers. Every threshold carries its derivation.
import { median } from './stats';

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
