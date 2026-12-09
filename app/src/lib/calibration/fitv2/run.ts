// Entry points of the v2 fit (WS7): runFitV2 on a worker pool (browser Worker, node worker_threads, or the
// calling thread) and fitV2Sync for node and tests.
import type { ModelV2 } from '../../lightmodel/v2/types';
import type { ObservationV2 } from '../v3/types';
import { fitGen } from './engine';
import { evalRequest, type EvalItemResult, type EvalRequest } from './evalcore';
import { hybridEval, newHybridState, resolveHybrid } from './hybriddriver';
import FitWorker from './fit.worker?worker&inline';
import { nodeWorkerPool } from './nodepool';
import { createGpuBackend } from '../../lightmodel/v2/gpu/backend';
import { backendPool, inThreadPool, workerPool, type EvalPool } from './pool';
import type { FitV2Options, FitV2Result } from './types';

export type { FitProgress, FitV2Options, FitV2Result } from './types';

/** Synchronous fit on the calling thread (node, tests). */
export function fitV2Sync(
  model0: ModelV2,
  obs: ObservationV2[],
  opts: FitV2Options,
): FitV2Result {
  const gen = fitGen(model0, obs, opts);
  const ro = resolveHybrid(opts);
  const hy = ro ? newHybridState(ro) : undefined;
  const run = (req: EvalRequest): EvalItemResult[] => {
    if (!hy) return evalRequest(req);
    const g = hybridEval(hy, req);
    let s = g.next();
    while (!s.done) s = g.next(evalRequest(s.value));
    return s.value;
  };
  let step = gen.next();
  while (!step.done) {
    if (opts.signal?.aborted) throw new DOMException('aborted', 'AbortError');
    step = gen.next(run(step.value));
  }
  return step.value;
}

/** Worker count: explicit, else hardwareConcurrency - 1 (1..8) in the browser, none in node. */
export function defaultWorkers(): number {
  if (typeof Worker === 'undefined') return 0;
  const hw =
    typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  return Math.max(1, Math.min(8, hw - 1));
}

async function makePool(workers: number): Promise<EvalPool> {
  if (workers <= 0) return inThreadPool();
  if (typeof Worker !== 'undefined')
    return workerPool(() => {
      const w = new FitWorker();
      return {
        post: (job) => w.postMessage(job),
        onReply: (cb, onError) => {
          w.onmessage = (e) => cb(e.data);
          w.onerror = (e) => onError(e.error ?? new Error(e.message));
        },
        terminate: () => w.terminate(),
      };
    }, workers);
  return nodeWorkerPool(workers);
}

/** Fit a ModelV2 and the per-photo nuisance terms to the observations. */
export async function runFitV2(
  model0: ModelV2,
  obs: ObservationV2[],
  opts: FitV2Options,
): Promise<FitV2Result> {
  const cpuPool = await makePool(opts.workers ?? defaultWorkers());
  // opt-in GPU kernel; without an adapter, or when its self-test fails, the fit runs on the CPU (with a warning).
  // One backend for the whole fit: a fixed seed gives the same result for a given backend.
  const gpu = opts.backend === 'gpu' ? await createGpuBackend(opts.gpu) : null;
  const pool = gpu ? backendPool(gpu, cpuPool) : cpuPool;
  try {
    const gen = fitGen(model0, obs, opts);
    const ro = resolveHybrid(opts);
    const hy = ro ? newHybridState(ro) : undefined;
    const run = async (req: EvalRequest): Promise<EvalItemResult[]> => {
      if (!hy) return pool.run(req, opts.signal);
      const g = hybridEval(hy, req);
      let s = g.next();
      while (!s.done) s = g.next(await pool.run(s.value, opts.signal));
      return s.value;
    };
    let step = gen.next();
    while (!step.done) {
      if (opts.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      step = gen.next(await run(step.value));
    }
    return step.value;
  } finally {
    pool.close();
    gpu?.destroy();
  }
}
