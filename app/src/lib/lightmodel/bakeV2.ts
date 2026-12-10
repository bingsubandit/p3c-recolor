import { isDebug } from '../debug';
import { DEFAULT_ANGLES, type BakeOptions, type RecipeSpec } from './bakeCore';
import {
  anchorRowsToSolve,
  fitAnchorCorrection,
  runBakeJobV2,
  type BakeJobPayloadV2,
} from './bakeCoreV2';
import {
  ANCHOR_ANGLES,
  type AnchorCorrection,
  type AnchorRow,
} from './v2/anchorGp';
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
  /**
   * Walls and roofs (90, 60, 30 degrees) by the anchor-recipe correction instead of Monte Carlo: adding-doubling times
   * exp(delta), delta a Gaussian process fitted to cell-solver runs at about 115 (5 filaments) or 201 (6) anchor recipes
   * (`v2/anchorGp.ts`, validation `project/research/anchor-gp-validation.md`). Deterministic, no photon noise. The table
   * then has the angles 90, 60, 30 and `top_lin`. Measured on 4 workers (GitHub runner, `scripts/bake_v2_time.ts`):
   * 127 s for 5 filaments, 231 s for 6 (Monte Carlo 61 s and 123 s). Default false (Monte Carlo, angles 90, 60, 30, 10).
   */
  anchorWalls?: boolean;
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
  const anchor = !!run.anchorWalls;
  const anchorWork = anchor
    ? anchorRowsToSolve(model.filaments.length, ANCHOR_ANGLES)
    : null;
  const total = specs.length + (anchorWork?.rows.length ?? 0);
  const chunk = run.chunkSize ?? 24;
  let done = 0;
  const hw =
    typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  const nw = run.workers ?? Math.max(1, Math.min(8, hw - 1));
  const canWorker = typeof Worker !== 'undefined' && nw > 0;
  const opts: BakeOptions = {
    photons: run.photons ?? defaultPhotons(canWorker ? nw : 1),
    angles: run.angles ?? (anchor ? ANCHOR_ANGLES : DEFAULT_ANGLES),
    seed: run.seed,
  };

  /** Runs the jobs on the worker pool (or inline without workers); results in job order. */
  const runJobs = async (
    jobs: BakeJobPayloadV2[],
    weight: (r: Record<string, unknown[]>) => number,
  ) => {
    const results: Record<string, unknown[]>[] = new Array(jobs.length);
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
          if (next >= jobs.length) {
            if (--active === 0) finish();
            return;
          }
          const id = next++;
          w.postMessage({ id, ...jobs[id] } satisfies BakeJobV2);
        };
        const n = Math.min(nw, jobs.length);
        for (let i = 0; i < n; i++) {
          const w = new BakeWorkerV2();
          w.onmessage = (e: MessageEvent<BakeJobV2Result>) => {
            results[e.data.id] = e.data as unknown as Record<string, unknown[]>;
            done += weight(results[e.data.id]);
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
      for (let i = 0; i < jobs.length; i++) {
        if (run.signal?.aborted)
          throw new DOMException('aborted', 'AbortError');
        results[i] = runBakeJobV2(jobs[i]) as unknown as Record<
          string,
          unknown[]
        >;
        done += weight(results[i]);
        run.onProgress?.(done, total);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    return results;
  };

  let correction: AnchorCorrection | undefined;
  if (anchorWork) {
    // stage 1: cell solver at the anchor recipes; the Gaussian processes are fitted on this thread (about a second)
    const rowChunk = Math.max(1, Math.round(chunk / 3));
    const jobs: BakeJobPayloadV2[] = [];
    for (let i = 0; i < anchorWork.rows.length; i += rowChunk)
      jobs.push({
        kind: 'anchors',
        model,
        specs: anchorWork.design.specs,
        rows: anchorWork.rows.slice(i, i + rowChunk),
        cell: 'fast',
      });
    const res = await runJobs(jobs, (r) => r.anchorRows.length);
    const rows = res.flatMap((r) => r.anchorRows as AnchorRow[]);
    correction = fitAnchorCorrection(
      model.filaments.length,
      rows,
      ANCHOR_ANGLES,
    );
  }

  const jobs: BakeJobPayloadV2[] = [];
  for (let i = 0; i < specs.length; i += chunk)
    jobs.push({
      model,
      specs: specs.slice(i, i + chunk),
      opts: { ...opts, correction },
    });
  const res = await runJobs(jobs, (r) => r.recipes.length);

  const stamp = new Date().toISOString().slice(0, 10);
  return {
    version: anchor
      ? `${stamp} v2 rebake (anchor-recipe correction, ${anchorWork!.design.specs.length} anchors, ${specs.length} printable recipes)`
      : `${stamp} v2 rebake (${opts.photons} photons, ${specs.length} printable recipes)`,
    measured_base_lin: model.measuredBase?.map((b) => [...b]) ?? [],
    angles_deg: opts.angles,
    recipes: res.flatMap((r) => r.recipes as Recipe[]),
  };
}
