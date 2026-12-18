// Opacity: the physical key of the "opaque dark" role (plan 2.7, WS4).
//
// A filament is opaque when a 1.2 mm wall of it hides its backing: the colour difference between the wall
// over a black and over a white backing is below 2 DE00. This is a definition, not a fitted threshold. It is
// computed from calibrated optics when they exist. Before calibration only the published TD is available:
// a dark filament with TD above 2.5 mm counts as translucent.
//
// Why: the black patch (model.ts::effectiveRatios) boosts black in coloured mixes. That is only right for a
// filament that really is opaque; for a translucent black it boosts the wrong physics (tk-blind-test).
import { deltaE00, linToLab, type RGB } from '../../color';
import type { Model } from '../model';
import { runKernel } from './kernel';
import { v1ToV2 } from './model';
import type { Backing, FilamentOpticsV2, KernelInput, ModelV2 } from './types';

/** Wall thickness of the hiding test, mm. */
export const OPACITY_WALL_MM = 1.2;
/** Opaque when the wall-over-K vs wall-over-W contrast is below this, DE00. */
export const OPACITY_DE_MAX = 2;
/** TD (mm) above which a dark filament is taken as translucent when no optics exist. */
export const OPAQUE_TD_MAX = 2.5;
/**
 * Backing reflectances of the hiding test and of the white and black backgrounds of a transparent part
 * (transparent.ts `BACKGROUND_R`); the one shared pair of the v2 model.
 * BACK_K is the plate's black base, close to the red and green values of `DEFAULT_BLACK_BASE` (0.0221, 0.0223); it
 * entered with the v2 model in c7ba793. BACK_W is a scaling CONVENTION, not a measurement: the print-1 photo rows were scaled to 0.85
 * divided by each row's white wall, so the "measured" white base is 0.85 by construction
 * (project/research/refit-2026-12/README.md:10). The benchmark's convention in `score.ts` (bK 0.02) is a separate,
 * registered one and is not changed here (it is frozen with the registered scores).
 */
export const BACK_K = 0.022;
export const BACK_W = 0.85;
/** Interface reflection used when only a bare optics pair is known (the shipped model's value). */
const DEFAULT_RI = 0.6;
const PHOTONS = 3000;
const SEED = 11;
const LAYER = 0.2;

const cache = new Map<string, number>();
const CACHE_MAX = 512;

function wall(o: FilamentOpticsV2, ri: number, back: Backing, ch: number) {
  const inp: KernelInput = {
    geometry: {
      mode: 'face',
      theta: 90,
      psi: 0,
      depth: OPACITY_WALL_MM,
      layer: LAYER,
      backing: back,
    },
    stack: { mat: Int32Array.of(0), zend: Float64Array.of(LAYER) },
    materials: {
      mut: Float64Array.of(o.mut[ch]),
      alb: Float64Array.of(o.alb[ch]),
      g: Float64Array.of(o.g ?? 0),
    },
    ri,
    photons: PHOTONS,
    seed: SEED + ch,
  };
  return runKernel(inp).value;
}

/** DE00 between a 1.2 mm wall of these optics over a black and over a white backing (common random numbers). */
export function opticsHidingContrast(
  o: FilamentOpticsV2,
  ri: number = DEFAULT_RI,
): number {
  const key = [...o.mut, ...o.alb, o.g ?? 0, ri].join(',');
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const k: RGB = [0, 0, 0];
  const w: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    k[c] = wall(o, ri, { kind: 'lambert', r: BACK_K }, c);
    w[c] = wall(o, ri, { kind: 'lambert', r: BACK_W }, c);
  }
  const de = deltaE00(linToLab(k), linToLab(w));
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(key, de);
  return de;
}

/** Hiding contrast of filament `f` of a model (DE00 of a 1.2 mm wall over K vs W). */
export function hidingContrast(m: ModelV2 | Model, f: number): number {
  const v2 = 'family' in m ? m : v1ToV2(m);
  return opticsHidingContrast(v2.filaments[f], v2.ri);
}

/** True when filament `f` hides its backing (contrast below OPACITY_DE_MAX). */
export const isOpaque = (m: ModelV2 | Model, f: number): boolean =>
  hidingContrast(m, f) < OPACITY_DE_MAX;

/**
 * Opacity of a set filament: from its calibrated optics when present, else from the published TD
 * (translucent above OPAQUE_TD_MAX; no TD counts as opaque, the existing default).
 */
export function filamentOpaque(f: {
  td?: number;
  optics?: { mut: RGB; alb: RGB };
  transparency?: { kind: 'clear' | 'tinted' };
}): boolean {
  if (f.optics) return opticsHidingContrast(f.optics) < OPACITY_DE_MAX;
  // declared see-through (clear or tinted): translucent whatever the TD (a missing TD is not "opaque")
  if (f.transparency) return false;
  return !(f.td !== undefined && f.td > OPAQUE_TD_MAX);
}
