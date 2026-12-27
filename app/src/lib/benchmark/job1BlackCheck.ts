// Job 1's descriptive report on the black reference (preregistration Amendment 7), on job 1's own photos. It decides
// nothing. It writes relative differences and dE00 between photos only, no colour value.
//   strips:  each inner black strip predicted from its two neighbours on the same row (ln K, the reader's rule),
//            against what it reads; beside it, the spread the photo's variogram states for that prediction. The
//            variogram is estimated from the same strips: no independent test of its size.
//   repeats: the dE00 between the photos of one card at patches 8 and 16 (beside the end strip) and at the others.
import { deltaE00, linToLab, type RGB } from '../color';
import type { CardPlan } from '../calibration/card';
import {
  blackAt,
  blackVariogram,
  measureCard,
  type BlackPoint,
  type Corners,
} from '../calibration/cardMeasure';
import type { ImageLike } from '../calibration/measure';
import type { PhotoReading } from './intake';
import { CONVENTION_PRIMARY, LIN_FLOOR } from './score';

export interface StripCheck {
  /** strip-row readings predicted */
  n: number;
  /** ln(predicted / read) over the readings and the three channels */
  rms: number;
  max: number;
  /** the rms of the standard deviation the variogram states for them */
  stated: number;
}

export function blackStripCheck(
  shot: { image: ImageLike; corners: Corners; cornerCov?: number[][] },
  plan: CardPlan,
): StripCheck {
  const rows = new Map<number, BlackPoint[]>();
  measureCard(shot, plan, undefined, undefined, rows);
  const sigma2 = blackVariogram([...rows.values()]);
  const centres = plan.strips
    .filter((s) => s.kind === 'black')
    .map((s) => (s.u0 + s.u1) / 2);
  const d: number[] = [],
    v: number[] = [];
  let n = 0;
  for (const pts of rows.values())
    for (let i = 1; i + 1 < centres.length; i++) {
      const [left, at, right] = [i - 1, i, i + 1].map((j) =>
        pts.find((p) => p.u === centres[j]),
      );
      if (!left || !at || !right) continue;
      n++;
      const got = blackAt(left, right, at.u, sigma2);
      for (let c = 0; c < 3; c++) {
        d.push(Math.log(got.black[c] / at.rgb[c]));
        v.push(got.relVar[c]);
      }
    }
  const mean = (x: number[]) => x.reduce((a, y) => a + y, 0) / x.length;
  return {
    n,
    rms: Math.sqrt(mean(d.map((x) => x * x))),
    max: Math.max(...d.map(Math.abs)),
    stated: Math.sqrt(mean(v)),
  };
}

export interface RepeatCheck {
  /** rms dE00 between pairs of photos of one card, at patches 8 and 16 and at the other patches, with their counts */
  ends: { n: number; rms: number };
  others: { n: number; rms: number };
}

const lab = (rel: RGB) =>
  linToLab(
    [0, 1, 2].map((c) =>
      Math.max(
        LIN_FLOOR,
        rel[c] * (CONVENTION_PRIMARY.bW[c] - CONVENTION_PRIMARY.bK[c]) +
          CONVENTION_PRIMARY.bK[c],
      ),
    ) as RGB,
  );

/** `cards`: the accepted readings of each card's photos. Patches 8 and 16 are the plan indices 7 and 15. */
export function repeatCheck(
  cards: readonly (readonly PhotoReading[])[],
): RepeatCheck {
  const ends: number[] = [],
    others: number[] = [];
  for (const photos of cards)
    photos.forEach((a, i) => {
      for (const b of photos.slice(i + 1))
        for (const x of a.cells) {
          const y = b.cells.find((c) => c.regionId === x.regionId);
          if (!y) continue;
          (x.planIndex === 7 || x.planIndex === 15 ? ends : others).push(
            deltaE00(lab(x.rel as RGB), lab(y.rel as RGB)),
          );
        }
    });
  const of = (d: number[]) => ({
    n: d.length,
    rms: Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length),
  });
  return { ends: of(ends), others: of(others) };
}
