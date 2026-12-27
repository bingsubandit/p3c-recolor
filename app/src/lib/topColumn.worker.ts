/// <reference lib="webworker" />
import { flatTopColour } from './flatTopColour';
import type { ModelV2 } from './lightmodel/v2/types';
import { slopeLow, slopePair, type SlopeJob } from './slopePair';
import type { Recipe } from './types';

/** The model is sent with the first job of each model and kept. */
let model: ModelV2;

self.onmessage = (
  e: MessageEvent<{
    model?: ModelV2;
    recipe?: Recipe;
    slope?: SlopeJob;
    low?: SlopeJob;
  }>,
) => {
  model = e.data.model ?? model;
  const { recipe, slope, low } = e.data;
  self.postMessage(
    slope
      ? slopePair(model, slope)
      : low
        ? slopeLow(model, low)
        : (flatTopColour(model, recipe!) ?? null),
  );
};
