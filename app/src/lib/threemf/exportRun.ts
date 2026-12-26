// The page's side of an export: in a worker, so that the page stays usable, and cancellable.
import { runWorkerOnce } from '../workers';
// inline: the single-file build cannot load a separate worker script (see lightmodel/bake.ts)
import ExportWorker from './export.worker?worker&inline';
import { runExport, type ExportJob, type ExportOutput } from './exportCore';

type Reply = { done: ExportOutput } | { error: string };

/** `runExport` off the main thread (on it where there are no workers). Rejects with AbortError when aborted. */
export function exportInWorker(
  job: ExportJob,
  signal?: AbortSignal,
): Promise<ExportOutput> {
  signal?.throwIfAborted();
  if (typeof Worker === 'undefined') return runExport(job);
  return runWorkerOnce<ExportOutput, Reply>(new ExportWorker(), job, {
    signal,
    onMessage: (r) => {
      if ('error' in r) throw new Error(r.error);
      return { value: r.done };
    },
  });
}
