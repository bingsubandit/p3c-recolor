// Project swatch print: a calibration plate (same nubs, bands, references and photo-measure flow) whose
// interior is the mixes a model's palette actually uses, so printing and photographing it checks and refines
// exactly those predictions. Geometry comes from planCalibration; nothing here touches the nubs.
import { deltaE00, linToHex, linToLab, type RGB } from '../color';
import {
  basePredictedLin,
  getRoles,
  predictedLin,
  recipeKey,
  recipeText,
  slotName,
} from '../optimizer';
import type { Recipe } from '../types';
import { MAX_PIECE_MM, piecesOf } from '../strip';
import {
  activeSlots,
  plateShape,
  buildCalibrationPrint,
  calibrationLegendMarkdown,
  planCalibration,
  type CalPlan,
} from './print';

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

export interface SwatchEntry {
  /** Index of the plan nub that prints this colour's recipe. */
  nub: number;
  colors: SwatchColor[];
  predictedHex: string;
}

export interface SwatchPlan {
  /** A normal calibration plan (custom interior), so the photo-measure and fit flow accepts it. */
  plan: CalPlan;
  entries: SwatchEntry[];
  /** Palette colours left off because the plate is full (largest areas are kept). */
  dropped: SwatchColor[];
  /** Colours whose recipe is a single reference filament (black or white): every row already has them. */
  asReference: SwatchColor[];
  /** Most mixes one plate holds. */
  capacity: number;
}

const colorName = (c: SwatchColor): string =>
  c.members && c.members.length > 1
    ? `Colors ${c.members.join(', ')}`
    : `Color ${c.id}`;

/** Most distinct recipes the swatch holds: its rows (CAL_PIECE_ROWS per piece, CAL_MAX_PIECES pieces) of nubs per row minus each row's references. */
export function swatchCapacity(available: number[] = activeSlots()): number {
  const roles = getRoles();
  const hasK = roles.dark.some((s) => available.includes(s));
  const hasW = roles.white !== undefined && available.includes(roles.white);
  const { perRow, maxRows } = plateShape(MAX_PIECE_MM);
  return maxRows * (perRow - (hasK ? 1 : 0) - (hasW ? 1 : 0));
}

/**
 * Plan the swatch plate for a palette. Recipes are deduplicated (colours sharing a recipe share a nub).
 * Solos of the black and white reference filaments are left out (each row carries them already); solos of
 * other filaments stay as references for their mixes. Returns null when nothing is left to print.
 */
export function planSwatch(colors: SwatchColor[]): SwatchPlan | null {
  const available = activeSlots();
  const roles = getRoles();
  const refSlots = new Set(
    [...roles.dark, roles.white].filter((s) => s !== undefined),
  );
  const asReference: SwatchColor[] = [];
  const byKey = new Map<string, SwatchColor[]>();
  for (const c of [...colors].sort((a, b) => a.id - b.id)) {
    if (!c.recipe.slots.every((s) => available.includes(s))) continue;
    if (c.recipe.slots.length === 1 && refSlots.has(c.recipe.slots[0])) {
      asReference.push(c);
      continue;
    }
    const k = recipeKey(c.recipe);
    byKey.set(k, [...(byKey.get(k) ?? []), c]);
  }
  let groups = [...byKey.values()];
  const capacity = swatchCapacity(available);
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
  const plan = planCalibration(available, {
    interior: groups.map((g) => g[0].recipe),
    maxPieceWidth: MAX_PIECE_MM,
  });
  // interior nubs are the non-reference ones, in order
  const interior = plan.nubs.filter(
    (n) => !plan.refs.some((r) => r.black === n.index || r.white === n.index),
  );
  const entries: SwatchEntry[] = interior.map((n, i) => {
    n.usedBy = groups[i].flatMap((c) => c.members ?? [c.id]);
    return {
      nub: n.index,
      colors: groups[i],
      predictedHex: linToHex(predictedLin(n.recipe, 90)),
    };
  });
  return { plan, entries, dropped, asReference, capacity };
}

export const buildSwatchPrint = (s: SwatchPlan) =>
  buildCalibrationPrint(s.plan);

/** Legend: the calibration legend (photo instructions, nub table) with the palette mapping prepended. */
export function swatchLegendMarkdown(s: SwatchPlan): string {
  const base = calibrationLegendMarkdown(s.plan);
  const head = [
    "# Project swatch print: this model's colors",
    '',
    `Each nub is the mix the app chose for one palette color (${s.entries.length} mixes on ${piecesOf(s.plan).length} separate piece(s), each at most ${MAX_PIECE_MM} mm wide and deep: ${piecesOf(s.plan).map((p) => `${p.width.toFixed(0)} x ${p.depth.toFixed(0)} mm`).join(', ')}; every row of every piece has its own black and white reference nubs). Print it with the same filaments as your model, photograph EACH piece as described below (one photo per piece) and load the photos in the app's calibration dialog ("Photograph a printed swatch") to compare each measured color with its prediction and refine the model. Without a photo, compare the nubs with the preview by eye and use "Adjust to print" in the model's color rows to record what you see.`,
    '',
    '| # | Palette color | Target hex | Recipe | Predicted hex |',
    '|---|---|---|---|---|',
    ...s.entries.map((e) => {
      const n = s.plan.nubs[e.nub];
      return `| ${n.index + 1} | ${e.colors.map(colorName).join('; ')} | ${[...new Set(e.colors.map((c) => c.target))].join(', ')} | ${recipeText(n.recipe)} (${n.recipe.slots.map(slotName).join(' + ')}) | ${e.predictedHex} |`;
    }),
    '',
  ];
  if (s.asReference.length)
    head.push(
      `${s.asReference.map(colorName).join('; ')}: plain ${s.asReference.map((c) => slotName(c.recipe.slots[0])).join('/')}, already printed as the row reference nubs.`,
      '',
    );
  if (s.dropped.length)
    head.push(
      `Not on this plate (it holds ${s.capacity} mixes): ${s.dropped.map(colorName).join('; ')}. The largest-area colors were kept.`,
      '',
    );
  return `${head.join('\n')}\n${base}`.replace(
    /^# .*first-time calibration print\n/m,
    '## Plate and photo instructions\n',
  );
}

export interface SwatchMeasurement {
  nub: number;
  /** Recipe key (corrections.ts) the measurement is recorded under. */
  key: string;
  colors: string;
  label: string;
  /** Measured colour (linear light, normalised by the per-nub K/W method) and the uncorrected prediction. */
  lin: RGB;
  predictedHex: string;
  measuredHex: string;
  de: number;
  /** measured - predicted in CIELAB. */
  delta: [number, number, number];
}

/** Match measured nubs to the palette mixes on the plate (reference nubs are ignored). */
export function swatchMeasurements(
  s: SwatchPlan,
  measured: { index: number; lin: RGB }[],
): SwatchMeasurement[] {
  const out: SwatchMeasurement[] = [];
  for (const e of s.entries) {
    const m = measured.find((x) => x.index === e.nub);
    if (!m) continue;
    const n = s.plan.nubs[e.nub];
    const p = linToLab(basePredictedLin(n.recipe, 90));
    const q = linToLab(m.lin);
    out.push({
      nub: e.nub,
      key: recipeKey(n.recipe),
      colors: e.colors.map(colorName).join('; '),
      label: n.label,
      lin: m.lin,
      predictedHex: linToHex(basePredictedLin(n.recipe, 90)),
      measuredHex: linToHex(m.lin),
      de: deltaE00(q, p),
      delta: [q[0] - p[0], q[1] - p[1], q[2] - p[2]],
    });
  }
  return out;
}
