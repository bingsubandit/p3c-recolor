// Coverage of the calibration card, per material. A global cell count says nothing about whether each
// filament's optics are determined: the planner can leave one material with a single mixture while another has
// seven. The report is made at three stages of the same plan:
//   'filtered'  the candidates after the material compatibility filter (before the cell limit);
//   'limited'   the cells the card has after the cell limit (and its K and W references);
//   'accepted'  the cells whose photo reading was accepted (after photo rejection).
// Derivation and decisions: project/research/coverage-criterion-2026-12-15.md.
//
// Formulation (identifiability and experimental design). The fit (lightmodel/calibrate.ts `fitCore`) has, per
// filament and channel, two parameters: the extinction mu_t, searched, and the albedo, which is not free: it is
// re-inverted at every step so that the pure wall reproduces the pure patch (the solo cell, else `measuredBase`,
// the published colour). So a solo cell fixes the albedo and the mixtures decide mu_t. Linearise the model about
// the set's clean estimate (never the previous fit: the gate must not depend on history) with theta = ln mu_t per
// filament, u = -ln(1 - albedo), and the pure-wall constraint R_pure(theta, u) = const. The albedo follows the
// extinction (du/dtheta = -(dR_pure/dtheta) / (dR_pure/du), from the same score-function runs on the pure wall),
// and an observation o of reflectance R_o constrains theta_f through the effective derivative
//   g_of = dR_o/dtheta_f + dR_o/du_f du_f/dtheta_f.
// dR_o/dtheta_f is the kernel's own likelihood-ratio (score function) gradient: unbiased, one run per recipe and
// channel for all filaments of the recipe. A pure observation has g = 0 (it is reproduced exactly: it carries the
// albedo, not the extinction).
//
// Noise. The residual of an observation, in the fit's metric (Lab difference scaled so that its norm is dE00,
// calibrate.ts `residualNow`), is N(0, (sigma_o^2 / 3) I_3) with
//   sigma_o^2 = sigma_photo,o^2 + sigma_mc,fit^2 + sigma_model^2:
// sigma_photo,o the cell's own reading error (its relSe through the Lab Jacobian, taken as common to the channels:
// see `noiseOf`; plus the per-photo capture sd PHOTO_SD_DE00), sigma_mc,fit the fit's own Monte Carlo noise per observation (`fitTarget`), sigma_model the model
// discrepancy (a declared prior value, updated by the card's residuals after the fit: `sigmaModelPosterior`). With
// J_o the 3 x 3 Jacobian of the metric vector with respect to the reflectance channels, the information over all
// (channel, filament) parameters is
//   A = sum_o G_o' M_o G_o,  M_o = (3 / sigma_o^2) J_o' J_o,  G_o = diag over channels of g_oc.
// The information is accumulated from the cross-batch (U-statistic) products of the LR gradients of independent
// batches, which is unbiased where a plain square of one noisy gradient is biased upward (E g^2 = g^2 + Var g),
// and projected to the positive semidefinite cone. The batches must be independent in everything that enters g: the
// albedo's follow-up du/dtheta of batch b comes from its OWN pure-wall run (not from one estimate shared by all
// batches, whose error would be common to them and leave a bias sU^2 Var(du/dtheta) in the cross-batch product).
//
// Albedo uncertainty (delta method). The pure reading y_p of filament f sets u_f = u(theta_f, y_p), so its error
// reaches every mixture that contains f: du/dy_p = 1 / (dR_pure/du). The covariance of the estimate is
//   Cov = (A + P)^-1 + (A + P)^-1 B S B' (A + P)^-1,  B = sum_o G_o' M_o P_o,
// P_o[c, (c, f)] = (1 - alb_fc) dR_oc/dalb_fc / (dR_pure,fc/du), S the pure readings' noise (a measurement and the
// fit's inversion noise, no model discrepancy: the pure cell is reproduced exactly). With S = 0 it is (A + P)^-1.
//
// Rule. Parameter (f, c) is "constrained" when the information the data carry about it, 1 / Cov_ff - 1 / sigma_p^2,
// is at least the prior's own, 1 / sigma_p^2. The fit has no prior: the app CHOOSES between the unpenalised fit
// (error variance 1 / dataInfo) and the estimate (error variance sigma_p^2), and under squared loss the fit is the
// better of the two exactly when 1 / dataInfo <= sigma_p^2, i.e. ratio >= 1. sigma_p = ln 2, a factor 2, is an
// ASSUMPTION, not yet estimated (an empirical-Bayes estimate of the estimate's error on Prusa's fitting set would give it); it is
// not the START_SCALES of calibrate.ts (those are multistart points). A parameter that is not constrained keeps the
// estimate. Albedo is "measured" when an accepted pure observation (solo cell or reference strip) fixes it, else it
// is the published colour. A material is calibrated only when its albedo is measured and its mu_t is constrained
// in all three channels (the 's5' rule fits per (filament, channel)).
import { deltaE00, linToLab, type RGB } from '../color';
import { cloneModel, type Model } from '../lightmodel/model';
import { engineModel } from '../lightmodel/engine';
import { fitTarget, PHOTO_NOISE_DE00 } from '../lightmodel/photonBudget';
import { bakeGeometry } from '../lightmodel/v2/backing';
import { runKernel } from '../lightmodel/v2/kernel';
import { chainToBase } from '../lightmodel/v2/materials';
import { buildKernelInput } from '../lightmodel/v2/predict';
import type { ModelV2, RecipeRef } from '../lightmodel/v2/types';
import { recipeKey } from '../optimizer';
import { studentUpper } from './guards';
import {
  decideParams,
  inverse,
  MAX_GROWTH,
  zeros,
  type Blocks,
  type Decision,
  type Mat,
} from './coverageDecision';
import type { Recipe } from '../types';
import type { CardPlan } from './card';

/**
 * Median over rms of the norm of an isotropic Gaussian 3-vector (the chi distribution with 3 degrees of freedom): the
 * median of chi^2_3 solves its CDF F(x) = erf(sqrt(x / 2)) - sqrt(2 x / pi) exp(-x / 2) = 1/2 (bisection), the median
 * of the norm is its square root and the rms is sqrt 3, so the ratio is sqrt(x_median / 3), about 0.888.
 */
export function chi3MedianOverRms(): number {
  const erf = (z: number) => {
    // Abramowitz and Stegun 7.1.26 is too coarse here; use the series erf z = 2/sqrt(pi) sum (-1)^n z^(2n+1) / (n! (2n+1))
    let term = z;
    let sum = z;
    for (let n = 1; n < 60; n++) {
      term *= (-z * z) / n;
      sum += term / (2 * n + 1);
    }
    return (2 / Math.sqrt(Math.PI)) * sum;
  };
  const cdf = (x: number) =>
    erf(Math.sqrt(x / 2)) - Math.sqrt((2 * x) / Math.PI) * Math.exp(-x / 2);
  let lo = 0;
  let hi = 10;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (cdf(mid) < 0.5) lo = mid;
    else hi = mid;
  }
  return Math.sqrt((lo + hi) / 2 / 3);
}

