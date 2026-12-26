// The values the top mix S (optimizer.topRecipeFor, seen flat) and the middle mix M (optimizer.midRecipeFor, at 45
// degrees) are chosen from. The shipped table's are pre-baked (`assets/generic_top_lin.json`, generator and drift test
// in `tests/unit/topColumn.test.ts`, bake in `topColumnBake.ts`; `assets/generic_slope_lin.json` for 45 degrees). Any
// other table with a model behind it (a calibration, or a custom set's estimate) gets the values of the candidates of
// the recipes asked for, computed from that model in workers and kept per model, so stored projects and tables need no
// new data. A table with no model gets neither mix: its faces keep the wall recipe. The preview's values at 30 and 60
// degrees of such a table are computed the same way (`ensureSlopes`).
//
// M's search is long, so it runs on demand: only for the colours with a face painted in M as the model lies
// (`midRecipesNeeded`). All computation here is background work: see `unit`.
import type { RGB } from './color';
import { flatTopColour } from './flatTopColour';
import { slopePair, type SlopeJob } from './slopePair';
import { loadSlopes, saveSlopes, slopeFingerprint } from './slopeStore';
import * as Cal from './calibration/store';
import * as Sets from './sets';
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
import { shippedOf } from './shippedTables';
import { TOP_MID } from './topFaceRule';
import TopWorker from './topColumn.worker?worker&inline';
import type { ModelV2 } from './lightmodel/v2/types';
import type { LoadedModel, Recipe } from './types';
import { defaultWorkerCount } from './workers';

export { shippedTopColumn, type TopColumnAsset };

/** Values by model object, so a re-baked table of the same calibration computes nothing again. */
const cache = new WeakMap<object, Map<string, RGB | null>>();

// ---- units of work --------------------------------------------------------------------------------------------
// A unit is one recipe on one worker, short enough that choosing when the next one starts is all the priority this
// needs: in the background one runs at a time, while an export waits `defaultWorkerCount()` of them, and none starts
// during an estimate or while something holds the background (the calibration dialog).

type Work = { recipe: Recipe } | { slope: SlopeJob };

interface FlatModel {
  source: object;
  model: () => ModelV2;
}

interface Unit {
  of: FlatModel;
  work: Work;
  /** false once the table is another: the unit is dropped before it starts */
  wanted: () => boolean;
  /** undefined: dropped */
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

interface Hand {
  worker: Worker;
  /** the model the worker holds */
  source?: object;
}

const waiting: Unit[] = [];
const spare: Hand[] = [];
const models = new WeakMap<object, ModelV2>();
let running = 0;
let urgent = 0;
let holds = 0;
let clients = 0;
let watching = false;

const modelOf = (of: FlatModel): ModelV2 => {
  let m = models.get(of.source);
  if (!m) models.set(of.source, (m = of.model()));
  return m;
};

function compute(u: Unit): Promise<unknown> {
  const model = modelOf(u.of);
  if (typeof Worker === 'undefined')
    return Promise.resolve().then(() =>
      'slope' in u.work
        ? slopePair(model, u.work.slope)
        : (flatTopColour(model, u.work.recipe) ?? null),
    );
  const hand = spare.pop() ?? { worker: new TopWorker() };
  return new Promise((resolve, reject) => {
    hand.worker.onmessage = (e: MessageEvent) => {
      spare.push(hand);
      resolve(e.data);
    };
    hand.worker.onerror = (e) => {
      hand.worker.terminate();
      reject(e.error ?? new Error(e.message));
    };
    hand.worker.postMessage({
      ...u.work,
      ...(hand.source === u.of.source ? {} : { model }),
    });
    hand.source = u.of.source;
  });
}

function pump(): void {
  while (waiting.length) {
    const u = waiting[0];
    if (!u.wanted()) {
      waiting.shift();
      u.resolve(undefined);
      continue;
    }
    if (holds || Sets.getRebake()) return;
    if (running >= (urgent ? defaultWorkerCount() : 1)) return;
    waiting.shift();
    running++;
    void compute(u)
      .then(u.resolve, u.reject)
      .finally(() => {
        running--;
        pump();
      });
  }
}

function unit(
  of: FlatModel,
  work: Work,
  wanted: () => boolean,
): Promise<unknown> {
  if (!watching) {
    watching = true;
    Sets.subscribeRebake(pump);
    subscribeTable(pump);
  }
  return new Promise((resolve, reject) => {
    waiting.push({ of, work, wanted, resolve, reject });
    pump();
  });
}

/** Run `job`; the workers it leaves are kept until no job is left, then stopped. */
async function working<T>(job: () => Promise<T>): Promise<T> {
  clients++;
  try {
    return await job();
  } finally {
    if (!--clients) for (const hand of spare.splice(0)) hand.worker.terminate();
  }
}

const once = (undo: () => void): (() => void) => {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    undo();
  };
};

/** No unit of background work starts until the returned function is called (once the last holder has). */
export function holdBackground(): () => void {
  holds++;
  return once(() => {
    holds--;
    pump();
  });
}

/** Someone is waiting for the values: the normal worker count until the returned function is called. */
export function hurryBackground(): () => void {
  urgent++;
  pump();
  return once(() => {
    urgent--;
  });
}

// ---- S --------------------------------------------------------------------------------------------------------

