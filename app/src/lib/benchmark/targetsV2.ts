// targets-v2: the Dec 13 card targets with a between-photo variance term (stage 1 follow-up, Dec 15 2026).
// Predictor-free like targets.ts (importGraph.test.ts walks this file too): no light-model, set, filament or
// combine.ts import; the quantiles and the pooled estimator are COPIES, with their sources named below.
//
// What changed against targets-v1, and why. v1 tested the photos of a region with a Cochran Q on luma, weights
// 1/se^2 and no between-photo term; the pixel standard errors (se) are far smaller than the photo-to-photo scatter
// (lighting, exposure, a shared per-photo offset), so almost every region failed ("disagree"; median Q 752 against
// a limit of 11.3). This is the fault guards.ts crossPhotoAgreement already fixed for production (G6: variance
// se^2 + sigma_b^2, F reference because sigma_b is estimated). v2 does the same on `rel`, additive, per channel.
//
// What did NOT change: `rel`, `spread`, `n`, `photos`, `perPhoto`, `rejected` are v1's, taken from buildTargetTable
// (the same centre() and the same readings), so the target values are bitwise those of v1 by construction. Only
// combined.se, status and the added fields differ.
import type { RGB } from '../color';
import {
  buildMaskTable,
  buildTargetTable,
  canonicalJson,
  type MaskTable,
  type Rejected,
  type TargetRegion,
} from './targets';
import { sha256Hex } from './registrationCache';
import type { Observation, TargetTable } from './targets';
import type { PhotoReading } from './intake';
import type { Piece } from './registry';

export const TARGETS_SCHEMA_V2 = 'targets-v2';
export const MASK_SCHEMA_V2 = 'mask-v2';
export const COMBINE_RULE_ID_V2 =
  'registered-2026-12-13-on-rel+between-photo-v2';
/** Level of the disagreement test per region (all three channels together): 1 %, as guards.ts GUARD_CHI2_P. */
export const DISAGREE_ALPHA = 0.01;
const FLOOR = 1e-12;

// ---- copied from app/src/lib/calibration/guards.ts (not imported: it would be reachable from the targets graph) ----
// normalUpper, chi2Upper, lnGamma, betaInc, fTail, invertTail, fUpper: guards.ts:41-165 (Abramowitz and Stegun
// 26.2.23, Wilson-Hilferty, Numerical Recipes 6.4 continued fraction).
function normalUpper(p: number): number {
  const t = Math.sqrt(-2 * Math.log(p));
  return (
    t -
    (2.515517 + 0.802853 * t + 0.010328 * t * t) /
      (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t)
  );
}
function chi2Upper(k: number, p: number): number {
  if (k <= 1) return normalUpper(p / 2) ** 2;
  if (k === 2) return -2 * Math.log(p);
  const z = normalUpper(p);
  const c = 2 / (9 * k);
  return k * (1 - c + z * Math.sqrt(c)) ** 3;
}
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
export function fTail(d1: number, d2: number, f: number): number {
  return betaInc(d2 / (d2 + d1 * f), d2 / 2, d1 / 2);
}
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
/** Upper-tail quantile of F(d1, d2), P(F > f) = p; d2 = Infinity is chi2Upper(d1, p) / d1 (guards.ts:159). */
export function fUpper(d1: number, d2: number, p: number): number {
  if (!Number.isFinite(d2)) return chi2Upper(d1, p) / d1;
  return invertTail((f) => fTail(d1, d2, f), p);
}

function median(a: readonly number[]): number {
  const s = [...a].sort((x, y) => x - y);
  const n = s.length;
  return n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2;
}
/** Median of chi-square(k) over k (guards.ts:503). */
const chi2MedianOverK = (k: number) => chi2Upper(k, 0.5) / k;

/** One cell's per-channel contribution to the pooled estimator: s^2 over the median factor, minus the mean se^2. */
function cellValues(obs: readonly Observation[]): RGB | undefined {
  const K = obs.length;
  if (K < 2) return undefined;
  return [0, 1, 2].map((c) => {
    const m = obs.reduce((s, o) => s + o.rel[c], 0) / K;
    const s2 = obs.reduce((s, o) => s + (o.rel[c] - m) ** 2, 0) / (K - 1);
    const se2 = obs.reduce((s, o) => s + o.relSe[c] ** 2, 0) / K;
    return s2 / chi2MedianOverK(K - 1) - se2;
  }) as unknown as RGB;
}

/**
 * Pooled between-photo standard deviation tau_c per channel (ADDITIVE, in rel; no log) and its effective degrees of
 * freedom nu_c. Same estimator as guards.ts pooledSigmaB (guards.ts:513-535): per cell and channel the unbiased
 * sample variance of its K readings has expectation tau^2 + mean(se^2) and the law tau^2/(K-1) chi-square(K-1); divided
 * by the median of chi-square(K-1)/(K-1) it is median-consistent, the mean se^2 is subtracted, and the median over
 * the cells is the robust estimate (breakdown 50 %). nu follows guards.ts pooledSigmaBDof (:545-565), nu = 8 n f(1)^2
 * (asymptotic variance of a median, Serfling 1980), with n = the number of cells (one channel here; guards pools three
 * channels, n = 3 cells). tau = 0 when the median is negative (no detectable scatter beyond the pixel errors).
 * Infinity degrees of freedom when no cell has two photos.
 */
