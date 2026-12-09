// The seam between the predictions and the photon kernel. A prediction (predictObsGen) asks for kernel runs one after
// the other; a driver gathers the pending runs of many predictions and hands them to a backend as one batch. The CPU
// backend runs them one by one on the WebAssembly kernel; the GPU backend (gpu/backend.ts) dispatches the batch at once.
import { runKernel } from './kernel';
import type { KernelInput, KernelOutput } from './types';

export type BackendName = 'cpu' | 'gpu';

export interface KernelBackend {
  readonly name: BackendName;
  /** The outputs of `inputs`, in order. A fixed input (seed included) gives the same output on every call. */
  runBatch(inputs: KernelInput[]): Promise<KernelOutput[]>;
}

export const cpuBackend: KernelBackend = {
  name: 'cpu',
  runBatch: async (inputs) => inputs.map(runKernel),
};

/**
 * Drives generators that yield kernel inputs and return a result, in lockstep: every round collects the pending run of
 * each live generator into one batch. Results come back in generator order.
 */
export async function driveBatched<R>(
  gens: Generator<KernelInput, R, KernelOutput>[],
  backend: KernelBackend,
): Promise<R[]> {
  const out: R[] = new Array(gens.length);
  let live: { i: number; g: Generator<KernelInput, R, KernelOutput> }[] = [];
  let pending: KernelInput[] = [];
  gens.forEach((g, i) => {
    const s = g.next();
    if (s.done) out[i] = s.value;
    else {
      live.push({ i, g });
      pending.push(s.value);
    }
  });
  while (live.length) {
    const res = await backend.runBatch(pending);
    const nextLive: typeof live = [];
    const nextPending: KernelInput[] = [];
    live.forEach(({ i, g }, k) => {
      const s = g.next(res[k]);
      if (s.done) out[i] = s.value;
      else {
        nextLive.push({ i, g });
        nextPending.push(s.value);
      }
    });
    live = nextLive;
    pending = nextPending;
  }
  return out;
}
