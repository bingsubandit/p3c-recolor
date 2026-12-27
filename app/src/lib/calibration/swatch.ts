// Project swatch print (R4, Dec 12): the calibration CARD (card.ts: upright grid wall, K | cell | W strips) whose
// cells are the mixes a model's palette actually uses, so printing and photographing it checks and refines
// exactly those predictions, measured by the same measureCard path as the user calibration card. One cell per
// palette recipe (every recipe, solos of black and white too); a palette that does not fit one card is spread
// over more cards on the same plate, each photographed on its own.
import { deltaE00, linToLab, type RGB } from '../color';
import {
  basePredictedLin,
  displayHex,
  toDisplayHex,
  parseRecipeKey,
  recipeKey,
  recipeText,
  slotName,
} from '../optimizer';
import type { Recipe } from '../types';
import { activeSlots, type Item } from './print';
import {
  arrangeGrid,
  buildCardsPrint,
  CARD,
  hash53,
  planCardGrid,
  rebuildCardPlan,
  serializeCardPlan,
  withPlanFile,
  type CardNub,
  type CardPlan,
} from './card';
import { cardSizes, NEWER_CARD } from './cardDesigns';
import { BUILTIN_SET, type FilamentSet } from '../filaments';
import { getActiveFilamentSet } from '../printers';
import { filamentKey, identityOfLegacy } from '../userState/identity';
import {
  PHOTO_COUNT,
  PHOTO_STEPS,
  GLARE_NOTE,
  EXPOSURE_NOTE,
  FRONT_NOTE,
} from './photoText';

/** One palette colour (group) with the recipe the app chose for it. */
export interface SwatchColor {
  /** Group id (smallest member extruder). */
  id: number;
  members?: number[];
  /** Target hex of the palette colour. */
  target: string;
  recipe: Recipe;
  /** Share of surface area, 0..1; decides which mixes are kept when the plate is full. */
  area?: number;
}

/** Whether the active colour table has every mix on the swatch (a printer may allow fewer filaments per mix). */
export const swatchInTable = (s: SwatchPlan): boolean =>
  s.entries.every((e) => {
    try {
      basePredictedLin(swatchNub(s, e.nub)!.nub.recipe, 90);
      return true;
    } catch {
      return false;
    }
  });

/** Cells per card: at most 3 rows of 6 (see `swatchShape`). */
export const SWATCH_COLS = 6;
export const SWATCH_MAX_ROWS = 3;
export const SWATCH_CARD_CELLS = SWATCH_COLS * SWATCH_MAX_ROWS;
/**
 * Cards on one plate: 3 feet of 30 mm with 8 mm gaps make a 106 mm deep object, inside the 130 mm piece rule
 * (check_3mf.py measures the whole object; a 4th card would make it 144 mm). 54 mixes; the rest are listed as left off.
 */
export const SWATCH_MAX_CARDS = 3;

export interface SwatchEntry {
  /** Global nub number (card offset + the nub's index on its card), the index of `swatchMeasurements` input. */
  nub: number;
  /** Index into `cards`. */
  card: number;
  colors: SwatchColor[];
  predictedHex: string;
}

export interface SwatchCard {
  plan: CardPlan;
  /** Global number of this card's first nub. */
  offset: number;
}

export interface SwatchPlan {
  /** The cards, each photographed and marked on its own (local nub numbers, plus `offset` for the global ones). */
  cards: SwatchCard[];
  entries: SwatchEntry[];
  /** Palette colours left off because the plate is full (largest areas are kept). */
  dropped: SwatchColor[];
  /** Most mixes one plate holds. */
  capacity: number;
  /** The filament in each slot when the plan was made (identity: brand, line, colour, material). */
  slots: SlotFilament[];
}

export interface SlotFilament {
  slot: number;
  id: string;
}

