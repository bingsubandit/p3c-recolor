// Roof (45 degree cone) calibration: observations from the second photo and the fit of the single
// roof weight (see optimizer.ts: predictedLin blends from the wall prediction toward the table's
// own angle dependence by roofWeight).
import { deltaE00, linToLab, type RGB } from '../color';
import { predictedLinWith } from '../optimizer';
import type { Recipe } from '../types';
import type { MeasuredNub } from './measure';
import type { CalPlan } from './print';
import { median } from './stats';

/** Angle of the calibration cones. */
export const ROOF_ANGLE = 45;

export interface RoofObservation {
  recipe: Recipe;
  /** normalized linear reading of the cone */
  measuredLin: RGB;
}

/** Roof observations from measured cones; the black/white reference nubs only normalize, so they are skipped. */
export function buildRoofObservations(
  plan: CalPlan,
  measured: MeasuredNub[],
): RoofObservation[] {
  const refs = new Set(
    plan.refs.flatMap((r) => [r.black, r.white]).filter((x) => x !== undefined),
  );
  return measured
    .filter((m) => !refs.has(m.index))
    .map((m) => ({
      recipe: {
        slots: [...plan.nubs[m.index].recipe.slots],
        ratios: [...plan.nubs[m.index].recipe.ratios],
      },
      measuredLin: m.lin,
    }));
}

export interface RoofFit {
  /** fitted weight in [0,1] */
  weight: number;
  n: number;
  /** median dE00 of the roof observations if roofs print like walls (weight 0) */
  wall: number;
  /** ... if the raw table angle applies (weight 1) */
  raw: number;
  /** ... with the fitted weight */
  fitted: number;
}

const medianDE = (obs: RoofObservation[], w: number): number =>
  median(
    obs.map((o) =>
      deltaE00(
        linToLab(o.measuredLin),
        linToLab(predictedLinWith(o.recipe, ROOF_ANGLE, w)),
      ),
    ),
  );

/**
 * Least squares in linear RGB of measured = wall + w * (raw45 - wall) over all observations and
 * channels (one global weight: per-channel weights are ill-conditioned on near-gray recipes),
 * clamped to [0,1]. Uses the active table.
 */
export function fitRoofWeight(obs: RoofObservation[]): RoofFit {
  let num = 0,
    den = 0;
  for (const o of obs) {
    const wall = predictedLinWith(o.recipe, ROOF_ANGLE, 0);
    const raw = predictedLinWith(o.recipe, ROOF_ANGLE, 1);
    for (let c = 0; c < 3; c++) {
      const d = raw[c] - wall[c];
      num += (o.measuredLin[c] - wall[c]) * d;
      den += d * d;
    }
  }
  const weight = den > 1e-12 ? Math.min(1, Math.max(0, num / den)) : 0;
  return {
    weight,
    n: obs.length,
    wall: medianDE(obs, 0),
    raw: medianDE(obs, 1),
    fitted: medianDE(obs, weight),
  };
}
