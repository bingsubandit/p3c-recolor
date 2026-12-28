// On-demand refinement of the recipes a calibration actually uses.
//
// After a user calibration the table is baked fast (the 90-degree column at BAKE_TARGET_DE00, photonBudget.ts). The
// recipes that the palette really uses are then baked again at the derivation's own target (MC_TARGET_DE00, a third
// of the photo noise) in the background, in a few workers, and put into the table: the preview shows the number that
// the rule asks for where it counts, at a small share of the cost of re-baking all 1905 recipes. Recipes enter the
// refinement when the palette first uses them; a cache keyed by the calibration and the recipe remembers what was
// refined (and the calibration keeps the list, so a reload does not repeat the work).
//
// Winners alone are not enough (Dec 21): the optimizer chooses on the noisy fast column, so the winner is a winner's
// curse. For every palette target the recipes that the noise leaves in contention with the best (`nearRecipes`, the Holm
// step-down of nearCandidates.ts) are refined too; the table swap that follows makes the optimizer choose again from
// the refined values.
//
// Only the 90-degree column is refined, as the fast bake only moved that column to the engine; the slope columns
// (60, 30 and 10 degrees) stay as the v1 bake made them.
import { STAGES, versionOf } from './stages';
import type { RGB } from '../color';
import { defaultWorkerCount } from '../workers';
import { bakeTable } from '../lightmodel/bake';
import { MC_TARGET_DE00 } from '../lightmodel/photonBudget';
import type { RecipeSpec } from '../lightmodel/bakeCore';
import { BAKE_TARGET_DE00 } from '../lightmodel/photonBudget';
import {
  rankedCandidates,
  recipeKey,
  setTable,
  type Table,
} from '../optimizer';
import { inContention } from './nearCandidates';
import type { Recipe } from '../types';
import { calPhotonsOverride } from '../debug';
import {
  applyCalibration,
  captureContext,
  currentCalibration,
  getActiveKey,
  modelToJson,
  type Calibration,
} from './store';
import { shippedOf } from '../shippedTables';

/** Monte Carlo target of the refined entries (dE00 sd per prediction) */
export const REFINE_TARGET_DE00 = MC_TARGET_DE00;
/** ms the controller waits after the last palette change before it starts (a re-solve lands within it) */
export const REFINE_DEBOUNCE_MS = 400;
const ANGLE = 90;
const r5 = (v: number) => Math.round(v * 1e5) / 1e5;

/** FNV-1a (32 bit) of a string, as eight hex digits. */
function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Identity of a calibration's optics (the model that its table was baked from). */
export function calibrationKey(c: Calibration): string {
  return fnv(JSON.stringify(modelToJson(c.model)));
}

/**
 * Whether a calibration can be refined: a fitted v1 model with its own baked table. The built-in table is baked from the
 * shipped optics at the refined target already, hex/TD estimates are not calibrations, and a plate v3 (v2) model has its
 * own bake.
 */
export function refinable(c: Calibration | null): c is Calibration {
  // a finer bake of an outdated table would mix two light models
  return (
    !!c &&
    !c.modelV2 &&
    !c.meta.uncalibrated &&
    versionOf(c.meta.model) === STAGES.model &&
    !shippedOf(c.table)
  );
}

/** Refined 90-degree values, keyed `calibration|recipe`. */
const cache = new Map<string, RGB>();
const ck = (cal: string, rec: string) => `${cal}|${rec}`;
export const refineCacheSize = (): number => cache.size;
export const clearRefineCache = (): void => cache.clear();

/** recipes the calibration's table lists as refined (stored with it) */
function refinedList(c: Calibration, key: string): Set<string> {
  const r = c.meta.refined;
  return new Set(r && r.key === key ? r.recipes : []);
}

/** Monte Carlo sd of a table entry's 90-degree value, as planned: the refined target once refined, else the bake's. */
function plannedSd(c: Calibration): (key: string) => number {
  const key = calibrationKey(c);
  const listed = refinedList(c, key);
  return (k) =>
    listed.has(k) || cache.has(ck(key, k))
      ? REFINE_TARGET_DE00
      : BAKE_TARGET_DE00;
}