/**
 * Per-photo rms of a reading, dE00 (the norm scale of `coverageOf`). `PHOTO_NOISE_DE00` (1.3) is the MEDIAN of two-photo
 * differences (ledger "Print V piece V1": a frame against the primary frame of its view). Take the Lab difference of two
 * photos as an isotropic Gaussian 3-vector: its norm is Maxwell (chi, 3 dof) distributed, whose median is
 * `chi3MedianOverRms()` (0.888) of its rms; the difference of two independent photos has twice the variance of one, so
 * the per-photo rms is 1.3 / 0.888 / sqrt 2 (1.035). ASSUMPTION: isotropic, equal-variance Lab differences (the
 * dE00 weighting of a Lab difference is not exactly Euclidean).
 */
export const PHOTO_SD_DE00 =
  PHOTO_NOISE_DE00 / chi3MedianOverRms() / Math.SQRT2;
/** prior sd of ln mu_t, the error of the estimate: a factor 2. ASSUMPTION, not yet estimated (see above) */
export const MU_PRIOR_SD = Math.LN2;
/**
 * Model discrepancy sd in dE00 and its degrees of freedom before the card's own residuals are seen. ASSUMPTION,
 * not yet estimated (it would be the development residual on Prusa's fitting set, cross-validated on row-disjoint folds, not by filament): a placeholder of
 * the size of the photo noise, worth three observations.
 */
export const SIGMA_MODEL_PRIOR = { sigma: 1, nu0: 3 };
/** independent batches of the likelihood-ratio rows (the cross-batch product needs at least 2) */
export const ROW_BATCHES = 8;
/** photons of one mixture and channel in total, over all batches */
export const ROW_PHOTONS = 96000;
/** photons of one pure wall and channel over all batches: its albedo response is shared by every mixture of the filament */
export const PURE_PHOTONS = 32000;

/** Linearised response of one recipe's wall reflectance to the optics of the filaments it contains. */
/** Wiener (minimum mean square error) shrinkage of the ratio -mT/mU: -mT mU / (mU^2 + se2); 0 where mU is 0, the raw ratio where mU^2 >> se2. */
export function mmseDu(mT: number, mU: number, se2: number): number {
  return mU * mU + se2 > 0 ? -(mT * mU) / (mU * mU + se2) : 0;
}

/** Two-sided level of the Fieller interval: that of the 3 standard error rule (2 (1 - Phi(3)) = 0.0027). */
export const FIELLER_ALPHA = 0.0027;

/**
 * The Fieller set of a ratio: bounded interval [lo, hi]; two rays (-inf, lo] and [hi, inf) with a finite excluded gap
 * (lo, hi), when the denominator is not significantly away from 0 but the numerator and denominator together are; the
 * whole line; a half line (the quadratic degenerates); or empty (a covariance that is not positive semidefinite).
 */
export type FiellerSet =
  | { kind: 'interval'; lo: number; hi: number }
  | { kind: 'rays'; lo: number; hi: number }
  | { kind: 'ray'; lo: number; hi: number }
  | { kind: 'all' }
  | { kind: 'empty' };

/** Is `x` in the set? (a ray has one infinite end) */
export function fiellerContains(set: FiellerSet, x: number): boolean {
  switch (set.kind) {
    case 'interval':
    case 'ray':
      return x >= set.lo && x <= set.hi;
    case 'rays':
      return x <= set.lo || x >= set.hi;
    case 'all':
      return true;
    case 'empty':
      return false;
  }
}

/**
 * Fieller's interval (1954) for the ratio rho = -mT/mU of two batch means with the covariance of the means: the set of
 * rho with (mT + rho mU)^2 <= t^2 (seT2 + 2 rho seTU + rho^2 seU2), t the Student quantile with the batches' degrees of
 * freedom. That is the quadratic A rho^2 + B rho + C <= 0 with A = mU^2 - t^2 seU2, B = 2 (mT mU - t^2 seTU),
 * C = mT^2 - t^2 seT2, whose solution set depends on the signs (D = B^2 - 4 A C):
 * A > 0: the interval between the roots (D >= 0), else empty; A < 0 (the denominator is not significantly away from 0):
 * the two rays outside the roots (D > 0), else the whole line; A = 0: a half line, the whole line or empty. The delta
 * method is the first-order limit of the bounded case, which understates the error when the denominator's coefficient of
 * variation is not small.
 */
export function fiellerRatio(
  mT: number,
  mU: number,
  seT2: number,
  seU2: number,
  seTU: number,
  df: number,
  alpha = FIELLER_ALPHA,
): FiellerSet {
  const t2 = studentUpper(df, alpha / 2) ** 2;
  const A = mU * mU - t2 * seU2;
  const B = 2 * (mT * mU - t2 * seTU);
  const C = mT * mT - t2 * seT2;
  if (A === 0) {
    if (B === 0) return C <= 0 ? { kind: 'all' } : { kind: 'empty' };
    const x = -C / B;
    return B > 0
      ? { kind: 'ray', lo: -Infinity, hi: x }
      : { kind: 'ray', lo: x, hi: Infinity };
  }
  const D = B * B - 4 * A * C;
  if (A > 0) {
    if (D < 0) return { kind: 'empty' };
    const r = Math.sqrt(D);
    return { kind: 'interval', lo: (-B - r) / (2 * A), hi: (-B + r) / (2 * A) };
  }
  if (D <= 0) return { kind: 'all' };
  const r = Math.sqrt(D);
  // A < 0: the roots in increasing order are (-B + r) / (2 A) and (-B - r) / (2 A)
  return { kind: 'rays', lo: (-B + r) / (2 * A), hi: (-B - r) / (2 * A) };
}

export interface RecipeRow {
  /** 0-based filaments of the recipe */
  slots: number[];
  /**
   * per channel and filament: dR/d ln mu_t of the recipe along the pure-wall constraint (the albedo moves with the
   * extinction so that the filament's pure wall stays as measured), i.e. the effective derivative g_of, reflectance
   * units (mean over the batches)
   */
  g: number[][];
  /** per channel: dE00 per unit reflectance at this colour (the Jacobian's scale) */
  kappa: number[];
  /**
   * 3 x 3 Jacobian of the fit's metric vector (Lab scaled so that its norm is dE00) with respect to the reflectance
   * channels, rows are the metric coordinates. Absent: diag(kappa)
   */
  jac?: number[][];
  /** per channel, k x k: unbiased estimate of g g' from independent batches (U-statistic). Absent: g g' */
  gg?: number[][][];
  /** per channel and filament: standard error of g (the batch mean) */
  gSe?: number[][];
  /** per channel and filament: (1 - alb) dR/dalb, the reflectance response to u at fixed ln mu_t */
  sU?: number[][];
  /** pure walls only: per channel du/d ln mu_t that keeps the pure wall constant (u = -ln(1 - albedo)) */
  duDtheta?: number[];
  /** the unshrunk ratio -mT/mU per channel (pure walls): the quantity `duSe` and `duFieller` describe */
  duRaw?: number[];
  /** Fieller confidence interval of that ratio (level FIELLER_ALPHA, t with batches - 1 df); a FiellerSet (interval, rays, whole line) */
  duFieller?: FiellerSet[];
  /** pure walls only: per channel dR_pure/du at fixed ln mu_t */
  dRdu?: number[];
  /** pure walls only: per channel standard error of the plain ratio -dT/dU (delta method over the batches) */
  duSe?: number[];
  /** pure walls only: per channel and batch, dR_pure/du of that batch's own run */
  dUB?: number[][];
  /**
   * pure walls only: per channel, the shrinkage bias of the du/dtheta the mixtures use (the mean over the batches of
   * the single-batch Wiener estimates, `own`) against the unshrunk ratio: (kappa1 - 1) rho, kappa1 = mU^2 / (mU^2 + B se^2),
   * from the MMSE formula (see `duBiasOf`). Absent: 0
   */
  duBias?: number[];
  /** pure walls only: per channel, the Fieller set of the ratio is a bounded interval (else the albedo's follow-up is undetermined). Absent: true */
  duBounded?: boolean[];
  /** pure walls only: per channel, root mean square error of the du/dtheta the mixtures use: sqrt(bias^2 + se^2), Infinity when unbounded */
  duRmse?: number[];
  /** mixtures only: per channel, batch and filament, the batch's effective derivative g (the rows' leave-one-out replicates) */
  gB?: number[][][];
  /** mixtures only: per channel, batch and filament, the batch's (1 - alb) dR/dalb */
  sUB?: number[][][];
}