const slotFilaments = (set: FilamentSet): SlotFilament[] =>
  set.filaments.map((f, i) => ({
    slot: f.slot ?? i + 1,
    id: filamentKey(identityOfLegacy(f)),
  }));

/** The slots whose filament the printed cards are made of (cells, reference strips and foot). */
const usedSlots = (s: SwatchPlan): number[] => [
  ...new Set(
    s.cards.flatMap((c) => [
      c.plan.baseSlot,
      ...c.plan.nubs.flatMap((n) => n.recipe.slots),
    ]),
  ),
];

/** The slots that no longer hold the filament the swatch was printed with (empty: it fits the set). */
export function changedSlots(s: SwatchPlan, set: FilamentSet): number[] {
  const now = new Map(slotFilaments(set).map((f) => [f.slot, f.id]));
  return usedSlots(s).filter(
    (slot) => now.get(slot) !== s.slots.find((f) => f.slot === slot)?.id,
  );
}

const colorName = (c: SwatchColor): string =>
  c.members && c.members.length > 1
    ? `Colours ${c.members.join(', ')}`
    : `Colour ${c.id}`;

/** Most distinct recipes the swatch plate holds. */
export const swatchCapacity = (): number =>
  SWATCH_MAX_CARDS * SWATCH_CARD_CELLS;

/**
 * Grid of one card for c cells. At most 3 rows: a 4th row makes a 40 mm tall wall on a 10 mm deep, 30 mm foot
 * (4 : 1, too slender to stand through a long print) and adds layers for every card on the plate, while 3 rows
 * (30 mm, 3 : 1 across 90 mm) still fill a 4:3 photo to two thirds of its width. 1 to 3 cells make one row,
 * 4 to 12 two (like the user card), more three; columns then follow from the rows, at least `CARD.minCols`.
 */
export function swatchShape(
  c: number,
  minCols: number = CARD.minCols,
): { rows: number; cols: number } {
  const rows =
    c <= 3
      ? 1
      : Math.min(SWATCH_MAX_ROWS, Math.max(2, Math.ceil(c / SWATCH_COLS)));
  return { rows, cols: Math.max(minCols, Math.ceil(c / rows)) };
}

/** Sizes of the cards for n cells: as few cards as possible (18 cells each), cells shared out evenly. */
export function swatchCardSizes(n: number): number[] {
  const k = Math.ceil(n / SWATCH_CARD_CELLS);
  return Array.from(
    { length: k },
    (_, i) => Math.floor(n / k) + (i < n % k ? 1 : 0),
  );
}

/**
 * Plan the swatch for a palette. Recipes are deduplicated (colours sharing a recipe share a cell); every other
 * recipe gets a cell, black and white solos included. Cells are ordered so that rows (and cards) share filaments.
 * Returns null when nothing is left to print. `minCols` 1 gives the layout of swatches that had one column for one mix.
 */
