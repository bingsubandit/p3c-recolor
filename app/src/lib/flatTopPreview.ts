// The preview's flat tops of the table in effect (flatTopColour.ts is the layer model).
import column from '../assets/generic_top_lin.json';
import under from '../assets/generic_under_lin.json';
import * as Cal from './calibration/store';
import type { RGB } from './color';
import { flatTopColour } from './flatTopColour';
import { bakeModelV2 } from './lightmodel/bakeCoreV2';
import type { ModelV2 } from './lightmodel/v2/types';
import {
  isDefaultTable,
  recipeKey,
  defaultTable,
  setFlatTopSource,
  table,
  type FlatTopSource,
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

export function installFlatTop(): () => void {
  setFlatTopSource(previewFlatTop);
  return () => setFlatTopSource(null);
}
