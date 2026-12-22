// First-time calibration print: a set of round nubs (vertical wall + 45 degree cone) that constrain each
// filament's optics (solos, colors with white, black at low doses with white, and C/M/Y pairs and triples;
// the CMYKW recipes were chosen by a D-optimal simulation study). Two rows on stepped seating (back row on a black plinth) so one side photo sees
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
  wallOf,
  layoutRows,
  nubsPerRow,
  MAX_PIECE_MM,
  piecesOf,
  type StripNub,
  type StripPlan,
  type StripResult,
} from '../strip';
import { planSlots } from '../threemf/export';
import { getActiveFilamentSet, getActivePrinter } from '../printers';
import { opaqueDarkSlot } from '../filaments';
import { recipeSameMaterial } from '../materials';
import { CALIBRATION_MAX_MIXED_SLOTS } from '../printers/slots';
import { GLARE_NOTE, PHOTO_PROTOCOL } from './photoText';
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
  /**
   * Set when the plate had to leave out mixes so it stays within Bambu Studio's mixed-slot limit:
   * `wanted` distinct mixes were planned, `kept` are on the plate (the rest were dropped, last first).
   */
  mixedBudget?: { wanted: number; kept: number; limit: number };
}

export const rec = (slots: number[], ratios: number[]): Recipe => ({
  slots,
  ratios,
});
export const pair = (a: number, b: number, ra: number): Recipe =>
  rec([a, b], [ra, 1 - ra]);

export interface Item {
  recipe: Recipe;
  role: CalNub['role'];
  label?: string;
}
export const solo = (s: number, role: CalNub['role'] = 'solo'): Item => ({
  recipe: rec([s], [1]),
  role,
});

/** Recipe from [slot, percent] parts (multiples of 5, at most 3 components, each >= 5%), slots ascending. */
export const pct = (...parts: [number, number][]): Item => {
  const sorted = [...parts].sort((x, y) => x[0] - y[0]);
  const recipe = rec(
    sorted.map((p) => p[0]),
    sorted.map((p) => p[1] / 100),
  );
  const slots = recipe.slots;
  return {
    recipe,
    role:
      slots.length === 1
        ? 'solo'
        : slots.includes(K)
          ? 'black-mix'
          : slots.length === 2 && slots.includes(W)
            ? 'white-mix'
            : 'pair',
  };
};

/**
 * Interior (non-reference) recipes in print order: THE list to replace when the recipe choice changes.
 * The 22 recipes were chosen by a D-optimal simulation study (the set that best constrains the optics
 * model); they are not hand-picked. Anything using an unavailable filament is dropped by `interior`.
 * Percent per slot in slot order (C1 M2 Y3 K4 W5). Bambu's mix dialog limits components to >= 10%, but
 * K+W 5/95 is in the list, so the exporter is relied on to accept it.
 */
const INTERIOR: Item[] = [
  // solos
  pct([C, 100]),
  pct([M, 100]),
  pct([Y, 100]),
  // K+W
  pct([K, 15], [W, 85]),
  pct([K, 10], [W, 90]),
  pct([K, 5], [W, 95]),
  pct([K, 50], [W, 50]),
  // colors with white, pairs, triples (study order)
  pct([C, 25], [Y, 25], [W, 50]),
  pct([C, 25], [M, 75]),
  pct([M, 60], [W, 40]),
  pct([M, 40], [Y, 10], [W, 50]),
  pct([C, 60], [W, 40]),
  pct([Y, 80], [W, 20]),
  pct([C, 25], [M, 25], [Y, 50]),
  pct([C, 20], [M, 60], [Y, 20]),
  pct([C, 50], [M, 25], [Y, 25]),
  pct([C, 20], [W, 80]),
  pct([M, 90], [Y, 10]),
  pct([Y, 70], [W, 30]),
  pct([M, 40], [Y, 40], [W, 20]),
  pct([C, 90], [Y, 10]),
  pct([M, 70], [W, 30]),
];

/**
 * Interior for the built-in CMYKW table with no black available (C, M, Y + white): unvalidated, also
 * chosen by the simulation study. Used only for that subset of the built-in set, because C/M/Y identity
 * of the colored slots is known there; a native 4-filament set has no hue roles to pick it by.
 */
