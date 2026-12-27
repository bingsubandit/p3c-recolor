// The sizes of every card design that may have been printed, by the design name a plan carries (`CardPlan.design`,
// written into the card 3MF, the legend and every stored plan). A card is rebuilt from its design's sizes, never from
// today's `CARD`: the plan id hashes recipes and layout only, so other sizes under an old name would be read in the
// wrong places. cardDesigns.json is only added to (tools/check_frozen.py): new sizes are a new design name.
//
// Invariant until the reader takes its window sizes from the plan (tracker U.18, after job 1): `cellH`, `patch`,
// `kWindowW` and `wWindowW` of every design equal `CARD`'s, which is what cardMeasure.ts reads with.
import { CARD_DESIGN_SLOT_V1 } from './cardCanon';
import table from './cardDesigns.json';

export type CardSizes = Readonly<(typeof table)['card-slot-v1']>;

export const CARD_DESIGNS: Record<string, CardSizes> = table;

export const NEWER_CARD = 'Card from a newer version. Reload and try again.';

export const knownDesign = (design: string): boolean =>
  Object.hasOwn(CARD_DESIGNS, design);

/** The sizes of a design; a plan without a name is of the first design. Throws `NEWER_CARD` for an unknown name. */
export function cardSizes(design: string = CARD_DESIGN_SLOT_V1): CardSizes {
  if (!knownDesign(design)) throw new Error(NEWER_CARD);
  return CARD_DESIGNS[design];
}
