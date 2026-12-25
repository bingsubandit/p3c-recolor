/// <reference lib="webworker" />
import { flatTopColour } from './flatTopColour';
import type { ModelV2 } from './lightmodel/v2/types';
import type { Recipe } from './types';

self.onmessage = (e: MessageEvent<{ model: ModelV2; recipes: Recipe[] }>) => {
  const { model, recipes } = e.data;
  self.postMessage(recipes.map((r) => flatTopColour(model, r) ?? null));
};
