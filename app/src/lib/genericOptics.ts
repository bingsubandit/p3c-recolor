/**
 * Generic, derived shared terms of the light model, used for every estimate that has no user calibration.
 * Nothing here is fitted to the owner's prints (that fit is the historical tests/fixtures/historical/model_cone.json, see
 * docs/generic-optics.md). The same values are the "E2c" clean arm of
 * project/test-prints/card-2026-12-13/predictions/README.md.
 */
import { internalDiffuseReflectance } from './internalReflectance';

/** PLA refractive index at 589 nm, Hutchinson et al. 2006 (J Polym Environ): n = 1.445 + 4892/lambda^2. */
export const PLA_INDEX = 1.445 + 4892 / (589 * 589);

/** Process layer height of the default process ("0.20mm CMYK"), mm. */
export const GENERIC_LAYER_MM = 0.2;
/** Nozzle line width of the default process, mm. */
export const GENERIC_LINE_WIDTH_MM = 0.4;
/** Wall loops of the default process. */
export const GENERIC_WALL_LOOPS = 3;

/** Shared terms of the model (see ModelFromSetOptions.shared). */
export interface GenericShared {
  rback: number;
  ri: number;
  layer: number;
  depth: number;
}

/**
 * - ri: Fresnel internal diffuse reflectance of a PLA surface (internalReflectance.ts, about 0.5706).
 * - rback: the same value. Light reaching the inner wall surface returns only by internal reflection;
 *   light crossing into the hollow interior is lost (a conservative bound, no fitted back reflector).
 * - layer: process layer height. depth: wall loops times line width (3 x 0.4 = 1.2 mm).
 */
export function genericShared(): GenericShared {
  const ri = internalDiffuseReflectance(PLA_INDEX);
  return {
    rback: ri,
    ri,
    layer: GENERIC_LAYER_MM,
    depth: GENERIC_WALL_LOOPS * GENERIC_LINE_WIDTH_MM,
  };
}

/**
 * Work budget of the pre-baked generic table of the built-in CMYKW set (assets/generic_table.json) and of the
 * generic model used as the last resort of calibration/store.ts. Photons per simulation and the Monte Carlo seed;
 * the in-browser estimate of any set defaults to the same seed (ModelFromSetOptions.seed). The test
 * tests/unit/genericTable.test.ts rebuilds the model and sampled recipes at exactly this budget.
 */
export const PREBAKED_PHOTONS = 4000;
export const ESTIMATE_SEED = 7;
/** Bump when the generic defaults or the estimate pipeline change: a stored estimate of another spec is recomputed. */
export const ESTIMATE_SPEC = 1;