async function fillTop(recipes: readonly Recipe[]): Promise<void> {
  const shipped = shippedOf(table);
  if (shipped) {
    if (!installedTopColumn()) setTopColumn(shippedTopColumn(shipped));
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
  const t = table;
  const into = known;
  await working(() =>
    Promise.all(
      [...wanted]
        .filter(([k]) => !into.has(k))
        .map(async ([k, recipe]) => {
          const v = await unit(m, { recipe }, () => table === t);
          if (v !== undefined) into.set(k, v as RGB | null);
        }),
    ),
  );
  // another table took over meanwhile: its own request fills it
  if (table === t) setTopColumn(new Map(into));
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

/**
 * The recipes whose M the open model needs: those of the colours with a face painted in M (lib/topFaceRule.ts, the
 * preview's mask). A see-through colour keeps its recipe, so it needs none.
 */
export function midRecipesNeeded(
  model: Pick<LoadedModel, 'states' | 'usedExtruders'> | null,
  recipes: Record<number, Recipe>,
  topMask: ArrayLike<number> | undefined,
  seeThrough: Iterable<number> = [],
): Recipe[] {
  if (!model || !topMask) return [];
  const extruders = new Set<number>();
  for (let t = 0; t < topMask.length; t++)
    if (topMask[t] === TOP_MID)
      extruders.add(model.states[t] || model.usedExtruders[0]);
  for (const e of seeThrough) extruders.delete(e);
  const out = new Map<string, Recipe>();
  for (const e of extruders)
    if (recipes[e]) out.set(recipeKey(recipes[e]), recipes[e]);
  return [...out.values()];
}

/** False while an export needing the M of `recipes` (`midRecipesNeeded`) would have to wait for it. */
export const topRecipesReady = (recipes: readonly Recipe[]): boolean =>
  shippedOf(table) !== undefined ||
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

async function computePairs(
  of: FlatModel,
  jobs: SlopeJob[],
  pairs: Map<string, SlopePair>,
  onDone?: () => void,
): Promise<void> {
  const t = table;
  const photons = calPhotonsOverride();
  await working(() =>
    Promise.all(
      jobs.map(async (j) => {
        const slope = photons ? { ...j, photons } : j;
        const v = await unit(of, { slope }, () => table === t);
        if (v === undefined) return;
        pairs.set(slopeKey(j.recipe, j.side), v as SlopePair);
        onDone?.();
      }),
    ),
  );
}

// ---- M --------------------------------------------------------------------------------------------------------

/** What the latest request needs: the bake follows it, so a colour no longer needed is not started. */
let midWanted: readonly Recipe[] = [];
let midRun: Promise<void> | undefined;

/**
 * M's candidates are all searched, colour by colour (the fewest missing first), so that each colour has its M, and
 * is saved, as soon as its own candidates are done.
 */
async function runMid(): Promise<void> {
  // (lets `midRun` be set before this can end)
  await null;
  let done = 0;
  try {
    for (;;) {
      const shipped = shippedOf(table);
      if (shipped) {
        if (!installedMidColumn()) setMidColumn(shippedMidColumn(shipped));
        return;
      }
      const m = tableFlatModel();
      if (!m || !midWanted.length) return;
      const t = table;
      const known = await knownOf(m);
      if (table !== t) continue;
      const { pairs } = known;
      const missing = () =>
        midWanted.map((r) => midMissing(r)).filter((c) => c.length);
      // saved values of an earlier visit, and those just computed, complete their colours
      if (missing().length) setMidColumn(midColumnOf(pairs));
      const colours = missing()
        .sort((a, b) => a.length - b.length)
        .map((c) => c.map((recipe): SlopeJob => ({ recipe, side: 'top' })));
      if (!colours.length) return;
      const unknown = (j: SlopeJob) => !pairs.has(slopeKey(j.recipe, j.side));
      const jobs = colours[0].filter(unknown);
      if (!jobs.length) return;
      const total =
        done +
        new Set(
          colours
            .flat()
            .filter(unknown)
            .map((j) => slopeKey(j.recipe, j.side)),
        ).size;
      setProgress(done / total, true);
      await computePairs(m, jobs, pairs, () =>
        setProgress(++done / total, true),
      );
      await saveSlopes(known.slot, known.fingerprint, pairs);
    }
  } finally {
    midRun = undefined;
    setProgress(0, false);
  }
}

function bakeMid(recipes: readonly Recipe[]): Promise<void> {
  midWanted = recipes;
  return (midRun ??= working(runMid));
}

let topQueue: Promise<void> = Promise.resolve();
function ensureTop(recipes: readonly Recipe[]): Promise<void> {
  topQueue = topQueue
    .then(() => fillTop(recipes))
    .catch((e) => console.warn('top recipes not available', e));
  return topQueue;
}

/**
 * Resolves once S of each of `recipes` and M of each of `mid` can be chosen on the active table (or cannot be at all).
 * A failed computation leaves the faces concerned in the wall recipe.
 */
export async function ensureTopRecipes(
  recipes: readonly Recipe[],
  mid: readonly Recipe[] = recipes,
): Promise<void> {
  await ensureTop(recipes);
  await bakeMid(mid).catch((e) =>
    console.warn('middle mixes not available', e),
  );
}

async function fillSlopes(recipes: readonly Recipe[]): Promise<void> {
  // the shipped table has its values prebaked
  if (shippedOf(table)) return;
  const m = tableFlatModel();
  if (!m) return;
  const t = table;
  const known = (await knownOf(m)).pairs;
  if (table !== t) return;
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
  await computePairs(m, [...wanted.values()], known);
  if (table === t) topValuesChanged();
}

let slopeQueue: Promise<void> = Promise.resolve();
/** The preview's values at 30 and 60 degrees of `recipes` and their top recipes. */
export function ensureSlopes(recipes: readonly Recipe[]): Promise<void> {
  const top = ensureTop(recipes);
  slopeQueue = slopeQueue
    .then(async () => {
      await top;
      await fillSlopes(recipes);
    })
    .catch((e) => console.warn('slope colours not available', e));
  return slopeQueue;
}