/**
 * Shrinkage bias of a Wiener estimate of the ratio rho = -dT/dU (the MMSE formula of `mmseDu`): the estimate
 * -mT mU / (mU^2 + v) = rho mU^2 / (mU^2 + v) has expectation (kappa) rho with kappa = mU^2 / (mU^2 + v), so its bias is
 * (kappa - 1) rho = -rho v / (mU^2 + v), v the variance of mU behind the shrinkage. `rho` is the unshrunk ratio (plug-in).
 */
export function duBiasOf(rho: number, mU: number, v: number): number {
  return mU * mU + v > 0 ? (-rho * v) / (mU * mU + v) : 0;
}

export type CoverageStage = 'filtered' | 'limited' | 'accepted';

const mul = (a: Mat, b: Mat): Mat =>
  a.map((row) =>
    b[0].map((_, j) => row.reduce((s, v, k) => s + v * b[k][j], 0)),
  );
const tr = (a: Mat): Mat => a[0].map((_, j) => a.map((r) => r[j]));

/** Projection of a symmetric matrix onto the positive semidefinite cone (cyclic Jacobi eigendecomposition). */
function projectPsd(a: Mat): Mat {
  const n = a.length;
  if (!n) return a;
  const s = a.map((r, i) => r.map((v, j) => (v + a[j][i]) / 2));
  const v = zeros(n);
  for (let i = 0; i < n; i++) v[i][i] = 1;
  const scale = Math.max(1e-300, ...s.map((r, i) => Math.abs(r[i])));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) off += s[i][j] ** 2;
    if (off < (1e-26 * scale) ** 2) break;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(s[p][q]) < 1e-300) continue;
        const th = (s[q][q] - s[p][p]) / (2 * s[p][q]);
        const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const sn = t * c;
        for (let k = 0; k < n; k++) {
          const kp = s[k][p],
            kq = s[k][q];
          s[k][p] = c * kp - sn * kq;
          s[k][q] = sn * kp + c * kq;
        }
        for (let k = 0; k < n; k++) {
          const pk = s[p][k],
            qk = s[q][k];
          s[p][k] = c * pk - sn * qk;
          s[q][k] = sn * pk + c * qk;
        }
        for (let k = 0; k < n; k++) {
          const kp = v[k][p],
            kq = v[k][q];
          v[k][p] = c * kp - sn * kq;
          v[k][q] = sn * kp + c * kq;
        }
      }
  }
  const lam = s.map((r, i) => r[i]);
  if (lam.every((l) => l >= 0)) return a;
  const out = zeros(n);
  for (let k = 0; k < n; k++) {
    const l = Math.max(0, lam[k]);
    if (l === 0) continue;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) out[i][j] += l * v[i][k] * v[j][k];
  }
  return out;
}

/** 32-bit FNV-1a of a string, as a non-negative 31-bit integer (a Monte Carlo seed). */
function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 1;
}

/** dE00 per unit reflectance of each channel and the 3 x 3 Jacobian of the metric vector, at a colour. */
function metricAt(value: RGB): { kappa: number[]; jac: number[][] } {
  const lab0 = linToLab(value);
  const kappa: number[] = [];
  const j76 = zeros(3);
  for (let c = 0; c < 3; c++) {
    const d = Math.max(1e-3, 0.01 * Math.abs(value[c]));
    const w: RGB = [value[0], value[1], value[2]];
    w[c] += d;
    const lab = linToLab(w);
    kappa.push(deltaE00(lab, lab0) / d);
    for (let r = 0; r < 3; r++) j76[r][c] = (lab[r] - lab0[r]) / d;
  }
  // Lab difference scaled by dE00 / dE76: one scale per colour that keeps the channels' total dE00 sensitivity
  const k2 = kappa.reduce((s, k) => s + k * k, 0);
  const l2 = j76.reduce((s, r) => s + r.reduce((q, v) => q + v * v, 0), 0);
  const scale = l2 > 0 ? Math.sqrt(k2 / l2) : 1;
  return { kappa, jac: j76.map((r) => r.map((v) => v * scale)) };
}

/** One batch of one channel: the value and the base filaments' score-function gradients of dR/dmut and dR/dalb. */
function lrBatch(
  eng: ModelV2,
  rr: RecipeRef,
  geom: ReturnType<typeof bakeGeometry>,
  c: number,
  photons: number,
  seed: number,
) {
  const built = buildKernelInput(eng, rr, geom, c, photons, seed, {
    mut: true,
    alb: true,
    g: false,
    ri: false,
    rback: false,
  });
  const out = runKernel(built.input);
  const base = {
    mut: Float64Array.from(eng.filaments, (x) => x.mut[c]),
    alb: Float64Array.from(eng.filaments, (x) => x.alb[c]),
    g: Float64Array.from(eng.filaments, (x) => x.g ?? 0),
  };
  const gr = chainToBase(
    {
      dMut: out.dMut!,
      dAlb: out.dAlb!,
      dG: new Float64Array(out.dMut!.length),
    },
    built.derived,
    base,
    built.nBase,
    built.input.materials,
  );
  return {
    value: out.value,
    dMut: gr.dMut,
    dAlb: gr.dAlb,
    mut: base.mut,
    alb: base.alb,
  };
}

/**
 * The rows of the given recipes (1-based slots) at the model's optics, which should be the set's clean estimate.
 * One kernel run per recipe, channel and batch gives the score-function gradients of all its filaments. Seeds come
 * from the recipe key, the batch and `seed0`, so a row does not depend on the position of its recipe in the list
 * or on the other recipes.
 */
