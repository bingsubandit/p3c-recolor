// Reference contrast of a set's black and white pair (the scalar rule lives in referenceContrastCore.ts).
// Derivation and threshold: docs/calibration-reference-contrast.md.
import { hexToLab, hexToLin, type RGB } from '../color';
import { filamentRoles, type FilamentSet } from '../filaments';
import {
  MIN_ABSOLUTE_CONTRAST,
  minAbsoluteContrast,
} from './referenceContrastCore';

export * from './referenceContrastCore';
export { LOW_CONTRAST_MESSAGE } from './lowContrastMessage';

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
