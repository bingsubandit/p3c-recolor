// Photon budgets from a noise target (engine fit and rebake).
//
// Derivation. A photo of a printed patch carries noise of sigma_photo = 1.3 dE00 (the repeat-photo agreement of the
// protocol, `REPEAT_NOISE_DE00` in onestep/testset.ts; a test keeps the two equal). A Monte Carlo prediction adds its
// own noise sigma_mc. Fit and prediction see the two as independent, so their errors add in quadrature,
//   total = sqrt(sigma_photo^2 + sigma_mc^2).
// "Small next to the photo noise" is taken as a third of it: sigma_mc <= sigma_photo / 3 = 0.43 dE00, which inflates
// the total by sqrt(1 + 1/9) - 1 = 5.4 %. The kernel reports the variance of each channel (delta method over the
// photons); with independent channels the dE00 sd of a prediction is the quadrature sum of the Lab shifts that one
// standard error of each channel causes (`mcSdDE00`). The estimator's variance falls as 1/N, so the photons that
// bring a measured sd s0 at N0 photons down to the target are N = N0 (s0 / target)^2 (`photonsFor`). Dark and
// strongly absorbing recipes need most: their sd in dE00 per photon is 3 to 5 times that of a light colour.
//
// Variance reduction that is not photons: fixed seeds per observation (common random numbers) make the objective
// a deterministic, smooth function of the optics (sample average approximation), so the search compares
// candidates on the same photons; the remaining error of the fitted optics is the sample error of those photons,
// which the target bounds.
import { deltaE00, linToLab, type RGB } from '../color';

export const PHOTO_NOISE_DE00 = 1.3;
/** MC sd as a share of the photo noise */
export const MC_SHARE = 1 / 3;
/** the MC noise (dE00 sd of one prediction) the budgets aim for */
export const MC_TARGET_DE00 = PHOTO_NOISE_DE00 * MC_SHARE;

/** dE00 sd of a prediction from its channel variances (independent channels). */
export function mcSdDE00(value: ArrayLike<number>, variance: ArrayLike<number>): number {
  const v: RGB = [value[0], value[1], value[2]];
  const lab = linToLab(v);
  let q = 0;
  for (let c = 0; c < 3; c++) {
    const w: RGB = [v[0], v[1], v[2]];
    w[c] += Math.sqrt(Math.max(0, variance[c]));
    q += deltaE00(linToLab(w), lab) ** 2;
  }
  return Math.sqrt(q);
}

export interface PhotonLimits {
  min: number;
  max: number;
}
export const PHOTON_LIMITS: PhotonLimits = { min: 1000, max: 200000 };

/** Photons that bring an sd of `sd` measured at `photons` down to `target` (variance falls as 1/N), clamped and rounded up to 100. */
export function photonsFor(
  sd: number,
  photons: number,
  target: number,
  lim: PhotonLimits = PHOTON_LIMITS,
): number {
  const n = sd > 0 ? photons * (sd / target) ** 2 : lim.min;
  return Math.min(lim.max, Math.max(lim.min, Math.ceil(n / 100) * 100));
}

/**
 * Cost-capped target. `cost[i]` is the cost of observation i at the photons that `sd[i]` was measured with (kernel
 * steps, or the photons themselves); a total of `cap` is affordable. Cost grows as 1/target^2, so the smallest target
 * whose total fits the cap is sqrt(sum cost_i sd_i^2 / cap), but never below `target`.
 */
export function cappedTarget(
  sd: readonly number[],
  cost: readonly number[],
  target: number,
  cap: number,
): number {
  let s = 0;
  for (let i = 0; i < sd.length; i++) s += cost[i] * sd[i] ** 2;
  return Math.max(target, Math.sqrt(s / cap));
}
