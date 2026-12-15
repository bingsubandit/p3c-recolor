// The plans of the cards the user has printed (Dec 15). A photo is read against the plan of the card that was
// printed, not against a plan recomputed from today's set: the design can change between versions (cardCanon.ts)
// and so can the set. Exporting the card (3MF or legend) records its exact plan here, with the design version and
// the plan id (also written in the 3MF as the name of the foot part and in the legend). The calibration dialog
// reads the photo against the newest record that fits the active set.
//
// A card printed before this record existed (the Dec 13 card) has no record: its design is
// `CARD_DESIGN_SLOT_V1`, and `planCard(av, CARD_DESIGN_SLOT_V1)` rebuilds it for the set's slots (card.ts
// `planCardSlotV1`, unchanged).
import { KEYS, lsReadJSON, lsWriteJSON } from '../state/storage';
import { cardPlanId, planCard, type CardPlan } from './card';
import { CARD_DESIGN_SLOT_V1 } from './cardCanon';

export interface PrintedCard {
  planId: string;
  design: string;
  /** ISO time of the export */
  savedAt: string;
  plan: CardPlan;
}

const MAX_RECORDS = 12;

const valid = (r: unknown): r is PrintedCard => {
  const p = (r as PrintedCard | undefined)?.plan;
  return (
    !!p &&
    typeof (r as PrintedCard).planId === 'string' &&
    Array.isArray(p.nubs) &&
    Array.isArray(p.strips) &&
    // the stored id must be the id of the stored content (a hand-edited or damaged record is dropped)
    cardPlanId(p) === (r as PrintedCard).planId
  );
};

export function printedCards(): PrintedCard[] {
  const v = lsReadJSON(KEYS.printedCards);
  return Array.isArray(v) ? v.filter(valid) : [];
}

/** Record the plan of a card that is being exported (newest first, the same id only once). */
export function recordPrintedCard(plan: CardPlan, now = new Date()): void {
  const rest = printedCards().filter((r) => r.planId !== plan.planId);
  const rec: PrintedCard = {
    planId: plan.planId,
    design: plan.design,
    savedAt: now.toISOString(),
    plan,
  };
  lsWriteJSON(KEYS.printedCards, [rec, ...rest].slice(0, MAX_RECORDS));
}

/** Same filaments, in the same slots: the record belongs to the active set. */
export const sameMaterials = (a: CardPlan, b: CardPlan): boolean =>
  a.materials.length === b.materials.length &&
  a.materials.every(
    (m, i) => m.slot === b.materials[i].slot && m.id === b.materials[i].id,
  );

/** The cells and layout are the same (the design version and the id may differ). */
export const samePlanContent = (a: CardPlan, b: CardPlan): boolean =>
  JSON.stringify([
    a.cols,
    a.rows,
    a.cells,
    a.nubs.map((n) => [n.key, n.row, n.col, n.slot, n.kind]),
  ]) ===
  JSON.stringify([
    b.cols,
    b.rows,
    b.cells,
    b.nubs.map((n) => [n.key, n.row, n.col, n.slot, n.kind]),
  ]);

export type PlanSource = 'printed' | 'current' | 'earlier-design';

export interface ResolvedPlan {
  plan: CardPlan;
  source: PlanSource;
  /** the other plan a user might mean, when it differs from this one (a card printed before the record existed) */
  alternative?: CardPlan;
  printedAt?: string;
}

/**
 * The plan a photo is read against. `earlierDesign` is the user's statement that the card was printed with the
 * Dec 13 design. Otherwise: the newest printed record for the active materials, else the current design.
 */
export function resolveCardPlan(
  available: number[] | undefined,
  earlierDesign = false,
  records: PrintedCard[] = printedCards(),
): ResolvedPlan {
  const current = planCard(available);
  const legacy = planCard(available, CARD_DESIGN_SLOT_V1);
  const differs = !samePlanContent(legacy, current);
  if (earlierDesign)
    return {
      plan: legacy,
      source: 'earlier-design',
      ...(differs ? { alternative: current } : {}),
    };
  const hit = records.find((r) => sameMaterials(r.plan, current));
  if (hit)
    return {
      plan: hit.plan,
      source: 'printed',
      printedAt: hit.savedAt,
      ...(!samePlanContent(hit.plan, legacy) ? { alternative: legacy } : {}),
    };
  return {
    plan: current,
    source: 'current',
    ...(differs ? { alternative: legacy } : {}),
  };
}
