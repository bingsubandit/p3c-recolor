// The preview's flat tops: adding-doubling of the recipe as exported (ascending slot upward, so the highest slot on
// top) in the printed top shell, over the model's own print geometry. The same prediction as the registered R tiles of
// the flat top print (calibration/tops/flatOptics.ts), with a real top's geometry in place of the tile's.
//
// Undersides: the same layer model with each layer's sub-layers in the reverse order (seen from below, the lowest
// slot is outermost) and the bottom shell in place of the top shell, over the same cavity. UNVALIDATED: no print has
// measured an underside. Both shell depths are those of the default process (5 top, 3 bottom layers of 0.2 mm).
import under from '../assets/generic_under_lin.json';
import * as Cal from './calibration/store';
import type { RGB } from './color';
import {
  bakeGeometry,
  DEFAULT_BOTTOM_SHELL_LAYERS,
} from './lightmodel/v2/backing';
import { adPredict } from './lightmodel/v2/hybrid';
import type { ModelV2, ObsGeometry, RecipeRef } from './lightmodel/v2/types';
import { bakeModelV2 } from './lightmodel/bakeCoreV2';
import {
  isDefaultTable,
  recipeKey,
  defaultTable,
  setFlatTopSource,
  table,
  type FlatSide,
  type FlatTopSource,
} from './optimizer';
import { flatTopModel } from './topColumnBake';
import { shippedTopColumn as shipped } from './topRecipe';
import type { Recipe } from './types';

const ref = (r: Recipe, side: FlatSide = 'top'): RecipeRef => ({
  comps: r.slots.map((s) => s - 1),
  ratios: r.ratios,
  ...(side === 'under' ? { fromBelow: true } : {}),
});

/** The geometry of a flat face seen from above ('top') or from below ('under'). */
export function flatGeometry(
  model: ModelV2,
  recipe: Recipe,
  side: FlatSide,
): ObsGeometry {
  const g = bakeGeometry(model, ref(recipe, side), 'top');
  return side === 'under'
    ? { ...g, depth: DEFAULT_BOTTOM_SHELL_LAYERS * model.layer }
    : g;
}

/** Linear sRGB of a flat face on the model scale; undefined when adding-doubling is not exact for the stack. */
export function flatTopColour(
  model: ModelV2,
  recipe: Recipe,
  geometry?: ObsGeometry,
  side: FlatSide = 'top',
): RGB | undefined {
  const a = adPredict(
    model,
    ref(recipe, side),
    geometry ?? flatGeometry(model, recipe, side),
  );
  return a.exact ? a.value : undefined;
}

let column: Map<string, RGB> | null | undefined;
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
    if (column === undefined) column = shipped();
    return column?.get(recipeKey(recipe));
  }
  const c = Cal.currentCalibration();
  if (!c || c.table !== table) return undefined;
  return flatTopColour(
    c.modelV2 ? bakeModelV2(c.modelV2) : flatTopModel(c.model),
    recipe,
    undefined,
    side,
  );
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
