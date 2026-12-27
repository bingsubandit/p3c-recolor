// The scene: the objects on the plate (project/research/multi-object.md, section 3). The palette is one per plate,
// keyed by colour id; every object keeps its file's own extruder numbers (`LoadedModel` is unchanged) and maps them
// to colour ids with `colours`. Per-model functions get a local view: plate values looked up through that map.
import type { Rot } from '../orientation';
import { ROT_IDENT } from '../orientation';
import { addAreas, shares, type AreaSum } from '../palette';
import type { ModelRef, TexParams } from '../undo/modelRef';
import type { ColorAssignment, GroupKind, LoadedModel } from '../types';
import type { PaletteState } from '../palette';
import { deepEqual } from '../undo/equal';

/** the file's extruder number -> palette colour id */
export type ColourMap = Record<number, number>;

export interface PlacedObject {
  /** never reused */
  readonly id: number;
  /** display and export base name */
  readonly name: string;
  /** the geometry: immutable, shared by every copy and every undo step */
  readonly source: ModelRef;
  readonly colours: ColourMap;
  /** print orientation applied on top of the loaded model */
  readonly rot: Rot;
  /** footprint centre on the bed; null = as in the file */
  readonly at: [number, number] | null;
  /** textured only: the size and palette colours its conversion was made with */
  readonly tex?: TexParams;
}

let lastId = 0;
export const newObjectId = (): number => ++lastId;
/** A stored object keeps its id: later ones must not take it. */
export const reserveObjectId = (id: number): void => {
  lastId = Math.max(lastId, id);
};

/** Every number maps to itself: the first object of a plate. */
export const identityColours = (m: LoadedModel): ColourMap =>
  Object.fromEntries(m.usedExtruders.map((e) => [e, e]));

export function placedObject(
  source: ModelRef,
  name: string,
  o: Partial<Pick<PlacedObject, 'id' | 'colours' | 'rot' | 'at' | 'tex'>> = {},
): PlacedObject {
  const id = o.id ?? newObjectId();
  reserveObjectId(id);
  return {
    id,
    name,
    source,
    colours: o.colours ?? identityColours(source.loaded),
    rot: o.rot ?? ROT_IDENT,
    at: o.at ?? null,
    ...(o.tex ? { tex: o.tex } : {}),
  };
}

/** Equality of two plates. Sources are compared by identity (their arrays are far too large to walk). */
export const sameObjects = (
  a: readonly PlacedObject[],
  b: readonly PlacedObject[],
): boolean =>
  a === b ||
  (a.length === b.length &&
    a.every((x, i) => {
      const y = b[i];
      if (x === y) return true;
      const { source: s, ...rx } = x;
      const { source: t, ...ry } = y;
      return s === t && deepEqual(rx, ry);
    }));

type Shape = Pick<PlacedObject, 'source' | 'colours'>;

/**
 * See-through colours are never shared between objects: every later object that uses one gets a colour id of its own,
 * with the same target, mix and setting, merged among themselves as the originals are. `copies`: [the id, its copy].
 * Nothing to do: the arguments.
 */
export function ownSeeThrough(
  objects: readonly PlacedObject[],
  pal: PaletteState,
): {
  objects: readonly PlacedObject[];
  pal: PaletteState;
  copies: readonly (readonly [number, number])[];
} {
  let next = Math.max(0, ...Object.keys(pal.targets).map(Number)) + 1;
  const taken = new Set<number>();
  const copies: [number, number][] = [];
  const links = [...pal.links];
  const out = objects.map((o) => {
    const renamed = new Map<number, number>();
    const colours: ColourMap = {};
    for (const [e, id] of Object.entries(o.colours)) {
      if (pal.transparency?.[id] && taken.has(id)) {
        if (!renamed.has(id)) {
          renamed.set(id, next);
          copies.push([id, next++]);
        }
        colours[+e] = renamed.get(id)!;
      } else colours[+e] = id;
    }
    for (const id of Object.values(o.colours)) taken.add(id);
    for (const [a, b] of pal.links)
      if (renamed.has(a) && renamed.has(b))
        links.push([renamed.get(a)!, renamed.get(b)!]);
    return renamed.size ? { ...o, colours } : o;
  });
  if (!copies.length) return { objects, pal, copies };
  const copied = <T>(of: Record<number, T>): Record<number, T> => ({
    ...of,
    ...Object.fromEntries(
      copies.flatMap(([from, to]) =>
        of[from] === undefined ? [] : [[to, of[from]]],
      ),
    ),
  });
  const also = (ids: number[]) => [
    ...ids,
    ...copies.flatMap(([from, to]) => (ids.includes(from) ? [to] : [])),
  ];
  return {
    objects: out,
    copies,
    pal: {
      ...pal,
      targets: copied(pal.targets),
      recipes: copied(pal.recipes),
      transparency: copied(pal.transparency!),
      locked: also(pal.locked),
      separated: also(pal.separated),
      ...(pal.custom ? { custom: also(pal.custom) } : {}),
      links,
    },
  };
}

