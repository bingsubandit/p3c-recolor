// First-time calibration print: a fixed set of wall nubs that constrain each filament's optics
// (solos, each color with white at three ratios, black at low doses with white, and the three
// C/M/Y pairs). Two rows of 13; each row starts with a K reference and ends with a W reference so
// every photo carries its own black/white anchors. Built through the shared strip mesh + P3C exporter.
import { linToHex, linToLab } from '../color';
import {
  assignmentFor,
  predictedLin,
  recipeKey,
  recipeText,
} from '../optimizer';
import {
  STRIP,
  buildStripFromPlan,
  type StripNub,
  type StripPlan,
  type StripResult,
} from '../strip';
import { planSlots } from '../threemf/export';
import type { Recipe } from '../types';

const C = 1,
  M = 2,
  Y = 3,
  K = 4,
  W = 5;
const NAMES = ['', 'C', 'M', 'Y', 'K', 'W'];

export interface CalNub extends StripNub {
  label: string;
  /** Short role used by the fit/measurement code. */
  role: 'solo' | 'white-mix' | 'black-mix' | 'pair' | 'ref';
}
export interface CalPlan extends StripPlan {
  nubs: CalNub[];
  /** Number of rows (always 2); `perRow` nubs each. */
  perRow: number;
}

const rec = (slots: number[], ratios: number[]): Recipe => ({ slots, ratios });
/** `c` with fraction `w` white. */
const withWhite = (c: number, w: number): Recipe => rec([c, W], [1 - w, w]);
const pair = (a: number, b: number, ra: number): Recipe =>
  rec([a, b], [ra, 1 - ra]);

interface Item {
  recipe: Recipe;
  role: CalNub['role'];
  label?: string;
}
const solo = (s: number, role: CalNub['role'] = 'solo'): Item => ({
  recipe: rec([s], [1]),
  role,
});

/** Interior (non-reference) nubs, in print order; split 11 + 11 across the two rows. */
function interior(): Item[] {
  const out: Item[] = [solo(C), solo(M), solo(Y)];
  for (const c of [C, M, Y])
    for (const w of [0.25, 0.5, 0.75])
      out.push({ recipe: withWhite(c, w), role: 'white-mix' });
  for (const k of [0.05, 0.1, 0.2, 0.5])
    out.push({ recipe: rec([K, W], [k, 1 - k]), role: 'black-mix' });
  for (const [a, b] of [
    [C, M],
    [C, Y],
    [M, Y],
  ])
    for (const ra of [0.5, 0.75])
      out.push({ recipe: pair(a, b, ra), role: 'pair' });
  return out;
}

export const CAL_PER_ROW = STRIP.perRow;

export function planCalibration(): CalPlan {
  const inner = interior();
  const half = CAL_PER_ROW - 2;
  const items: Item[] = [];
  for (let r = 0; r < 2; r++) {
    items.push(solo(K, 'ref'));
    items.push(...inner.slice(r * half, (r + 1) * half));
    items.push(solo(W, 'ref'));
  }
  const n = items.length;
  const cols = CAL_PER_ROW;
  const rows = Math.ceil(n / cols);
  const asg = items.map((it, i) => assignmentFor(i + 1, it.recipe));
  asg.push(assignmentFor(n + 1, rec([W], [1]))); // base plate
  const slots = planSlots(asg);
  const nubs: CalNub[] = items.map((it, i) => {
    const row = Math.floor(i / cols),
      col = i % cols;
    const lin = predictedLin(it.recipe, 90);
    const solo1 = it.recipe.slots.length === 1 ? it.recipe.slots[0] : 0;
    return {
      index: i,
      row,
      col,
      kind: solo1 === W ? 'white' : solo1 === K ? 'black' : 'recipe',
      recipe: it.recipe,
      key: recipeKey(it.recipe),
      usedBy: [],
      slot: slots.map.get(i + 1)!,
      hex: linToHex(lin),
      lab: linToLab(lin),
      x: (col - (cols - 1) / 2) * STRIP.pitch,
      y: ((rows - 1) / 2 - row) * STRIP.rowPitch,
      label: recipeText(it.recipe),
      role: it.role,
    };
  });
  return {
    nubs,
    cols,
    rows,
    perRow: cols,
    assignments: asg,
    width: (cols - 1) * STRIP.pitch + STRIP.nubWidth + 2 * STRIP.margin,
    depth: (rows - 1) * STRIP.rowPitch + STRIP.nubDepth + 2 * STRIP.margin,
  };
}

export const buildCalibrationPrint = (
  plan: CalPlan = planCalibration(),
): Promise<StripResult> => buildStripFromPlan(plan);

export function calibrationLegendMarkdown(plan: CalPlan): string {
  const lines = [
    '# P3C first-time calibration print',
    '',
    `Two rows of ${plan.perRow} wall nubs. Row 1 is at the back when the plate faces you; each row starts with a Black reference and ends with a White reference. Print with 3+ walls, the same filaments as your models, then photograph each row straight-on from the side (the back row is hidden behind the front row, so turn the plate around for it) with a sheet of white paper in frame.`,
    '',
    'Click the first nub (#1 / #14) and the last nub (#13 / #26) of the row you are photographing in the app; the others are interpolated.',
    '',
    '| # | Row, col | Recipe | Filament slot | Predicted hex |',
    '|---|---|---|---|---|',
  ];
  for (const n of plan.nubs) {
    const slot =
      n.recipe.slots.length > 1
        ? `${n.slot} (mix ${n.recipe.slots.map((s) => NAMES[s]).join('+')})`
        : String(n.slot);
    lines.push(
      `| ${n.index + 1} | ${n.row + 1}, ${n.col + 1} | ${n.label} | ${slot} | ${n.hex} |`,
    );
  }
  lines.push(
    '',
    `Plate: ${plan.width.toFixed(0)} x ${plan.depth.toFixed(0)} mm, ${plan.nubs.length} nubs.`,
    '',
  );
  return lines.join('\n');
}
