// The values the top mix S (optimizer.topRecipeFor, seen flat) and the middle mix M (optimizer.midRecipeFor, at 45
// degrees) are chosen from. The shipped table's are pre-baked (`assets/generic_top_lin.json`, generator and drift test
// in `tests/unit/topColumn.test.ts`, bake in `topColumnBake.ts`; `assets/generic_slope_lin.json` for 45 degrees). Any
// other table with a model behind it (a calibration, or a custom set's estimate) gets the values of the candidates of
// the recipes asked for, computed from that model in workers and kept per model, so stored projects and tables need no
// new data. A table with no model gets neither mix: its faces keep the wall recipe. The preview's values at 30 and 60
// degrees of such a table are computed the same way (`ensureSlopes`).
import type { RGB } from './color';
import { flatTopColour } from './flatTopColour';
import { slopePair, type SlopeJob } from './slopePair';
import { loadSlopes, saveSlopes, slopeFingerprint } from './slopeStore';
import * as Cal from './calibration/store';
import { calPhotonsOverride } from './debug';
import {
  computedSlopes,
  midColumnOf,
  shippedMidColumn,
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
  installedMidColumn,
  midMissing,
  midRecipeFor,
  setMidColumn,
  setTopColumn,
  subscribeTable,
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

async function fillTop(recipes: readonly Recipe[]): Promise<void> {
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

let progress = 0;
let baking = false;
const progressListeners = new Set<() => void>();
function setProgress(v: number, on: boolean): void {
  progress = v;
  baking = on;
  for (const l of progressListeners) l();
}
/** The share of the running bake of the middle mix's values that is done (with `useSyncExternalStore`). */
export const getBakeProgress = (): number => progress;
/** True while that bake runs. */
export const getBakeRunning = (): boolean => baking;
export function subscribeBakeProgress(fn: () => void): () => void {
  progressListeners.add(fn);
  return () => progressListeners.delete(fn);
}

/** False while an export of `recipes` would have to wait for `ensureTopRecipes`. */
export const topRecipesReady = (recipes: readonly Recipe[]): boolean =>
  isDefaultTable() ||
  !tableFlatModel() ||
  recipes.every((r) => midRecipeFor(r) !== undefined);

/** The values at 30 and 60 degrees of the active table's model, with those saved for this model before. */
interface Known {
  pairs: Map<string, SlopePair>;
  slot: string;
  fingerprint: string;
}
const restored = new WeakMap<object, Promise<Known>>();

function knownOf(m: {
  source: object;
  model: () => ModelV2;
}): Promise<Known> {
  let p = restored.get(m.source);
  if (!p) {
    let pairs = computedSlopes.get(m.source);
    if (!pairs) computedSlopes.set(m.source, (pairs = new Map()));
    const slot = Cal.getActiveKey();
    const fingerprint = slopeFingerprint(m.model(), calPhotonsOverride());
    const into = pairs;
    p = loadSlopes(slot, fingerprint).then((saved) => {
      for (const [k, v] of saved) if (!into.has(k)) into.set(k, v);
      return { pairs: into, slot, fingerprint };
    });
    restored.set(m.source, p);
  }
  return p;
}

/**
 * M's candidates are all searched, colour by colour (the fewest missing first), so that each colour has its M, and
 * is saved, as soon as its own candidates are done.
 */
async function fillMid(recipes: readonly Recipe[]): Promise<void> {
  if (isDefaultTable()) {
    if (!installedMidColumn()) setMidColumn(shippedMidColumn());
    return;
  }
  const m = tableFlatModel();
  if (!m) return;
  const t = table;
  const known = await knownOf(m);
  if (table !== t) return;
  const { pairs } = known;
  const colours = recipes
    .map((r) => midMissing(r))
    .filter((c) => c.length)
    .sort((a, b) => a.length - b.length)
    .map((c) => c.map((recipe): SlopeJob => ({ recipe, side: 'top' })));
  const key = (j: SlopeJob) => slopeKey(j.recipe, j.side);
  const total = new Set(
    colours.flatMap((jobs) => jobs.map(key).filter((k) => !pairs.has(k))),
  ).size;
  // saved values of an earlier visit complete their colours at once
  if (colours.length) setMidColumn(midColumnOf(pairs));
  if (!total) return;
  let done = 0;
  setProgress(0, true);
  // a long bake of a table that another one replaces stops, so that it does not slow the new table's own bake
  const stop = new AbortController();
  const unsubscribe = subscribeTable(() => {
    if (table !== t) stop.abort();
  });
  try {
    for (const jobs of colours) {
      const todo = jobs.filter((j) => !pairs.has(key(j)));
      if (!todo.length) continue;
      const values = await computePairs(
        m.model(),
        todo,
        () => setProgress(++done / total, true),
        stop.signal,
      );
      todo.forEach((j, i) => pairs.set(key(j), values[i]));
      await saveSlopes(known.slot, known.fingerprint, pairs);
      if (table !== t) return;
      setMidColumn(midColumnOf(pairs));
    }
  } catch (e) {
    if (!stop.signal.aborted) throw e;
  } finally {
    unsubscribe();
    setProgress(0, false);
  }
}

/** S and the preview's slope values: quick, and never behind the bake of M's candidates. */
let queue: Promise<void> = Promise.resolve();
function quick(recipes: readonly Recipe[]): Promise<void> {
  queue = queue
    .then(async () => {
      await fillTop(recipes);
      await fillSlopes(recipes);
    })
    .catch((e) => console.warn('top recipes not available', e));
  return queue;
}

let midQueue: Promise<void> = Promise.resolve();
/**
 * Resolves once S and M of each of `recipes` can be chosen on the active table (or cannot be at all). Calls run one
 * after another, so each value is computed once; a failed computation leaves the faces concerned in the wall recipe.
 */
export function ensureTopRecipes(recipes: readonly Recipe[]): Promise<void> {
  const first = quick(recipes);
  midQueue = midQueue
    .then(async () => {
      await first;
      await fillMid(recipes);
    })
    .catch((e) => console.warn('middle mixes not available', e));
  return midQueue;
}

type SlopeMessage = { done: 1 } | { result: SlopePair[] };

async function computePairs(
  model: ModelV2,
  jobs: SlopeJob[],
  onDone?: () => void,
  signal?: AbortSignal,
): Promise<SlopePair[]> {
  const photons = calPhotonsOverride();
  if (photons) jobs = jobs.map((j) => ({ ...j, photons }));
  if (typeof Worker === 'undefined')
    return jobs.map((j) => slopePair(model, j));
  const n = Math.min(defaultWorkerCount(), jobs.length);
  const parts = await Promise.all(
    Array.from({ length: n }, (_, k) =>
      runWorkerOnce<SlopePair[], SlopeMessage>(
        new TopWorker(),
        { model, slopes: jobs.filter((_, i) => i % n === k) },
        {
          signal,
          onMessage: (m) => {
            if ('result' in m) return { value: m.result };
            onDone?.();
          },
        },
      ),
    ),
  );
  return jobs.map((_, i) => parts[i % n][Math.floor(i / n)]);
}

async function fillSlopes(recipes: readonly Recipe[]): Promise<void> {
  // the shipped table has its values prebaked
  if (isDefaultTable()) return;
  const m = tableFlatModel();
  if (!m) return;
  const known = (await knownOf(m)).pairs;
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

/** The preview's values at 30 and 60 degrees of `recipes` and their top recipes. */
export const ensureSlopes = (recipes: readonly Recipe[]): Promise<void> =>
  quick(recipes);
