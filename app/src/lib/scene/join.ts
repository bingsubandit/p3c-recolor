// Objects joining and leaving the palette of a plate (project/research/multi-object.md, "Palette"). Every object has
// colour ids of its own; equal colours of two objects share a row through a merge link, so Unmerge separates them.
import type { PaletteState } from '../palette';
import { paletteHasEdits } from '../paletteFresh';
import { sceneColours, type ColourMap, type PlacedObject } from './scene';

type Objects = readonly PlacedObject[];

const HEX_FALLBACK = '#808080';

const kindOf = (o: PlacedObject, e: number) =>
  o.source.loaded.groupKinds?.[e] ?? 'paint';

/**
 * The colours of `object` (its `colours` are ignored) added to the palette, and the object put at `index`. A colour
 * with exactly the hex and kind of one that another object has, neither see-through, is linked to it and takes its
 * recipe; the others are new rows. Recipes of new rows are left for `solve`.
 */
export function joinObject(
  objects: Objects,
  pal: PaletteState,
  object: PlacedObject,
  index = objects.length,
): { objects: PlacedObject[]; pal: PaletteState } {
  let next = Math.max(0, ...Object.keys(pal.targets).map(Number)) + 1;
  const m = object.source.loaded;
  const targets = { ...pal.targets };
  const recipes = { ...pal.recipes };
  const links = [...pal.links];
  const colours: ColourMap = {};
  for (const e of m.usedExtruders) {
    const id = next++;
    colours[e] = id;
    const hex = m.sourcePalette[e - 1] ?? HEX_FALLBACK;
    targets[id] = hex;
    let same: number | undefined;
    for (const other of objects) {
      for (const [k, at] of Object.entries(other.colours))
        if (
          pal.targets[at]?.toLowerCase() === hex.toLowerCase() &&
          !pal.transparency?.[at] &&
          kindOf(other, +k) === kindOf(object, e)
        ) {
          same = at;
          break;
        }
      if (same !== undefined) break;
    }
    if (same === undefined) continue;
    links.push([same, id]);
    if (recipes[same]) recipes[id] = recipes[same];
  }
  const out = [...objects];
  out.splice(index, 0, { ...object, colours });
  return { objects: out, pal: { ...pal, targets, recipes, links } };
}

/** The connected colour ids of every link, each set once. */
function linked(pal: PaletteState): number[][] {
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    const p = parent.get(x) ?? x;
    if (p === x) return x;
    const r = find(p);
    parent.set(x, r);
    return r;
  };
  for (const [a, b] of pal.links) {
    const ra = find(a),
      rb = find(b);
    if (ra !== rb) parent.set(Math.max(ra, rb), Math.min(ra, rb));
  }
  const by = new Map<number, number[]>();
  for (const id of new Set(pal.links.flat())) {
    const r = find(id);
    by.set(r, [...(by.get(r) ?? []), id]);
  }
  return [...by.values()].map((g) => g.sort((a, b) => a - b));
}

const chain = (ids: readonly number[]): [number, number][] =>
  ids.slice(1).map((id, i) => [ids[i], id]);

/**
 * The object taken off the plate and its colour ids out of the palette. A row it shared keeps the others together
 * with their lock and hand-set mix. `renamed` maps the ids of rows that lost their smallest member.
 */
export function removeObject<T extends Pick<PlacedObject, 'id' | 'colours'>>(
  objects: readonly T[],
  pal: PaletteState,
  objectId: number,
): {
  objects: T[];
  pal: PaletteState;
  /** old row id -> new row id, undefined: the row is gone */
  rows: (id: number) => number | undefined;
} {
  const out = objects.filter((o) => o.id !== objectId);
  const used = new Set(out.flatMap((o) => Object.values(o.colours)));
  const gone = new Set(
    Object.values(objects.find((o) => o.id === objectId)?.colours ?? {}).filter(
      (id) => !used.has(id),
    ),
  );
  const locked = new Set(pal.locked);
  const custom = new Set(pal.custom ?? []);
  const moved = new Map<number, number | undefined>();
  for (const id of gone) moved.set(id, undefined);
  let links = pal.links.filter(([a, b]) => !gone.has(a) && !gone.has(b));
  for (const group of linked(pal)) {
    if (!group.some((id) => gone.has(id))) continue;
    const left = group.filter((id) => !gone.has(id));
    links = links.filter(([a]) => !left.includes(a));
    links.push(...chain(left));
    if (!left.length) continue;
    moved.set(group[0], left[0]);
    for (const set of [locked, custom])
      if (group.some((id) => set.has(id))) set.add(left[0]);
  }
  const keep = <T>(of: Record<number, T>): Record<number, T> =>
    Object.fromEntries(Object.entries(of).filter(([k]) => !gone.has(+k)));
  const left = (ids: Iterable<number>) =>
    [...ids].filter((id) => !gone.has(id));
  return {
    objects: out,
    pal: {
      ...pal,
      targets: keep(pal.targets),
      recipes: keep(pal.recipes),
      ...(pal.transparency ? { transparency: keep(pal.transparency) } : {}),
      locked: left(locked),
      separated: left(pal.separated),
      ...(pal.custom ? { custom: left(custom) } : {}),
      links,
    },
    rows: (id) => (moved.has(id) ? moved.get(id) : id),
  };
}

/** See-through colours are never shared between objects: links of see-through rows stay within one object. */
export function unshareSeeThrough(
  objects: Objects,
  pal: PaletteState,
): PaletteState {
  let links = pal.links;
  for (const group of linked(pal)) {
    if (!group.some((id) => pal.transparency?.[id])) continue;
    const parts = objects
      .map((o) => {
        const own = new Set(Object.values(o.colours));
        return group.filter((id) => own.has(id));
      })
      .filter((p) => p.length);
    if (parts.length < 2) continue;
    links = links.filter(([a]) => !group.includes(a));
    links = [...links, ...parts.flatMap(chain)];
  }
  return links === pal.links ? pal : { ...pal, links };
}

/**
 * Whether the palette holds anything that a new conversion of the textures would throw away. One object: the palette
 * against the model's own (`paletteHasEdits`). Several: rows shared by equal colours are not edits.
 */
export function plateHasEdits(objects: Objects, pal: PaletteState): boolean {
  const fresh = sceneColours(objects);
  if (objects.length === 1) return paletteHasEdits(pal, fresh);
  return (
    pal.locked.length > 0 ||
    (pal.custom?.length ?? 0) > 0 ||
    pal.separated.length > 0 ||
    pal.links.some(
      ([a, b]) =>
        pal.targets[a]?.toLowerCase() !== pal.targets[b]?.toLowerCase(),
    ) ||
    fresh.usedExtruders.some(
      (id) => pal.targets[id] !== fresh.sourcePalette[id - 1],
    )
  );
}
