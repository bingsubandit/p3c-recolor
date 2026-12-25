/// <reference lib="webworker" />
import { flatTopColour } from './flatTopColour';
import type { ModelV2 } from './lightmodel/v2/types';
import { slopePair, type SlopeJob } from './slopePair';
import type { Recipe } from './types';

self.onmessage = (
  e: MessageEvent<{
    model: ModelV2;
    recipes?: Recipe[];
    slopes?: SlopeJob[];
  }>,
) => {
  const { model, recipes, slopes } = e.data;
  if (!slopes) {
    self.postMessage(recipes!.map((r) => flatTopColour(model, r) ?? null));
    return;
  }
  // one message per job (the progress of a long bake), then the values
  const result = slopes.map((j) => {
    const pair = slopePair(model, j);
    self.postMessage({ done: 1 });
    return pair;
  });
  self.postMessage({ result });
};
