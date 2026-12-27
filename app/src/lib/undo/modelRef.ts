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

type Buffers = Map<ArrayBufferLike, number>;

/** The buffers a model holds. Shares of one file hold the same ones: each counts once. */
function addBuffers(of: Buffers, ref: ModelRef): void {
  const add = (b: ArrayBufferLike) => of.set(b, b.byteLength);
  const view = (a: ArrayBufferView | undefined) => a && add(a.buffer);
  const m = ref.loaded;
  view(m.positions);
  view(m.states);
  view(m.partIds);
  const s = ref.source;
  if (s) {
    for (const a of [s.pos, s.uv, s.uv1, s.color, s.tris, s.triMat]) view(a);
    for (const mat of s.materials) view(mat.tex?.rgb);
  }
  for (const f of ref.files ?? []) add(f.data);
}

const sumBytes = (refs: Iterable<ModelRef>): number => {
  const buffers: Buffers = new Map();
  for (const r of refs) addBuffers(buffers, r);
  let n = 0;
  for (const bytes of buffers.values()) n += bytes;
  return n;
};

/**
 * Bytes a model holds: the buffers of the render mesh and the source mesh, decoded textures and the stored
 * files. The opaque `raw` handle of the loader is not counted (its size is not known to us).
 */
export const modelBytes = (ref: ModelRef | null): number =>
  ref ? sumBytes([ref]) : 0;

/** The distinct sources (by identity) of one state of the plate. */
const sourcesOf = (doc: ProjectDoc): Set<ModelRef> =>
  new Set(doc.objects.map((o) => o.source));

/** The meshes among these sources: the shares of a file have the states of one. */
const meshesOf = (refs: Iterable<ModelRef>): Set<ArrayBufferLike> =>
  new Set([...refs].map((r) => r.loaded.states.buffer));

/**
 * Meshes held only by history may add at most the bytes of the largest state in the timeline, and be no more
 * than that state has. Derived from the app's own peak: a replace already holds two plates while the new one is
 * installed, so history may hold as much at rest. For plates of one object that is one model besides the open one
 * (also after a Clear: it can be brought back). A step over the bound is dropped with everything before it; steps
 * that keep the same sources (palette edits, moves) cost O(palette) and are only capped by count.
 */
export const retainModels: Retain<ProjectDoc> = (past, present) => {
  const held = sourcesOf(present);
  const all = new Set(held);
  const heldBytes = sumBytes(held);
  const heldMeshes = meshesOf(held);
  let bytes = heldBytes;
  let count = heldMeshes.size;
  for (let i = past.length - 1; i >= 0; i--) {
    const there = sourcesOf(past[i].before);
    for (const m of there) all.add(m);
    bytes = Math.max(bytes, sumBytes(there));
    count = Math.max(count, meshesOf(there).size);
    const besides = [...meshesOf(all)].filter((m) => !heldMeshes.has(m));
    if (besides.length > count || sumBytes(all) - heldBytes > bytes)
      return past.slice(i + 1);
  }
  return past;
};

/** Bytes of every distinct buffer the timeline holds, for the `?debug` counter and the tests. */
export function retainedModelBytes(
  past: readonly PastStep<ProjectDoc>[],
  present: ProjectDoc,
): number {
  const seen = sourcesOf(present);
  for (const s of past) for (const m of sourcesOf(s.before)) seen.add(m);
  return sumBytes(seen);
}