const INTERIOR_CMYW: Item[] = [
  pct([C, 100]),
  pct([M, 100]),
  pct([Y, 100]),
  pct([Y, 70], [W, 30]),
  pct([Y, 80], [W, 20]),
  pct([Y, 60], [W, 40]),
  pct([Y, 40], [W, 60]),
  pct([C, 60], [W, 40]),
  pct([C, 30], [W, 70]),
  pct([C, 20], [W, 80]),
  pct([M, 60], [W, 40]),
  pct([M, 70], [W, 30]),
  pct([C, 25], [M, 75]),
  pct([M, 90], [Y, 10]),
  pct([C, 90], [Y, 10]),
  pct([C, 25], [M, 25], [Y, 50]),
  pct([C, 20], [M, 60], [Y, 20]),
  pct([C, 50], [M, 25], [Y, 25]),
  pct([M, 40], [Y, 10], [W, 50]),
  pct([M, 40], [Y, 40], [W, 20]),
  pct([C, 10], [Y, 40], [W, 50]),
  pct([C, 25], [Y, 25], [W, 50]),
];

function interior(available: number[], noBlack = false): Item[] {
  const list = available.join() === '1,2,3,5' ? INTERIOR_CMYW : INTERIOR;
  return list
    .filter((it) => !(noBlack && it.recipe.slots.includes(K)))
    .filter((it) => it.recipe.slots.every((s) => available.includes(s)));
}

export const CAL_PER_ROW = STRIP.perRow;
/** Most rows of nubs on a plate (the back row is the highest; more rows would not fit one photo). */
export const CAL_MAX_ROWS = 4;
/** Rows on one piece of a piece-split plate (both rows fit one photo), and most pieces on a plate. */
export const CAL_PIECE_ROWS = 2;
export const CAL_MAX_PIECES = 4;

/** Slots of the active filament set (1..n): the table's filaments, else the active set's own slot count. */
export const activeSlots = (): number[] => {
  if (activeTable.filaments?.length)
    return activeTable.filaments.map((f) => f.slot);
  const n = getActiveFilamentSet()?.filaments.length ?? 0;
  return Array.from({ length: n }, (_, i) => i + 1);
};

/** Recipe of a (fraction ra) and b (1 - ra) with ascending slots. */
export const mix = (a: number, ra: number, b: number): Recipe =>
  a < b ? rec([a, b], [ra, 1 - ra]) : rec([b, a], [1 - ra, ra]);

/** True when the active roles are those of the CMYKW interior list (3 colored, one black, one white). */
export const isCmykwShape = (av: number[]): boolean => {
  const r = getRoles();
  const set = getActiveFilamentSet();
  // direct property check on the active set (opaque dark = darkest, L* < 25, opaque by the opacity key)
  const dark = set
    ? opaqueDarkSlot(set)
    : r.dark.length === 1
      ? r.dark[0]
      : undefined;
  return (
    av.length === 5 &&
    [1, 2, 3, 4, 5].every((s) => av.includes(s)) &&
    dark === K &&
    r.white === W
  );
};

/**
 * Black fractions of the generic interiors. Every component of a mix is 0 or at least 15%, above the
 * minimum sub-layer rule (optimizer.ts MIN_SUBLAYER_MM: 12% at 0.2 mm layers); 5% and 10% black are not
 * printable as a sub-layer.
 */
export const GENERIC_BLACK_FRACTIONS = [0.15, 0.2, 0.3, 0.5] as const;

/**
 * Generic interior for any filament set: solos; every non-white, non-dark color with the lightest
 * (white) at 25/50/75 %; the dark filament with white at 15/20/30/50 %; all pairs of the remaining colors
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
    for (const k of GENERIC_BLACK_FRACTIONS)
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

/**
 * Interior for calibrating only `only` (1-based slots) while the other available filaments are known:
 * per new filament its solo (a white/dark one is already a row reference), ramps with the white
 * (25/50/75 %) and with the dark filament (15/20/30/50 %, with the white for a new dark one), and 50/50
 * and 80/20 pairs with each already-calibrated colour. Duplicates dropped.
 */
