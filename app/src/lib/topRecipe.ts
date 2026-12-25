// The flat-top values S is chosen from (optimizer.topRecipeFor). The shipped table's column is pre-baked
// (`assets/generic_top_lin.json`, generator and drift test in `tests/unit/topColumn.test.ts`, bake in
// `topColumnBake.ts`). Any other table with a model behind it (a calibration, or a custom set's estimate) gets the
// values of the candidates of the recipes asked for, computed from that model in workers and kept per model, so stored
// projects and tables need no new data. A table with no model gets no top recipe: its faces keep the wall recipe.
// The preview's values at 30 and 60 degrees of such a table are computed the same way (`ensureSlopes`).
import type { RGB } from './color';
import { flatTopColour } from './flatTopColour';
import { slopePair, type SlopeJob } from './slopePair';
import {
  computedSlopes,
  shippedTopColumn,
  slopeKey,
  tableFlatModel,
  type SlopePair,
  type TopColumnAsset,
} from './flatTopPreview';
import {
  isDefaultTable,
  recipeKey,
  installedTopColumn,
  setTopColumn,
  table,
  topMissing,
  topRecipeFor,
  topValuesChanged,
  type FlatSide,
} from './optimizer';
import TopWorker from './topColumn.worker?worker&inline';
import type { ModelV2 } from './lightmodel/v2/types';
import type { Recipe } from './types';
import { defaultWorkerCount, runWorkerOnce } from './workers';

export { shippedTopColumn, type TopColumnAsset };

/** Values by model object, so a re-baked table of the same calibration computes nothing again. */
const cache = new WeakMap<object, Map<string, RGB | null>>();

async function compute(
  model: ModelV2,
  recipes: Recipe[],
): Promise<(RGB | null)[]> {
  if (typeof Worker === 'undefined')
    return recipes.map((r) => flatTopColour(model, r) ?? null);
  const n = Math.min(defaultWorkerCount(), recipes.length);
  // striped, so that every worker gets recipes of every component count
  const parts = await Promise.all(
    Array.from({ length: n }, (_, k) =>
      runWorkerOnce<(RGB | null)[]>(new TopWorker(), {
        model,
        recipes: recipes.filter((_, i) => i % n === k),
      }),
    ),
  );
  return recipes.map((_, i) => parts[i % n][Math.floor(i / n)]);
}

async function fill(recipes: readonly Recipe[]): Promise<void> {
  if (isDefaultTable()) {
    if (!installedTopColumn()) setTopColumn(shippedTopColumn());
    return;
  }
  const m = tableFlatModel();
  if (!m) return;
  let known = cache.get(m.source);
  if (!known) cache.set(m.source, (known = new Map()));
  const wanted = new Map<string, Recipe>();
  for (const r of recipes)
    for (const c of topMissing(r)) wanted.set(recipeKey(c), c);
  if (!wanted.size) return;
  const todo = [...wanted].filter(([k]) => !known.has(k));
  if (todo.length) {
    const t = table;
    const values = await compute(
      m.model(),
      todo.map(([, r]) => r),
    );
    todo.forEach(([k], i) => known.set(k, values[i]));
    // another table took over meanwhile: its own request fills it
    if (table !== t) return;
  }
  setTopColumn(new Map(known));
}

let queue: Promise<void> = Promise.resolve();
/**
 * Resolves once S of each of `recipes` can be chosen on the active table (or cannot be at all). Calls run one after
 * another, so each value is computed once; a failed computation leaves faces in the wall recipe.
 */
export function ensureTopRecipes(recipes: readonly Recipe[]): Promise<void> {
  queue = queue
    .then(() => fill(recipes))
    .catch((e) => console.warn('top recipes not available', e));
  return queue;
}

async function computePairs(
  model: ModelV2,
  jobs: SlopeJob[],
): Promise<SlopePair[]> {
  if (typeof Worker === 'undefined')
    return jobs.map((j) => slopePair(model, j));
  const n = Math.min(defaultWorkerCount(), jobs.length);
  const parts = await Promise.all(
    Array.from({ length: n }, (_, k) =>
      runWorkerOnce<SlopePair[]>(new TopWorker(), {
        model,
        slopes: jobs.filter((_, i) => i % n === k),
      }),
    ),
  );
  return jobs.map((_, i) => parts[i % n][Math.floor(i / n)]);
}

async function fillSlopes(recipes: readonly Recipe[]): Promise<void> {
  // the shipped table has its values prebaked
  if (isDefaultTable()) return;
  const m = tableFlatModel();
  if (!m) return;
  let known = computedSlopes.get(m.source);
  if (!known) computedSlopes.set(m.source, (known = new Map()));
  const wanted = new Map<string, SlopeJob>();
  const want = (recipe: Recipe, side: FlatSide) => {
    const k = slopeKey(recipe, side);
    if (!known.has(k)) wanted.set(k, { recipe, side });
  };
  for (const r of recipes) {
    want(r, 'top');
    want(r, 'under');
    const s = topRecipeFor(r)?.recipe;
    if (s) want(s, 'top');
  }
  if (!wanted.size) return;
  const values = await computePairs(m.model(), [...wanted.values()]);
  [...wanted.keys()].forEach((k, i) => known.set(k, values[i]));
  topValuesChanged();
}

let slopeQueue: Promise<void> = Promise.resolve();
/**
 * The preview's values at 30 and 60 degrees of `recipes` and their top recipes (call after `ensureTopRecipes`).
 * Its own queue: nothing but the preview waits for it.
 */
export function ensureSlopes(recipes: readonly Recipe[]): Promise<void> {
  slopeQueue = slopeQueue
    .then(() => fillSlopes(recipes))
    .catch((e) => console.warn('slope colours not available', e));
  return slopeQueue;
}
