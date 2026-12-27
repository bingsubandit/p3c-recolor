// The plans of the cards the user has printed (Dec 15). A photo is read against the plan of the card that was
// printed, not against a plan recomputed from today's set: the design can change between versions (cardCanon.ts)
// and so can the set. Exporting the card 3MF records its exact plan here (the legend alone does not: a legend is
// not a print), with the design version and the plan id (also written in the 3MF as the name of the foot part and
// in the legend). The records live in this browser only, so the legend and the 3MF also carry the whole plan
// (`serializeCardPlan`) and `importCardPlan` loads it on another device. The calibration dialog reads the photo
// against the newest record that fits the active set, and says so when there is none.
//
// Project swatches (swatch.ts) are kept the same way, one record per exported swatch.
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
import { knownDesign } from './cardDesigns';
import type { FilamentSet } from '../filaments';
import {
  changedSlots,
  rebuildSwatchPlan,
  SWATCH_PLAN_FENCE,
  SWATCH_PLAN_FILE,
  swatchId,
  type SwatchPlan,
} from './swatch';

export interface PrintedCard {
  planId: string;
  design: string;
  /** ISO time of the export */
  savedAt: string;
  plan: CardPlan;
  /** loaded from a legend or a 3MF (exported on another device), not exported here */
  imported?: boolean;
}

export const MAX_RECORDS = 12;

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
  // a plan of a newer design (stored by a newer build in another tab) is kept, but its sizes are unknown here
  const known = records.filter((r) => knownDesign(r.design));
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
    ? known.find((r) => r.planId === chosenPlanId)
    : undefined;
  const hit = chosen ?? known.find((r) => sameMaterials(r.plan, current));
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

/** The plan text in a legend (.md, fenced block), a 3MF (plan file) or the bare text; undefined when there is none. */
async function planText(
  name: string,
  data: Uint8Array | string,
  file: string,
  fence: string,
): Promise<string | undefined> {
  if (typeof data !== 'string' && /\.3mf$/i.test(name)) {
    const zip = await JSZip.loadAsync(data).catch(() => null);
    return (await zip?.file(file)?.async('string')) ?? undefined;
  }
  const t = typeof data === 'string' ? data : new TextDecoder().decode(data);
  const m = new RegExp('```' + fence + '\\s*\\n([\\s\\S]*?)\\n```').exec(t);
  return m ? m[1] : t.trim().startsWith('{') ? t : undefined;
}

/**
 * The plan in a card legend (.md), a card 3MF or the bare plan text. Throws in plain words when the file holds none
 * (a legend or 3MF of the Dec 13 card, or any other file).
 */
export async function readCardPlanFile(
  name: string,
  data: Uint8Array | string,
): Promise<CardPlan> {
  const text = await planText(name, data, CARD_PLAN_FILE, CARD_PLAN_FENCE);
  if (!text)
    throw new Error(
      'Unknown card. Load the legend or 3MF this app exported, or choose the card version (older downloads).',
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

export interface PrintedSwatch {
  /** `swatchId` of the plan */
  id: string;
  /** ISO time of the export */
  savedAt: string;
  plan: SwatchPlan;
  /** loaded from a legend or a 3MF, not exported here */
  imported?: boolean;
}

/** A stored swatch whose cards and id are those of its content. */
export const validSwatch = (r: unknown): r is PrintedSwatch => {
  const x = r as PrintedSwatch | undefined;
  try {
    return (
      !!x &&
      x.plan.cards.every((c) => cardPlanId(c.plan) === c.plan.planId) &&
      swatchId(x.plan) === x.id
    );
  } catch {
    return false;
  }
};

export function printedSwatches(): PrintedSwatch[] {
  const v = lsReadJSON(KEYS.printedSwatches);
  return Array.isArray(v) ? v.filter(validSwatch) : [];
}

/** Keep a swatch that is being exported (newest first, the same one only once). */
export function recordPrintedSwatch(
  plan: SwatchPlan,
  now = new Date(),
  imported = false,
): string {
  const id = swatchId(plan);
  const rec: PrintedSwatch = {
    id,
    savedAt: now.toISOString(),
    plan,
    ...(imported ? { imported: true } : {}),
  };
  const rest = printedSwatches().filter((r) => r.id !== id);
  lsWriteJSON(KEYS.printedSwatches, [rec, ...rest].slice(0, MAX_RECORDS));
  return id;
}

/** Whether any kept swatch was printed with the filaments the set holds now. */
export const hasFittingSwatch = (set: FilamentSet): boolean =>
  printedSwatches().some((r) => !changedSlots(r.plan, set).length);

/** Load a swatch from its legend or 3MF, keep it (marked as imported) and return its id. */
export async function importSwatchPlan(
  name: string,
  data: Uint8Array | string,
  now = new Date(),
): Promise<string> {
  const text = await planText(name, data, SWATCH_PLAN_FILE, SWATCH_PLAN_FENCE);
  if (!text)
    throw new Error(
      'Unknown swatch. Load the legend or 3MF this app exported.',
    );
  return recordPrintedSwatch(rebuildSwatchPlan(text), now, true);
}