/** What a palette asks the refinement about: its targets (hex) and the per-component cost it solves with. */
export interface RefineTargets {
  hexes: readonly string[];
  /** the palette's per-component cost (`PaletteState.lambda`); absent = 0 */
  lambda?: number;
}

/**
 * Per palette target, the recipes in contention with the best (see nearCandidates.ts), on the live table, which is
 * the calibration's. The best is included.
 */
export function nearRecipes(
  c: Calibration | null,
  targets: RefineTargets | undefined,
): Recipe[] {
  if (!refinable(c) || !targets) return [];
  return nearFor(targets, plannedSd(c));
}

/** The near candidates of every target on the live table, each recipe once, with `sd` as the entries' planned sd. */
function nearFor(
  targets: RefineTargets,
  sd: (key: string) => number,
): Recipe[] {
  const out = new Map<string, Recipe>();
  for (const hex of new Set(targets.hexes)) {
    const ranked = rankedCandidates(hex, targets.lambda ?? 0);
    const keep = new Set(inContention(ranked, sd));
    for (const r of ranked) if (keep.has(r.key)) out.set(r.key, r.recipe);
  }
  return [...out.values()];
}

/** `table` with the 90-degree column of the given recipes replaced (pure; recipes not in the table are ignored). */
export function refined90Table(
  table: Table,
  values: ReadonlyMap<string, RGB>,
): Table {
  const i90 = table.angles_deg.indexOf(ANGLE);
  if (i90 < 0 || !values.size) return table;
  return {
    ...table,
    recipes: table.recipes.map((r) => {
      // a see-through entry is a hollow part, not the wall this bakes
      const v = !r.dark && values.get(recipeKey({ slots: r.c, ratios: r.r }));
      return v
        ? { ...r, lin: r.lin.map((l, j) => (j === i90 ? v.map(r5) : l)) }
        : r;
    }),
  };
}

/**
 * The refinement without the app: for a model's table and the targets, re-bake the near candidates of every target
 * (at the refined target), choose again on the refined table and repeat until no new recipe comes into contention.
 * The optimizer's live table is left as the refined table. Used by the job-1 calibrations (sims/eval2b_calibrations.sim.ts)
 * so that their picks are what the app would ship. Returns the refined table and the refined values by key.
 */
export async function refineForTargets(
  model: Calibration['model'],
  table: Table,
  targets: RefineTargets,
  o: { bake?: BakeFn; workers?: number; photons?: number } = {},
): Promise<{ table: Table; values: Map<string, RGB> }> {
  const bakeFn = o.bake ?? bakeRefined;
  const values = new Map<string, RGB>();
  let t = table;
  for (;;) {
    setTable(t);
    const inTable = new Set(
      table.recipes.map((r) => recipeKey({ slots: r.c, ratios: r.r })),
    );
    const todo = nearFor(targets, (k) =>
      values.has(k) ? REFINE_TARGET_DE00 : BAKE_TARGET_DE00,
    ).filter((r) => inTable.has(recipeKey(r)) && !values.has(recipeKey(r)));
    if (!todo.length) return { table: t, values };
    const lin = await bakeFn(
      model,
      todo.map((r) => ({
        comps: r.slots.map((x) => x - 1),
        ratios: [...r.ratios],
      })),
      {
        photons: o.photons,
        workers: o.workers ?? 0,
        signal: new AbortController().signal,
        onProgress: () => {},
      },
    );
    todo.forEach((r, i) => values.set(recipeKey(r), lin[i]));
    t = refined90Table(table, values);
  }
}

export interface RefineItem {
  key: string;
  spec: RecipeSpec;
}

/**
 * The recipes to refine: the distinct recipes of `used` that the calibration's table holds and that neither the cache
 * nor the calibration's own list has refined yet. Nothing for a calibration that cannot be refined.
 */
