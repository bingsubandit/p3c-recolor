// The layer model of one flat face (adding-doubling of the recipe as exported, ascending slot upward, so the highest
// slot on top) in the printed top shell over the model's own print geometry: the same prediction as the registered R
// tiles of the flat top print (calibration/tops/flatOptics.ts), with a real top's geometry in place of the tile's.
//
// Undersides: the same layer model with each layer's sub-layers in the reverse order (seen from below, the lowest
// slot is outermost) and the bottom shell in place of the top shell, over the same cavity. UNVALIDATED: no print has
// measured an underside. Both shell depths are those of the default process (5 top, 3 bottom layers of 0.2 mm).
import type { RGB } from './color';
import {
  MC_TARGET_DE00,
  mcSdDE00,
  photonsFor,
} from './lightmodel/photonBudget';
import {
  bakeGeometry,
  DEFAULT_BOTTOM_SHELL_LAYERS,
  DEFAULT_TOP_SHELL_LAYERS,
} from './lightmodel/v2/backing';
import { adPredict } from './lightmodel/v2/hybrid';
import { predictObs } from './lightmodel/v2/predict';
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

/** Angles (deg from horizontal) of the engine knots between the flat face (0) and the wall (90). */
export const SLOPE_ANGLES = [30, 60] as const;

/**
 * A sloped face as sliced: a staircase of treads w = layer / tan(angle) wide. Behind the visible step lie its own
 * perimeters (depth D, at least one tread) and one further tread per further shell layer, N = the top shell seen from
 * above, the bottom shell seen from below: depth across = max(w, D) + (N - 1) w.
 */
export function staircaseGeometry(
  model: ModelV2,
  recipe: Recipe,
  side: FlatSide,
  angle: number,
): ObsGeometry {
  const w = model.layer / Math.tan((angle * Math.PI) / 180);
  const n =
    side === 'under' ? DEFAULT_BOTTOM_SHELL_LAYERS : DEFAULT_TOP_SHELL_LAYERS;
  const g = bakeGeometry(model, ref(recipe, side), angle);
  return { ...g, depth: Math.max(w, g.depth) + (n - 1) * w };
}

/** Photons of the run that measures a prediction's noise. */
const PILOT_PHOTONS = 4000;

/**
 * Linear sRGB of a sloped face on the model scale, by Monte Carlo with the photons that bring its sd to
 * `MC_TARGET_DE00` (lightmodel/photonBudget.ts).
 */
export function slopeColour(
  model: ModelV2,
  recipe: Recipe,
  side: FlatSide,
  angle: number,
  seed = 7,
  /** a fixed photon count in place of the planned one (end-to-end runs, `?calphotons`) */
  fixed?: number,
): RGB {
  const geometry = staircaseGeometry(model, recipe, side, angle);
  const run = (photons: number) =>
    predictObs(model, ref(recipe, side), geometry, { photons, seed });
  if (fixed) return run(fixed).value;
  const pilot = run(PILOT_PHOTONS);
  const n = photonsFor(
    mcSdDE00(pilot.value, pilot.variance!),
    PILOT_PHOTONS,
    MC_TARGET_DE00,
  );
  return n > PILOT_PHOTONS ? run(n).value : pilot.value;
}
