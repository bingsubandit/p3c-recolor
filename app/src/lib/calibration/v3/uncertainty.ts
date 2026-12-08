// Propagation of the window errors to dE00 (robust-photo pipeline, step (f)): a Monte Carlo in the sense of
// JCGM 101. Every component of a window (lightfield.ts) is drawn from its distribution, the normalised colour of
// the window is recomputed, and the standard deviation of the signed dE00 to the nominal colour is the window's
// sigma. The verdicts (kept in full, weighted, excluded) and the class verdicts follow from it.
import { deltaE00, linToLab, type Lab, type RGB } from '../../color';
import type { FeatureKind, WindowUncertainty } from './types';
import type { WindowEstimate } from './lightfield';

// RETIRING (joint photometric fit, fitv2/joint.ts, run with `FitV2Options.joint`): the joint likelihood replaces
// SIGMA_CALIBRATION, the Birge ratio (robust.ts), the FULL_SIGMA / EXCLUDE_SIGMA cut-offs, the glare sigma and the fixed
// Lab sigmas (observations.ts SIGMA) by a Student-t likelihood with an estimated model-error scale per class. They stay
// for the sequential path (`measureRobust` -> `buildObservationsV3`) until the joint path has run on real photos, then
// they go (project/research/methods-audit-2026-12.md, "Retire" list).
/** A window counts fully up to this sigma (dE00), is weighted up to EXCLUDE_SIGMA and is excluded above it. */
export const FULL_SIGMA = 1.0;
export const EXCLUDE_SIGMA = 2.5;
/** Error common to all windows, dE00 at L* 50. */
export const COMMON_MAX = 0.5;
/** A class is measurable when this fraction of its windows is kept and their median sigma is at most FULL_SIGMA. */
export const CLASS_KEPT_FRACTION = 2 / 3;
/** The white of the colour conversion: a white pin is about this fraction of an ideal white. */
const WHITE_Y = 0.9;
const DRAWS = 500;
/**
 * Calibration of the component budget: the components (leave-one-pin-out field error, black-pin spread, bleed
 * posterior) are conservative bounds, and on the design scene family (seeds 1 to 16, sims/robust_coverage.sim.ts)
 * the quantiles of |error| / sigma came out at q68 = 0.60 and q95 = 1.28 (a Gaussian has 1 and 1.96), a uniform
 * factor of 0.6 to 0.65. The held-out family is scored without refitting it.
 */
export const SIGMA_CALIBRATION = 0.62;