export function newFilamentsInterior(
  available: number[],
  only: number[],
  dark: number | undefined,
  white: number | undefined,
): Item[] {
  const isNew = (s: number) => only.includes(s);
  const known = available.filter((s) => !isNew(s) && s !== dark && s !== white);
  const out: Item[] = [];
  const seen = new Set<string>();
  const add = (it: Item) => {
    const k = recipeKey(it.recipe);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(it);
    }
  };
  for (const f of available.filter(isNew)) {
    const isRef = f === dark || f === white;
    if (!isRef) add(solo(f));
    if (f === dark) {
      if (white !== undefined)
        for (const k of GENERIC_BLACK_FRACTIONS)
          add({ recipe: mix(f, k, white), role: 'black-mix' });
    } else if (f !== white) {
      if (white !== undefined)
        for (const w of [0.25, 0.5, 0.75])
          add({ recipe: mix(f, 1 - w, white), role: 'white-mix' });
      if (dark !== undefined)
        for (const k of GENERIC_BLACK_FRACTIONS)
          add({ recipe: mix(dark, k, f), role: 'black-mix' });
    }
    for (const c of known)
      for (const rf of [0.5, 0.8])
        add({ recipe: pair(...ord(f, c, rf)), role: 'pair' });
  }
  return out;
}
/** Arguments of pair() with ascending slots: a (fraction ra) and b (1 - ra). */
const ord = (a: number, b: number, ra: number): [number, number, number] =>
  a < b ? [a, b, ra] : [b, a, 1 - ra];

/** The available filament that prints darkest (black when present): base plate / plinth color. */
export function darkest(available: number[], black?: number): number {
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
  /**
   * Per-nub black/white reference bands (default true; needs a black and a white filament and a black
   * reference). false gives the old plate design: one solid recipe per nub, 10 mm wall.
   */
  bands?: boolean;
  /**
   * Calibrate only these filaments (1-based slots; the rest are taken as already calibrated): the
   * interior holds just the recipes containing them (see newFilamentsInterior). References stay.
   */
  only?: number[];
  /**
   * Split the plate into separate pieces (own base, plinths, backdrop, own K and W references in every row)
   * no wider than this many mm, CAL_PIECE_ROWS rows each, up to CAL_MAX_PIECES pieces. Absent: the legacy
   * single plate (13 nubs per row, up to CAL_MAX_ROWS rows).
   */
  maxPieceWidth?: number;
  /** Rows per piece of a piece-split plate (default CAL_PIECE_ROWS). */
  rowsPerPiece?: number;
  /** Most pieces of a piece-split plate (default CAL_MAX_PIECES). */
  maxPieces?: number;
  /** Black backdrop behind the back row of every piece (default true). */
  backdrop?: boolean;
  /** Light traps in the black reference nubs (see StripPlan.lightTrap). */
  lightTrap?: boolean;
  /** Extra object settings of the export (see StripPlan.settings). */
  settings?: Record<string, string>;
}

/**
 * The calibration plate a user prints: pieces of at most MAX_PIECE_MM, ONE row per
 * piece (no plinths, no raised rows, nothing taller than the 24 mm nubs; one photo per piece shows all its
 * nubs), each on its own plain rounded base with its own black and white reference nubs, no backdrop.
 * Per-nub black and white bands as on the banded plate (18 mm wall), so every nub is normalized by its own
 * bands exactly as the evidence of the shipped model was measured. Same nubs and observations as the
 * first-time plate; only the layout changed.
 */
export const USER_PLATE: PlanOptions = {
  maxPieceWidth: MAX_PIECE_MM,
  rowsPerPiece: 1,
  // 4 pieces hold the 22 recipes of a CMYKW set; bigger sets (up to the 24-mix limit) need up to 6
  maxPieces: 6,
  backdrop: false,
  lightTrap: true,
  // no flat top face is measured (walls only; the optional roof photo reads the 45 degree cones). Should one
  // ever be, the same pattern prints on every top and ironing is off: concentric has no direction, so the
  // sheen does not depend on where the lamp stands relative to the lines.
  settings: { top_surface_pattern: 'concentric', ironing_type: 'no ironing' },
};

