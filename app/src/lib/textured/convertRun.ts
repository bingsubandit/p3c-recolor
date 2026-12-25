// The page's side of a conversion: in a worker, so that the page stays usable, and cancellable.
import { runWorkerOnce } from '../workers';
import type { MappingMode } from '../onestep/solve';
// inline: the single-file build cannot load a separate worker script (see lightmodel/bake.ts)
import ConvertWorker from './convert.worker?worker&inline';
import { convertJob, type Converted } from './convertJob';
import { bedCenter, convertSource, type UserParams } from './index';
import type { SourceMesh } from './types';

type Reply = { done: Converted } | { error: string };

/** `convertSource` off the main thread (on it where there are no workers). Rejects with AbortError when aborted. */
export function convertInWorker(
  src: SourceMesh,
  params: UserParams,
  mappingMode: MappingMode | undefined,
  signal: AbortSignal,
): Promise<Converted> {
  if (typeof Worker === 'undefined')
    return Promise.resolve().then(() =>
      convertSource(src, params, { mappingMode }),
    );
  return runWorkerOnce<Converted, Reply>(
    new ConvertWorker(),
    convertJob(src, params, mappingMode, bedCenter()),
    {
      signal,
      onMessage: (r) => {
        if ('error' in r) throw new Error(r.error);
        return { value: r.done };
      },
    },
  );
}