export function sensitivityRows(
  model: Model,
  recipes: readonly Recipe[],
  photons = ROW_PHOTONS,
  seed0 = 11,
  batches = ROW_BATCHES,
  purePhotons = PURE_PHOTONS,
  level = 0,
): Map<string, RecipeRow> {
  const rows = new Map<string, RecipeRow>();
  const eng: ModelV2 = engineModel(cloneModel(model));
  const used = [
    ...new Set(recipes.flatMap((r) => r.slots.map((s) => s - 1))),
  ].sort((a, b) => a - b);
  // 1. the pure walls: how the albedo has to follow the extinction (du/dtheta = -(dR/dtheta) / (dR/du)). The same
  // score-function runs as the mixtures. (Adding-doubling would give it exactly, but it must not ship in the bundle:
  // scripts/check_bundle.mjs; cardCoverage.test.ts checks this estimate against it.)
  // sequential growth (`refineCoverage`): level L runs 2^L times the photons, with seeds of its own (level 0 keeps the
  // seeds of the first pass, so a row without growth is what it always was)
  const grow = 2 ** level;
  const perBatch = Math.max(1, Math.round((photons * grow) / batches));
  const perBatchPure = Math.max(1, Math.round((purePhotons * grow) / batches));
  const tag = level > 0 ? `|L${level}` : '';
  const duDtheta = new Map<number, number[]>();
  // per filament, channel and batch: du/dtheta from that batch's own pure-wall run alone
  const duBatch = new Map<number, number[][]>();
  for (const f of used) {
    const rr: RecipeRef = { comps: [f], ratios: [1] };
    const geom = bakeGeometry(eng, rr, 90);
    const key = recipeKey({ slots: [f + 1], ratios: [1] });
    const du: number[] = [];
    const dRdu: number[] = [];
    const duSe: number[] = [];
    const duRaw: number[] = [];
    const duF: ReturnType<typeof fiellerRatio>[] = [];
    const dUB: number[][] = [];
    const duBias: number[] = [];
    const duBounded: boolean[] = [];
    const duRmse: number[] = [];
    const value: RGB = [0, 0, 0];
    const own: number[][] = [];
    for (let c = 0; c < 3; c++) {
      const dT: number[] = [];
      const dU: number[] = [];
      let val = 0;
      for (let b = 0; b < batches; b++) {
        const r = lrBatch(
          eng,
          rr,
          geom,
          c,
          perBatchPure,
          seedOf(`${seed0}|${key}|${b}${tag}`),
        );
        val += r.value;
        dT.push(r.mut[f] * r.dMut[f]);
        dU.push((1 - r.alb[f]) * r.dAlb[f]);
      }
      value[c] = val / batches;
      const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
      const mT = mean(dT);
      const mU = mean(dU);
      // standard error of the albedo response (the mean over the batches)
      const se2 =
        dU.reduce((s, x) => s + (x - mU) ** 2, 0) / (batches - 1) / batches;
      dRdu.push(mU);
      // delta method for the ratio r = -mT / mU of two means over the batches, covariance included
      const seT2 =
        dT.reduce((s, x) => s + (x - mT) ** 2, 0) / (batches - 1) / batches;
      const seTU =
        dT.reduce((s, x, i) => s + (x - mT) * (dU[i] - mU), 0) /
        (batches - 1) /
        batches;
      duSe.push(
        mU !== 0
          ? Math.sqrt(
              Math.max(
                0,
                seT2 / mU ** 2 +
                  (mT ** 2 * se2) / mU ** 4 -
                  (2 * mT * seTU) / mU ** 3,
              ),
            )
          : Infinity,
      );
      // Wiener shrinkage: -mT mU / (mU^2 + se^2) is the minimum mean square error estimate of -dT/dU; it equals
      // -dT/dU where the wall responds to the albedo by more than its standard error and goes to 0 where it does not
      // (a saturated wall: the albedo does not follow the extinction, and then the mixtures respond just as little)
      du.push(mmseDu(mT, mU, se2));
      duRaw.push(mU !== 0 ? -mT / mU : 0);
      const fi = fiellerRatio(mT, mU, seT2, se2, seTU, batches - 1);
      duF.push(fi);
      dUB.push(dU);
      // the same estimator from one batch alone (its own run, independent of every other batch and of the mixtures'
      // runs); the shrinkage constant is the single-batch variance of dU
      const v1 = se2 * batches;
      const ownC = dT.map((t, b) =>
        dU[b] ** 2 + v1 > 0 ? -(t * dU[b]) / (dU[b] ** 2 + v1) : 0,
      );
      own.push(ownC);
      // the bias of what the mixtures use (the mean of the single-batch estimates) and its root mean square error: the
      // bias from the MMSE formula, the se from the batches themselves (no delta method); an interval that is not
      // bounded means the albedo's follow-up is not determined
      const rho = mU !== 0 ? -mT / mU : 0;
      const bias = duBiasOf(rho, mU, v1);
      const bounded = fi.kind === 'interval';
      const ownMean = ownC.reduce((a, x) => a + x, 0) / batches;
      const ownSe = Math.sqrt(
        ownC.reduce((a, x) => a + (x - ownMean) ** 2, 0) /
          (batches - 1) /
          batches,
      );
      duBias.push(bias);
      duBounded.push(bounded);
      duRmse.push(bounded ? Math.hypot(bias, ownSe) : Infinity);
    }
    duDtheta.set(f, du);
    duBatch.set(f, own);
    const { kappa, jac } = metricAt(value);
    rows.set(key, {
      slots: [f],
      g: [[0], [0], [0]],
      kappa,
      jac,
      duDtheta: du,
      duRaw,
      duFieller: duF,
      dRdu,
      duSe,
      dUB,
      duBias,
      duBounded,
      duRmse,
    });
  }
  // 2. the mixtures: likelihood-ratio gradients in independent batches
  for (const r of recipes) {
    const key = recipeKey(r);
    if (rows.has(key)) continue;
    const slots = r.slots.map((s) => s - 1);
    const rr: RecipeRef = { comps: slots, ratios: [...r.ratios] };
    const geom = bakeGeometry(eng, rr, 90);
    const k = slots.length;
    const value: RGB = [0, 0, 0];
    const g: number[][] = [];
    const gg: number[][][] = [];
    const gSe: number[][] = [];
    const sU: number[][] = [];
    const gB: number[][][] = [];
    const sUB: number[][][] = [];
    for (let c = 0; c < 3; c++) {
      const gBc: number[][] = [];
      const sUBc: number[][] = [];
      const sum = new Array<number>(k).fill(0);
      const sq = zeros(k);
      const su = new Array<number>(k).fill(0);
      let val = 0;
      for (let b = 0; b < batches; b++) {
        const lb = lrBatch(
          eng,
          rr,
          geom,
          c,
          perBatch,
          seedOf(`${seed0}|${key}|${b}${tag}`),
        );
        val += lb.value;
        const gb = slots.map((f) => {
          const s = (1 - lb.alb[f]) * lb.dAlb[f];
          return [lb.mut[f] * lb.dMut[f] + s * duBatch.get(f)![c][b], s];
        });
        gBc.push(gb.map((x) => x[0]));
        sUBc.push(gb.map((x) => x[1]));
        for (let a = 0; a < k; a++) {
          sum[a] += gb[a][0];
          su[a] += gb[a][1];
          for (let d = 0; d < k; d++) sq[a][d] += gb[a][0] * gb[d][0];
        }
      }
      value[c] = val / batches;
      gB.push(gBc);
      sUB.push(sUBc);
      g.push(sum.map((v) => v / batches));
      sU.push(su.map((v) => v / batches));
      // cross-batch products: (sum g)(sum g)' - sum g g', over B (B - 1)
      gg.push(
        sum.map((_, a) =>
          sum.map(
            (__, d) => (sum[a] * sum[d] - sq[a][d]) / (batches * (batches - 1)),
          ),
        ),
      );
      gSe.push(
        sum.map((_, a) =>
          Math.sqrt(
            Math.max(
              0,
              (sq[a][a] / batches - (sum[a] / batches) ** 2) / (batches - 1),
            ),
          ),
        ),
      );
    }
    const { kappa, jac } = metricAt(value);
    rows.set(key, { slots, g, kappa, jac, gg, gSe, sU, gB, sUB });
  }
  return rows;
}