export function pooledTau(cells: readonly (readonly Observation[])[]): {
  tau: RGB;
  nu: RGB;
  nCells: number;
} {
  const per = cells.map(cellValues).filter((v): v is RGB => !!v);
  const kk = cells.filter((o) => o.length >= 2).map((o) => o.length - 1);
  if (!per.length)
    return { tau: [0, 0, 0], nu: [Infinity, Infinity, Infinity], nCells: 0 };
  let f = 0;
  for (const k of kk) {
    const x = k * chi2MedianOverK(k);
    const g = Math.exp(
      (k / 2 - 1) * Math.log(x) - x / 2 - (k / 2) * Math.LN2 - lnGamma(k / 2),
    );
    f += x * g;
  }
  const n = per.length;
  const nu = 8 * n * (f / n) ** 2;
  const tau = [0, 1, 2].map((c) =>
    Math.sqrt(Math.max(0, median(per.map((v) => v[c])))),
  ) as unknown as RGB;
  return { tau, nu: [nu, nu, nu], nCells: n };
}

export interface Agreement {
  /** tau used by the test: pooled over the OTHER regions (external studentisation, as combine.ts:117-129) */
  tau: RGB;
  nu: RGB;
  /** per-channel Q = sum (v - mu)^2 / (se^2 + tau^2) about the weighted mean, K - 1 degrees of freedom */
  Q: RGB;
  /** per-channel limit (K - 1) F_upper(K - 1, nu, DISAGREE_ALPHA / 3) */
  limit: RGB;
  dof: number;
  flag: boolean;
}

/**
 * The disagreement test of one region. PER-CHANNEL tests with a Bonferroni split of the level over the three
 * channels (alpha / 3 each, so at most alpha per region), NOT Hotelling's T^2 and NOT luma: Hotelling needs a
 * 3x3 covariance of the K photos' readings with K - 1 = 3 degrees of freedom, i.e. a singular or unstable estimate
 * for the four photos of the card, and luma (the channel mean) hides a colour-direction disagreement and treats three
 * correlated channels as one independent measurement. The channels ARE correlated (R-G 0.74 in the Dec 13 photos), so
 * Bonferroni is conservative: the false-alarm rate is at most alpha, not equal to it. sigma is estimated, so the
 * reference is F(K - 1, nu) not chi-square (guards.ts crossPhotoAgreement, :614-640).
 */
export function agreement(
  obs: readonly Observation[],
  tau: RGB,
  nu: RGB,
  alpha = DISAGREE_ALPHA,
): Agreement {
  const K = obs.length;
  const dof = K - 1;
  const Q = [0, 1, 2].map((c) => {
    const w = obs.map(
      (o) => 1 / (Math.max(FLOOR, o.relSe[c]) ** 2 + tau[c] ** 2),
    );
    const sw = w.reduce((a, b) => a + b, 0);
    const mu = obs.reduce((s, o, i) => s + w[i] * o.rel[c], 0) / sw;
    return obs.reduce((s, o, i) => s + w[i] * (o.rel[c] - mu) ** 2, 0);
  }) as unknown as RGB;
  const limit = [0, 1, 2].map(
    (c) => dof * fUpper(dof, nu[c], alpha / 3),
  ) as unknown as RGB;
  return {
    tau,
    nu,
    Q,
    limit,
    dof,
    flag: dof >= 1 && Q.some((q, c) => q > limit[c]),
  };
}

/** Combined standard error with the between-photo term: sqrt(1 / sum 1 / (se^2 + tau^2)), per channel. */
export function combinedSe(obs: readonly Observation[], tau: RGB): RGB {
  return [0, 1, 2].map((c) =>
    Math.sqrt(
      1 /
        obs.reduce(
          (a, o) => a + 1 / (Math.max(FLOOR, o.relSe[c]) ** 2 + tau[c] ** 2),
          0,
        ),
    ),
  ) as unknown as RGB;
}

export interface PhotoEffects {
  photos: string[];
  /** per photo and channel: mean over the regions with 2+ photos of (reading - the region's mean over its photos) */
  effect: RGB[];
  /** per channel: sum of effect^2 / (P - 1), the two-way photo-effect variance (information only; not used in se) */
  variance: RGB;
  nRegions: number;
}

/**
 * Two-way (region + photo) additive fit: the photo effect a_p is the mean residual of photo p about the region means.
 * The variance of the effects (P - 1 degrees of freedom after the region means are removed) is recorded as an extra
 * field: a SHARED per-photo offset (APC_0057 in the Dec 13 photos) makes the errors of different cells correlated, so
 * the cells' combined values are not independent and the per-cell se understates the error common to all of them.
 * combined.se is per cell and does not include it.
 */
