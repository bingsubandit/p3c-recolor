// The job-1 evaluation plate (stage 2 S9 part 2, design section 3 and 4.3): two cards on one plate, the Dec 13 card
// geometry unchanged (planCardGrid + buildCardsPrint, design CARD_DESIGN_SLOT_V1). The assignment is a function of the
// recipe list alone (design 3.3): this module holds it, for the provisional plate (4 placeholder optimizer cells,
// sims/eval2b_card_export.sim.ts) and for the final plate (the 4 real optimizer recipes of recipes-v2.json).
//
// Assignment (mulberry32 seed 20261216 + 2, one stream in this order):
//  1. band split by the arrangeRows criterion at 16 per band (the slot whose "without" group is closest to 16; the
//     optimizer cells count as wildcards that fit either band); the band without that slot is the upper row (row 1);
//  2. each band's cells are ordered by stratum (dark, low-dose, pastel, neutral, ordinary-triple, ordinary-pair, repeat,
//     optimizer), permuted inside each stratum (partial Fisher-Yates), then dealt A, B, A, B;
//  3. the 8 cells of each card row are permuted (A row 1, A row 2, B row 1, B row 2).
// Card A is the front piece (lower y).
// Where the 4 optimizer cells go (the wildcard rule, made concrete for real recipes): the upper band is the one without
// the split slot, so an optimizer recipe that lacks the split slot fits either band. The first `wildUpper` such recipes
// (target order) take the upper band, the rest the lower band. If fewer than `wildUpper` lack the split slot, the
// upper band is filled from the remaining recipes in target order (they add a slot to the upper band; the slice time
// then shows the cost and the stop rule judges it). A target without a recipe (the list ran out) is a blank cell: the
// card's base filament at its assigned position, never measured (s9-part2-design-2026-12-16.md:42; decisions Dec 21).
import JSZip from 'jszip';
import { mulberry32 } from './calibratedArm';
import {
  buildCardsPrint,
  cardPlanId,
  CARD,
  CARD_GAP,
  CARD_PLAN_FILE,
  cardBaseSlot,
  planCardGrid,
  serializeCardPlan,
  type CardPlan,
} from '../calibration/card';
import { CARD_DESIGN_SLOT_V1 } from '../calibration/cardCanon';
import { rec, type Item } from '../calibration/print';
import { bedCenter } from '../textured';

export const PLATE_SEED = 20261216 + 2;
export const PLATE_ORDER = [
  'dark',
  'low-dose',
  'pastel',
  'neutral',
  'ordinary-triple',
  'ordinary-pair',
  'repeat',
  'optimizer',
] as const;
export const PER_BAND = 16;
export const PER_CARD_ROW = 8;
/** The owner approved 3 h 47 m (project/print-queue.md, row 1, Dec 17). */
export const APPROVED_SECONDS = 3 * 3600 + 47 * 60;
/** "re-ask if final slice time over approved + 10 %" (print-queue.md row 1; s9-part2-design section 4.3 step 7). */
export const STOP_FACTOR = 1.1;
export const stopSeconds = (approved = APPROVED_SECONDS) =>
  approved * STOP_FACTOR;

export interface PlateCell {
  slots: number[];
  ratios: number[];
  stratum: string;
  /** provisional plate only: the placeholder number 1..4 */
  placeholder?: number;
  /** final plate only: the optimizer slot number 1..4 (target order) and its target */
  optimizerSlot?: number;
  target?: string;
  /** final plate only: the list ran out for this target; printed in the base filament, not measured */
  blank?: boolean;
}
export interface EvalList {
  unseen: { c: number[]; r: number[]; stratum: string }[];
  repeats: { c: number[]; r: number[] }[];
  floor: number;
  reservedTargets?: string[];
}
export interface SlotRecipe {
  c: number[] | null;
  r: number[] | null;
  target?: string;
}

