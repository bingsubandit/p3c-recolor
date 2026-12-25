// The preview's flat tops and slope values of the table in effect (flatTopColour.ts is the model).
import slopes from '../assets/generic_slope_lin.json';
import column from '../assets/generic_top_lin.json';
import under from '../assets/generic_under_lin.json';
import * as Cal from './calibration/store';
import type { RGB } from './color';
import type { Recipe } from './types';
import { flatTopColour, SLOPE_ANGLES } from './flatTopColour';
import { bakeModelV2 } from './lightmodel/bakeCoreV2';
import type { ModelV2 } from './lightmodel/v2/types';
import {
  isDefaultTable,
  MID_ANGLE_DEG,
  recipeKey,
  defaultTable,
  setFlatTopSource,
  table,
  type FlatSide,
  type FlatTopSource,
  type SlopeSource,
} from './optimizer';
import { flatTopModel } from './topColumnBake';

export { flatGeometry, flatTopColour } from './flatTopColour';

export interface TopColumnAsset {
  /** version string of the table the column belongs to */
  table: string;
  /** how the column was made */
  model: string;
  /** `top_lin` per recipe of that table, in table order */
  top_lin: number[][];
}

/** The pre-baked column of the shipped generic table, keyed like the optimizer (`recipeKey`). */
export function shippedTopColumn(): Map<string, RGB> | null {
  const a = column as TopColumnAsset;
  const rs = defaultTable.recipes;
  if (a.table !== defaultTable.version || a.top_lin.length !== rs.length)
    return null;
  return new Map(
    rs.map((r, i) => [
      recipeKey({ slots: r.c, ratios: r.r }),
      a.top_lin[i] as RGB,
    ]),
  );
}

/**
 * The layer model behind the active table, and the object it is cached under: the active calibration's model when the
 * table was baked from it (an estimate of a custom set is stored as such a calibration), else undefined.
 */
export function tableFlatModel():
  { source: object; model: () => ModelV2 } | undefined {
  const c = Cal.currentCalibration();
  if (!c || c.table !== table) return undefined;
  return c.modelV2
    ? { source: c.modelV2, model: () => bakeModelV2(c.modelV2!) }
    : { source: c.model, model: () => flatTopModel(c.model) };
}

let topColumn: Map<string, RGB> | null | undefined;
let underColumn: Map<string, RGB> | undefined;

/**
 * A flat face of the table in effect: the shipped table's pre-baked column, else computed from the model the active
 * calibration's table was baked from (an estimate of a custom set is stored as such a calibration). A table with no
 * model behind it (the linear-mix table shown while the estimate is computed) keeps its own 10 deg column.
 */
export const previewFlatTop: FlatTopSource = (recipe, side) => {
  if (isDefaultTable()) {
    if (side === 'under') {
      underColumn ??= shippedUnderColumn();
      return underColumn.get(recipeKey(recipe));
    }
    if (topColumn === undefined) topColumn = shippedTopColumn();
    return topColumn?.get(recipeKey(recipe));
  }
  const m = tableFlatModel();
  return m && flatTopColour(m.model(), recipe, undefined, side);
};

/** The pre-baked underside column of the shipped table (generator and drift test: tests/unit/flatTopPreview.test.ts). */
function shippedUnderColumn(): Map<string, RGB> {
  const a = under as { table: string; under_lin: number[][] };
  if (a.table !== defaultTable.version) return new Map();
  return new Map(
    defaultTable.recipes.map((r, i) => [
      recipeKey({ slots: r.c, ratios: r.r }),
      a.under_lin[i] as RGB,
    ]),
  );
}

export interface SlopeColumnAsset {
  /** version string of the table the values belong to */
  table: string;
  /** how they were made */
  model: string;
  /** per recipe of that table, in table order: linear sRGB at the two slope angles, faces up and faces down */
  top: [number[], number[]][];
  under: [number[], number[]][];
}

export type SlopePair = readonly [RGB, RGB];

/** Values computed for tables without a shipped column (topRecipe.ensureSlopes), by model object. */
export const computedSlopes = new WeakMap<object, Map<string, SlopePair>>();
export const slopeKey = (recipe: Recipe, side: FlatSide): string =>
  side + ':' + recipeKey(recipe);

let shipped: Map<string, SlopePair> | undefined;
function shippedSlopes(): Map<string, SlopePair> {
  const a = slopes as unknown as SlopeColumnAsset;
  const out = new Map<string, SlopePair>();
  if (a.table !== defaultTable.version) return out;
  defaultTable.recipes.forEach((r, i) => {
    const recipe = { slots: r.c, ratios: r.r };
    for (const side of ['top', 'under'] as const)
      out.set(slopeKey(recipe, side), a[side][i] as unknown as SlopePair);
  });
  return out;
}

/**
 * The value at the middle design angle between the two slope values, as the preview interpolates it
 * (optimizer.slopeLin).
 */
const midOf = ([p, q]: SlopePair): RGB => {
  const t =
    (MID_ANGLE_DEG - SLOPE_ANGLES[0]) / (SLOPE_ANGLES[1] - SLOPE_ANGLES[0]);
  return [0, 1, 2].map((c) => p[c] * (1 - t) + q[c] * t) as RGB;
};

/** The middle column (`optimizer.setMidColumn`) of the face-up values among `pairs`, keyed by `slopeKey`. */
export function midColumnOf(
  pairs: ReadonlyMap<string, SlopePair>,
): Map<string, RGB> {
  const prefix = 'top:' satisfies `${FlatSide}:`;
  const out = new Map<string, RGB>();
  for (const [k, v] of pairs)
    if (k.startsWith(prefix)) out.set(k.slice(prefix.length), midOf(v));
  return out;
}

/** The middle column of the shipped table, from its pre-baked slope values. */
export const shippedMidColumn = (): Map<string, RGB> =>
  midColumnOf((shipped ??= shippedSlopes()));

export const previewSlopes: SlopeSource = (recipe, side) => {
  if (isDefaultTable()) {
    shipped ??= shippedSlopes();
    return shipped.get(slopeKey(recipe, side));
  }
  const m = tableFlatModel();
  return m && computedSlopes.get(m.source)?.get(slopeKey(recipe, side));
};

export function installFlatTop(): () => void {
  setFlatTopSource(previewFlatTop, previewSlopes);
  return () => setFlatTopSource(null);
}