/** Nubs per row and most rows of a plan made with these options. */
export function plateShape(
  maxPieceWidth?: number,
  rowsPerPiece: number = CAL_PIECE_ROWS,
  maxPieces: number = CAL_MAX_PIECES,
): {
  perRow: number;
  maxRows: number;
} {
  return maxPieceWidth
    ? {
        perRow: Math.min(CAL_PER_ROW, nubsPerRow(maxPieceWidth)),
        maxRows: rowsPerPiece * maxPieces,
      }
    : { perRow: CAL_PER_ROW, maxRows: CAL_MAX_ROWS };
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
  const planned = opts.interior
    ? opts.interior
        .filter((r) => r.slots.every((x) => av.includes(x)))
        .map(
          (recipe): Item => ({
            recipe,
            role: recipe.slots.length === 1 ? 'solo' : 'pair',
          }),
        )
    : opts.only
      ? newFilamentsInterior(
          av,
          opts.only.filter((s) => av.includes(s)),
          opts.blackRef === false ? undefined : kSlot,
          wSlot,
        )
      : opts.quick
        ? av.filter((s) => s !== kSlot && s !== wSlot).map((s) => solo(s))
        : cmykw
          ? interior(av, opts.blackRef === false)
          : genericInterior(
              av,
              opts.blackRef === false ? undefined : kSlot,
              wSlot,
            );
  // a mix across materials is never baked, so it is not printed are not printed
  const inner = planned.filter((it) =>
    recipeSameMaterial(getActiveFilamentSet()?.filaments, it.recipe.slots),
  );
  if (!av.length || !inner.length)
    throw new Error('Calibration needs at least one usable filament');
  const hasK = kSlot !== undefined && opts.blackRef !== false,
    hasW = wSlot !== undefined;
  // nubs between the references of one row; more rows (up to CAL_MAX_ROWS) when the list does not fit two
  const shape = plateShape(
    opts.maxPieceWidth,
    opts.rowsPerPiece,
    opts.maxPieces,
  );
  const partCap = Math.max(1, shape.perRow - (hasK ? 1 : 0) - (hasW ? 1 : 0));
  const nRows = Math.min(
    shape.maxRows,
    Math.max(
      opts.quick || (opts.only && inner.length <= partCap) ? 1 : 2,
      Math.ceil(inner.length / partCap),
    ),
  );
  if (!opts.interior) inner.length = Math.min(inner.length, nRows * partCap);
  // one mixed slot per distinct mix: keep every solo, then mixes in list order up to Bambu Studio's limit.
  // (A project swatch brings its own capacity and indexes its entries by position, so it is left alone.)
  let wantedMix = 0;
  let mixedBudget: CalPlan['mixedBudget'];
  if (!opts.interior) {
    const seenMix = new Set<string>();
    const wanted = new Set<string>();
    for (const it of planned)
      if (it.recipe.slots.length > 1) wanted.add(recipeKey(it.recipe));
    wantedMix = wanted.size;
    const kept = inner.filter((it) => {
      if (it.recipe.slots.length < 2) return true;
      const k = recipeKey(it.recipe);
      if (seenMix.has(k)) return true;
      if (seenMix.size >= CALIBRATION_MAX_MIXED_SLOTS) return false;
      seenMix.add(k);
      return true;
    });
    if (kept.length < inner.length) {
      inner.length = 0;
      inner.push(...kept);
    }
    if (wantedMix > CALIBRATION_MAX_MIXED_SLOTS)
      mixedBudget = {
        wanted: wantedMix,
        kept: seenMix.size,
        limit: CALIBRATION_MAX_MIXED_SLOTS,
      };
  }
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
  const banded = opts.bands !== false && hasK && hasW;
  const wallHeight = banded ? STRIP.bandedWallHeight : STRIP.wallHeight;
  const lay = layoutRows(
    rowLens,
    wallHeight,
    opts.maxPieceWidth ? (opts.rowsPerPiece ?? CAL_PIECE_ROWS) : undefined,
  );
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
    ...(opts.maxPieceWidth ? { pieces: lay.pieces } : {}),
    perRow: lay.cols,
    available: av,
    refs,
    ...(mixedBudget ? { mixedBudget } : {}),
    baseSlot,
    wallHeight,
    ...(banded
      ? {
          bands: {
            kHeight: STRIP.refBandK,
            wHeight: STRIP.refBandW,
            kState: n + 1, // the base plate state prints the black filament
            wState: refs[0].white! + 1,
          },
        }
      : {}),
    // black-left / white-right references already identify each row's left end
    endMarkers: !(hasK && hasW),
    ...(opts.backdrop === false ? { backdrop: false } : {}),
    ...(opts.lightTrap ? { lightTrap: true } : {}),
    ...(opts.settings ? { settings: opts.settings } : {}),
    assignments: asg,
    width: lay.width,
    depth: lay.depth,
  };
}