function shuffle<T>(xs: T[], rnd: () => number): T[] {
  const a = xs.slice();
  for (let i = 0; i < a.length - 1; i++) {
    const j = i + Math.floor(rnd() * (a.length - i));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Band split: returns the split slot and how many of the 4 wildcards go to the upper band. */
export function splitBands(real: PlateCell[], wild: number) {
  const slots = [...new Set(real.flatMap((c) => c.slots))].sort(
    (a, b) => a - b,
  );
  let best: { s: number; d: number; w: number } | undefined;
  for (const s of slots) {
    const w = real.filter((c) => !c.slots.includes(s)).length;
    const d = w > PER_BAND ? w - PER_BAND : Math.max(0, PER_BAND - wild - w);
    if (!best || d < best.d) best = { s, d, w };
  }
  const b = best!;
  const wildUpper = Math.max(0, Math.min(wild, PER_BAND - b.w));
  return { s: b.s, wildUpper };
}

/** A 3-component placeholder from the slots of its band (the 3 most used; ratios 0.4/0.3/0.3, all >= the floor). */
function placeholder(band: PlateCell[], n: number, floor: number): PlateCell {
  const use = new Map<number, number>();
  for (const c of band)
    for (const s of c.slots) use.set(s, (use.get(s) ?? 0) + 1);
  const top = [...use.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 3)
    .map((e) => e[0])
    .sort((a, b) => a - b);
  if (top.length !== 3) throw new Error('placeholder: fewer than 3 slots');
  const ratios = n % 2 ? [0.3, 0.4, 0.3] : [0.4, 0.3, 0.3];
  for (const r of ratios)
    if (r < floor) throw new Error('placeholder ratio below the floor');
  return { slots: top, ratios, stratum: 'optimizer', placeholder: n };
}

export interface PlateAssignment {
  splitSlot: number;
  cards: { name: 'A' | 'B'; rows: [PlateCell[], PlateCell[]] }[];
}

/**
 * The assignment of the 32 cells. `slotRecipes`: the 4 optimizer recipes of recipes-v2.json in target order; absent:
 * placeholders (the provisional plate). A function of the list and the slot recipes alone.
 */
export function assignPlate(
  list: EvalList,
  slotRecipes?: readonly SlotRecipe[],
): PlateAssignment {
  const real: PlateCell[] = [
    ...list.unseen.map((x) => ({
      slots: x.c,
      ratios: x.r,
      stratum: x.stratum,
    })),
    ...list.repeats.map((x) => ({
      slots: x.c,
      ratios: x.r,
      stratum: 'repeat',
    })),
  ];
  if (real.length !== 28)
    throw new Error('the recipe list must hold 24 unseen and 4 repeats');
  const { s, wildUpper } = splitBands(real, 4);
  const upper = real.filter((c) => !c.slots.includes(s));
  const lower = real.filter((c) => c.slots.includes(s));
  if (upper.length > PER_BAND) throw new Error('upper band over 16 cells');
  if (slotRecipes) {
    if (slotRecipes.length !== 4)
      throw new Error(`${slotRecipes.length} optimizer slots, expected 4`);
    const base = cardBaseSlot(AVAILABLE);
    const opt: PlateCell[] = slotRecipes.map((x, i) => {
      if (!x.c || !x.r)
        return {
          slots: [base],
          ratios: [1],
          stratum: 'optimizer',
          optimizerSlot: i + 1,
          ...(x.target ? { target: x.target } : {}),
          blank: true,
        };
      return {
        slots: x.c,
        ratios: x.r,
        stratum: 'optimizer',
        optimizerSlot: i + 1,
        ...(x.target ? { target: x.target } : {}),
      };
    });
    const toUpper = new Set<number>();
    opt.forEach((o, i) => {
      if (toUpper.size < wildUpper && !o.slots.includes(s)) toUpper.add(i);
    });
    opt.forEach((_, i) => {
      if (toUpper.size < wildUpper && !toUpper.has(i)) toUpper.add(i);
    });
    opt.forEach((o, i) => (toUpper.has(i) ? upper : lower).push(o));
  } else {
    let n = 0;
    while (upper.length < PER_BAND)
      upper.push(placeholder(upper, ++n, list.floor));
    while (lower.length < PER_BAND)
      lower.push(placeholder(lower, ++n, list.floor));
    if (n !== 4) throw new Error('expected 4 placeholders');
  }
  if (upper.length !== PER_BAND || lower.length !== PER_BAND)
    throw new Error(`bands of ${upper.length} and ${lower.length}, not 16`);
  const rnd = mulberry32(PLATE_SEED);
  const deal = (band: PlateCell[]) => {
    const ordered = PLATE_ORDER.flatMap((st) =>
      shuffle(
        band.filter((c) => c.stratum === st),
        rnd,
      ),
    );
    if (ordered.length !== band.length)
      throw new Error('a cell has a stratum outside the order');
    return [
      ordered.filter((_, i) => i % 2 === 0),
      ordered.filter((_, i) => i % 2 === 1),
    ];
  };
  const [uA, uB] = deal(upper);
  const [lA, lB] = deal(lower);
  const rows = [uA, lA, uB, lB].map((r) => shuffle(r, rnd));
  return {
    splitSlot: s,
    cards: [
      { name: 'A', rows: [rows[0], rows[1]] },
      { name: 'B', rows: [rows[2], rows[3]] },
    ],
  };
}

const AVAILABLE = [1, 2, 3, 4, 5];
const item = (c: PlateCell): Item | null =>
  c.blank
    ? null
    : {
        recipe: rec(c.slots, c.ratios),
        role: c.slots.length === 2 ? 'pair' : 'white-mix',
      };

export interface BuiltPlate {
  bytes: Uint8Array;
  plans: CardPlan[];
  assignment: PlateAssignment;
  /** per card, per plan cell index (0-based, plan order: row 1 then row 2): the cell and its recipe-v2 index */
  planFiles: { name: string; text: string }[];
  layouts: { name: string; layout: unknown; cells: unknown }[];
}

/** Plans, the 3MF (both card plans embedded) and the layout files for the slice checkers. */
export async function buildPlate(
  assignment: PlateAssignment,
  label: (cell: PlateCell) => string | undefined = (c) =>
    c.placeholder
      ? `PLACEHOLDER optimizer slot ${c.placeholder}`
      : c.optimizerSlot
        ? `optimizer slot ${c.optimizerSlot}`
        : undefined,
  { frontMark = false }: { frontMark?: boolean } = {},
): Promise<BuiltPlate> {
  const av = AVAILABLE;
  const plans: CardPlan[] = assignment.cards.map((c) => {
    const p = planCardGrid(
      av,
      c.rows.map((r) => r.map(item)),
      PER_CARD_ROW,
      { design: CARD_DESIGN_SLOT_V1 },
    );
    c.rows
      .flat()
      .filter((cell) => !cell.blank)
      .forEach((cell, i) => {
        const l = label(cell);
        if (l) p.nubs[i].label = `${l}: ${p.nubs[i].label}`;
      });
    p.planId = cardPlanId(p);
    return p;
  });
  for (const p of plans) {
    if (p.cells + p.blanks.length !== 16)
      throw new Error('a card must hold 16 cells (blanks included)');
    if (p.footWidth > 130) throw new Error('foot wider than 130 mm');
  }
  // the FRONT tab (final plate only, preregistration Amendment 4): no cell, strip or design value changes with it
  const built = await buildCardsPrint(plans, { frontMark });
  const zip = await JSZip.loadAsync(built.bytes);
  const planFiles = plans.map((p, k) => ({
    name: assignment.cards[k].name,
    text: serializeCardPlan(p),
  }));
  for (const f of planFiles)
    zip.file(CARD_PLAN_FILE.replace('.json', `_${f.name}.json`), f.text);
  const bytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
  });
  // layouts for card_slice_check.py (absolute bed mm, tools 0-based) and gcode_check.py --cells (card mm)
  const [bx, by] = bedCenter();
  const pitch = plans[0].footDepth + CARD_GAP;
  const zTop = CARD.footThickness + plans[0].height;
  const layouts = plans.map((p, k) => {
    const cy = by + (k - (plans.length - 1) / 2) * pitch;
    const cells = p.nubs.slice(0, p.cells);
    return {
      name: assignment.cards[k].name,
      layout: {
        yFace: cy - CARD.depth / 2,
        cells: cells.map((n) => ({
          index: n.index + 1,
          label: n.label,
          tools: n.recipe.slots.map((x) => x - 1),
          x0: bx - p.width / 2 + n.u0,
          x1: bx - p.width / 2 + n.u1,
          z0: zTop - n.v1,
          z1: zTop - n.v0,
        })),
        strips: p.strips.map((st) => ({
          kind: st.kind,
          x0: bx - p.width / 2 + st.u0,
          x1: bx - p.width / 2 + st.u1,
        })),
      },
      cells: {
        depth: CARD.depth,
        height: p.height,
        cells: cells.map((n) => ({
          index: n.index + 1,
          label: n.label,
          x0: n.u0,
          x1: n.u1,
          z0: p.height - n.v1,
          z1: p.height - n.v0,
        })),
        strips: p.strips.map((st) => ({
          kind: st.kind,
          x0: st.u0,
          x1: st.u1,
        })),
      },
    };
  });
  return { bytes, plans, assignment, planFiles, layouts };
}

/** The recipes-v2.json order (24 unseen, 4 repeats, then the filled slots) against the plate: recipe index per cell. */
export function recipeIndexOf(
  recipesV2: {
    unseen: { c: number[]; r: number[] }[];
    repeats: { c: number[]; r: number[] }[];
    slots: { c: number[] | null; r: number[] | null }[];
  },
  cell: { slots: number[]; ratios: number[] },
): number {
  const key = (c: number[], r: number[]) =>
    `${c.join('+')}@${r.map((x) => x.toFixed(4)).join('/')}`;
  const want = key(cell.slots, cell.ratios);
  const all = [
    ...recipesV2.unseen,
    ...recipesV2.repeats,
    ...recipesV2.slots.filter((s) => s.c && s.r),
  ];
  const hits = all
    .map((x, i) => (key(x.c!, x.r!) === want ? i : -1))
    .filter((i) => i >= 0);
  if (hits.length !== 1)
    throw new Error(
      `cell ${want} matches ${hits.length} recipes of recipes-v2 (expected exactly 1)`,
    );
  return hits[0];
}
