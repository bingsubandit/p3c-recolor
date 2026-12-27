// The preview's flat tops and slope values of the table in effect (flatTopColour.ts is the model).
import * as Cal from './calibration/store';
import type { RGB } from './color';
import type { Recipe } from './types';
import { flatTopColour } from './flatTopColour';
import { bakeModelV2 } from './lightmodel/bakeCoreV2';
import type { ModelV2 } from './lightmodel/v2/types';
import {
  recipeKey,
  setFlatTopSource,
  table,
  type FlatSide,
  type FlatTopSource,
  type LowSource,
  type SlopeSource,
  type Table,
} from './optimizer';
import { currentShipped, shippedOf, type Shipped } from './shippedTables';
import { flatTopModel } from './topColumnBake';

export { flatGeometry, flatTopColour } from './flatTopColour';
export type { SlopeColumnAsset, TopColumnAsset } from './shippedTables';

const columnOf = (s: Shipped, lin: number[][]): Map<string, RGB> =>
  new Map(
    s.table.recipes.map((r, i) => [
      recipeKey({ slots: r.c, ratios: r.r }),
      lin[i] as RGB,
    ]),
  );

/** The pre-baked column of a shipped table, keyed like the optimizer (`recipeKey`). */
export function shippedTopColumn(
  s: Shipped = currentShipped(),
): Map<string, RGB> | null {
  const a = s.top;
  return a.table === s.table.version &&
    a.top_lin.length === s.table.recipes.length
    ? columnOf(s, a.top_lin)
    : null;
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

const topColumns = new WeakMap<Table, Map<string, RGB> | null>();
const underColumns = new WeakMap<Table, Map<string, RGB>>();

/**
 * A flat face of the table in effect: the shipped table's pre-baked column, else computed from the model the active
 * calibration's table was baked from (an estimate of a custom set is stored as such a calibration). A table with no
 * model behind it (the linear-mix table shown while the estimate is computed) keeps its own 10 deg column.
 */
export const previewFlatTop: FlatTopSource = (recipe, side) => {
  const shipped = shippedOf(table);
  if (shipped) {
    if (side === 'under') {
      let u = underColumns.get(table);
      if (!u) underColumns.set(table, (u = shippedUnderColumn(shipped)));
      return u.get(recipeKey(recipe));
    }
    let t = topColumns.get(table);
    if (t === undefined) topColumns.set(table, (t = shippedTopColumn(shipped)));
    return t?.get(recipeKey(recipe));
  }
  const m = tableFlatModel();
  return m && flatTopColour(m.model(), recipe, undefined, side);
};

/** The pre-baked underside column of a shipped table (generator and drift test: tests/unit/flatTopPreview.test.ts). */
function shippedUnderColumn(s: Shipped): Map<string, RGB> {
  return s.under.table === s.table.version
    ? columnOf(s, s.under.under_lin)
    : new Map();
}

export type SlopePair = readonly [RGB, RGB];

/** Values computed for tables without a shipped column (topRecipe.ensureSlopes), by model object. */
export const computedSlopes = new WeakMap<object, Map<string, SlopePair>>();
export const slopeKey = (recipe: Recipe, side: FlatSide): string =>
  side + ':' + recipeKey(recipe);

const slopeMaps = new WeakMap<Table, Map<string, SlopePair>>();
function shippedSlopes(s: Shipped): Map<string, SlopePair> {
  let out = slopeMaps.get(s.table);
  if (out) return out;
  slopeMaps.set(s.table, (out = new Map()));
  if (s.slopes.table !== s.table.version) return out;
  for (const [i, r] of s.table.recipes.entries()) {
    const recipe = { slots: r.c, ratios: r.r };
    for (const side of ['top', 'under'] as const)
      out.set(
        slopeKey(recipe, side),
        s.slopes[side][i] as unknown as SlopePair,
      );
  }
  return out;
}

/** The values at 30 and 60 degrees the bands' mixes are chosen from (`optimizer.setSlopeColumn`): the face-up pairs. */
export function slopeColumnOf(
  pairs: ReadonlyMap<string, SlopePair>,
): Map<string, SlopePair> {
  const prefix = 'top:' satisfies `${FlatSide}:`;
  const out = new Map<string, SlopePair>();
  for (const [k, v] of pairs)
    if (k.startsWith(prefix)) out.set(k.slice(prefix.length), v);
  return out;
}

/** The column of a shipped table, from its pre-baked slope values. */
export const shippedSlopeColumn = (
  s: Shipped = currentShipped(),
): Map<string, SlopePair> => slopeColumnOf(shippedSlopes(s));

const lowMaps = new WeakMap<Table, Map<string, RGB>>();
function shippedLows(s: Shipped): Map<string, RGB> {
  let out = lowMaps.get(s.table);
  if (out) return out;
  lowMaps.set(s.table, (out = new Map()));
  if (s.slopes.table !== s.table.version) return out;
  for (const [i, r] of s.table.recipes.entries()) {
    const recipe = { slots: r.c, ratios: r.r };
    const top = s.slopes.top_low?.[i],
      under = s.slopes.under_low?.[i];
    if (top) out.set(slopeKey(recipe, 'top'), top as RGB);
    if (under) out.set(slopeKey(recipe, 'under'), under as RGB);
  }
  return out;
}

/** Values at 15 degrees computed for tables without a shipped column, by model object. */
export const computedLows = new WeakMap<object, Map<string, RGB>>();

export const previewSlopes: SlopeSource = (recipe, side) => {
  const shipped = shippedOf(table);
  if (shipped) return shippedSlopes(shipped).get(slopeKey(recipe, side));
  const m = tableFlatModel();
  return m && computedSlopes.get(m.source)?.get(slopeKey(recipe, side));
};

export const previewLows: LowSource = (recipe, side) => {
  const shipped = shippedOf(table);
  if (shipped) return shippedLows(shipped).get(slopeKey(recipe, side));
  const m = tableFlatModel();
  return m && computedLows.get(m.source)?.get(slopeKey(recipe, side));
};

export function installFlatTop(): () => void {
  setFlatTopSource(previewFlatTop, previewSlopes, previewLows);
  return () => setFlatTopSource(null);
}