/** One piece of a plan as a plan of its own (local nub indices and rows), for one photo. */
export interface PlanPiece {
  plan: CalPlan;
  /** global nub index = local index + offset */
  offset: number;
}

/**
 * The plan split by piece: one entry per piece, each a complete plan (own rows, refs, K and W references)
 * to photograph and mark on its own. A plan without pieces is returned as is (offset 0).
 */
export function splitPieces(plan: CalPlan): PlanPiece[] {
  const pcs = piecesOf(plan);
  if (!plan.pieces || pcs.length < 2) return [{ plan, offset: 0 }];
  return pcs.map((pc) => {
    const rows = [...Array(pc.rows).keys()].map((i) => pc.firstRow + i);
    const nubs = plan.nubs.filter((n) => rows.includes(n.row));
    const offset = nubs[0].index;
    const rowOff = pc.firstRow;
    return {
      offset,
      plan: {
        ...plan,
        nubs: nubs.map((n) => ({
          ...n,
          index: n.index - offset,
          row: n.row - rowOff,
        })),
        rows: pc.rows,
        rowLens: plan.rowLens.slice(rowOff, rowOff + pc.rows),
        refs: plan.refs.slice(rowOff, rowOff + pc.rows).map((r) => ({
          black: r.black === undefined ? undefined : r.black - offset,
          white: r.white === undefined ? undefined : r.white - offset,
        })),
        pieces: undefined,
        width: pc.width,
        depth: pc.depth,
        cols: Math.max(1, ...plan.rowLens.slice(rowOff, rowOff + pc.rows)),
        perRow: Math.max(1, ...plan.rowLens.slice(rowOff, rowOff + pc.rows)),
      },
    };
  });
}

export const buildCalibrationPrint = (
  plan: CalPlan = planCalibration(),
): Promise<StripResult> => buildStripFromPlan(plan);

