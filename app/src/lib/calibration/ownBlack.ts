// A patch needs its own good black strip: the rule the app and job 1 (benchmark/job1Reader.ts) both apply to a card
// photo's reading (job 1 Amendment 8).
import type { CardPlan } from './card';
import { CARD } from './cardGeometry';
import {
  cardHomography,
  cellStrips,
  sampleWin,
  stripWin,
  type CardMeasurement,
  type Corners,
} from './cardMeasure';
import { MAX_NUB_BLACK, type ImageLike } from './measure';

export interface StripShot {
  image: ImageLike;
  corners: Corners;
  missing: { black?: boolean; white?: boolean };
  /** measureCard's guard verdicts, by window */
  verdicts: Record<string, string>;
}

/**
 * The black strips the reader leaves out of the card-wide reference for reading too bright. measureCard does not
 * say which: this asks its own window reader for the same window (the strip between the middle of the top and the
 * bottom patch row) and applies the same limit. A strip out of place (g3) is not judged: its window may miss it.
 */
export function brightBlackStrips(
  s: StripShot,
  plan: Pick<CardPlan, 'width' | 'height' | 'strips'>,
): number[] {
  const H = cardHomography(plan.width, plan.height, s.corners);
  if (!H || s.missing.black) return [];
  return plan.strips.flatMap((strip, i) => {
    const verdict = s.verdicts[`s${i}`];
    if (strip.kind !== 'black' || strip.nub < 0) return [];
    // a strip with an edge in it (g4) is judged too: glare over part of the strip fails that test
    if (verdict === undefined || verdict === 'g3') return [];
    const med = sampleWin(
      s.image,
      H,
      stripWin(strip, CARD.patch / 2, plan.height - CARD.patch / 2),
    );
    return med.reduce((a, v) => a + v, 0) / 3 > MAX_NUB_BLACK ? [i] : [];
  });
}

/** `MeasuredNub` text of a patch whose own black strip reads too bright. */
export const BESIDE_BRIGHT_TEXT = 'the black strip beside it reads too bright';

/**
 * measureCard's result without the patches beside a black strip that reads too bright. A patch needs its own good black
 * strip as it needs its own white one: measureCard takes a patch's black from its row's window of that strip, and
 * that window can pass the limit while the strip as a whole does not, so the strip's glare would be subtracted
 * from the patch as black.
 */
export function withOwnBlackStrips(
  m: CardMeasurement,
  s: StripShot,
  plan: CardPlan,
): CardMeasurement {
  const bright = brightBlackStrips(s, plan);
  const unreadable = new Map(m.unreadable);
  const nubs = m.nubs.filter((read) => {
    const n = plan.nubs[read.index];
    if (n.kind !== 'recipe') return true;
    if (!bright.includes(plan.strips.indexOf(cellStrips(plan, n.col).k)))
      return true;
    unreadable.set(n.index, BESIDE_BRIGHT_TEXT);
    return false;
  });
  return nubs.length === m.nubs.length ? m : { ...m, nubs, unreadable };
}