export interface ParamCoverage {
  channel: number;
  /**
   * Display figures of the first pass: the information of the data about ln mu_t (marginal, after the
   * albedo constraint, every parameter free, each regularised by the prior), the posterior sd of ln mu_t, and their
   * ratio to the prior's own information. They do NOT decide; `decision` does.
   */
  dataInfo: number;
  sd: number;
  ratio: number;
  /** the pair is fitted (action 'fit'; under the legacy rule the decision is the action) */
  constrained: boolean;
  /** the albedo of the filament is fixed by an accepted pure observation: only then can the parameter be fitted */
  candidate: boolean;
  /**
   * Decision (`coverageDecision.ts`): 'fit' (freed), 'keep' (decisively not better than the estimate, kept) or
   * 'borderline' (undecided within the band; kept at the estimate, a reshoot or more photons could change it)
   */
  decision: Decision;
  /** D = ln(V / sigma_p^2), V the variance of the fit's estimate with the final free set (NaN for a non-candidate) */
  D: number;
  V: number;
  /** jackknife bias-corrected D_J, g = D_J + s^2 / 2 (the action is fit iff g < 0; V is sigma_p^2 exp(g)), and the jackknife sd s of D */
  Dj: number;
  g: number;
  sMc: number;
  /** the sd the label's band is made of (Infinity: du unbounded); borderline is |g| < t band */
  band: number;
  /** the action of rule s5: the pair is fitted iff 'fit', whatever its label (legacy rule: = the decision) */
  action: 'fit' | 'keep';
  /** the Monte Carlo alone leaves it undecided (more photons can decide it) */
  growth: boolean;
}

export interface MaterialCoverage {
  /** 1-based slot */
  slot: number;
  id?: string;
  name: string;
  /** black or white the fit holds at its estimate (`lmmap`): not fitted, and nothing to photograph again */
  asReference?: true;
  /** accepted pure observations of this material (solo cell, reference strip) */
  pure: number;
  /** accepted cells that mix it with another material */
  mixtures: number;
  /** the shared references (K and W strips) that are in the accepted set, when this material is not one of them */
  sharedRefs: { black: boolean; white: boolean };
  /** the albedo is fixed by an accepted pure observation ('measured') or stays at the published colour ('prior') */
  albedo: 'measured' | 'prior';
  /**
   * The material is the K or W reference of the card: its pure reading is the normalisation itself, so its albedo
   * is fixed by the convention (no reading error reaches the mixtures through it) and its mu_t is decided like any other
   */
  reference: boolean;
  mut: ParamCoverage[];
  /** 'calibrated': albedo measured and all three channels 'fit'; any other state keeps the estimate for the channels not fitted */
  state: 'calibrated' | 'estimated';
  /** channels with decision 'borderline' */
  borderline: number;
  /** plain request when a reshoot of named cells would change the state */
  reshoot?: string;
}

export interface CardCoverage {
  stage: CoverageStage;
  /** recipe cells counted (references are not) and observations used (references included) */
  recipeCells: number;
  observations: number;
  materials: MaterialCoverage[];
  /** 0-based filaments whose optics the card determines (all three channels fitted, albedo measured) */
  calibrated: number[];
  /** the (0-based filament, channel) pairs the fit frees (decision 'fit'); `calibrated` filaments have all three */
  free: [number, number][];
  /** the rule that decided: under 's5' the fit frees `free` pair by pair (`FitOptions.freePairs`), under legacy whole `calibrated` filaments */
  rule: 'legacy' | 's5';
  /** 0-based filaments with a parameter that the Monte Carlo alone leaves undecided (their rows can grow) */
  growth: number[];
}

export interface CoverageInput {
  /** the observations of this stage (recipes, 1-based slots); pure ones included */
  recipes: Recipe[];
  /** how many of them are colour cells (the rest are references) */
  cells: number;
  stage: CoverageStage;
  materials: { slot: number; id?: string; name: string }[];
  /** 1-based slots of the K and W reference filaments, when the card has them */
  refs: { black?: number; white?: number };
  /** per observation of `recipes` (same order): the standard error of its reading, per channel, in model reflectance */
  relSe?: (RGB | undefined)[];
}

export interface CoverageNoise {
  /** model discrepancy sd, dE00 (default: the prior value, `SIGMA_MODEL_PRIOR`) */
  sigmaModel?: number;
  /**
   * Which decision rule: 'legacy' (default, the production rule: ratio >= 1 per parameter, whole
   * filament calibrated when its three channels pass) or 's5' (`coverageDecision.ts`: research code, off by
   * default pending independent review).
   */
  rule?: 'legacy' | 's5';
}

/**
 * Posterior model discrepancy sd after the fit (scaled inverse chi-square, Gelman et al. BDA3 ch. 3), on the same
 * scale as `coverageOf`'s sigma: the norm of an observation's dE00 residual (rms over observations), whose three
 * metric coordinates each have variance sigma^2 / 3.
 *
 * `rss` is the sum of squared dE00 residuals of the mixture cells (pure cells are reproduced exactly and count in
 * neither), `nMix` their number, `pFree` the fitted parameters; the degrees of freedom are nu = 3 nMix - pFree, so
 * E[rss] = nu sigma_o^2 / 3 and the norm-scale estimate of the residual variance is sigma_o^2 = 3 rss / nu. The residual
 * also holds the photo reading error and the fit's own Monte Carlo noise (the model of `coverageOf`, sigma_o^2 =
 * photo + Monte Carlo + model), which are not model discrepancy: `noiseVar` is their mean variance per observation on
 * the same scale (dE00^2, default 0 = none to remove), and
 *   sigma_model^2 = max(0, sigma_o^2 - noiseVar)
 * is the data's estimate, worth nu degrees of freedom, combined with the prior (sigma0, nu0):
 *   sigma^2 = (nu0 sigma0^2 + nu sigma_model^2) / (nu0 + nu).
 * With no degrees of freedom the residual says nothing and the prior stays.
 */
export function sigmaModelPosterior(
  rss: number,
  nMix: number,
  pFree: number,
  prior = SIGMA_MODEL_PRIOR,
  noiseVar = 0,
): number {
  const nu = Math.max(0, 3 * nMix - pFree);
  if (nu === 0) return prior.sigma;
  const data = Math.max(0, (3 * rss) / nu - noiseVar);
  return Math.sqrt(
    (prior.nu0 * prior.sigma ** 2 + nu * data) / (prior.nu0 + nu),
  );
}

export interface Assembly {
  fil: number[];
  idx: Map<number, number>;
  n: number;
  dim: number;
  A: Mat;
  B: Mat;
  S: Mat;
}

