// Kernel backend of the fit sims. Env BACKEND=gpu runs the fits and the evaluations on the WebGPU kernel (Node: Dawn,
// Metal on a Mac); anything else is the CPU (WebAssembly) path, unchanged. BACKEND=gpu without a working adapter is an
// error here (the library would fall back to the CPU with a warning; a sim must not do that silently).
import {
  cpuBackend,
  type KernelBackend,
} from '../src/lib/lightmodel/v2/backend';
import {
  evalRequestBatch,
  type EvalItemResult,
  type EvalRequest,
} from '../src/lib/calibration/fitv2/evalcore';
import { availableParallelism } from 'node:os';
import { nodeWorkerPool } from '../src/lib/calibration/fitv2/nodepool';
import { inThreadPool, type EvalPool } from '../src/lib/calibration/fitv2/pool';
import { runFitV2 } from '../src/lib/calibration/fitv2/run';
import type {
  FitV2Options,
  FitV2Result,
} from '../src/lib/calibration/fitv2/types';
import {
  createGpuBackend,
  type GpuBackend,
} from '../src/lib/lightmodel/v2/gpu/backend';
import { nodeGpu } from '../src/lib/lightmodel/v2/gpu/gpuNode';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';
import type { ObservationV2 } from '../src/lib/calibration/v3/types';

export const BACKEND: 'cpu' | 'gpu' =
  process.env.BACKEND === 'gpu' ? 'gpu' : 'cpu';

let gpuApi: GPU | undefined;
let gpuBackend: Promise<GpuBackend> | undefined;

async function gpu(): Promise<GPU> {
  gpuApi ??= (await nodeGpu()) ?? undefined;
  if (!gpuApi) throw new Error('BACKEND=gpu: no WebGPU adapter');
  return gpuApi;
}

/** Time spent inside the kernel backend (the batches), for the pass-time report. */
export const kernelTime = { calls: 0, runs: 0, seconds: 0 };

/** The kernel backend of the run (one GPU device for all evaluations). */
export async function kernelBackend(): Promise<KernelBackend> {
  if (BACKEND === 'cpu') return cpuBackend;
  gpuBackend ??= (async () => {
    const b = await createGpuBackend(await gpu(), {
      ...(process.env.GPU_PPT
        ? { photonsPerThread: Number(process.env.GPU_PPT) }
        : {}),
    });
    if (!b) throw new Error('BACKEND=gpu: the GPU backend self-test failed');
    console.log(`BACKEND=gpu ${b.adapterInfo}`);
    return {
      ...b,
      runBatch: async (inputs) => {
        const t0 = performance.now();
        const out = await b.runBatch(inputs);
        kernelTime.calls++;
        kernelTime.runs += inputs.length;
        kernelTime.seconds += (performance.now() - t0) / 1000;
        return out;
      },
    };
  })();
  return gpuBackend;
}

/**
 * Worker threads of the CPU path: env SIM_WORKERS, else every core the process may use. 1 or less runs on the calling
 * thread (the old path). The pool returns the items in order and every item carries its own seed, so the numbers do
 * not depend on this count (tests: engine.test.ts, evalpool.test.ts).
 */
export const WORKERS = Math.max(
  0,
  process.env.SIM_WORKERS !== undefined
    ? Math.floor(Number(process.env.SIM_WORKERS))
    : availableParallelism(),
);
let cpuPoolP: Promise<EvalPool> | undefined;
/** The CPU evaluation pool of the run (one pool, started on first use, one item per message). */
export function cpuPool(): Promise<EvalPool> {
  cpuPoolP ??=
    WORKERS > 1 ? nodeWorkerPool(WORKERS, 1) : Promise.resolve(inThreadPool());
  return cpuPoolP;
}

/** Ends the pool's threads (call once at the end of a sim). */
export async function closeCpuPool(): Promise<void> {
  if (cpuPoolP) (await cpuPoolP).close();
  cpuPoolP = undefined;
}

/** One evaluation request (what the engine's generators yield). */
export async function evalReq(req: EvalRequest): Promise<EvalItemResult[]> {
  return BACKEND === 'cpu'
    ? (await cpuPool()).run(req)
    : evalRequestBatch(req, await kernelBackend());
}

/** A whole fit on the chosen backend. */
export async function fitBackend(
  model0: ModelV2,
  obs: ObservationV2[],
  opts: FitV2Options,
): Promise<FitV2Result> {
  if (BACKEND === 'cpu')
    return runFitV2(model0, obs, {
      ...opts,
      workers: WORKERS > 1 ? WORKERS : 0,
    });
  await kernelBackend();
  return runFitV2(model0, obs, {
    ...opts,
    backend: 'gpu',
    gpu: await gpu(),
    workers: 0,
  });
}
