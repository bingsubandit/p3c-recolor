import type { MatchMode } from '../optimizer';
import type { SourceMesh } from '../textured/types';
import type { StoredFile } from '../state/session';
import type { LoadedModel } from '../types';
import type { ProjectDoc } from './store';
import type { PastStep, Retain } from './history';

export interface TexParams {
  sizeMm: number;
  paletteSize: number;
}

export interface TexInfo {
  leaves: number;
  tris: number;
  warnings: string[];
}

/**
 * The geometry of an open model. Immutable and shared by reference between every snapshot that has it: nothing
 * writes into a LoadedModel (`orientModel` returns a new object), so a step never copies a mesh.
 * `files` are the bytes the project store keeps (null for a model that is not stored); `tex` and `texInfo` are
 * the textured-model settings the reduction was made with and its result.
 */
export interface ModelRef {
  readonly loaded: LoadedModel;
  readonly source: SourceMesh | null;
  readonly tex: TexParams | null;
  /** the Match colours mode a texture's conversion was made with (it may differ from the document's) */
  readonly texMode?: MatchMode;
  readonly texInfo: TexInfo | null;
  readonly files: readonly StoredFile[] | null;
}

const bytesOf = (a: ArrayBufferView | undefined): number => a?.byteLength ?? 0;

/**
 * Bytes a model holds: the typed arrays of the render mesh and the source mesh, decoded textures and the stored
 * files. The opaque `raw` handle of the loader is not counted (its size is not known to us).
 */
export function modelBytes(ref: ModelRef | null): number {
  if (!ref) return 0;
  const m = ref.loaded;
  let n = bytesOf(m.positions) + bytesOf(m.states) + bytesOf(m.partIds);
  const s = ref.source;
  if (s) {
    n +=
      bytesOf(s.pos) +
      bytesOf(s.uv) +
      bytesOf(s.uv1) +
      bytesOf(s.color) +
      bytesOf(s.tris) +
      bytesOf(s.triMat);
    for (const mat of s.materials) n += bytesOf(mat.tex?.rgb);
  }
  for (const f of ref.files ?? []) n += f.data.byteLength;
  return n;
}

/** Models a timeline holds besides the open one: the one a Clear or Open replaced. */
export const MODELS_BESIDES_CURRENT = 1;

/**
 * Distinct models (by identity) the whole timeline holds: the present one and the one every kept step replaced.
 * Rule derived from the app's own peak: a replace already holds two models while the new one is installed, so
 * history may hold the same two at rest. A step older than the second model is dropped with everything before it;
 * `ProjectDoc` steps that keep the same model (palette edits) cost O(palette) and are only capped by count.
 */
export const retainModels: Retain<ProjectDoc> = (past, present) => {
  const seen = new Set<ModelRef>();
  if (present.model) seen.add(present.model);
  // an empty present still takes its slot: Clear then Undo must be able to bring back the cleared model
  const slot = present.model ? 0 : 1;
  for (let i = past.length - 1; i >= 0; i--) {
    const m = past[i].before.model;
    if (m && !seen.has(m)) {
      if (seen.size + slot > MODELS_BESIDES_CURRENT) return past.slice(i + 1);
      seen.add(m);
    }
  }
  return past;
};

/** Bytes of every distinct model the timeline holds, for the `?debug` counter and the tests. */
export function retainedModelBytes(
  past: readonly PastStep<ProjectDoc>[],
  present: ProjectDoc,
): number {
  const seen = new Set<ModelRef>();
  if (present.model) seen.add(present.model);
  for (const s of past) if (s.before.model) seen.add(s.before.model);
  let n = 0;
  for (const m of seen) n += modelBytes(m);
  return n;
}
