// The side check of the job-1 photos (preregistration Amendment 4, parts two and three): calibration/cardSide.ts, run
// on the evaluation cards' own cells against what the ESTIMATE's frozen prediction expects, the same for every arm.
// Readings and predictions are both compared in the scoring's display space (D1 primary: rel between the reference
// strips mapped to bK* .. bW*), so no base colour enters. The scorer imports this; the intake does not.
import type { CardPlan } from '../calibration/card';
import { cardSide, type CardSideResult } from '../calibration/cardSide';
import type { MeasuredNub } from '../calibration/measure';
import { linToLab, type RGB } from '../color';
import type { PhotoReading } from './intake';
import { CONVENTION_PRIMARY, relativeTo } from './score';

const { bK, bW } = CONVENTION_PRIMARY;
/** linear display value of a reference-relative reading (score.ts, convention D1 primary) */
export const display = (rel: RGB): RGB =>
  rel.map((v, c) => Math.max(1e-5, v * (bW[c] - bK[c]) + bK[c])) as RGB;

/** The card plan with each cell's predicted colour replaced by the estimate's; `cellRecipe` indexes `estimate.lin`. */
export function sidePlan(
  plan: CardPlan,
  cellRecipe: readonly number[],
  estimate: { lin: RGB[]; refK: RGB; refW: RGB },
): CardPlan {
  return {
    ...plan,
    nubs: plan.nubs.map((n, i) => {
      if (i >= plan.cells) return n;
      const rel = relativeTo(
        estimate.lin[cellRecipe[i]],
        estimate.refK,
        estimate.refW,
      );
      if (!rel) throw new Error('the estimate has no contrast between K and W');
      return { ...n, lab: linToLab(display(rel)) };
    }),
  };
}

/** Which face one accepted photo shows. `plan` is a `sidePlan`. */
export function sideOfReading(
  reading: Pick<PhotoReading, 'cells'>,
  plan: CardPlan,
): CardSideResult {
  const nubs: MeasuredNub[] = reading.cells.map((c) => {
    const lin = display(c.rel);
    return {
      index: c.planIndex,
      raw: lin,
      lin,
      se: c.relSe.map((v, k) => v * (bW[k] - bK[k])) as RGB,
    };
  });
  return cardSide(nubs, plan);
}
