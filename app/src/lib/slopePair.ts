// One face's values at the two slope angles (worker-safe).
import { SLOPE_ANGLES, slopeColour } from './flatTopColour';
import type { SlopePair } from './flatTopPreview';
import type { ModelV2 } from './lightmodel/v2/types';
import type { FlatSide } from './optimizer';
import type { Recipe } from './types';

export interface SlopeJob {
  recipe: Recipe;
  side: FlatSide;
}

export const slopePair = (model: ModelV2, j: SlopeJob): SlopePair => [
  slopeColour(model, j.recipe, j.side, SLOPE_ANGLES[0]),
  slopeColour(model, j.recipe, j.side, SLOPE_ANGLES[1]),
];
