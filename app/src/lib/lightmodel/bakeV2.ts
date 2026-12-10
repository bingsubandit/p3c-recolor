import { isDebug } from '../debug';
import { DEFAULT_ANGLES, type BakeOptions, type RecipeSpec } from './bakeCore';
import { bakeRecipesV2 } from './bakeCoreV2';
import { printableSpecs } from './bakeSpecsV2';
import { defaultPhotons, type BakeRunOptions, type RecipeTable } from './bake';
import type { Recipe } from './model';
import type { ModelV2 } from './v2/types';
import BakeWorkerV2 from './bakeV2.worker?worker&inline';
import type { BakeJobV2, BakeJobV2Result } from './bakeV2.worker';

/**
 * The v2 bake is opt-in: a stored calibration with a v2 model (`family: 'v2'`) and `?debug` in the URL. v1 stays
 * the default for everything else.
 */
export const useV2Bake = (m: ModelV2 | null | undefined): m is ModelV2 =>
  !!m && isDebug();

export type BakeV2RunOptions = Omit<
  BakeRunOptions,
  'onlySlot' | 'base' | 'specs'
> & {
  /** default: the printable 5% grid of all filaments (printableSpecs) */
  specs?: RecipeSpec[];
  /** layer height in mm that decides which recipes are printable (default 0.2) */
  layerMm?: number;
};

/**
 * v2 colour table: tops by adding-doubling (`top_lin`), walls and roofs (`lin`) by v2 Monte Carlo, printable recipes
 * only. Measured on 4 worker processes (4-core box, 3700 photons, 4 angles, `scripts/bake_v2_time.ts`): 5 filaments
 * (935 recipes) 78 s, 6 filaments (1791 recipes) 206 s. Runs once per calibration; more threads scale it down.
 */
export async function bakeTableV2(
  model: ModelV2,
  run: BakeV2RunOptions = {},
): Promise<RecipeTable> {
  const specs =
    run.specs ?? printableSpecs(model.filaments.length, run.layerMm);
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
        w.postMessage({
          id,
          model,
          specs: chunks[id],
          opts,
        } satisfies BakeJobV2);
      };
      const n = Math.min(nw, chunks.length);
      for (let i = 0; i < n; i++) {
        const w = new BakeWorkerV2();
        w.onmessage = (e: MessageEvent<BakeJobV2Result>) => {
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
    for (let i = 0; i < chunks.length; i++) {
      if (run.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      results[i] = bakeRecipesV2(model, chunks[i], opts);
      done += chunks[i].length;
      run.onProgress?.(done, total);
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const stamp = new Date().toISOString().slice(0, 10);
  return {
    version: `${stamp} v2 rebake (${opts.photons} photons, ${total} printable recipes)`,
    measured_base_lin: model.measuredBase?.map((b) => [...b]) ?? [],
    angles_deg: opts.angles,
    recipes: results.flat(),
  };
}
