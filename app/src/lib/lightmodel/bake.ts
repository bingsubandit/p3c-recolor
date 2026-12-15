import {
  selectRecipes,
  bakeRecipes,
  DEFAULT_ANGLES,
  type BakeOptions,
  type RecipeSpec,
} from './bakeCore';
import { BAKE_TARGET_DE00 } from './photonBudget';
import { planRecipes, type Model, type Recipe } from './model';
// `?worker&inline` embeds the worker source in the main bundle (blob URL), which is what
// vite-plugin-singlefile needs: a plain `new Worker(new URL(...))` is emitted as a separate
// .js file that the single HTML file cannot load.
import BakeWorker from './bake.worker?worker&inline';
import type { BakeJob, BakeJobResult } from './bake.worker';

export { selectRecipes, bakeRecipes, DEFAULT_ANGLES };
export type { BakeOptions, RecipeSpec };

/** Table with the same schema as tests/fixtures/historical/recipes.json. */
export interface RecipeTable {
  version: string;
  filaments?: unknown[];
  measured_base_lin: number[][];
  angles_deg: number[];
  recipes: Recipe[];
  [k: string]: unknown;
}

/**
 * Measured cost: a full table (1905 recipes x 4 angles x 3 channels) takes ~0.097 cpu-seconds per
 * 1000 photons in node/V8 (4000 photons = 386 cpu-s). Default photons target a ~90 s wall time for
 * the given worker count, clamped to [2000, 6000].
 */
export function defaultPhotons(workers: number): number {
  const w = Math.max(1, workers);
  return (
    Math.round(Math.min(6000, Math.max(2000, (90 * w * 4000) / 386)) / 100) *
    100
  );
}

export interface BakeRunOptions {
  photons?: number;
  angles?: number[];
  seed?: number;
  /** explicit recipe list (e.g. from planRecipes); default is the 5% grid of all filaments */
  specs?: RecipeSpec[];
  /** 0-based filament index: only bake recipes containing it (merge into `base`). */
  onlySlot?: number;
  /** 90-degree column on the engine with planned photons (see BakeOptions.engine90); the other angles stay on the v1 kernel */
  engine90?: BakeOptions['engine90'];
  /** Previous table; with onlySlot the other recipes are kept from it. */
  base?: RecipeTable;
  /** number of workers (default hardwareConcurrency-1, min 1, max 8); 0 = main thread */
  workers?: number;
  chunkSize?: number;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

const key = (c: number[]) => c.join(',') + '|';
const rkey = (r: Recipe) => key(r.c) + r.r.join(',');

export function mergeTables(base: RecipeTable, fresh: Recipe[]): Recipe[] {
  const map = new Map(fresh.map((r) => [rkey(r), r]));
  const used = new Set<string>();
  const out = base.recipes.map((r) => {
    const f = map.get(rkey(r));
    if (f) used.add(rkey(r));
    return f ?? r;
  });
  for (const [k, r] of map) if (!used.has(k)) out.push(r);
  return out;
}

export async function bakeTable(
  model: Model,
  run: BakeRunOptions = {},
): Promise<RecipeTable> {
  const nFil = model.filaments.length;
  // the 5% grid for up to 5 filaments (identical to enumerateRecipes), coarser grids and a recipe cap above that
  const specs =
    run.specs ??
    (run.onlySlot === undefined
      ? planRecipes(nFil).specs
      : selectRecipes(run.onlySlot, nFil));
  const total = specs.length;
  const chunk = run.chunkSize ?? 24;
  const chunks: RecipeSpec[][] = [];
  for (let i = 0; i < total; i += chunk) chunks.push(specs.slice(i, i + chunk));
  const results: Recipe[][] = new Array(chunks.length);
  let done = 0;
  const hw =
    typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  const nw = run.workers ?? Math.max(1, Math.min(8, hw - 1));
  const canWorker = typeof Worker !== 'undefined' && nw > 0;
  const opts: BakeOptions = {
    photons: run.photons ?? defaultPhotons(canWorker ? nw : 1),
    angles: run.angles ?? DEFAULT_ANGLES,
    seed: run.seed,
    ...(run.engine90 ? { engine90: run.engine90 } : {}),
  };

  if (canWorker) {
    await new Promise<void>((resolve, reject) => {
      let next = 0;
      let active = 0;
      const pool: Worker[] = [];
      const finish = (err?: unknown) => {
        pool.forEach((w) => w.terminate());
        err ? reject(err) : resolve();
      };
      const feed = (w: Worker) => {
        if (run.signal?.aborted)
          return finish(new DOMException('aborted', 'AbortError'));
        if (next >= chunks.length) {
          if (--active === 0) finish();
          return;
        }
        const id = next++;
        w.postMessage({ id, model, specs: chunks[id], opts } satisfies BakeJob);
      };
      const n = Math.min(nw, chunks.length);
      for (let i = 0; i < n; i++) {
        const w = new BakeWorker();
        w.onmessage = (e: MessageEvent<BakeJobResult>) => {
          results[e.data.id] = e.data.recipes;
          done += e.data.recipes.length;
          run.onProgress?.(done, total);
          feed(w);
        };
        w.onerror = (e) => finish(e.error ?? new Error(e.message));
        pool.push(w);
        active++;
        feed(w);
      }
      if (n === 0) finish();
    });
  } else {
    // main-thread fallback: one chunk per macrotask so the UI can breathe
    for (let i = 0; i < chunks.length; i++) {
      if (run.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      results[i] = bakeRecipes(model, chunks[i], opts);
      done += chunks[i].length;
      run.onProgress?.(done, total);
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const fresh = results.flat();
  const base = run.base;
  const recipes =
    run.onlySlot !== undefined && base ? mergeTables(base, fresh) : fresh;
  const stamp = new Date().toISOString().slice(0, 10);
  return {
    ...(base ?? {}),
    version: `${stamp} rebake (${opts.photons} photons${opts.engine90 ? `, 90 deg on the engine ${opts.engine90.photons ?? `to ${opts.engine90.mcTarget ?? BAKE_TARGET_DE00} dE00`}` : ''}${run.onlySlot !== undefined ? `, slot ${run.onlySlot + 1} only` : ''})`,
    measured_base_lin:
      model.measuredBase?.map((b) => [...b]) ?? base?.measured_base_lin ?? [],
    angles_deg: opts.angles,
    recipes,
  };
}