export function photoEffects(table: TargetTable): PhotoEffects {
  const photos = [
    ...new Set(table.regions.flatMap((r) => r.perPhoto.map((o) => o.photo))),
  ].sort();
  const sum = photos.map(() => [0, 0, 0]);
  const cnt = photos.map(() => 0);
  let nRegions = 0;
  for (const r of table.regions) {
    if (r.perPhoto.length < 2) continue;
    nRegions++;
    const mean = [0, 1, 2].map(
      (c) => r.perPhoto.reduce((s, o) => s + o.rel[c], 0) / r.perPhoto.length,
    );
    for (const o of r.perPhoto) {
      const p = photos.indexOf(o.photo);
      cnt[p]++;
      for (let c = 0; c < 3; c++) sum[p][c] += o.rel[c] - mean[c];
    }
  }
  const effect = photos.map((_, p) =>
    [0, 1, 2].map((c) => (cnt[p] ? sum[p][c] / cnt[p] : 0)),
  ) as unknown as RGB[];
  const P = photos.length;
  const variance = [0, 1, 2].map((c) =>
    P > 1 ? effect.reduce((s, e) => s + e[c] ** 2, 0) / (P - 1) : 0,
  ) as unknown as RGB;
  return { photos, effect, variance, nRegions };
}

export interface TargetRegionV2 extends Omit<TargetRegion, 'status'> {
  status: TargetRegion['status'];
  /** present when the region has 2+ photos */
  agreement?: Agreement;
}
export interface TargetTableV2 extends Omit<
  TargetTable,
  'schema' | 'header' | 'regions'
> {
  schema: typeof TARGETS_SCHEMA_V2;
  header: Omit<TargetTable['header'], 'combineRuleId'> & {
    combineRuleId: typeof COMBINE_RULE_ID_V2;
    /** pooled between-photo tau per channel (rel units), its degrees of freedom and the number of cells behind it */
    betweenPhoto: {
      tau: RGB;
      nu: RGB;
      nCells: number;
      alpha: number;
      test: string;
    };
    photoEffects: PhotoEffects;
  };
  regions: TargetRegionV2[];
  rejected: Rejected[];
}

/** The v2 table from a v1 table: values untouched, se and status redone with the between-photo term. */
export function applyBetweenPhoto(v1: TargetTable): TargetTableV2 {
  const pooled = pooledTau(v1.regions.map((r) => r.perPhoto));
  const regions = v1.regions.map((r): TargetRegionV2 => {
    if (!r.combined) return { ...r };
    const out: TargetRegionV2 = {
      ...r,
      combined: { ...r.combined, se: combinedSe(r.perPhoto, pooled.tau) },
    };
    if (r.perPhoto.length > 1) {
      const loo = pooledTau(
        v1.regions.filter((x) => x !== r).map((x) => x.perPhoto),
      );
      out.agreement = agreement(r.perPhoto, loo.tau, loo.nu);
      out.status = out.agreement.flag ? 'disagree' : 'ok';
    }
    return out;
  });
  return {
    ...v1,
    schema: TARGETS_SCHEMA_V2,
    header: {
      ...v1.header,
      combineRuleId: COMBINE_RULE_ID_V2,
      betweenPhoto: {
        tau: pooled.tau,
        nu: pooled.nu,
        nCells: pooled.nCells,
        alpha: DISAGREE_ALPHA,
        test: 'per-channel leave-one-region-out Q with weights 1/(se^2+tau^2) against (K-1) F(K-1, nu), Bonferroni alpha/3 over channels',
      },
      photoEffects: photoEffects(v1),
    },
    regions,
  };
}

export function buildTargetTableV2(
  piece: Pick<Piece, 'pieceId' | 'design' | 'regions'>,
  readings: readonly PhotoReading[],
): TargetTableV2 {
  return applyBetweenPhoto(buildTargetTable(piece, readings));
}

export interface BuiltTargetsV2 {
  targets: TargetTableV2;
  mask: MaskTable;
  targetsJson: string;
  maskJson: string;
  targetsSha256: string;
  maskSha256: string;
}

/** targets-v2 and mask-v2 of a piece (the mask rule is v1's; only its "photos disagree" reasons follow the new status). */
export function buildTargetsV2(
  piece: Pick<Piece, 'pieceId' | 'design' | 'regions'>,
  readings: readonly PhotoReading[],
): BuiltTargetsV2 {
  const targets = buildTargetTableV2(piece, readings);
  const mask: MaskTable = {
    ...buildMaskTable(piece, targets as unknown as TargetTable),
    schema: MASK_SCHEMA_V2,
  };
  const targetsJson = canonicalJson(targets);
  const maskJson = canonicalJson(mask);
  return {
    targets,
    mask,
    targetsJson,
    maskJson,
    targetsSha256: sha256Hex(targetsJson),
    maskSha256: sha256Hex(maskJson),
  };
}