/** The mean and the cross-batch product of a row's gradients without batch `omit`, and its shifted version. */
function rowView(
  row: RecipeRow,
  omit: number | undefined,
  shift?: (c: number, f0: number) => number,
) {
  let g = row.g;
  let gg = row.gg;
  let sU = row.sU;
  if (omit !== undefined && row.gB) {
    const keep = row.gB[0].map((_, b) => b).filter((b) => b !== omit);
    const nb = keep.length;
    const k = row.slots.length;
    g = row.gB.map((ch) =>
      row.slots.map((_, a) => keep.reduce((q, b) => q + ch[b][a], 0) / nb),
    );
    gg = row.gB.map((ch) =>
      row.slots.map((_, a) =>
        row.slots.map((__, d) => {
          let sa = 0;
          let sd = 0;
          let sq = 0;
          for (const b of keep) {
            sa += ch[b][a];
            sd += ch[b][d];
            sq += ch[b][a] * ch[b][d];
          }
          return (sa * sd - sq) / (nb * (nb - 1));
        }),
      ),
    );
    if (row.sUB)
      sU = row.sUB.map((ch) =>
        Array.from(
          { length: k },
          (_, a) => keep.reduce((q, b) => q + ch[b][a], 0) / nb,
        ),
      );
  }
  if (shift && sU) {
    const c0 = sU.map((ch, c) => ch.map((u, a) => u * shift(c, row.slots[a])));
    const gm = g;
    const gg0 = gg ?? gm.map((ch) => ch.map((x) => ch.map((y) => x * y)));
    gg = gg0.map((m, c) =>
      m.map((r, a) =>
        r.map(
          (v, d) =>
            v + c0[c][a] * gm[c][d] + gm[c][a] * c0[c][d] + c0[c][a] * c0[c][d],
        ),
      ),
    );
    g = gm.map((ch, c) => ch.map((x, a) => x + c0[c][a]));
  }
  return { g, gg, sU };
}

/**
 * The information, the albedo coupling and the pure covariance of a set of observations (4.1, 4.2), from the rows,
 * optionally without one batch of every row (jackknife) and with the albedo's follow-up shifted (`shift`, the
 * de-biased variant).
 */
export function assemble(
  rows: Map<string, RecipeRow>,
  inp: CoverageInput,
  sigmaModel: number,
  refSlots: ReadonlySet<number>,
  omit?: number,
  shift?: (c: number, f0: number) => number,
): Assembly {
  const fil = [...new Set(inp.recipes.flatMap((r) => r.slots))].sort(
    (a, b) => a - b,
  );
  const idx = new Map(fil.map((s, i) => [s, i]));
  const n = fil.length;
  const dim = 3 * n;
  const at = (c: number, slot: number) => c * n + idx.get(slot)!;
  // the fit's own Monte Carlo noise per observation: its target follows from the median observations per filament
  const perFil = fil
    .map((s) => inp.recipes.filter((r) => r.slots.includes(s)).length)
    .sort((a, b) => a - b);
  const sigmaMc = fitTarget(perFil[perFil.length >> 1] ?? 1);
  // metric Jacobian, photo noise and the observation's total variance (dE00^2)
  const noiseOf = (row: RecipeRow, se: RGB | undefined, model: number) => {
    const jac =
      row.jac ??
      row.kappa.map((k, c) => [0, 1, 2].map((d) => (c === d ? k : 0)));
    // Reading error through the Jacobian. A cell's error has a part common to the channels (the white line the
    // channels are divided by, a grey factor: 0.91 to 0.97 correlated between channels on the development photos, and
    // several times the pixel noise) and a part per channel (the patch's pixels). The reading carries only their
    // quadrature sum, so all of it is taken as common: e = se z with one z ~ N(0, 1), Cov = se se^T, and the metric
    // vector's variance is |J se|^2. Limit: the per-channel part is understated in the opponent (hue) directions,
    // where the columns of J cancel (its own variance would be sum_c se_c^2 |J_c|^2). Adding the channels as
    // independent instead counts the grey factor as hue noise.
    const read = se
      ? jac.reduce(
          (s, r) => s + (r[0] * se[0] + r[1] * se[1] + r[2] * se[2]) ** 2,
          0,
        )
      : 0;
    const s2 = PHOTO_SD_DE00 ** 2 + read + sigmaMc ** 2 + model ** 2;
    return { jac, s2 };
  };
  const metric = (jac: Mat, s2: number): Mat =>
    mul(tr(jac), jac).map((r) => r.map((v) => (3 * v) / s2));
  const A = zeros(dim);
  const B = zeros(dim);
  // pure readings per filament: their covariance in reflectance (3 x 3) and the number averaged
  const pureCov = new Map<number, { cov: Mat; n: number }>();
  const mixes = inp.recipes
    .map((r, o) => ({ r, o, row: rows.get(recipeKey(r)) }))
    .filter((x) => x.r.slots.length > 1 && x.row);
  for (const [o, r] of inp.recipes.entries()) {
    if (r.slots.length !== 1) continue;
    const row = rows.get(recipeKey(r));
    if (!row) continue;
    // a pure cell is reproduced exactly: its reading error (not the model's discrepancy) reaches the albedo
    const { jac, s2 } = noiseOf(row, inp.relSe?.[o], 0);
    const m = mul(tr(jac), jac);
    let cov: Mat;
    try {
      cov = inverse(m).map((q) => q.map((v) => (s2 / 3) * v));
      if (!cov.every((q) => q.every(Number.isFinite))) throw new Error();
    } catch {
      cov = row.kappa.map((k, c) =>
        [0, 1, 2].map((d) => (c === d ? s2 / 3 / Math.max(k * k, 1e-12) : 0)),
      );
    }
    // the K and W reference's pure reading is the normalisation itself: its albedo is fixed by the convention and no
    // reading error reaches the mixtures through it (the bases' own common-mode error is not propagated)
    if (refSlots.has(r.slots[0])) cov = zeros(3);
    const prev = pureCov.get(r.slots[0]);
    pureCov.set(r.slots[0], {
      cov: prev ? prev.cov.map((q, i) => q.map((v, j) => v + cov[i][j])) : cov,
      n: (prev?.n ?? 0) + 1,
    });
  }
  const dRduOf = (f: number, c: number): number | undefined => {
    const pr = rows.get(recipeKey({ slots: [f], ratios: [1] }));
    if (!pr?.dRdu) return undefined;
    if (omit !== undefined && pr.dUB) {
      const v = pr.dUB[c].filter((_, b) => b !== omit);
      return v.reduce((a, x) => a + x, 0) / v.length;
    }
    return pr.dRdu[c];
  };
  for (const { o, row } of mixes) {
    if (!row) continue;
    const { jac, s2 } = noiseOf(row, inp.relSe?.[o], sigmaModel);
    const M = metric(jac, s2);
    const k = row.slots.length;
    const { g, gg, sU } = rowView(row, omit, shift);
    for (let c1 = 0; c1 < 3; c1++)
      for (let c2 = 0; c2 < 3; c2++)
        for (let a = 0; a < k; a++)
          for (let b = 0; b < k; b++) {
            // one channel's gradients are independent batches, so the same channel uses the unbiased cross-batch
            // product; two channels use different random numbers, so the product of the means is unbiased
            const pair = c1 === c2 && gg ? gg[c1][a][b] : g[c1][a] * g[c2][b];
            A[at(c1, row.slots[a] + 1)][at(c2, row.slots[b] + 1)] +=
              M[c1][c2] * pair;
          }
    // the pure readings' error reaches this cell through the albedo (delta method)
    if (sU)
      for (let b = 0; b < k; b++) {
        const f = row.slots[b] + 1;
        if (!pureCov.has(f)) continue;
        for (let c = 0; c < 3; c++) {
          const d = dRduOf(f, c);
          if (d === undefined || Math.abs(d) < 1e-12) continue;
          const w = sU[c][b] / d;
          for (let c1 = 0; c1 < 3; c1++)
            for (let a = 0; a < k; a++)
              B[at(c1, row.slots[a] + 1)][at(c, f)] += g[c1][a] * M[c1][c] * w;
        }
      }
  }
  const S = zeros(dim);
  for (const [f, { cov, n: m }] of pureCov)
    for (let c = 0; c < 3; c++)
      for (let d = 0; d < 3; d++) S[at(c, f)][at(d, f)] = cov[c][d] / m ** 2;
  return { fil, idx, n, dim, A: projectPsd(A), B, S };
}