export function planRefine(
  c: Calibration | null,
  used: readonly Recipe[],
): RefineItem[] {
  if (!refinable(c)) return [];
  const key = calibrationKey(c);
  const listed = refinedList(c, key);
  const inTable = new Set(
    c.table.recipes.map((r) => recipeKey({ slots: r.c, ratios: r.r })),
  );
  const seen = new Set<string>();
  const out: RefineItem[] = [];
  for (const r of used) {
    const k = recipeKey(r);
    if (seen.has(k)) continue;
    seen.add(k);
    if (!inTable.has(k) || listed.has(k) || cache.has(ck(key, k))) continue;
    out.push({
      key: k,
      spec: { comps: r.slots.map((s) => s - 1), ratios: [...r.ratios] },
    });
  }
  return out;
}

/**
 * The calibration with refined 90-degree values in its table (recipes not in the table are ignored) and the list of
 * refined recipes in its meta. The cache entries of the calibration are applied too, so a table that lost them gets
 * them back. Returns `c` itself when nothing changes.
 */
export function mergeRefined(
  c: Calibration,
  values: ReadonlyMap<string, RGB> = new Map(),
): Calibration {
  const key = calibrationKey(c);
  const all = new Map<string, RGB>();
  const prefix = key + '|';
  for (const [k, v] of cache)
    if (k.startsWith(prefix)) all.set(k.slice(prefix.length), v);
  for (const [k, v] of values) {
    all.set(k, v);
    cache.set(ck(key, k), v);
  }
  const i90 = c.table.angles_deg.indexOf(ANGLE);
  if (i90 < 0 || all.size === 0) return c;
  const listed = refinedList(c, key);
  let changed = 0;
  const recipes = c.table.recipes.map((r) => {
    const k = recipeKey({ slots: r.c, ratios: r.r });
    const v = all.get(k);
    if (!v) return r;
    const cur = r.lin[i90];
    const same = v.every((x, j) => r5(x) === cur[j]);
    if (same && listed.has(k)) return r;
    changed++;
    listed.add(k);
    const lin = r.lin.map((l, j) => (j === i90 ? v.map(r5) : l));
    return { ...r, lin };
  });
  if (!changed) return c;
  const base = c.table.version.replace(/ \+ 90 deg refined.*$/, '');
  const table: Table = {
    ...c.table,
    version: `${base} + 90 deg refined for ${listed.size} recipes (${REFINE_TARGET_DE00.toFixed(2)} dE00)`,
    recipes,
  };
  return {
    ...c,
    table,
    meta: { ...c.meta, refined: { key, recipes: [...listed].sort() } },
  };
}

export interface RefineProgress {
  done: number;
  total: number;
}
type BakeFn = (
  model: Calibration['model'],
  specs: RecipeSpec[],
  o: {
    photons?: number;
    workers: number;
    signal: AbortSignal;
    onProgress: (done: number, total: number) => void;
  },
) => Promise<RGB[]>;

/** The 90-degree column of the given recipes on the engine at the refined target (or a fixed photon count) in workers. */
export const bakeRefined: BakeFn = async (model, specs, o) => {
  const t = await bakeTable(model, {
    specs,
    angles: [ANGLE],
    engine90: o.photons
      ? { photons: o.photons }
      : { mcTarget: REFINE_TARGET_DE00 },
    workers: o.workers,
    // small chunks: a recipe costs seconds, so the workers share the list evenly and a cancel is quick
    chunkSize: 2,
    onProgress: o.onProgress,
    signal: o.signal,
  });
  return t.recipes.map((r) => r.lin?.[0] as RGB);
};

// ---- controller ------------------------------------------------------------------------------------

let state: RefineProgress | null = null;
const listeners = new Set<() => void>();
const set = (s: RefineProgress | null) => {
  state = s;
  listeners.forEach((l) => l());
  notify();
};
export const subscribeRefine = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
/** True from the request of a refinement until its passes are done: the table may still change by itself. */
export const getRefineBusy = (): boolean =>
  timer !== undefined || running !== undefined;
const busyListeners = new Set<() => void>();
const notify = () => busyListeners.forEach((l) => l());
export const subscribeRefineBusy = (fn: () => void): (() => void) => {
  busyListeners.add(fn);
  return () => busyListeners.delete(fn);
};
const clearTimer = () => {
  clearTimeout(timer);
  timer = undefined;
};
/** Progress of the running refinement, or null when idle. */
export const getRefine = (): RefineProgress | null => state;

