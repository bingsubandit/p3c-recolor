// What job 1 does to a reader's output (preregistration Amendment 8): the app's rule that a patch whose own black
// strip is too bright as a whole is not read (calibration/ownBlack.ts), and, for the status check, each black strip as
// a percentage of the photo's white. Patch readings are the reader's own.
import {
  cardHomography,
  sampleWin,
  stripWin,
  type CardShot,
  type measureCard,
} from '../calibration/cardMeasure';
import { CARD } from '../calibration/cardGeometry';
import type { CardPlan } from '../calibration/card';
import { withOwnBlackStrips } from '../calibration/ownBlack';
import { median } from '../calibration/stats';

export const job1Measure =
  (measure: typeof measureCard) =>
  (
    shot: CardShot,
    plan: CardPlan,
    bases?: Parameters<typeof measureCard>[2],
    verdicts: Record<string, string> = {},
  ) =>
    withOwnBlackStrips(
      measure(shot, plan, bases, verdicts),
      {
        image: shot.image,
        corners: shot.corners,
        missing: shot.missing ?? {},
        verdicts,
      },
      plan,
    );

/**
 * Each black strip's reading over its height as a percentage of the photo's white (the median over the white strips),
 * the mean of the three channels; left to right. A photo's brightness cancels.
 */
export function blackStripPercent(
  shot: Pick<CardShot, 'image' | 'corners'>,
  plan: CardPlan,
): number[] {
  const H = cardHomography(plan.width, plan.height, shot.corners)!;
  const of = (kind: 'black' | 'white') =>
    plan.strips
      .filter((s) => s.kind === kind)
      .map((s) => {
        const win = stripWin(s, CARD.patch / 2, plan.height - CARD.patch / 2);
        const [r, g, b] = sampleWin(shot.image, H, win);
        return (r + g + b) / 3;
      });
  const white = median(of('white'));
  return of('black').map((k) => (100 * k) / white);
}