/** Surface-area share (0..1) per colour id over the whole plate: absolute areas are summed, then normalised once. */
export function sceneAreas(objects: readonly Shape[]): Record<number, number> {
  const sum: AreaSum = { byId: {}, total: 0 };
  for (const o of objects) {
    const m = o.source.loaded;
    addAreas(
      sum,
      m.positions,
      m.states,
      m.usedExtruders[0] ?? 1,
      (e) => o.colours[e] ?? e,
    );
  }
  return shares(sum);
}

/** The plate's colours in the shape of one model's: ids, their colours in the files, and which may be see-through. */
export type SceneColours = Pick<
  LoadedModel,
  'usedExtruders' | 'sourcePalette' | 'groupKinds'
>;

/**
 * A colour id takes the colour of the first object that uses it. It is a 'part' only if it is one in every object
 * that uses it.
 */
export function sceneColours(objects: readonly Shape[]): SceneColours {
  const sourcePalette: string[] = [];
  const kinds: Record<number, GroupKind> = {};
  const ids = new Set<number>();
  for (const o of objects) {
    const m = o.source.loaded;
    for (const e of m.usedExtruders) {
      const id = o.colours[e] ?? e;
      const kind = m.groupKinds?.[e] ?? 'paint';
      if (!ids.has(id)) {
        ids.add(id);
        sourcePalette[id - 1] = m.sourcePalette[e - 1] ?? '#808080';
        kinds[id] = kind;
      } else if (kind !== 'part') kinds[id] = 'paint';
    }
  }
  return {
    usedExtruders: [...ids].sort((a, b) => a - b),
    sourcePalette,
    groupKinds: kinds,
  };
}

// ---- local view: what a plate value looks like to one object ------------------------------------------

const entries = (colours: ColourMap): [number, number][] =>
  Object.entries(colours).map(([e, id]) => [+e, id]);

/** The object's extruders that print one of these colour ids, ascending. */
export const localIds = (
  colours: ColourMap,
  ids: Iterable<number>,
): number[] => {
  const set = new Set(ids);
  return entries(colours)
    .filter(([, id]) => set.has(id))
    .map(([e]) => e)
    .sort((a, b) => a - b);
};

/** A record keyed by colour id, keyed by the object's extruders. */
export function localRecord<T>(
  colours: ColourMap,
  byId: Readonly<Record<number, T>>,
): Record<number, T> {
  const out: Record<number, T> = {};
  for (const [e, id] of entries(colours))
    if (byId[id] !== undefined) out[e] = byId[id];
  return out;
}

/** Assignments made for colour ids, as the object's extruders see them. */
export function localAssignments(
  colours: ColourMap,
  assignments: readonly ColorAssignment[],
): ColorAssignment[] {
  const byId = new Map(assignments.map((a) => [a.sourceExtruder, a]));
  return entries(colours)
    .sort((a, b) => a[0] - b[0])
    .flatMap(([e, id]) => {
      const a = byId.get(id);
      return a ? [{ ...a, sourceExtruder: e }] : [];
    });
}

/**
 * A local view that keeps its identity while the plate value and the object's colour map keep theirs: what depends
 * on it (the viewer's materials and colour tables) is not redone when only an object's place changes.
 */
export function cachedView<V extends object, R>(
  view: (colours: ColourMap, value: V) => R,
): (colours: ColourMap, value: V) => R {
  const cache = new WeakMap<V, WeakMap<ColourMap, R>>();
  return (colours, value) => {
    let byColours = cache.get(value);
    if (!byColours) cache.set(value, (byColours = new WeakMap()));
    if (!byColours.has(colours)) byColours.set(colours, view(colours, value));
    return byColours.get(colours)!;
  };
}