let wanted: readonly Recipe[] = [];
let wantedTargets: RefineTargets | undefined;
/** the palette's recipes and the near candidates of its targets, on the live table */
const wantedAll = (c: Calibration | null): Recipe[] => [
  ...wanted,
  ...nearRecipes(c, wantedTargets),
];
let timer: ReturnType<typeof setTimeout> | undefined;
let running: { ac: AbortController; key: string } | undefined;
let again = false;
let bake: BakeFn = bakeRefined;
let debounce = REFINE_DEBOUNCE_MS;
/** For tests: replace the bake and the debounce; returns a function that restores them. */
export function setRefineDeps(d: { bake?: BakeFn; debounceMs?: number }) {
  const prev = { bake, debounce };
  if (d.bake) bake = d.bake;
  if (d.debounceMs !== undefined) debounce = d.debounceMs;
  return () => ((bake = prev.bake), (debounce = prev.debounce));
}

let held = 0;
/**
 * No refinement runs or writes its slot until the returned function is called, which runs the last request. For
 * work that replaces the stored records (a clear, a restore): a refined table saved meanwhile would change them.
 */
export function holdRefine(): () => void {
  held++;
  clearTimer();
  again = false;
  running?.ac.abort();
  notify();
  return () => {
    if (!--held) requestRefine(wanted, wantedTargets);
  };
}

/** Stop the running refinement and forget the request (a table that is not refined stays as it is). */
export function cancelRefine(): void {
  clearTimer();
  wanted = [];
  wantedTargets = undefined;
  again = false;
  running?.ac.abort();
  notify();
}

/**
 * Ask for the palette's recipes to be refined (call it whenever the palette or the table changes; calls are coalesced).
 * Cheap when everything is refined already.
 */
export function requestRefine(
  used: readonly Recipe[],
  targets?: RefineTargets,
): void {
  wanted = used;
  wantedTargets = targets;
  clearTimer();
  const c = currentCalibration();
  // a running refinement of another calibration is of no use any more
  if (running && (!refinable(c) || calibrationKey(c) !== running.key))
    running.ac.abort();
  if (!held && refinable(c) && planRefine(c, wantedAll(c)).length)
    timer = setTimeout(() => {
      timer = undefined;
      void tick();
      notify();
    }, debounce);
  notify();
}

/** Run one pass now (the debounced step of requestRefine). Resolves when the pass and the passes it triggers are done. */
export async function tick(): Promise<void> {
  if (held) return;
  if (running) {
    again = true;
    return;
  }
  const c = currentCalibration();
  const items = planRefine(c, wantedAll(c));
  if (!c || !items.length) return;
  const key = calibrationKey(c);
  const slot = getActiveKey();
  const ctx = captureContext();
  const ac = new AbortController();
  running = { ac, key };
  let failed = false;
  set({ done: 0, total: items.length });
  try {
    const lin = await bake(
      c.model,
      items.map((i) => i.spec),
      {
        photons: calPhotonsOverride(),
        workers: workerCount(),
        signal: ac.signal,
        onProgress: (done, total) => set({ done, total }),
      },
    );
    const cur = currentCalibration();
    const values = new Map(items.map((it, i) => [it.key, lin[i]]));
    for (const [k, v] of values) cache.set(ck(key, k), v);
    // the calibration may have changed meanwhile (new fit, other set): then the values only stay in the cache
    if (
      !ac.signal.aborted &&
      cur &&
      getActiveKey() === slot &&
      refinable(cur) &&
      calibrationKey(cur) === key
    )
      await applyCalibration(mergeRefined(cur, values), true, ctx);
  } catch (e) {
    failed = true;
    if ((e as Error).name !== 'AbortError') console.warn('refine failed', e);
  } finally {
    running = undefined;
    set(null);
  }
  if (
    again ||
    (!failed &&
      planRefine(currentCalibration(), wantedAll(currentCalibration())).length)
  ) {
    again = false;
    await tick();
  }
}

/** Fewer workers than the bake: the page keeps its cores for the re-solve and the viewer. */
function workerCount(): number {
  return defaultWorkerCount(2, 3);
}
