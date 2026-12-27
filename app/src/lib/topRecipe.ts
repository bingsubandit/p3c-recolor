// The values the mixes of upward faces are chosen from (optimizer.bandChoices): seen flat, and at 30 and 60 degrees.
// The shipped table's are pre-baked (`assets/generic_top_lin.json`, generator and drift test in
// `tests/unit/topColumn.test.ts`, bake in `topColumnBake.ts`; `assets/generic_slope_lin.json` for the slopes). Any
// other table with a model behind it (a calibration, or a custom set's estimate) gets the values of the candidates of
// the recipes asked for, computed from that model in workers and kept per model, so stored projects and tables need no
// new data. A table with no model gets no mix: its faces keep the wall recipe. The preview's values at 15, 30 and 60
// degrees of such a table are computed the same way (`ensureSlopes`).
//
// The search over the slope values is long, so it runs on demand: only for the colours with a sloped face as the model
// lies (`slopedRecipesNeeded`). All computation here is background work: see `unit`.
import type { RGB } from './color';
import { flatTopColour } from './flatTopColour';
import { slopeLow, slopePair, type SlopeJob } from './slopePair';
import { loadSlopes, saveSlopes, slopeFingerprint } from './slopeStore';
import * as Cal from './calibration/store';
import * as Sets from './sets';
import { calPhotonsOverride } from './debug';
import {
  computedLows,
  computedSlopes,
  slopeColumnOf,
  shippedSlopeColumn,
  shippedTopColumn,
  slopeKey,
  tableFlatModel,
  type SlopePair,
  type TopColumnAsset,
} from './flatTopPreview';
import {
  recipeKey,
  bandChoices,
  threeChoices,
  installedTopColumn,
  installedSlopeColumn,
  slopeMissing,
  slopeMixesFor,
  setSlopeColumn,
  setTopColumn,
  subscribeTable,
  table,
  topMissing,
  topValuesChanged,
  type FlatSide,
} from './optimizer';
import { shippedOf } from './shippedTables';
import { paintedSlice } from './topFaceRule';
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

