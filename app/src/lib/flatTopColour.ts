// The layer model of one flat face (adding-doubling of the recipe as exported, ascending slot upward, so the highest
// slot on top) in the printed top shell over the model's own print geometry: the same prediction as the registered R
// tiles of the flat top print (calibration/tops/flatOptics.ts), with a real top's geometry in place of the tile's.
//
// Undersides: the same layer model with each layer's sub-layers in the reverse order (seen from below, the lowest
// slot is outermost) and the bottom shell in place of the top shell, over the same cavity. UNVALIDATED: no print has
// measured an underside. Both shell depths are those of the default process (5 top, 3 bottom layers of 0.2 mm).
import type { RGB } from './color';
import {
  bakeGeometry,
  DEFAULT_BOTTOM_SHELL_LAYERS,
} from './lightmodel/v2/backing';
import { adPredict } from './lightmodel/v2/hybrid';
import type { ModelV2, ObsGeometry, RecipeRef } from './lightmodel/v2/types';
import type { FlatSide } from './optimizer';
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
