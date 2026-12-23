import type { RGB } from '../color';
import type { Observation } from '../lightmodel/calibrate';
import type { Recipe } from '../types';
import type { MeasuredNub } from './measure';

/** Observations at 90 deg (vertical walls) from measured nubs; plan slots are 1-based, the model's 0-based. */
export function buildObservations(
  plan: { nubs: { recipe: Recipe }[] },
  measured: MeasuredNub[],
): Observation[] {
  return measured.map((m) => {
    const nub = plan.nubs[m.index];
    return {
      slots: nub.recipe.slots.map((s) => s - 1),
      ratios: [...nub.recipe.ratios],
      angle: 90,
      measuredLin: m.lin as RGB,
      ...(m.outOfRange ? { outOfRange: m.outOfRange } : {}),
    };
  });
}
