// First-time calibration print: a set of round nubs (vertical wall + 45 degree cone) that constrain each
// filament's optics (solos, each color with white at three ratios, black at low doses with white, and
// the three C/M/Y pairs). Two rows on stepped seating (back row on a black plinth) so one side photo sees
// both; each row starts with a K reference and ends with a W reference so every row carries its own
// black/white anchors. The plate is built from the available filaments (default all five). Built through
// the shared strip mesh + P3C exporter.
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
  layoutRows,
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
  /** Longest row. */
  perRow: number;
  /** Filaments (1..5) the plate was built from. */
  available: number[];
  /** Plan nub indices of each row's own references (absent when that filament is not available). */
  refs: { black?: number; white?: number }[];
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

/**
 * Interior (non-reference) recipes in print order: THE list to replace when the recipe choice changes.
 * Anything using an unavailable filament is dropped by `interior`.
 */
const INTERIOR: Item[] = [
  solo(C),
  solo(M),
  solo(Y),
  ...[C, M, Y].flatMap((c) =>
    [0.25, 0.5, 0.75].map(
      (w): Item => ({
        recipe: withWhite(c, w),
        role: 'white-mix',
      }),
    ),
  ),
  ...[0.05, 0.1, 0.2, 0.5].map(
    (k): Item => ({
      recipe: rec([K, W], [k, 1 - k]),
      role: 'black-mix',
    }),
  ),
  ...(
    [
      [C, M],
      [C, Y],
      [M, Y],
    ] as const
  ).flatMap(([a, b]) =>
    [0.5, 0.75].map((ra): Item => ({ recipe: pair(a, b, ra), role: 'pair' })),
  ),
];

function interior(available: number[]): Item[] {
  return INTERIOR.filter((it) =>
    it.recipe.slots.every((s) => available.includes(s)),
  );
}

export const CAL_PER_ROW = STRIP.perRow;
export const ALL_FILAMENTS = [1, 2, 3, 4, 5];

/** The available filament that prints darkest (black when present): base plate / plinth color. */
function darkest(available: number[]): number {
  if (available.includes(K)) return K;
  let best = available[0],
    bestL = Infinity;
  for (const s of available) {
    const L = linToLab(predictedLin(rec([s], [1]), 90))[0];
    if (L < bestL) [best, bestL] = [s, L];
  }
  return best;
}

/**
 * Plan the plate for the given filaments (slots 1..5, default all). Without black there is no K reference
 * or black mixes, without white no W reference or white mixes (measurement then falls back to paper).
 * Two rows (row 0 = back); the interior recipes are split evenly, each row gets its own references.
 */
export interface PlanOptions {
  /**
   * Quick start: one row with only the colored solos between the references. It pins each
   * filament's color (the biggest error source before calibration) but not its translucency.
   */
  quick?: boolean;
  /** Custom interior recipes (1-based slots) instead of the calibration set, e.g. a filament test series. */
  interior?: Recipe[];
  /**
   * Print a black reference nub per row (default true). Turn off when slot 4 holds a filament whose
   * color is itself being measured (e.g. a translucent black); rows then normalize on white + paper.
   */
  blackRef?: boolean;
}

