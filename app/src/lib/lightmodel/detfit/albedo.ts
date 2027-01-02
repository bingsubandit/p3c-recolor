// The albedo of a fitted filament is not a parameter: it is the one whose pure wall has the colour of the pure patch
// at the current mu_t.
//
// Slope by the implicit function theorem: V(mu, albedo) = target holds along the fit, so
//   d albedo / d ln mu = -mu (dV / d mu) / (dV / d albedo).
// Below a certain ln mu_t (the crease) no albedo reaches the target: the albedo stays on its bound and the slope is 0.
// The fit's residual is continuous there but its slope jumps, so the search has to know the place (marquardt.ts).
import { fitSearchSettings, solveMonotone } from '../calibrate';
import { engineObs } from '../engine';
import { buildKernelInput } from '../v2/predict';
import type { ModelV2 } from '../v2/types';
import { soloSlopes, soloValue } from './rows';

/** reflectance error of the root, far below what any photo can tell apart */
const ROOT_TOLERANCE = 1e-9;
const ROOT_EVALUATIONS = 60;

/** kernel input of the pure wall of filament `f` */
function pureWall(m: ModelV2, f: number, c: number) {
  const { recipe, geom } = engineObs(m, [f], [1]);
  return buildKernelInput(m, recipe, geom, c, 1, 0).input;
}

const albedoOf = (u: number) => 1 - Math.exp(-u);

/**
 * The crease of filament `f` in channel `c`: the ln mu_t from which on some albedo gives the pure wall the reflectance
 * `target`, searched in [lo, hi]. -Infinity: one does everywhere there; Infinity: none does anywhere there.
 *
 * Towards mu_t = 0 the wall shows what is behind it, whatever the albedo. So a target brighter than that needs a
 * smallest mu_t even at the largest albedo, and a darker one needs it even at albedo 0. Both limiting reflectances are
 * taken to be monotone in mu_t over [lo, hi], which leaves at most one such place. Bisected to the resolution of the
 * numbers.
 */
export function tieCrease(
  m: ModelV2,
  f: number,
  c: number,
  target: number,
  lo: number,
  hi: number,
): number {
  const input = pureWall(m, f, c);
  const excess = (x: number, u: number) =>
    soloValue(input, f, Math.exp(x), albedoOf(u)) - target;
  const uMax = fitSearchSettings().albedoUMax;
  const tooBright = excess(lo, uMax) < 0;
  if (!tooBright && excess(lo, 0) <= 0) return -Infinity;
  const missed = (x: number) =>
    tooBright ? excess(x, uMax) < 0 : excess(x, 0) > 0;
  if (missed(hi)) return Infinity;
  let below = lo;
  let above = hi;
  for (;;) {
    const mid = (below + above) / 2;
    if (mid <= below || mid >= above) return above;
    if (missed(mid)) below = mid;
    else above = mid;
  }
}

/**
 * Albedo of filament `f` in channel `c` at the mu_t of `m` whose pure wall has reflectance `target`, solved in
 * u = -ln(1 - albedo) from the albedo of `m`. The slope is the one of the side where the target is reached; below the
 * crease, where the albedo stays on its bound, the caller takes 0.
 */
export function tieAlbedo(
  m: ModelV2,
  f: number,
  c: number,
  target: number,
): { alb: number; dAlbDlnMu: number } {
  const input = pureWall(m, f, c);
  const mut = input.materials.mut[f];
  const uMax = fitSearchSettings().albedoUMax;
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
  input.materials.alb[f] = alb;
  const slopes = soloSlopes(input, f);
  return { alb, dAlbDlnMu: (-mut * slopes.dMut) / slopes.dAlb };
}