type Work = { recipe: Recipe } | { slope: SlopeJob } | { low: SlopeJob };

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
        : 'low' in u.work
          ? slopeLow(model, u.work.low)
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
 * The recipes whose slope values the open model needs: those of the colours with a sloped face that takes a mix of its
 * own (lib/topFaceRule.ts, the preview's mask). A see-through colour keeps its recipe, so it needs none.
 */
export function slopedRecipesNeeded(
  model: Pick<LoadedModel, 'states' | 'usedExtruders'> | null,
  recipes: Record<number, Recipe>,
  topMask: ArrayLike<number> | undefined,
  seeThrough: Iterable<number> = [],
): Recipe[] {
  if (!model || !topMask) return [];
  const extruders = new Set<number>();
  for (let t = 0; t < topMask.length; t++) {
    const slice = paintedSlice(topMask[t]);
    if (slice !== undefined && slice > 0)
      extruders.add(model.states[t] || model.usedExtruders[0]);
  }
  for (const e of seeThrough) extruders.delete(e);
  const out = new Map<string, Recipe>();
  for (const e of extruders)
    if (recipes[e]) out.set(recipeKey(recipes[e]), recipes[e]);
  return [...out.values()];
}

/** False while an export needing the slope values of `recipes` (`slopedRecipesNeeded`) would have to wait for them. */
export const topRecipesReady = (recipes: readonly Recipe[]): boolean =>
  shippedOf(table) !== undefined ||
  !tableFlatModel() ||
  recipes.every((r) => slopeMixesFor(r) !== undefined);

/** The values at 15, 30 and 60 degrees of the active table's model, with those saved for this model before. */
interface Known {
  pairs: Map<string, SlopePair>;
  lows: Map<string, RGB>;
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
    let lows = computedLows.get(m.source);
    if (!lows) computedLows.set(m.source, (lows = new Map()));
    const slot = Cal.getActiveKey();
    const fingerprint = slopeFingerprint(m.model(), calPhotonsOverride());
    const into = pairs;
    const intoLows = lows;
    p = loadSlopes(slot, fingerprint).then((saved) => {
      for (const [k, v] of saved.pairs) if (!into.has(k)) into.set(k, v);
      for (const [k, v] of saved.low) if (!intoLows.has(k)) intoLows.set(k, v);
      return { pairs: into, lows: intoLows, slot, fingerprint };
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

async function computeLows(
  of: FlatModel,
  jobs: SlopeJob[],
  lows: Map<string, RGB>,
): Promise<void> {
  const t = table;
  const photons = calPhotonsOverride();
  await working(() =>
    Promise.all(
      jobs.map(async (j) => {
        const low = photons ? { ...j, photons } : j;
        const v = await unit(of, { low }, () => table === t);
        if (v !== undefined) lows.set(slopeKey(j.recipe, j.side), v as RGB);
      }),
    ),
  );
}

// ---- the slope column -----------------------------------------------------------------------------------------

/** What the latest request needs: the bake follows it, so a colour no longer needed is not started. */
let slopesWanted: readonly Recipe[] = [];
let slopeRun: Promise<void> | undefined;

/**
 * All candidates are searched, colour by colour (the fewest missing first), so that each colour has its mixes, and
 * its values are saved, as soon as its own candidates are done.
 */
async function runSlopes(): Promise<void> {
  // (lets `slopeRun` be set before this can end)
  await null;
  let done = 0;
  try {
    for (;;) {
      const shipped = shippedOf(table);
      if (shipped) {
        if (!installedSlopeColumn())
          setSlopeColumn(shippedSlopeColumn(shipped));
        return;
      }
      const m = tableFlatModel();
      if (!m || !slopesWanted.length) return;
      const t = table;
      const known = await knownOf(m);
      if (table !== t) continue;
      const { pairs, lows } = known;
      const missing = () =>
        slopesWanted.map((r) => slopeMissing(r)).filter((c) => c.length);
      // saved values of an earlier visit, and those just computed, complete their colours
      if (missing().length) setSlopeColumn(slopeColumnOf(pairs));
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
      await saveSlopes(known.slot, known.fingerprint, pairs, lows);
    }
  } finally {
    slopeRun = undefined;
    setProgress(0, false);
  }
}

function bakeSlopes(recipes: readonly Recipe[]): Promise<void> {
  slopesWanted = recipes;
  return (slopeRun ??= working(runSlopes));
}

let topQueue: Promise<void> = Promise.resolve();
function ensureTop(recipes: readonly Recipe[]): Promise<void> {
  topQueue = topQueue
    .then(() => fillTop(recipes))
    .catch((e) => console.warn('top recipes not available', e));
  return topQueue;
}

/**
 * Resolves once the flat mix of each of `recipes` and the band mixes of each of `sloped` can be chosen on the active
 * table (or cannot be at all). A failed computation leaves the faces concerned in the wall recipe.
 */
export async function ensureTopRecipes(
  recipes: readonly Recipe[],
  sloped: readonly Recipe[] = recipes,
): Promise<void> {
  await ensureTop(recipes);
  await bakeSlopes(sloped).catch((e) =>
    console.warn('slope mixes not available', e),
  );
}

async function fillSlopes(recipes: readonly Recipe[]): Promise<void> {
  // the shipped table has its values prebaked
  if (shippedOf(table)) return;
  const m = tableFlatModel();
  if (!m) return;
  const t = table;
  const known = await knownOf(m);
  if (table !== t) return;
  // what the preview shows: R from both sides and the mixes painted on it
  const wanted = new Map<string, SlopeJob>();
  for (const r of recipes) {
    const painted = [...bandChoices(r), ...threeChoices(r)].flatMap((c) =>
      c ? [c.recipe] : [],
    );
    for (const [recipe, side] of [
      [r, 'top'],
      [r, 'under'],
      ...painted.map((p) => [p, 'top']),
    ] as [Recipe, FlatSide][])
      wanted.set(slopeKey(recipe, side), { recipe, side });
  }
  const need = (of: ReadonlyMap<string, unknown>) =>
    [...wanted].filter(([k]) => !of.has(k)).map(([, j]) => j);
  const pairs = need(known.pairs);
  const lows = need(known.lows);
  if (!pairs.length && !lows.length) return;
  await computePairs(m, pairs, known.pairs);
  await computeLows(m, lows, known.lows);
  if (table !== t) return;
  topValuesChanged();
  await saveSlopes(known.slot, known.fingerprint, known.pairs, known.lows);
}

let slopeQueue: Promise<void> = Promise.resolve();
/** The preview's values at 15, 30 and 60 degrees of `recipes` and the mixes painted on their upward faces. */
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