export function planCalibration(
  available: number[] = ALL_FILAMENTS,
  opts: PlanOptions = {},
): CalPlan {
  const av = [...new Set(available)]
    .filter((s) => s >= 1 && s <= 5)
    .sort((a, b) => a - b);
  const inner = opts.interior
    ? opts.interior
        .filter((r) => r.slots.every((x) => av.includes(x)))
        .map(
          (recipe): Item => ({
            recipe,
            role: recipe.slots.length === 1 ? 'solo' : 'pair',
          }),
        )
    : opts.quick
      ? av.filter((s) => s !== K && s !== W).map((s) => solo(s))
      : interior(av);
  if (!av.length || !inner.length)
    throw new Error('Calibration needs at least one usable filament');
  const hasK = av.includes(K) && opts.blackRef !== false,
    hasW = av.includes(W);
  const half = opts.quick ? inner.length : Math.ceil(inner.length / 2);
  const items: Item[] = [];
  const rowLens: number[] = [];
  const refs: CalPlan['refs'] = [];
  for (let r = 0; r < 2; r++) {
    const part = inner.slice(r * half, (r + 1) * half);
    if (!part.length) break;
    const ref: CalPlan['refs'][number] = {};
    if (hasK) {
      ref.black = items.length;
      items.push(solo(K, 'ref'));
    }
    items.push(...part);
    if (hasW) {
      ref.white = items.length;
      items.push(solo(W, 'ref'));
    }
    refs.push(ref);
    rowLens.push((hasK ? 1 : 0) + part.length + (hasW ? 1 : 0));
  }
  const n = items.length;
  const lay = layoutRows(rowLens);
  const baseSlot = darkest(av);
  const asg = items.map((it, i) => assignmentFor(i + 1, it.recipe));
  asg.push(assignmentFor(n + 1, rec([baseSlot], [1]))); // base plate / plinth
  const slots = planSlots(asg);
  const nubs: CalNub[] = items.map((it, i) => {
    const p = lay.pos[i];
    const lin = predictedLin(it.recipe, 90);
    const solo1 = it.recipe.slots.length === 1 ? it.recipe.slots[0] : 0;
    return {
      index: i,
      row: p.row,
      col: p.col,
      kind: solo1 === W ? 'white' : solo1 === K ? 'black' : 'recipe',
      recipe: it.recipe,
      key: recipeKey(it.recipe),
      usedBy: [],
      slot: slots.map.get(i + 1)!,
      hex: linToHex(lin),
      lab: linToLab(lin),
      x: p.x,
      y: p.y,
      z0: p.z0,
      label: recipeText(it.recipe),
      role: it.role,
    };
  });
  return {
    nubs,
    cols: lay.cols,
    rows: lay.rows,
    rowLens,
    perRow: lay.cols,
    available: av,
    refs,
    baseSlot,
    // black-left / white-right references already identify each row's left end
    endMarkers: !(hasK && hasW),
    assignments: asg,
    width: lay.width,
    depth: lay.depth,
  };
}

export const buildCalibrationPrint = (
  plan: CalPlan = planCalibration(),
): Promise<StripResult> => buildStripFromPlan(plan);

export function calibrationLegendMarkdown(plan: CalPlan): string {
  const names = ['', 'Cyan', 'Magenta', 'Yellow', 'Black', 'White'];
  const lines = [
    '# P3C first-time calibration print',
    '',
    `Filaments: ${plan.available.map((s) => names[s]).join(', ')}. ${plan.nubs.length} round nubs (${STRIP.nubDiameter} mm cylinders with a ${STRIP.wallHeight} mm vertical wall and a 45 degree cone on top) in ${plan.rows} rows on a ${plan.width.toFixed(0)} x ${plan.depth.toFixed(0)} mm plate. Row 1 is the back, raised row; row 2 is the front row; a black backdrop stands behind row 1. Each row starts with a Black reference on the LEFT and ends with a White reference on the right (when those filaments are available; otherwise a small black post marks the left end); numbers below are left to right, row 1 first.`,
    '',
    'Print with 3+ walls and the same filaments as your models. Then take ONE photo of the whole plate: straight on from the front, with the camera slightly above the plate (about 10-20 degrees), both rows fully visible. Live Photo and filters off, even light, no direct sun glare on the nubs. A sheet of white paper in frame is optional (only used if a reference nub is unusable).',
    '',
    `In the app click the first and last nub of row 1 (#1 and #${plan.rowLens[0]}), then the first and last nub of row 2 (#${plan.rowLens[0] + 1} and #${plan.nubs.length}); the others are interpolated. Click the middle of the vertical wall, below the cone.`,
    '',
    'Optional roof photo: take a second photo of the whole plate from about 45 degrees above the front (same lighting, both rows in frame) and click the first and last nub of each row again, this time on the camera-facing slope of the cone. It lets the app learn how sloped surfaces (roofs) really print compared with walls. Without it roofs are treated like walls.',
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
