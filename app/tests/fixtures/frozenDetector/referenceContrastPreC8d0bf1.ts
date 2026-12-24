// FROZEN copy of src/lib/calibration/referenceContrast.ts at c8d0bf1^ (before "Gauss-Newton runs to convergence"): a dependency of the frozen detector
// cardDetectPreC8d0bf1.ts. Test-only. Do not edit, do not import from src. Its leaf imports (color.ts, stats.ts,
// photoDecode.ts: unchanged since c8d0bf1^, `git diff c8d0bf1^ HEAD` is empty for each) still come from src.
// (it also imports filaments.ts from src for `filamentRoles`, which the detector and the measurement do not call.)
// Reference contrast: how well a "black" and a "white" reference pair anchors the two-point photo
// normalisation. Derivation and threshold: docs/calibration-reference-contrast.md.
import { hexToLab, hexToLin, type RGB } from '../../../src/lib/color';
import { filamentRoles, type FilamentSet } from '../../../src/lib/filaments';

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

/** Plain-language text shown when the references are too similar (no jargon, no roles). */
export const LOW_CONTRAST_MESSAGE =
  'These filaments have no dark or light reference with enough contrast. Mark white paper in the photo (it is then used as the light reference), or add a white or black filament.';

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

/**
 * Pick the dark (K) and light (W) reference of a set from the filaments' linear colours.
 * Keeps the default pair (`defK`, `defW`, indices into `lins`) whenever it has enough contrast, so a set
 * with a real black and white never changes. Otherwise searches the pairs for the largest minimum
 * per-channel contrast; an index in `fixedK` / `fixedW` is never replaced.
 */
export function chooseReferencePair(
  lins: readonly RGB[],
  defK: number,
  defW: number,
  fixedK = false,
  fixedW = false,
): { k: number; w: number; contrast: number } {
  const score = (k: number, w: number) =>
    k === w ? -Infinity : minAbsoluteContrast(lins[w], lins[k]);
  const cur = score(defK, defW);
  if (cur >= MIN_ABSOLUTE_CONTRAST || (fixedK && fixedW))
    return { k: defK, w: defW, contrast: cur };
  let best = { k: defK, w: defW, contrast: cur };
  for (let k = 0; k < lins.length; k++) {
    if (fixedK && k !== defK) continue;
    for (let w = 0; w < lins.length; w++) {
      if (fixedW && w !== defW) continue;
      const s = score(k, w);
      if (s > best.contrast + 1e-12) best = { k, w, contrast: s };
    }
  }
  return best;
}

/**
 * Reference pair of a filament set from the hex colours (before any calibration): indices into
 * `set.filaments` and the smallest per-channel contrast. Same rule as the v3 plate.
 */
export function setReferencePair(
  set: FilamentSet,
): {
  k: number;
  w: number;
  contrast: number;
} | null {
  const fs = set.filaments;
  if (fs.length < 2) return null;
  const roles = filamentRoles(fs);
  const L = fs.map((f) => hexToLab(f.hex)[0]);
  const order = fs.map((_, i) => i).sort((a, b) => L[a] - L[b]);
  const dk = roles.findIndex((r) => r.dark);
  const wh = roles.findIndex((r) => r.white);
  return chooseReferencePair(
    fs.map((f) => hexToLin(f.hex)),
    dk >= 0 ? dk : order[0],
    wh >= 0 ? wh : order[order.length - 1],
    dk >= 0,
    wh >= 0,
  );
}

/** True when the set has no pair of references with enough contrast (the photo then needs white paper). */
export function setNeedsPaper(set: FilamentSet): boolean {
  const p = setReferencePair(set);
  return !!p && p.contrast < MIN_ABSOLUTE_CONTRAST;
}
