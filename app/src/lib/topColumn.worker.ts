/// <reference lib="webworker" />
import { flatTopColour } from './flatTopColour';
import type { ModelV2 } from './lightmodel/v2/types';
import { slopePair, type SlopeJob } from './slopePair';
import type { Recipe } from './types';

/** The model is sent with the first job of each model and kept. */
let model: ModelV2;

self.onmessage = (
  e: MessageEvent<{
    model?: ModelV2;
    recipe?: Recipe;
    slope?: SlopeJob;
  }>,
) => {
  model = e.data.model ?? model;
  const { recipe, slope } = e.data;
  self.postMessage(
    slope
      ? slopePair(model, slope)
      : (flatTopColour(model, recipe!) ?? null),
  );
};
