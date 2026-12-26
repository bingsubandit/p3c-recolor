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
 * `files` are the bytes the project store keeps (null for a model that is not stored); `texInfo` is the result of a
 * textured model's reduction (its settings are on the object that shows it, lib/scene/scene.ts).
 */
export interface ModelRef {
  readonly loaded: LoadedModel;
  readonly source: SourceMesh | null;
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

/** The distinct sources (by identity) of one state of the plate. */
const sourcesOf = (doc: ProjectDoc): Set<ModelRef> =>
  new Set(doc.objects.map((o) => o.source));

const sumBytes = (refs: Iterable<ModelRef>): number => {
  let n = 0;
  for (const r of refs) n += modelBytes(r);
  return n;
};

/**
 * Sources held only by history may total at most the bytes of the largest state in the timeline, and be no more
 * than that state has. Derived from the app's own peak: a replace already holds two plates while the new one is
 * installed, so history may hold as much at rest. For plates of one object that is one model besides the open one
 * (also after a Clear: it can be brought back). A step over the bound is dropped with everything before it; steps
 * that keep the same sources (palette edits, moves) cost O(palette) and are only capped by count.
 */
export const retainModels: Retain<ProjectDoc> = (past, present) => {
  const held = sourcesOf(present);
  const besides = new Set<ModelRef>();
  let bytes = sumBytes(held);
  let count = held.size;
  for (let i = past.length - 1; i >= 0; i--) {
    const there = sourcesOf(past[i].before);
    for (const m of there) if (!held.has(m)) besides.add(m);
    bytes = Math.max(bytes, sumBytes(there));
    count = Math.max(count, there.size);
    if (besides.size > count || sumBytes(besides) > bytes)
      return past.slice(i + 1);
  }
  return past;
};

/** Bytes of every distinct model the timeline holds, for the `?debug` counter and the tests. */
export function retainedModelBytes(
  past: readonly PastStep<ProjectDoc>[],
  present: ProjectDoc,
): number {
  const seen = sourcesOf(present);
  for (const s of past) for (const m of sourcesOf(s.before)) seen.add(m);
  return sumBytes(seen);
}
