// One face's values at the two slope angles (worker-safe).
import type { RGB } from './color';
import { LOW_SLOPE_ANGLE, SLOPE_ANGLES, slopeColour } from './flatTopColour';
import type { SlopePair } from './flatTopPreview';
import type { ModelV2 } from './lightmodel/v2/types';
import type { FlatSide } from './optimizer';
import type { Recipe } from './types';

export interface SlopeJob {
  recipe: Recipe;
  side: FlatSide;
  /** `?calphotons` (debug.ts); absent: planned for accuracy */
  photons?: number;
}

/** Version of the values `slopePair` gives: saved ones of another version are computed again (slopeStore.test). */
export const SLOPE_VERSION = 1;

export const slopePair = (model: ModelV2, j: SlopeJob): SlopePair => {
  const at = (angle: number) =>
    slopeColour(model, j.recipe, j.side, angle, undefined, j.photons);
  return [at(SLOPE_ANGLES[0]), at(SLOPE_ANGLES[1])];
};

/** The value at the knot below 30 degrees. */
export const slopeLow = (model: ModelV2, j: SlopeJob): RGB =>
  slopeColour(
    model,
    j.recipe,
    j.side,
    LOW_SLOPE_ANGLE,
    undefined,
    j.photons,
  );
