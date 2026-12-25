// The preview's flat tops: adding-doubling of the recipe as exported (ascending slot upward, so the highest slot on
// top) in the printed top shell, over the model's own print geometry. The same prediction as the registered R tiles of
// the flat top print (calibration/tops/flatOptics.ts), with a real top's geometry in place of the tile's.
import * as Cal from './calibration/store';
import type { RGB } from './color';
import { bakeGeometry } from './lightmodel/v2/backing';
import { adPredict } from './lightmodel/v2/hybrid';
import type { ModelV2, ObsGeometry, RecipeRef } from './lightmodel/v2/types';
import { bakeModelV2 } from './lightmodel/bakeCoreV2';
import {
  isDefaultTable,
  recipeKey,
  setFlatTopSource,
  table,
  type FlatTopSource,
} from './optimizer';
import { flatTopModel } from './topColumnBake';
import { shippedTopColumn as shipped } from './topRecipe';
import type { Recipe } from './types';

const ref = (r: Recipe): RecipeRef => ({
  comps: r.slots.map((s) => s - 1),
  ratios: r.ratios,
});

/** Linear sRGB of a flat top on the model scale; undefined when adding-doubling is not exact for the stack. */
export function flatTopColour(
  model: ModelV2,
  recipe: Recipe,
  geometry: ObsGeometry = bakeGeometry(model, ref(recipe), 'top'),
): RGB | undefined {
  const a = adPredict(model, ref(recipe), geometry);
  return a.exact ? a.value : undefined;
}

let column: Map<string, RGB> | null | undefined;

/**
 * The flat top of the table in effect: the shipped table's pre-baked column, else computed from the model the active
 * calibration's table was baked from (an estimate of a custom set is stored as such a calibration). A table with no
 * model behind it (the linear-mix table shown while the estimate is computed) keeps its own 10 deg column.
 */
export const previewFlatTop: FlatTopSource = (recipe) => {
  if (isDefaultTable()) {
    if (column === undefined) column = shipped();
    return column?.get(recipeKey(recipe));
  }
  const c = Cal.currentCalibration();
  if (!c || c.table !== table) return undefined;
  return flatTopColour(
    c.modelV2 ? bakeModelV2(c.modelV2) : flatTopModel(c.model),
    recipe,
  );
};

export function installFlatTop(): () => void {
  setFlatTopSource(previewFlatTop);
  return () => setFlatTopSource(null);
}
