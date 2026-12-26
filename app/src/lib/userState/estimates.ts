// The estimates of filament sets as loading a setup file needs them: seconds of Monte Carlo, in a worker (on the
// main thread where Worker is missing: node, jsdom), with the progress the app shows.
import { modelFromSetAsync, type FilamentSet } from '../filaments';
import type { Model } from '../lightmodel/model';
import { runWorkerOnce } from '../workers';
import EstimateWorker from './estimate.worker?worker&inline';

export interface EstimateJob {
  set: FilamentSet;
  /** the shared terms to invert under; none: the generic ones */
  shared?: Model | Pick<Model, 'rback' | 'ri' | 'layer' | 'depth'>;
}

export async function modelsFor(
  jobs: readonly EstimateJob[],
  onProgress: (frac: number) => void,
): Promise<Model[]> {
  const out: Model[] = [];
  for (const [i, { set, shared }] of jobs.entries())
    out.push(
      await modelFromSetAsync(set, {
        ...(shared ? { shared } : {}),
        onProgress: (done, total) =>
          onProgress((i + done / total) / jobs.length),
      }),
    );
  return out;
}

let progress: number | null = null;
const listeners = new Set<() => void>();
function setProgress(next: number | null): void {
  progress = next;
  for (const l of listeners) l();
}
export const subscribeEstimateProgress = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
/** 0..1 while the estimates of a file that is being loaded are computed, else null. */
export const getEstimateProgress = (): number | null => progress;

export async function computeEstimates(
  jobs: readonly EstimateJob[],
): Promise<Model[]> {
  if (!jobs.length) return [];
  setProgress(0);
  try {
    if (typeof Worker === 'undefined')
      return await modelsFor(jobs, setProgress);
    return await runWorkerOnce<
      Model[],
      { frac?: number; models?: Model[]; error?: string }
    >(new EstimateWorker(), jobs, {
      onMessage: (m) => {
        if (m.error !== undefined) throw new Error(m.error);
        if (m.models) return { value: m.models };
        setProgress(m.frac ?? 0);
        return undefined;
      },
    });
  } finally {
    setProgress(null);
  }
}
