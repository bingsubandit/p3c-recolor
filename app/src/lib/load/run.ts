// The page's side of reading a model: in a one-shot worker, so that the page stays usable; aborting terminates it,
// so the latest request wins. Without workers (node, jsdom) the job runs on the calling thread.
import JSZip from 'jszip';
import type { MappingMode } from '../onestep/solve';
import {
  convertJob,
  convertSettings,
  type Converted,
} from '../textured/convertJob';
import { bedCenter, convertSource, type UserParams } from '../textured/index';
import { readTexturedFiles, type InputFile } from '../textured/read';
import type { MissingKind, SourceMesh } from '../textured/types';
import { load, type RawModel } from '../threemf/load';
import type { LoadedModel } from '../types';
import { runWorkerOnce } from '../workers';
// inline: the single-file build cannot load a separate worker script (see lightmodel/bake.ts)
import LoadWorker from './load.worker?worker&inline';
import ThreemfWorker from './threemf.worker?worker&inline';
import {
  LoadError,
  type LoadJob,
  type LoadStage,
  type ReadTextured,
} from './job';
import type { ReadThreemf } from './threemfJob';

export interface LoadWorkers {
  threemf(): Worker;
  textured(): Worker;
}

let workers: LoadWorkers | null =
  typeof Worker === 'undefined'
    ? null
    : {
        threemf: () => new ThreemfWorker(),
        textured: () => new LoadWorker(),
      };

/** Tests: run the jobs in these workers (null: on the calling thread). */
export function setLoadWorkers(to: LoadWorkers | null): void {
  workers = to;
}

type Reply<T> =
  { done: T } | { error: string; stage?: LoadStage; missing?: MissingKind[] };

function run<T>(
  worker: () => Worker,
  job: LoadJob | ArrayBuffer,
  signal: AbortSignal | undefined,
  transfer?: Transferable[],
): Promise<T> {
  signal?.throwIfAborted();
  return runWorkerOnce<T, Reply<T>>(worker(), job, {
    signal,
    transfer,
    onMessage: (r) => {
      if ('error' in r)
        throw r.stage
          ? new LoadError(r.error, r.stage, r.missing)
          : new Error(r.error);
      return { value: r.done };
    },
  });
}

/** `load` off the main thread. */
export async function readThreemf(
  bytes: ArrayBuffer,
  signal?: AbortSignal,
): Promise<LoadedModel> {
  if (!workers) {
    const model = await load(bytes);
    signal?.throwIfAborted();
    return model;
  }
  const { model, nSource } = await run<ReadThreemf>(
    workers.threemf,
    bytes,
    signal,
  );
  const zip = await JSZip.loadAsync(bytes);
  signal?.throwIfAborted();
  return { ...model, raw: { zip, nSource } satisfies RawModel };
}

/** `convertSource` off the main thread. Rejects with AbortError when aborted. */
export function convertInWorker(
  src: SourceMesh,
  params: UserParams,
  mappingMode: MappingMode | undefined,
  signal: AbortSignal,
): Promise<Converted> {
  if (!workers)
    return Promise.resolve().then(() =>
      convertSource(src, params, { mappingMode }),
    );
  return run<Converted>(
    workers.textured,
    { kind: 'convert', job: convertJob(src, params, mappingMode, bedCenter()) },
    signal,
  );
}

/**
 * Read a textured or vertex-coloured model and reduce it to colours, both in one worker, so that neither the source
 * mesh nor its textures are copied between threads. The files' buffers are given away: copy what is to be kept
 * before calling.
 */
export async function readTextured(
  files: InputFile[],
  params: UserParams,
  mappingMode: MappingMode | undefined,
  signal: AbortSignal,
): Promise<ReadTextured> {
  const here = async (): Promise<ReadTextured> => {
    let src: SourceMesh;
    try {
      src = await readTexturedFiles(files);
    } catch (e) {
      throw new LoadError(
        (e as Error).message,
        'read',
        (e as Partial<LoadError>).missing,
      );
    }
    signal.throwIfAborted();
    const converted = await convertInWorker(src, params, mappingMode, signal);
    return { src, converted };
  };
  // textures are decoded on an OffscreenCanvas where the page has no document to make a canvas with
  if (!workers || typeof OffscreenCanvas === 'undefined') return here();
  // three's FBXLoader needs a document for some texture types: an FBX the worker cannot read is read here
  const fbx = files.some((f) => /\.fbx$/i.test(f.name));
  const convert = convertSettings(params, mappingMode, bedCenter());
  try {
    const read = await run<ReadTextured>(
      workers.textured,
      { kind: 'textured', files, convert },
      signal,
      fbx
        ? undefined
        : [...new Set(files.map((f) => f.data.buffer as ArrayBuffer))],
    );
    // unpacking the reply and what the caller does with it are each a task of their own
    await new Promise((r) => setTimeout(r, 0));
    signal.throwIfAborted();
    return read;
  } catch (e) {
    if (fbx && (e as Partial<LoadError>).stage === 'read') return here();
    throw e;
  }
}
