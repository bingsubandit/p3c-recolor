// First-time calibration print: a set of round nubs (vertical wall + 45 degree cone) that constrain each
// filament's optics (solos, each color with white at three ratios, black at low doses with white, and
// the three C/M/Y pairs). Two rows on stepped seating (back row on a black plinth) so one side photo sees
// both; each row starts with a K reference and ends with a W reference so every row carries its own
// black/white anchors. The plate is built from the available filaments (default all five). Built through
// the shared strip mesh + P3C exporter.
import { linToHex, linToLab } from '../color';
import {
  assignmentFor,
  getRoles,
  predictedLin,
  recipeKey,
  recipeText,
  slotLabel,
  slotName,
  table as activeTable,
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
import { getActivePrinter } from '../printers';
import type { Recipe } from '../types';

// Slot roles of the CMYKW interior list (the built-in set): C, M, Y colored, K black, W white.
const C = 1,
  M = 2,
  Y = 3,
  K = 4,
  W = 5;

export interface CalNub extends StripNub {
  label: string;
  /** Short role used by the fit/measurement code. */
  role: 'solo' | 'white-mix' | 'black-mix' | 'pair' | 'ref';
}
export interface CalPlan extends StripPlan {
  nubs: CalNub[];
  /** Longest row. */
  perRow: number;
  /** Filaments (1-based slots) the plate was built from. */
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
/** Most rows of nubs on a plate (the back row is the highest; more rows would not fit one photo). */
export const CAL_MAX_ROWS = 4;
export const ALL_FILAMENTS = [1, 2, 3, 4, 5];

/** Slots of the active filament set (1..n). */
export const activeSlots = (): number[] =>
  activeTable.filaments?.length
    ? activeTable.filaments.map((f) => f.slot)
    : ALL_FILAMENTS;

/** Recipe of a (fraction ra) and b (1 - ra) with ascending slots. */
const mix = (a: number, ra: number, b: number): Recipe =>
  a < b ? rec([a, b], [ra, 1 - ra]) : rec([b, a], [1 - ra, ra]);

/** True when the active roles are those of the CMYKW interior list (3 colored, one black, one white). */
const isCmykwShape = (av: number[]): boolean => {
  const r = getRoles();
  return (
    av.length === 5 &&
    [1, 2, 3, 4, 5].every((s) => av.includes(s)) &&
    r.dark.length === 1 &&
    r.dark[0] === K &&
    r.white === W
  );
};

/**
 * Generic interior for any filament set: solos; every non-white, non-dark color with the lightest
 * (white) at 25/50/75 %; the dark filament with white at 5/10/20/50 %; all pairs of the remaining colors
 * at 50/50 and then 75/25. Ordered by importance, so truncating to the plate keeps the front of the list.
 */
export function genericInterior(
  available: number[],
  dark: number | undefined,
  white: number | undefined,
): Item[] {
  const colored = available.filter((s) => s !== dark && s !== white);
  const out: Item[] = colored.map((s) => solo(s));
  // a set without black/white still has all its solos; a lone dark/white filament is a reference, not interior
  if (white !== undefined)
    for (const c of colored)
      for (const w of [0.25, 0.5, 0.75])
        out.push({ recipe: mix(c, 1 - w, white), role: 'white-mix' });
  if (dark !== undefined && white !== undefined)
    for (const k of [0.05, 0.1, 0.2, 0.5])
      out.push({ recipe: mix(dark, k, white), role: 'black-mix' });
  for (const ra of [0.5, 0.75])
    for (let i = 0; i < colored.length; i++)
      for (let j = i + 1; j < colored.length; j++)
        out.push({
          recipe: pair(colored[i], colored[j], ra),
          role: 'pair',
        });
  return out;
}

/** The available filament that prints darkest (black when present): base plate / plinth color. */
function darkest(available: number[], black?: number): number {
  if (black !== undefined && available.includes(black)) return black;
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
  available: number[] = activeSlots(),
  opts: PlanOptions = {},
): CalPlan {
  const all = activeSlots();
  const av = [...new Set(available)]
    .filter((s) => all.includes(s))
    .sort((a, b) => a - b);
  const roles = getRoles();
  // the black / white reference filaments (CMYKW: K = 4, W = 5)
  const kSlot = roles.dark.find((s) => av.includes(s));
  const wSlot =
    roles.white !== undefined && av.includes(roles.white)
      ? roles.white
      : undefined;
  const cmykw = isCmykwShape(all);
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
      ? av.filter((s) => s !== kSlot && s !== wSlot).map((s) => solo(s))
      : cmykw
        ? interior(av)
        : genericInterior(
            av,
            opts.blackRef === false ? undefined : kSlot,
            wSlot,
          );
  if (!av.length || !inner.length)
    throw new Error('Calibration needs at least one usable filament');
  const hasK = kSlot !== undefined && opts.blackRef !== false,
    hasW = wSlot !== undefined;
  // nubs between the references of one row; more rows (up to CAL_MAX_ROWS) when the list does not fit two
  const partCap = Math.max(1, CAL_PER_ROW - (hasK ? 1 : 0) - (hasW ? 1 : 0));
  const nRows = Math.min(
    CAL_MAX_ROWS,
    Math.max(opts.quick ? 1 : 2, Math.ceil(inner.length / partCap)),
  );
  if (!opts.interior) inner.length = Math.min(inner.length, nRows * partCap);
  const half = Math.ceil(inner.length / nRows);
  const items: Item[] = [];
  const rowLens: number[] = [];
  const refs: CalPlan['refs'] = [];
  for (let r = 0; r < nRows; r++) {
    const part = inner.slice(r * half, (r + 1) * half);
    if (!part.length) break;
    const ref: CalPlan['refs'][number] = {};
    if (hasK) {
      ref.black = items.length;
      items.push(solo(kSlot!, 'ref'));
    }
    items.push(...part);
    if (hasW) {
      ref.white = items.length;
      items.push(solo(wSlot!, 'ref'));
    }
    refs.push(ref);
    rowLens.push((hasK ? 1 : 0) + part.length + (hasW ? 1 : 0));
  }
  const n = items.length;
  const lay = layoutRows(rowLens);
  const baseSlot = darkest(av, kSlot);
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
      kind: solo1 === wSlot ? 'white' : solo1 === kSlot ? 'black' : 'recipe',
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
  const kNub = plan.nubs.find((n) => n.kind === 'black');
  const wNub = plan.nubs.find((n) => n.kind === 'white');
  const kName = kNub ? slotName(kNub.recipe.slots[0]) : 'Black';
  const wName = wNub ? slotName(wNub.recipe.slots[0]) : 'White';
  const lines = [
    `# ${getActivePrinter().builtin ? 'P3C' : getActivePrinter().name} first-time calibration print`,
    '',
    `Filaments: ${plan.available.map((s) => slotName(s)).join(', ')}. ${plan.nubs.length} round nubs (${STRIP.nubDiameter} mm cylinders with a ${STRIP.wallHeight} mm vertical wall and a 45 degree cone on top) in ${plan.rows} rows on a ${plan.width.toFixed(0)} x ${plan.depth.toFixed(0)} mm plate. Row 1 is the back, raised row; the last row is the front row; a black backdrop stands behind row 1. Each row starts with a ${kName} reference on the LEFT and ends with a ${wName} reference on the right (when those filaments are available; otherwise a small black post marks the left end); numbers below are left to right, row 1 first.`,
    '',
    'Print with 3+ walls and the same filaments as your models. Then take ONE photo of the whole plate: straight on from the front, with the camera slightly above the plate (about 10-20 degrees), both rows fully visible. Live Photo and filters off, even light, no direct sun glare on the nubs. A sheet of white paper in frame is optional (only used if a reference nub is unusable).',
    '',
    `In the app click the first and last nub of ${plan.rowLens
      .map((len, r) => {
        const start = plan.rowLens.slice(0, r).reduce((a, b) => a + b, 0);
        return `row ${r + 1} (#${start + 1} and #${start + len})`;
      })
      .join(', then of ')}; the others are interpolated. Click the middle of the vertical wall, below the cone.`,
    '',
    'Optional roof photo: take a second photo of the whole plate from about 45 degrees above the front (same lighting, both rows in frame) and click the first and last nub of each row again, this time on the camera-facing slope of the cone. It lets the app learn how sloped surfaces (roofs) really print compared with walls. Without it roofs are treated like walls.',
    '',
    '| # | Row, col | Recipe | Filament slot | Predicted hex |',
    '|---|---|---|---|---|',
  ];
  for (const n of plan.nubs) {
    const slot =
      n.recipe.slots.length > 1
        ? `${n.slot} (mix ${n.recipe.slots.map((s) => slotLabel(s)).join('+')})`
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