export function planSwatch(
  colors: SwatchColor[],
  minCols: number = CARD.minCols,
): SwatchPlan | null {
  const available = activeSlots();
  const byKey = new Map<string, SwatchColor[]>();
  for (const c of [...colors].sort((a, b) => a.id - b.id)) {
    if (!c.recipe.slots.every((s) => available.includes(s))) continue;
    const k = recipeKey(c.recipe);
    byKey.set(k, [...(byKey.get(k) ?? []), c]);
  }
  let groups = [...byKey.values()];
  const capacity = swatchCapacity();
  const dropped: SwatchColor[] = [];
  if (groups.length > capacity) {
    const area = (g: SwatchColor[]) => g.reduce((a, c) => a + (c.area ?? 0), 0);
    const keep = new Set(
      [...groups].sort((a, b) => area(b) - area(a)).slice(0, capacity),
    );
    for (const g of groups) if (!keep.has(g)) dropped.push(...g);
    groups = groups.filter((g) => keep.has(g));
  }
  if (!groups.length) return null;
  const groupOf = new Map<Item, SwatchColor[]>();
  const items: Item[] = groups.map((g) => {
    const it: Item = {
      recipe: g[0].recipe,
      role: g[0].recipe.slots.length === 1 ? 'solo' : 'pair',
    };
    groupOf.set(it, g);
    return it;
  });
  const sizes = swatchCardSizes(items.length);
  const perCard = arrangeGrid(items, sizes.length, sizes[0]);
  const cards: SwatchCard[] = [];
  const entries: SwatchEntry[] = [];
  let offset = 0;
  for (const list of perCard) {
    const { rows, cols } = swatchShape(list.length, minCols);
    const plan = planCardGrid(available, arrangeGrid(list, rows, cols), cols);
    plan.nubs.slice(0, plan.cells).forEach((n, i) => {
      const g = groupOf.get(list.find((it) => it.recipe === n.recipe)!)!;
      n.usedBy = g.flatMap((c) => c.members ?? [c.id]);
      entries.push({
        nub: offset + i,
        card: cards.length,
        colors: g,
        predictedHex: displayHex(n.recipe),
      });
    });
    cards.push({ plan, offset });
    offset += plan.nubs.length;
  }
  return {
    cards,
    entries,
    dropped,
    capacity,
    slots: slotFilaments(getActiveFilamentSet() ?? BUILTIN_SET),
  };
}

/** The card nub with this global number. */
export function swatchNub(
  s: SwatchPlan,
  nub: number,
): { card: SwatchCard; nub: CardNub } | undefined {
  for (const card of s.cards) {
    const n = card.plan.nubs[nub - card.offset];
    if (n && nub >= card.offset) return { card, nub: n };
  }
}

/** Name of the plan file inside the swatch 3MF, and of the fenced block in its legend. */
export const SWATCH_PLAN_FILE = 'Metadata/p3c_swatch_plan.json';
export const SWATCH_PLAN_FENCE = 'p3c-swatch-plan';

export async function buildSwatchPrint(s: SwatchPlan) {
  const built = await buildCardsPrint(
    s.cards.map((c) => c.plan),
    { frontMark: true },
  );
  const bytes = await withPlanFile(
    built.bytes,
    SWATCH_PLAN_FILE,
    serializeSwatchPlan(s),
  );
  return { ...built, bytes };
}

/** Name of a printed swatch: a hash of its filaments, cards and which palette colour each cell stands for. */
export const swatchId = (s: SwatchPlan): string =>
  hash53(
    JSON.stringify([
      s.slots.map((f) => [f.slot, f.id]),
      s.cards.map((c) => [c.offset, c.plan.planId]),
      s.entries.map((e) => [
        e.nub,
        e.colors.map((c) => [c.id, c.members ?? null, c.target]),
      ]),
    ]),
  );

/** Version of the swatch plan text; a reader refuses a newer one. */
export const SWATCH_PLAN_VERSION = 1;

/** The swatch plan as text another device can rebuild it from; each card as `serializeCardPlan` writes it. */
export function serializeSwatchPlan(s: SwatchPlan): string {
  return JSON.stringify({
    format: SWATCH_PLAN_FENCE,
    version: SWATCH_PLAN_VERSION,
    slots: s.slots,
    capacity: s.capacity,
    cards: s.cards.map((c) => ({
      offset: c.offset,
      plan: serializeCardPlan(c.plan),
    })),
    entries: s.entries.map((e) => ({
      nub: e.nub,
      card: e.card,
      colors: e.colors.map(({ id, members, target }) => ({
        id,
        members,
        target,
      })),
    })),
    dropped: s.dropped,
  });
}