/** Small deterministic generator (mulberry32) seeded from a string. */
export function rngFrom(seed: string): () => number {
  let h = 1779033703;
  for (let i = 0; i < seed.length; i++)
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
  let a = (h ^ (h >>> 16)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gaussian(rand: () => number): number {
  const u = Math.max(1e-12, rand());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

const labOf = (q: RGB): Lab =>
  linToLab(q.map((x) => Math.max(0.002, x) * WHITE_Y) as RGB);

/** The colour of a window as a fraction between the black and the white reference: (v - rho) / (1 - rho). */
export function normalised(v: RGB, rho: RGB): RGB {
  return [0, 1, 2].map((c) => (v[c] - rho[c]) / (1 - rho[c])) as RGB;
}

/** dE00 between two colours, signed by the lightness difference. */
export function signedDE(a: RGB, b: RGB): number {
  const la = labOf(a),
    lb = labOf(b);
  const d = deltaE00(la, lb);
  return lb[0] >= la[0] ? d : -d;
}

export interface Errors {
  /** independent per channel, relative */
  stat: number;
  /** shared by the channels: relative (multiplicative on v) */
  mult: number;
  /** shared by the channels: additive on v, white units */
  add: number;
  /** additive on rho */
  K: number;
}

/** Standard deviation of the signed dE00 of the colour (v, rho) under the errors. */
export function sigmaDE(
  v: RGB,
  rho: RGB,
  e: Errors,
  seed: string,
  draws = DRAWS,
): number {
  const rand = rngFrom(seed);
  const q0 = normalised(v, rho);
  let s = 0,
    s2 = 0;
  for (let i = 0; i < draws; i++) {
    const m = gaussian(rand) * e.mult,
      a = gaussian(rand) * e.add,
      k = gaussian(rand) * e.K;
    const q = [0, 1, 2].map((c) => {
      const r = Math.max(0, Math.min(0.6, rho[c] + k));
      const vv = v[c] * (1 + m + gaussian(rand) * e.stat) + a;
      return (vv - r) / (1 - r);
    }) as RGB;
    const d = signedDE(q0, q);
    s += d;
    s2 += d * d;
  }
  const mean = s / draws;
  return Math.sqrt(Math.max(0, s2 / draws - mean * mean));
}

/** The errors of a window as the Monte Carlo takes them. */
/** The component that contributes most to a window's sigma, in words (for the reason of an automatic exclusion). */
export function dominantReason(w: WindowEstimate): string {
  const e = errorsOf(w);
  const parts: [string, Errors][] = [
    ['glare', { stat: 0, mult: 0, add: e.add, K: 0 }],
    [
      'light field',
      { stat: 0, mult: Math.hypot(w.sh.field, w.sh.bleed), add: 0, K: 0 },
    ],
    ['black level', { stat: 0, mult: 0, add: 0, K: e.K }],
    ['noise or placement', { stat: e.stat, mult: 0, add: 0, K: 0 }],
    ['frames disagree', { stat: 0, mult: w.sh.frames, add: 0, K: 0 }],
  ];
  let best = parts[0][0],
    bs = -1;
  for (const [name, er] of parts) {
    const s = sigmaDE(w.v, w.rho, er, w.id + name, 200);
    if (s > bs) {
      bs = s;
      best = name;
    }
  }
  return best;
}

export const errorsOf = (w: WindowEstimate): Errors => ({
  stat: w.ind.stat,
  mult: Math.hypot(w.sh.field, w.sh.bleed, w.sh.frames),
  add: w.sh.glare,
  K: w.sh.K,
});

export const verdictOf = (sigma: number): WindowUncertainty['status'] =>
  sigma <= FULL_SIGMA
    ? 'full'
    : sigma <= EXCLUDE_SIGMA
      ? 'weighted'
      : 'excluded';

/** Sigma and verdict of one window. */
export function windowUncertainty(w: WindowEstimate): WindowUncertainty {
  const sigma = SIGMA_CALIBRATION * sigmaDE(w.v, w.rho, errorsOf(w), w.id);
  return { sigma, status: verdictOf(sigma) };
}

/**
 * Error common to all windows, dE00 at L* 50: the relative error of the mean white level and the error of the
 * black level move every window together (a mid-grey is the worst case for the white level, a dark colour for
 * the black).
 */
export function commonError(white: number, black: number): number {
  const q = 0.2045; // L* 50 with the white of this module
  const rho: RGB = [0.03, 0.03, 0.03];
  const v: RGB = [
    rho[0] + q * (1 - rho[0]),
    rho[1] + q * (1 - rho[1]),
    rho[2] + q * (1 - rho[2]),
  ];
  return sigmaDE(
    v,
    rho,
    { stat: 0, mult: white, add: 0, K: black },
    'common',
    2000,
  );
}

export type ClassName = 'wall' | 'roof' | 'top' | 'skinK' | 'skinW' | 'wedge';

export const classOf = (f: FeatureKind): ClassName | undefined =>
  f === 'wall'
    ? 'wall'
    : f === 'roofF' || f === 'roofT'
      ? 'roof'
      : f === 'top'
        ? 'top'
        : f === 'skinK'
          ? 'skinK'
          : f === 'skinW'
            ? 'skinW'
            : f === 'wedgeK' || f === 'wedgeW'
              ? 'wedge'
              : undefined;

export interface ClassVerdict {
  windows: number;
  kept: number;
  weighted: number;
  excluded: number;
  medianSigma: number;
  status: 'MEASURABLE' | 'INCONCLUSIVE';
}

/** Verdict per class: measurable when at least 2/3 of its windows are kept and their median sigma is at most 1.0. */
export function classVerdicts(
  entries: { feature: FeatureKind; sigma: number }[],
): Partial<Record<ClassName, ClassVerdict>> {
  const by: Partial<Record<ClassName, number[]>> = {};
  for (const e of entries) {
    const c = classOf(e.feature);
    if (c) (by[c] ??= []).push(e.sigma);
  }
  const out: Partial<Record<ClassName, ClassVerdict>> = {};
  for (const [c, sig] of Object.entries(by) as [ClassName, number[]][]) {
    const sorted = [...sig].sort((a, b) => a - b);
    const med =
      sorted.length % 2
        ? sorted[sorted.length >> 1]
        : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
    const excluded = sig.filter((s) => s > EXCLUDE_SIGMA).length;
    const kept = sig.length - excluded;
    out[c] = {
      windows: sig.length,
      kept,
      weighted: sig.filter((s) => s > FULL_SIGMA && s <= EXCLUDE_SIGMA).length,
      excluded,
      medianSigma: med,
      status:
        kept >= CLASS_KEPT_FRACTION * sig.length && med <= FULL_SIGMA
          ? 'MEASURABLE'
          : 'INCONCLUSIVE',
    };
  }
  return out;
}

const mean3 = (v: RGB): number => (v[0] + v[1] + v[2]) / 3;

/** Median of 3 or more values; the middle one of the sorted list. */
const med = (a: number[]): number => {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2
    ? s[s.length >> 1]
    : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/**
 * Merge the estimates of one window from the frames of one view (each frame registered on its own): the
 * inverse-variance mean with chi-square outlier rejection (2 frames: both kept unless they disagree by more
 * than 3 sigma; 4 or more: the worst is dropped while it is beyond 3 sigma), the median for 3 frames. The
 * frame disagreement beyond what the statistical errors explain becomes `sh.frames`. F and T are never merged
 * (the caller only passes frames of one view).
 */
export function mergeEstimates(fs: WindowEstimate[]): WindowEstimate {
  if (fs.length === 1) return fs[0];
  let use = fs;
  const lumOf = (f: WindowEstimate) => mean3(f.v);
  const sd = (f: WindowEstimate) => Math.max(1e-6, f.ind.stat * lumOf(f));
  const shared = (f: WindowEstimate) =>
    Math.hypot(f.sh.field * lumOf(f), f.sh.glare);
  if (fs.length === 2) {
    const [a, b] = fs;
    const z =
      Math.abs(lumOf(a) - lumOf(b)) /
      Math.sqrt(
        sd(a) ** 2 +
          sd(b) ** 2 +
          shared(a) ** 2 / 2 +
          shared(b) ** 2 / 2 +
          1e-12,
      );
    if (z > 3) use = [sd(a) <= sd(b) ? a : b];
  } else if (fs.length >= 4) {
    use = [...fs];
    for (;;) {
      const m = med(use.map(lumOf));
      const dev = use.map(
        (f) => Math.abs(lumOf(f) - m) / Math.hypot(sd(f), shared(f)),
      );
      const worst = dev.indexOf(Math.max(...dev));
      if (dev[worst] > 3 && use.length > 3)
        use = use.filter((_, i) => i !== worst);
      else break;
    }
  }
  const n = use.length;
  const base = use[0];
  let v: RGB;
  if (use.length === 3)
    v = [0, 1, 2].map((c) => med(use.map((f) => f.v[c]))) as RGB;
  else {
    const w = use.map((f) => 1 / sd(f) ** 2);
    const ws = w.reduce((s, x) => s + x, 0);
    v = [0, 1, 2].map(
      (c) => use.reduce((s, f, i) => s + w[i] * f.v[c], 0) / ws,
    ) as RGB;
  }
  const meanStat = use.reduce((s, f) => s + f.ind.stat, 0) / n;
  // the median of 3 is a little noisier than the mean
  const stat = ((use.length === 3 ? 1.25 : 1) * meanStat) / Math.sqrt(n);
  // disagreement of the kept frames beyond the statistical error of their mean
  const lums = use.map(lumOf);
  const mu = lums.reduce((s, x) => s + x, 0) / n;
  const s2 = lums.reduce((s, x) => s + (x - mu) ** 2, 0) / Math.max(1, n - 1);
  const expected = (stat * mean3(v)) ** 2;
  const frames =
    Math.sqrt(Math.max(0, s2 / n - expected)) / Math.max(1e-4, mean3(v));
  const avg = (get: (f: WindowEstimate) => number) =>
    use.reduce((s, f) => s + get(f), 0) / n;
  const scale = [0, 1, 2].map((c) => med(fs.map((f) => f.scale[c]))) as RGB;
  const expectedSd = Math.max(1e-6, mean3(v) * meanStat);
  const frameChi2 = {
    chi2: lums.reduce((s, x) => s + (x - mu) ** 2, 0) / expectedSd ** 2,
    dof: n - 1,
  };
  return {
    ...base,
    frameChi2,
    v,
    scale,
    rho: [0, 1, 2].map((c) => avg((f) => f.rho[c])) as RGB,
    ind: { stat },
    sh: {
      field: avg((f) => f.sh.field),
      bleed: avg((f) => f.sh.bleed),
      glare: avg((f) => f.sh.glare),
      K: avg((f) => f.sh.K),
      frames,
    },
    mirror: avg((f) => f.mirror),
  };
}
