// A share of a file: some of its build items as an object of their own. The file and its arrays are not copied
// (project/tracker.md U.19).
import type { RawModel } from '../threemf/load';
import { repeatsOf } from '../threemf/load';
import type { GroupKind, LoadedModel, ModelItem } from '../types';
import type { ModelRef } from '../undo/modelRef';

/** `LoadedModel.raw` of a share. */
export interface ShareRaw extends RawModel {
  /** indices in the file's build */
  items: number[];
  /** how far the share was lowered onto the bed, mm; the export lowers its build items by the same */
  drop: number;
}

export const isShare = (model: LoadedModel): boolean =>
  (model.raw as Partial<ShareRaw> | null | undefined)?.items !== undefined;

/** Half of the 0.2 mm first layer: an object starting lower prints the same first layer as one on the bed. */
const ON_BED_MM = 0.1;

const cache = new WeakMap<ModelRef, Map<string, ModelRef>>();

type Items = readonly (ModelItem & { first: number })[];

/** One run of triangles is a view into the file's array, several are a copy. */
function runs<T extends Float32Array | Uint16Array | Uint32Array>(
  all: T,
  items: Items,
  per: number,
): T {
  const views = items.map((i) => all.subarray(i.first * per, i.end * per) as T);
  if (items.every((i, k) => !k || i.first === items[k - 1].end))
    return all.subarray(
      items[0].first * per,
      items[items.length - 1].end * per,
    ) as T;
  const out = new (all.constructor as new (n: number) => T)(
    views.reduce((n, v) => n + v.length, 0),
  );
  let at = 0;
  for (const v of views) {
    out.set(v, at);
    at += v.length;
  }
  return out;
}

function build(ref: ModelRef, items: Items): ModelRef {
  const whole = ref.loaded;
  const { zip, nSource } = whole.raw as RawModel;
  let positions = runs(whole.positions, items, 9);
  let minZ = Infinity;
  for (let i = 2; i < positions.length; i += 3)
    if (positions[i] < minZ) minZ = positions[i];
  const drop = minZ > ON_BED_MM ? minZ : 0;
  if (drop) {
    positions = positions.slice();
    for (let i = 2; i < positions.length; i += 3) positions[i] -= drop;
  }
  const kinds: Record<number, GroupKind> = {};
  for (const item of items)
    for (const e of item.usedExtruders)
      if (kinds[e] !== 'paint') kinds[e] = item.groupKinds[e];
  let start = 0;
  const placements = items.flatMap((item) => {
    const at = start;
    start += item.end - item.first;
    return item.placements.map((p) => ({
      ...p,
      range: [p.range[0] + at, p.range[1] + at] as [number, number],
    }));
  });
  const repeats = repeatsOf(placements);
  const loaded: LoadedModel = {
    positions,
    states: runs(whole.states, items, 1),
    ...(whole.partIds ? { partIds: runs(whole.partIds, items, 1) } : {}),
    sourcePalette: whole.sourcePalette,
    usedExtruders: Object.keys(kinds)
      .map(Number)
      .sort((a, b) => a - b),
    groupKinds: kinds,
    ...(repeats.length ? { repeats } : {}),
    raw: {
      zip,
      nSource,
      items: items.map((i) => i.item),
      drop,
    } satisfies ShareRaw,
  };
  return { loaded, source: null, texInfo: null, files: ref.files };
}

/**
 * The object made of these build items (`ModelItem.item`) of `ref`, a whole file with `loaded.items`. The same
 * arguments give the same reference.
 */
export function shareOf(ref: ModelRef, items: readonly number[]): ModelRef {
  let of = cache.get(ref);
  if (!of) cache.set(ref, (of = new Map()));
  const key = items.join(',');
  let share = of.get(key);
  if (!share) {
    let first = 0;
    const all = (ref.loaded.items ?? []).map((i) => {
      const item = { ...i, first };
      first = i.end;
      return item;
    });
    const wanted = items.map((n) => {
      const item = all.find((i) => i.item === n);
      if (!item) throw new Error(`the file has no printed build item ${n}`);
      return item;
    });
    of.set(key, (share = build(ref, wanted)));
  }
  return share;
}
