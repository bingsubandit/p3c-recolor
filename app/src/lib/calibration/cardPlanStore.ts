// The plans of the cards the user has printed (Dec 15). A photo is read against the plan of the card that was
// printed, not against a plan recomputed from today's set: the design can change between versions (cardCanon.ts)
// and so can the set. Exporting the card 3MF records its exact plan here (the legend alone does not: a legend is
// not a print), with the design version and the plan id (also written in the 3MF as the name of the foot part and
// in the legend). The records live in this browser only, so the legend and the 3MF also carry the whole plan
// (`serializeCardPlan`) and `importCardPlan` loads it on another device. The calibration dialog reads the photo
// against the newest record that fits the active set, and says so when there is none.
//
// A card printed before this record existed (the Dec 13 card) has no record: its design is
// `CARD_DESIGN_SLOT_V1`, and `planCard(av, CARD_DESIGN_SLOT_V1)` rebuilds it for the set's slots (card.ts
// `planCardSlotV1`, unchanged).
import { KEYS, lsReadJSON, lsWriteJSON } from '../state/storage';
import JSZip from 'jszip';
import {
  CARD_PLAN_FENCE,
  CARD_PLAN_FILE,
  cardPlanId,
  planCard,
  rebuildCardPlan,
  type CardPlan,
} from './card';
import { CARD_DESIGN_SLOT_V1 } from './cardCanon';

export interface PrintedCard {
  planId: string;
  design: string;
  /** ISO time of the export */
  savedAt: string;
  plan: CardPlan;
  /** loaded from a legend or a 3MF (exported on another device), not exported here */
  imported?: boolean;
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
export function recordPrintedCard(
  plan: CardPlan,
  now = new Date(),
  imported = false,
): void {
  const rest = printedCards().filter((r) => r.planId !== plan.planId);
  const rec: PrintedCard = {
    planId: plan.planId,
    design: plan.design,
    savedAt: now.toISOString(),
    plan,
    ...(imported ? { imported: true } : {}),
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
  /** the record is a plan imported from a file */
  imported?: boolean;
  /**
   * No record of a printed card fits the active set and none was chosen: the plan is the current design by default,
   * not because the user printed it. The dialog says so, and asks which design when the two differ.
   */
  unrecorded?: boolean;
}

/**
 * The plan a photo is read against. `earlierDesign` is the user's statement that the card was printed with the
 * Dec 13 design. Otherwise: the newest printed record for the active materials, else the current design.
 */
export function resolveCardPlan(
  available: number[] | undefined,
  earlierDesign = false,
  records: PrintedCard[] = printedCards(),
  chosenPlanId?: string,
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
  // a plan the user picked or imported wins over the newest record
  const chosen = chosenPlanId
    ? records.find((r) => r.planId === chosenPlanId)
    : undefined;
  const hit = chosen ?? records.find((r) => sameMaterials(r.plan, current));
  if (hit)
    return {
      plan: hit.plan,
      source: 'printed',
      printedAt: hit.savedAt,
      ...(hit.imported ? { imported: true } : {}),
      ...(!samePlanContent(hit.plan, legacy) ? { alternative: legacy } : {}),
    };
  return {
    plan: current,
    source: 'current',
    unrecorded: true,
    ...(differs ? { alternative: legacy } : {}),
  };
}

/**
 * The plan in a card legend (.md), a card 3MF or the bare plan text. Throws in plain words when the file holds none
 * (a legend or 3MF of the Dec 13 card, or any other file).
 */
export async function readCardPlanFile(
  name: string,
  data: Uint8Array | string,
): Promise<CardPlan> {
  let text: string | undefined;
  if (typeof data !== 'string' && /\.3mf$/i.test(name)) {
    const zip = await JSZip.loadAsync(data).catch(() => null);
    text = (await zip?.file(CARD_PLAN_FILE)?.async('string')) ?? undefined;
  } else {
    const t = typeof data === 'string' ? data : new TextDecoder().decode(data);
    const m = new RegExp(
      '```' + CARD_PLAN_FENCE + '\\s*\\n([\\s\\S]*?)\\n```',
    ).exec(t);
    text = m ? m[1] : t.trim().startsWith('{') ? t : undefined;
  }
  if (!text)
    throw new Error(
      'This file carries no card plan. Use the legend or the 3MF that the app exported (a legend or 3MF from before the plan was written into it does not carry one: choose the design instead).',
    );
  return rebuildCardPlan(text);
}

/** Load a plan from a file and keep it with the printed cards (marked as imported). */
export async function importCardPlan(
  name: string,
  data: Uint8Array | string,
  now = new Date(),
): Promise<CardPlan> {
  const plan = await readCardPlanFile(name, data);
  recordPrintedCard(plan, now, true);
  return plan;
}