/** Rebuild a plan from `serializeSwatchPlan` text. Throws, in plain words, when that cannot be done. */
export function rebuildSwatchPlan(text: string): SwatchPlan {
  let o: {
    format?: string;
    version?: number;
    slots?: SlotFilament[];
    capacity?: number;
    cards?: { offset: number; plan: string }[];
    entries?: {
      nub: number;
      card: number;
      colors: Omit<SwatchColor, 'recipe'>[];
    }[];
    dropped?: SwatchColor[];
  };
  try {
    o = JSON.parse(text);
  } catch {
    throw new Error('This file does not hold a swatch.');
  }
  if (o?.format === SWATCH_PLAN_FENCE && (o.version ?? 1) > SWATCH_PLAN_VERSION)
    throw new Error(NEWER_CARD);
  if (
    o?.format !== SWATCH_PLAN_FENCE ||
    !Array.isArray(o.slots) ||
    !Array.isArray(o.cards) ||
    !Array.isArray(o.entries)
  )
    throw new Error('This file does not hold a swatch.');
  try {
    const cards = o.cards.map((c) => ({
      offset: c.offset,
      plan: rebuildCardPlan(c.plan),
    }));
    const s: SwatchPlan = {
      cards,
      entries: [],
      dropped: o.dropped ?? [],
      capacity: o.capacity ?? swatchCapacity(),
      slots: o.slots,
    };
    s.entries = o.entries.map((e) => {
      const n = swatchNub(s, e.nub)!.nub;
      const colors = e.colors.map((c) => ({ ...c, recipe: n.recipe }));
      n.usedBy = colors.flatMap((c) => c.members ?? [c.id]);
      return {
        nub: e.nub,
        card: e.card,
        colors,
        predictedHex: displayHex(n.recipe),
      };
    });
    return s;
  } catch (e) {
    if (e instanceof Error && e.message === NEWER_CARD) throw e;
    throw new Error(
      'Filaments differ from the swatch. Set up the same filaments in the same slots, then load again.',
    );
  }
}

/** Where a mix sits, as read on the card from the front; the card is named only when there are several. */
export function swatchPlace(s: SwatchPlan, e: SwatchEntry): string {
  const { nub } = swatchNub(s, e.nub)!;
  const at = `${nub.row + 1}, patch ${nub.col + 1}`;
  return s.cards.length > 1 ? `Card ${e.card + 1}, row ${at}` : `Row ${at}`;
}

/** Legend: the palette mapping, then the card layout and photo instructions. */
export function swatchLegendMarkdown(s: SwatchPlan): string {
  const size = cardSizes(s.cards[0]?.plan.design);
  const cards = s.cards
    .map(
      (c) =>
        `${c.plan.width.toFixed(0)} x ${c.plan.height.toFixed(0)} mm, ${c.plan.cells} patches`,
    )
    .join('; ');
  const head = [
    "# Project swatch print: this model's colours",
    '',
    `Each colour patch is the mix the app chose for one of your palette colours: ${s.entries.length} mix${s.entries.length === 1 ? '' : 'es'} on ${s.cards.length} upright card${s.cards.length === 1 ? '' : 's'} (${cards}). Black (${size.kStripW} mm) and white (${size.wStripW} mm) strips between the patches help the app judge the light. Each card stands on its own black foot.`,
    '',
    '## Print',
    '',
    '1. Print it standing up.',
    '2. Use the same filaments as your model, and your usual settings with at least 3 walls.',
    '3. Do not change the settings of the object.',
    '',
    '## Take the photos',
    '',
    ...[
      PHOTO_COUNT,
      'Take each photo from the front.',
      'Hold the camera level with the card and square to it, so the card fills most of the frame.',
      ...PHOTO_STEPS,
      FRONT_NOTE,
      EXPOSURE_NOTE,
      GLARE_NOTE,
    ].map((t, i) => `${i + 1}. ${t}`),
    '',
    '## Read them in the app',
    '',
    '1. Open "Photograph a printed swatch" and load each photo.',
    '2. If the outline is off, drag a corner, or click the four OUTER corners of that card: top left, top right, bottom right, bottom left. Use the card itself, not its foot.',
    '3. Compare each colour of your print with the preview, then apply the measured colours.',
    '',
    '| # | Position | Palette colour | Target hex | Mix | Preview hex |',
    '|---|---|---|---|---|---|',
    ...s.entries.map((e) => {
      const { nub: n } = swatchNub(s, e.nub)!;
      return `| ${e.nub + 1} | ${swatchPlace(s, e)} | ${e.colors.map(colorName).join('; ')} | ${[...new Set(e.colors.map((c) => c.target))].join(', ')} | ${recipeText(n.recipe)} (${n.recipe.slots.map(slotName).join(' + ')}) | ${e.predictedHex} |`;
    }),
    '',
  ];
  if (s.dropped.length)
    head.push(
      `Not on this plate (it holds ${s.capacity} mixes): ${s.dropped.map(colorName).join('; ')}. The colours that cover most of your model were kept.`,
      '',
    );
  head.push(
    'The printed swatch in full, to load in "Photograph a printed swatch" on another device (do not edit):',
    '',
    '```' + SWATCH_PLAN_FENCE,
    serializeSwatchPlan(s),
    '```',
    '',
  );
  return head.join('\n');
}

