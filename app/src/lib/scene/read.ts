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
import { commonDirs } from '../files/match';
import { stemOf } from '../textured/read';
import type { SourceMesh } from '../textured/types';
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
  /** of several models: the files that are not this one's alone */
  of?: Map<File, InputFile['of']>;
}

/** Every 3MF and every textured model among `files` is one model; textured ones take the other files with them. */
export function modelsIn(files: readonly File[]): ModelFiles[] {
  const ok = files.filter((f) => isSupportedName(f.name));
  const own = (f: File) => extOf(f.name) === '3mf' || isTexturedName(f.name);
  const extra = ok.filter((f) => !own(f));
  const textured = ok.filter((f) => isTexturedName(f.name));
  return ok.filter(own).map((f) => {
    const name = leaf(f.name);
    if (extOf(f.name) === '3mf') return { name, files: [f] };
    const of = new Map(extra.map((x) => [x, claimOn(x, f, textured)]));
    return { name, files: [f, ...extra], of };
  });
}

/**
 * Whose `file` is, seen from `model`: a model whose folders reach further down its path, or an OBJ whose name an MTL
 * has, makes it theirs; a tie makes it shared. Only an OBJ claims an MTL, and a PLY claims nothing.
 */
function claimOn(
  file: File,
  model: File,
  textured: readonly File[],
): InputFile['of'] {
  const mtl = extOf(file.name) === 'mtl';
  const claimants = textured.filter((m) =>
    mtl ? extOf(m.name) === 'obj' : extOf(m.name) !== 'ply',
  );
  const near = (m: File) => commonDirs(m.name, file.name);
  const best = Math.max(...claimants.map(near));
  const named = (m: File) => mtl && stemOf(m.name) === stemOf(file.name);
  if (near(model) < best || (!named(model) && claimants.some(named)))
    return claimants.length ? 'theirs' : undefined;
  return claimants.filter((m) => near(m) === best).length > 1
    ? 'shared'
    : undefined;
}

/**
 * The files to keep of those `src` was read from: what it used; while it lacks some, also what could complete it
 * later, but nothing of another model's.
 */
export function keptFiles(
  inputs: readonly InputFile[],
  stored: readonly StoredFile[],
  src: SourceMesh,
): StoredFile[] {
  const used = new Set(src.used);
  return stored.filter((_, i) => {
    const { name, of } = inputs[i];
    return (
      used.has(i) ||
      (!!src.missing &&
        of !== 'theirs' &&
        !(of === 'shared' && extOf(name) === 'mtl'))
    );
  });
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
  { files, of }: ModelFiles,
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
      of: of?.get(f),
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
      files: keptFiles(inputs, stored, src),
    },
    tex,
  };
}
