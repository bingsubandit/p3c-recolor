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
  self.postMessage(
    slopes
      ? slopes.map((j) => slopePair(model, j))
      : recipes!.map((r) => flatTopColour(model, r) ?? null),
  );
};
