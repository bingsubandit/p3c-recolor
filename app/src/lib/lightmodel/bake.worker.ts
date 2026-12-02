/// <reference lib="webworker" />
import { bakeRecipes, type BakeOptions, type RecipeSpec } from './bakeCore';
import type { Model, Recipe } from './model';

export interface BakeJob {
  id: number;
  model: Model;
  specs: RecipeSpec[];
  opts: BakeOptions;
}
export interface BakeJobResult {
  id: number;
  recipes: Recipe[];
}

self.onmessage = (e: MessageEvent<BakeJob>) => {
  const { id, model, specs, opts } = e.data;
  const recipes = bakeRecipes(model, specs, opts);
  self.postMessage({ id, recipes } satisfies BakeJobResult);
};