/**
 * The coverage of a set of observations from precomputed rows.
 *
 * Two layers. The first pass (all parameters free, each regularised by the prior; its
 * `dataInfo`, `sd`, `ratio` are display figures). The decision (`coverageDecision.ts`): per (filament,
 * channel) the Bayes action g = D_J + s^2 / 2 < 0 with backward elimination, the omitted-variable term and the albedo
 * term, jackknife over the rows' batches, and a borderline label (|g| < t s, t from `bandT`) that changes no action.
 * Rows without batch data (given rows in tests) have no Monte Carlo band: the action is the sign of D.
 */
export function coverageOf(
  rows: Map<string, RecipeRow>,
  inp: CoverageInput,
  noise: CoverageNoise = {},
): CardCoverage {
  const sigmaModel = noise.sigmaModel ?? SIGMA_MODEL_PRIOR.sigma;
  const prior = 1 / MU_PRIOR_SD ** 2;
  const refSlots = new Set(
    [inp.refs.black, inp.refs.white].filter(
      (s): s is number => s !== undefined,
    ),
  );
  const s5 = noise.rule === 's5';
  // the reference-role convention (S = 0) belongs to the s5 rule only
  const base = assemble(rows, inp, sigmaModel, s5 ? refSlots : new Set());
  const { fil, idx, n, dim, A, B, S } = base;
  const Q = dim
    ? inverse(A.map((r, i) => r.map((v, j) => v + (i === j ? prior : 0))))
    : [];
  const T = dim ? mul(Q, B) : [];
  const extra = dim ? mul(mul(T, S), tr(T)) : [];
  const pure = new Map<number, number>();
  const mix = new Map<number, number>();
  for (const r of inp.recipes)
    for (const s of r.slots) {
      const m = r.slots.length === 1 ? pure : mix;
      m.set(s, (m.get(s) ?? 0) + 1);
    }
  // candidates: a parameter of a filament whose albedo an accepted pure observation fixes
  const cand = new Array<boolean>(dim).fill(false);
  const bounded = new Array<boolean>(dim).fill(true);
  for (const f of fil)
    for (let c = 0; c < 3; c++) {
      const p = c * n + idx.get(f)!;
      cand[p] = (pure.get(f) ?? 0) > 0;
      const pr = rows.get(recipeKey({ slots: [f], ratios: [1] }));
      if (pr?.duBounded && pr.duBounded[c] === false) bounded[p] = false;
    }
  const sp2 = new Array<number>(dim).fill(MU_PRIOR_SD ** 2);
  // jackknife replicates (leave one batch out of every row) and the de-biased variant
  const nb = Math.min(
    ...[...rows.values()].flatMap((r) => (r.gB ? [r.gB[0].length] : [])),
  );
  const replicates: Blocks[] =
    s5 && Number.isFinite(nb) && nb >= 2
      ? Array.from({ length: nb }, (_, b) =>
          assemble(rows, inp, sigmaModel, refSlots, b),
        )
      : [];
  const dec =
    dim && s5
      ? decideParams({
          blocks: { A, B, S },
          replicates,
          cand,
          sp2,
          bounded,
        })
      : [];
  const hasRef = (slot?: number) =>
    slot !== undefined &&
    inp.recipes.some((r) => r.slots.length === 1 && r.slots[0] === slot);
  const materials: MaterialCoverage[] = inp.materials.map((mat) => {
    const i = idx.get(mat.slot);
    const mut: ParamCoverage[] = [0, 1, 2].map((c) => {
      const j = i === undefined ? -1 : c * n + i;
      const cov = j < 0 ? 1 / prior : Q[j][j] + extra[j][j];
      const dataInfo = Math.max(0, 1 / cov - prior);
      const ratio = dataInfo / prior;
      const d = j < 0 ? undefined : dec[j];
      const decision: Decision = s5
        ? (d?.decision ?? 'keep')
        : j >= 0 && ratio >= 1
          ? 'fit'
          : 'keep';
      const action: 'fit' | 'keep' = s5
        ? (d?.action ?? 'keep')
        : decision === 'fit'
          ? 'fit'
          : 'keep';
      return {
        channel: c,
        dataInfo,
        sd: Math.sqrt(cov),
        ratio,
        constrained: action === 'fit',
        candidate: s5
          ? (d?.candidate ?? false)
          : j >= 0 && (pure.get(mat.slot) ?? 0) > 0,
        decision,
        D: d?.D ?? NaN,
        V: d?.V ?? NaN,
        Dj: d?.Dj ?? NaN,
        g: d?.g ?? NaN,
        sMc: d?.sMc ?? 0,
        band: d?.band ?? 0,
        action,
        growth: d?.growth ?? false,
      };
    });
    const isRef = refSlots.has(mat.slot);
    const pureN = pure.get(mat.slot) ?? 0;
    const albedo: 'measured' | 'prior' = pureN > 0 ? 'measured' : 'prior';
    const state =
      albedo === 'measured' && mut.every((p) => p.action === 'fit')
        ? 'calibrated'
        : 'estimated';
    return {
      slot: mat.slot,
      ...(mat.id ? { id: mat.id } : {}),
      name: mat.name,
      pure: pureN,
      mixtures: mix.get(mat.slot) ?? 0,
      sharedRefs: {
        black: !isRef && hasRef(inp.refs.black),
        white: !isRef && hasRef(inp.refs.white),
      },
      albedo,
      reference: isRef,
      mut,
      state,
      borderline: mut.filter((p) => p.decision === 'borderline').length,
    };
  });
  return {
    stage: inp.stage,
    recipeCells: inp.cells,
    observations: inp.recipes.length,
    materials,
    calibrated: materials
      .filter((m) => m.state === 'calibrated')
      .map((m) => m.slot - 1),
    free: materials.flatMap((m) =>
      m.mut.flatMap((p) =>
        p.action === 'fit' ? [[m.slot - 1, p.channel] as [number, number]] : [],
      ),
    ),
    rule: s5 ? 's5' : 'legacy',
    growth: materials
      .filter((m) => m.mut.some((p) => p.growth))
      .map((m) => m.slot - 1),
  };
}