export function calibrationLegendMarkdown(plan: CalPlan): string {
  const kNub = plan.nubs.find((n) => n.kind === 'black');
  const wNub = plan.nubs.find((n) => n.kind === 'white');
  const kName = kNub ? slotName(kNub.recipe.slots[0]) : 'Black';
  const wName = wNub ? slotName(wNub.recipe.slots[0]) : 'White';
  const banded = !!plan.bands;
  const pieces = piecesOf(plan);
  const oneRow = pieces.length > 1 && pieces.every((p) => p.rows === 1);
  const lines = [
    `# ${getActivePrinter().builtin ? 'P3C' : getActivePrinter().name} first-time calibration print`,
    '',
    `Filaments: ${plan.available.map((s) => slotName(s)).join(', ')}. ${plan.nubs.length} round nubs (${STRIP.nubDiameter} mm cylinders with a ${wallOf(plan)} mm vertical wall and a 45 degree cone on top${banded ? `; every nub has its own ${kName} band at the bottom (${STRIP.refBandK} mm) and ${wName} band above it (${STRIP.refBandW} mm), then the colour wall (${wallOf(plan) - STRIP.refBandK - STRIP.refBandW} mm) and the cone in the nub's colour` : ''}) in ${oneRow ? `${plan.rows} single-row pieces` : `${plan.rows} rows`} on ${pieces.length > 1 ? `${pieces.length} separate pieces (each ${pieces.map((p) => `${p.width.toFixed(0)} x ${p.depth.toFixed(0)}`).join(', ')} mm, own base, own ${kName} and ${wName} references)` : `a ${plan.width.toFixed(0)} x ${plan.depth.toFixed(0)} mm plate`}. ${oneRow ? `Each piece is one flat row on its own plain base (no raised rows, nothing taller than the nubs).` : `Row 1 is the back, raised row; the last row is the front row${plan.backdrop === false ? '' : '; a black backdrop stands behind row 1'}.`} Each row starts with a ${kName} reference on the LEFT and ends with a ${wName} reference on the right (when those filaments are available; otherwise a small black post marks the left end); numbers below are left to right, row 1 first.`,
    '',
    `Print with 3+ walls and the same filaments as your models.`,
    ...(plan.lightTrap
      ? [
          '',
          `Each ${kName} reference nub has a small hole in its cone tip: a light trap (a dark spot that shows how much glare a photo has). The app does not use it and you do not mark it. Do not fill it.`,
        ]
      : []),
    '',
    `${pieces.length > 1 ? 'Take ONE photo per piece' : 'Then take ONE photo of the whole plate'}: straight on from the front, with the camera slightly above (about 10-20 degrees), ${oneRow ? 'the whole piece' : pieces.length > 1 ? 'both rows of the piece' : 'both rows'} fully visible. ${PHOTO_PROTOCOL} ${GLARE_NOTE} For the optional roof photo glare matters most, because the cone slopes face the light. Put the light above the camera (not low in front, or the front cones shadow the back row) and shoot straight on.`,
    ...(banded
      ? [
          '',
          `The black and white bands on every nub let the app correct lighting nub by nub (gradients, soft shadows, glare), so a slightly uneven light is fine; a hard shadow edge across a nub is flagged and that nub falls back to the row references.`,
          '',
          `The plate is printed as one object of separate parts with 20 top and bottom shell layers (object and part settings), so the bands print solid in their own filament. Do not change those settings.`,
        ]
      : []),
    '',
    `In the app ${pieces.length > 1 ? 'load the photo of each piece in its own slot and click ' : 'click '}the first and last nub of ${pieces
      .map((pc) => {
        const rows = plan.rowLens
          .map((len, r) => {
            const start = plan.rowLens.slice(0, r).reduce((x, y) => x + y, 0);
            return {
              r,
              text: oneRow
                ? `#${start + 1} and #${start + len}`
                : `row ${r - pc.firstRow + 1} (#${start + 1} and #${start + len})`,
            };
          })
          .filter((x) => x.r >= pc.firstRow && x.r < pc.firstRow + pc.rows)
          .map((x) => x.text)
          .join(', then of ');
        return pieces.length > 1
          ? `piece ${pieces.indexOf(pc) + 1}: ${rows}`
          : rows;
      })
      .join('; ')}; the others are interpolated. ${banded ? `Click the middle of the COLOR wall: above the white band and below the cone (the app then places the black, white and colour sample boxes itself; drag a marker if a box is off).` : 'Click the middle of the vertical wall, below the cone.'}`,
    '',
    `Optional roof photo: take a second photo of the whole plate (of each piece) from about 45 degrees above the front (same lighting, ${oneRow ? 'the whole piece' : 'both rows'} in frame) and click the first and last nub of each row again, this time on the camera-facing slope of the cone. It lets the app learn how sloped surfaces (roofs) really print compared with walls. Without it roofs are treated like walls.`,
    '',
    `| # | ${pieces.length > 1 ? 'Piece, row, col' : 'Row, col'} | Recipe | Filament slot | Predicted hex |`,
    '|---|---|---|---|---|',
  ];
  for (const n of plan.nubs) {
    const slot =
      n.recipe.slots.length > 1
        ? `${n.slot} (mix ${n.recipe.slots.map((s) => slotLabel(s)).join('+')})`
        : String(n.slot);
    lines.push(
      `| ${n.index + 1} | ${pieces.length > 1 ? `${pieces.findIndex((pc) => n.row >= pc.firstRow && n.row < pc.firstRow + pc.rows) + 1}, ${n.row - pieces.find((pc) => n.row >= pc.firstRow && n.row < pc.firstRow + pc.rows)!.firstRow + 1}` : n.row + 1}, ${n.col + 1} | ${n.label} | ${slot} | ${n.hex} |`,
    );
  }
  lines.push(
    '',
    `Plate: ${plan.width.toFixed(0)} x ${plan.depth.toFixed(0)} mm, ${plan.nubs.length} nubs.`,
    '',
  );
  return lines.join('\n');
}