export interface SwatchMeasurement {
  nub: number;
  /** Recipe key (corrections.ts) the measurement is recorded under. */
  key: string;
  colors: string;
  label: string;
  /** Measured colour (linear light, normalised by the per-cell K/W method) and the uncorrected prediction. */
  lin: RGB;
  predictedHex: string;
  measuredHex: string;
  de: number;
  /** measured - predicted in CIELAB. */
  delta: [number, number, number];
}

/** Match measured cells (global nub numbers) to the palette mixes on the cards (reference strips are ignored). */
export function swatchMeasurements(
  s: SwatchPlan,
  measured: { index: number; lin: RGB }[],
): SwatchMeasurement[] {
  const out: SwatchMeasurement[] = [];
  for (const e of s.entries) {
    const m = measured.find((x) => x.index === e.nub);
    if (!m) continue;
    const n = swatchNub(s, e.nub)!.nub;
    const p = linToLab(basePredictedLin(n.recipe, 90));
    const q = linToLab(m.lin);
    out.push({
      nub: e.nub,
      key: recipeKey(n.recipe),
      colors: e.colors.map(colorName).join('; '),
      label: n.label,
      lin: m.lin,
      predictedHex: toDisplayHex(basePredictedLin(n.recipe, 90)),
      measuredHex: toDisplayHex(m.lin),
      de: deltaE00(q, p),
      delta: [q[0] - p[0], q[1] - p[1], q[2] - p[2]],
    });
  }
  return out;
}

/**
 * Whether the readings look like they belong to other patches (another swatch, or this one read from the wrong
 * end), from the total ΔE00 to the preview in the swatch's own order: no smaller than the average over every order
 * of the same readings (what a shuffle scores), or larger than with the order reversed. No cut-off in either. It
 * cannot see another swatch whose colours run in a similar order, one wrong patch among many right ones, a
 * one-patch swatch, or a cast that keeps the colours' order.
 */
export function swatchOrderDoubt(
  s: SwatchPlan,
  measured: { index: number; lin: RGB }[],
): boolean {
  const rows = swatchMeasurements(s, measured);
  const preview = rows.map((r) =>
    linToLab(basePredictedLin(parseRecipeKey(r.key)!, 90)),
  );
  // with one mix, or all the same, every order scores alike
  if (new Set(rows.map((r) => r.key)).size < 2) return false;
  let own = 0,
    reversed = 0,
    shuffled = 0;
  rows.forEach((r, i) => {
    const read = linToLab(r.lin);
    preview.forEach((p, j) => {
      const d = deltaE00(read, p);
      shuffled += d / rows.length;
      if (i === j) own += d;
      if (i + j === rows.length - 1) reversed += d;
    });
  });
  return own >= shuffled || reversed < own;
}
