// Reference contrast: how well a "black" and a "white" reference pair anchors the two-point photo
// normalisation. Derivation and threshold: docs/calibration-reference-contrast.md.
import type { RGB } from '../color';

/**
 * Two-point normalisation maps a raw reading x to q = (x - K) / (W - K), with K and W the raw readings
 * of the black and the white reference in one channel. Write W - K = c * W (c = reference contrast).
 * A pixel noise of s * W (s = 1 % of the white level) on x moves q by s / c, so the noise amplification
 * of the normalisation is 1 / c (1.0 for a real black and white, c close to 1). K and W carry their own
 * noise of the same size and add to this, never reduce it; 1 / c is the lower bound.
 *
 * Stated limit, fixed BEFORE running anything on data (not tuned on any score): a 1 % pixel noise may be
 * amplified at most 3x (3 % in the normalised value). So c >= 1/3.
 */
export const MAX_NOISE_AMPLIFICATION = 3;
/**
 * REVISION for hex-derived priors (set choice, v3 pair, dialog note): ABSOLUTE contrast c_abs = W_c - K_c with
 * linear reflectances relative to a perfect white (paper white = 1.0), so a channel where W is nearly dark
 * (yellow's blue, ~0.02) cannot pass. Noise of 1 % of paper white gives amplification 1 / c_abs. The limit
 * is unchanged and was not tuned: 3x, i.e. c_abs >= 1/3 in every channel. The relative form above stays for
 * raw photo readings (chooseNorm), whose exposure is unknown without paper.
 */
export const MIN_ABSOLUTE_CONTRAST = 1 / MAX_NOISE_AMPLIFICATION;
export const MIN_REFERENCE_CONTRAST = 1 / MAX_NOISE_AMPLIFICATION;

/**
 * Decision (Maia, open question "CMY with no black or white"): when the reference contrast is below the
 * threshold, require white paper marked in the photo as the light reference and refuse otherwise.
 * Set false to go back to the old silent offset-only fallback.
 */
export const REQUIRE_PAPER_WHEN_LOW_CONTRAST = true;

export { LOW_CONTRAST_MESSAGE } from './lowContrastMessage';

/** Per-channel contrast (W - K) / W from linear-light reflectance; negative when K is brighter than W. */
export function referenceContrast(w: RGB, k: RGB): RGB {
  return w.map((v, c) => (v - k[c]) / Math.max(1e-9, v)) as RGB;
}

/** Smallest per-channel contrast of a pair. */
export function minReferenceContrast(w: RGB, k: RGB): number {
  return Math.min(...referenceContrast(w, k));
}

/** Noise amplification 1 / c of the two-point normalisation (Infinity when c <= 0). */
export function noiseAmplification(contrast: number): number {
  return contrast > 0 ? 1 / contrast : Infinity;
}

/** Per-channel absolute contrast W_c - K_c of linear reflectances (paper white = 1). */
export function absoluteContrast(w: RGB, k: RGB): RGB {
  return w.map((v, c) => v - k[c]) as RGB;
}
export const minAbsoluteContrast = (w: RGB, k: RGB): number =>
  Math.min(...absoluteContrast(w, k));

export const hasEnoughContrast = (w: RGB, k: RGB): boolean =>
  minReferenceContrast(w, k) >= MIN_REFERENCE_CONTRAST;
