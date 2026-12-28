// Reading files into the geometry of an object, without touching the open project: what "Add model…" and the restore
// of a project of several do.
import type { MatchMode } from '../optimizer';
import {
  DEFAULT_CONVERT,
  extOf,
  isSupportedName,
  isTexturedName,
  type InputFile,
} from '../io';
import { leaf } from '../files/names';
import { loadPrepared } from '../orient/run';
import type { StoredFile } from '../state/session';
import { readTextured, readThreemf } from '../load/run';
import { platesOf } from '../threemf/assemble';
import type { RawModel } from '../threemf/load';
import type { ModelRef, TexParams } from '../undo/modelRef';

/** One model to read: its name and files (a texture goes with its model). */
export interface ModelFiles {
  name: string;
  files: File[];
}

/** Every 3MF and every textured model among `files` is one model; textured ones take the other files with them. */
export function modelsIn(files: readonly File[]): ModelFiles[] {
  const ok = files.filter((f) => isSupportedName(f.name));
  const own = (f: File) => extOf(f.name) === '3mf' || isTexturedName(f.name);
  const extra = ok.filter((f) => !own(f));
  return ok.filter(own).map((f) => ({
    name: leaf(f.name),
    files: extOf(f.name) === '3mf' ? [f] : [f, ...extra],
  }));
}

/** How many plates of the model's file hold something; a textured model has none of its own. */
export async function platesIn(ref: ModelRef): Promise<number> {
  const zip = (ref.loaded.raw as Partial<RawModel> | undefined)?.zip;
  return zip ? platesOf(zip) : 0;
}

export interface ReadModel {
  ref: ModelRef;
  /** textured only: the settings it was converted with */
  tex?: TexParams;
}

export async function readModel(
  { files }: ModelFiles,
  o: { tex?: TexParams; mode: MatchMode; signal: AbortSignal },
): Promise<ReadModel> {
  const [main] = files;
  if (extOf(main.name) === '3mf') {
    const data = await main.arrayBuffer();
    const loaded = await readThreemf(data, o.signal);
    await loadPrepared(loaded);
    return {
      ref: {
        loaded,
        source: null,
        texInfo: null,
        files: [{ name: leaf(main.name), data }],
      },
    };
  }
  const inputs: InputFile[] = await Promise.all(
    files.map(async (f) => ({
      name: f.name,
      data: new Uint8Array(await f.arrayBuffer()),
    })),
  );
  o.signal.throwIfAborted();
  const tex = o.tex ?? {
    sizeMm: DEFAULT_CONVERT.sizeMm,
    paletteSize: DEFAULT_CONVERT.paletteSize,
  };
  // before the read: it takes the inputs' buffers
  const stored: StoredFile[] = inputs.map((f) => ({
    name: f.name,
    data: f.data.slice().buffer,
  }));
  const { src, converted: r } = await readTextured(
    inputs,
    tex,
    o.mode,
    o.signal,
  );
  await loadPrepared(r.model);
  return {
    ref: {
      loaded: r.model,
      source: src,
      texMode: o.mode,
      texInfo: {
        leaves: r.stats.leaves,
        tris: r.stats.sourceTris,
        warnings: src.warnings,
      },
      files: stored,
    },
    tex,
  };
}
