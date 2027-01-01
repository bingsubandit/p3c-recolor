// The albedo of a fitted filament is not a parameter: it is the one whose pure wall has the colour of the pure patch
// at the current mu_t.
//
// Slope by the implicit function theorem: V(mu, albedo) = target holds along the fit, so
//   d albedo / d ln mu = -mu (dV / d mu) / (dV / d albedo),
// and 0 when the albedo sits on a bound because no albedo reaches the target.
import { fitSearchSettings, solveMonotone } from '../calibrate';
import { engineObs } from '../engine';
import { buildKernelInput } from '../v2/predict';
import type { ModelV2 } from '../v2/types';
import { soloSlopes, soloValue } from './rows';

/** reflectance error of the root, far below what any photo can tell apart */
const ROOT_TOLERANCE = 1e-9;
const ROOT_EVALUATIONS = 60;

/**
 * Albedo of filament `f` in channel `c` at the mu_t of `m` whose pure wall has reflectance `target`, solved in
 * u = -ln(1 - albedo) from the albedo of `m`.
 */
export function tieAlbedo(
  m: ModelV2,
  f: number,
  c: number,
  target: number,
): { alb: number; dAlbDlnMu: number } {
  const { recipe, geom } = engineObs(m, [f], [1]);
  const input = buildKernelInput(m, recipe, geom, c, 1, 0).input;
  const mut = input.materials.mut[f];
  const uMax = fitSearchSettings().albedoUMax;
  const albedoOf = (u: number) => 1 - Math.exp(-u);
  const u = solveMonotone(
    (v) => soloValue(input, f, mut, albedoOf(v)) - target,
    // start at the current albedo (the bracket holds an albedo of 1)
    -Math.log(1 - input.materials.alb[f]),
    0,
    uMax,
    () => ROOT_TOLERANCE,
    ROOT_EVALUATIONS,
  );
  const alb = albedoOf(u);
  if (u <= 0 || u >= uMax) return { alb, dAlbDlnMu: 0 };
  input.materials.alb[f] = alb;
  const slopes = soloSlopes(input, f);
  return { alb, dAlbDlnMu: (-mut * slopes.dMut) / slopes.dAlb };
}
