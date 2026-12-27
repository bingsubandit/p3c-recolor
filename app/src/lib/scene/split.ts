// Split: one object of a file with several build items becomes one object per item, in its place in the list
// (project/tracker.md U.19). Colour ids, and with them mixes and locks, stay: nothing is solved again.
import type { PaletteState } from '../palette';
import { unshareSeeThrough } from './join';
import { ownSeeThrough, placedObject, type PlacedObject } from './scene';
import { shareOf } from './share';

export const canSplit = (o: PlacedObject): boolean =>
  (o.source.loaded.items?.length ?? 0) > 1;

/**
 * `hidden`: the colour ids hidden in the viewer; a see-through colour that gets a row of its own stays hidden with
 * it. `ids`: the new objects, in file order.
 */
export function splitObject(
  d: {
    objects: readonly PlacedObject[];
    pal: PaletteState;
    hidden: readonly number[];
  },
  id: number,
): {
  objects: readonly PlacedObject[];
  pal: PaletteState;
  hidden: number[];
  ids: number[];
} {
  const at = d.objects.findIndex((o) => o.id === id);
  const whole = d.objects[at];
  if (!whole || !canSplit(whole))
    return { objects: d.objects, pal: d.pal, hidden: [...d.hidden], ids: [] };
  const parts = whole.source.loaded.items!.map((item, k) => {
    const source = shareOf(whole.source, [item.item]);
    return placedObject(source, item.name ?? `${whole.name} ${k + 1}`, {
      colours: Object.fromEntries(
        source.loaded.usedExtruders.map((e) => [e, whole.colours[e] ?? e]),
      ),
      rot: whole.rot,
    });
  });
  const all = [...d.objects];
  all.splice(at, 1, ...parts);
  const own = ownSeeThrough(all, d.pal);
  return {
    objects: own.objects,
    pal: unshareSeeThrough(own.objects, own.pal),
    hidden: [
      ...d.hidden,
      ...own.copies.flatMap(([from, to]) =>
        d.hidden.includes(from) ? [to] : [],
      ),
    ],
    ids: parts.map((o) => o.id),
  };
}