/**
 * The coverage with sequential growth (coverage criterion 4.5, after Gandy 2009 and Pasupathy 2010): while a parameter
 * is undecided by its Monte Carlo band alone (`growth`) and fewer than `maxGrowth` doublings were made, the rows of
 * the recipes that carry its filament are redrawn at twice the photons, with their own seeds (`sensitivityRows`
 * `level`); the other rows stay. At the cap a still undecided parameter is left borderline. Deterministic: seeds come
 * from the recipe key, the batch and the level.
 */
export function refineCoverage(
  model: Model,
  rows: Map<string, RecipeRow>,
  inp: CoverageInput,
  noise: CoverageNoise = {},
  opts: {
    photons?: number;
    seed?: number;
    maxGrowth?: number;
  } = {},
): { cov: CardCoverage; rows: Map<string, RecipeRow>; levels: number } {
  const cap = opts.maxGrowth ?? MAX_GROWTH;
  let cur = rows;
  let levels = 0;
  for (;;) {
    const cov = coverageOf(cur, inp, noise);
    if (levels >= cap || !cov.growth.length) return { cov, rows: cur, levels };
    levels++;
    const redo = inp.recipes.filter((r) =>
      r.slots.some((s) => cov.growth.includes(s - 1)),
    );
    const fresh = sensitivityRows(
      model,
      redo,
      opts.photons,
      opts.seed,
      undefined,
      undefined,
      levels,
    );
    cur = new Map(cur);
    for (const [k, v] of fresh) cur.set(k, v);
  }
}

/** The observations of a plan (cells first, then the K and W references): recipes (1-based slots) and nub indices. */
const planObservations = (plan: CardPlan, accepted?: ReadonlySet<number>) =>
  plan.nubs.filter((n) => !accepted || accepted.has(n.index));

/** The recipes that make up a plan's observations (cells first, then the K and W references), 1-based slots. */
export const planRecipes = (plan: CardPlan, accepted?: ReadonlySet<number>) =>
  planObservations(plan, accepted).map((n) => n.recipe);

export interface CoverageOptions {
  /** photons per recipe and channel over all batches */
  photons?: number;
  /** seed set mixed into the per-recipe seeds (a different one redraws the Monte Carlo, nothing else) */
  seed?: number;
  /** stages to compute (default all three; the 'filtered' stage needs a row per candidate: the slowest) */
  stages?: CoverageStage[];
  /** standard error of each nub's reading (model reflectance, per channel), by nub index */
  relSe?: ReadonlyMap<number, RGB>;
  /** model discrepancy sd (default `SIGMA_MODEL_PRIOR`; after a fit, `sigmaModelPosterior`) */
  sigmaModel?: number;
  /** doublings of the photons of undecided parameters' rows (default `MAX_GROWTH`; 0 = none), s5 rule only */
  maxGrowth?: number;
  /** decision rule (default 'legacy', the production rule; 's5' is research code) */
  rule?: 'legacy' | 's5';
  /** `limitedRows` of this model and plan, computed before (only without the 'filtered' stage) */
  rows?: Map<string, RecipeRow>;
}

/**
 * The rows of the card's cells and references. They depend on the model and the plan alone, not on which readings
 * are accepted (each row is seeded by its recipe), so the coverage of any accepted set follows from them exactly.
 */
export const limitedRows = (
  model: Model,
  plan: CardPlan,
): Map<string, RecipeRow> => sensitivityRows(model, planRecipes(plan));

/**
 * The coverage of a plan at its three stages (filtered candidates, the card's cells, the accepted cells). `model`
 * is the set's clean estimate (`modelFromSet`), not the current calibration: the gate must not depend on history.
 */
export function planCoverage(
  model: Model,
  plan: CardPlan,
  accepted: ReadonlySet<number>,
  opts: CoverageOptions = {},
): Partial<Record<CoverageStage, CardCoverage>> {
  const want = new Set(opts.stages ?? ['filtered', 'limited', 'accepted']);
  const refRecipes = [plan.refs.black, plan.refs.white]
    .filter((i): i is number => i !== undefined)
    .map((i) => plan.nubs[i].recipe);
  const filtered = [
    ...(plan.candidates ?? plan.nubs.slice(0, plan.cells).map((n) => n.recipe)),
    ...refRecipes,
  ];
  const limited = planRecipes(plan);
  const all = [...(want.has('filtered') ? filtered : []), ...limited];
  const rows =
    opts.rows ?? sensitivityRows(model, all, opts.photons, opts.seed);
  const refs = {
    ...(plan.refs.black !== undefined
      ? { black: plan.nubs[plan.refs.black].recipe.slots[0] }
      : {}),
    ...(plan.refs.white !== undefined
      ? { white: plan.nubs[plan.refs.white].recipe.slots[0] }
      : {}),
  };
  const noise: CoverageNoise = {
    ...(opts.sigmaModel !== undefined ? { sigmaModel: opts.sigmaModel } : {}),
    ...(opts.rule ? { rule: opts.rule } : {}),
  };
  const make = (
    stage: CoverageStage,
    recipes: Recipe[],
    cells: number,
    relSe?: (RGB | undefined)[],
  ) => {
    const input: CoverageInput = {
      recipes,
      cells,
      stage,
      materials: plan.materials,
      refs,
      ...(relSe && opts.relSe ? { relSe } : {}),
    };
    // the card's stages grow undecided rows; the 'filtered' stage (the planner's candidates) stays at the base photons
    return stage === 'filtered' || opts.rule !== 's5'
      ? coverageOf(rows, input, noise)
      : refineCoverage(model, rows, input, noise, {
          ...(opts.photons !== undefined ? { photons: opts.photons } : {}),
          ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
          ...(opts.maxGrowth !== undefined
            ? { maxGrowth: opts.maxGrowth }
            : {}),
        }).cov;
  };
  const seOf = (nubs: { index: number }[]) =>
    nubs.map((n) => opts.relSe?.get(n.index));
  const out: Partial<Record<CoverageStage, CardCoverage>> = {};
  if (want.has('filtered'))
    out.filtered = make(
      'filtered',
      filtered,
      filtered.length - refRecipes.length,
    );
  if (want.has('limited'))
    out.limited = make(
      'limited',
      limited,
      plan.cells,
      seOf(planObservations(plan)),
    );
  if (want.has('accepted')) {
    const acc = planObservations(plan, accepted);
    out.accepted = make(
      'accepted',
      acc.map((n) => n.recipe),
      acc.filter((n) => n.index < plan.cells).length,
      seOf(acc),
    );
  }
  // a targeted reshoot request: the rejected cells that carry a material that the full card would determine
  const planned =
    out.limited ??
    make('limited', limited, plan.cells, seOf(planObservations(plan)));
  out.accepted?.materials.forEach((m, i) => {
    if (m.state === 'calibrated' || planned.materials[i].state !== 'calibrated')
      return;
    const lost = plan.nubs
      .filter(
        (n) =>
          n.index < plan.cells &&
          !accepted.has(n.index) &&
          n.recipe.slots.includes(m.slot),
      )
      .map((n) => n.index + 1);
    m.reshoot = lost.length
      ? `${m.name} stays estimated: photograph the card again so that patch${lost.length === 1 ? '' : 'es'} ${lost.join(', ')} can be read.`
      : `${m.name} stays estimated: photograph the card again (its patches were not read).`;
  });
  return out;
}
