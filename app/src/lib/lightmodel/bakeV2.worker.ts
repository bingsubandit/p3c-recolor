/// <reference lib="webworker" />
import type { BakeOptions, RecipeSpec } from './bakeCore';
import { bakeRecipesV2 } from './bakeCoreV2';
import type { Recipe } from './model';
import type { ModelV2 } from './v2/types';

export interface BakeJobV2 {
  id: number;
  model: ModelV2;
  specs: RecipeSpec[];
  opts: BakeOptions;
}
export interface BakeJobV2Result {
  id: number;
  recipes: Recipe[];
}

self.onmessage = (e: MessageEvent<BakeJobV2>) => {
  const { id, model, specs, opts } = e.data;
  const recipes = bakeRecipesV2(model, specs, opts);
  self.postMessage({ id, recipes } satisfies BakeJobV2Result);
};
