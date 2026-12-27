import { describe, expect, it } from 'vitest';
import { MULTI, multi3mf } from '../../../tests/helpers/multi3mf';
import type { PaletteState } from '../palette';
import { load } from '../threemf/load';
import type { ModelRef } from '../undo/modelRef';
import { placedObject, sceneAreas, sceneColours } from './scene';
import { canSplit, splitObject } from './split';

const whole = async (name: string) => {
  const ref: ModelRef = {
    loaded: await load(await multi3mf(MULTI[name])),
    source: null,
    texInfo: null,
    files: null,
  };
  const object = placedObject(ref, name);
  const ids = object.source.loaded.usedExtruders;
  const pal: PaletteState = {
    targets: Object.fromEntries(
      ids.map((e) => [e, ref.loaded.sourcePalette[e - 1]]),
    ),
    recipes: Object.fromEntries(
      ids.map((e) => [e, { slots: [e], ratios: [1] }]),
    ),
    locked: [ids[0]],
    links: [],
    separated: [],
  };
  return { object, pal };
};

describe('splitting an object of a file', () => {
  it.each(Object.keys(MULTI))(
    '%s: one object per item, the palette as it was',
    async (name) => {
      const { object, pal } = await whole(name);
      expect(canSplit(object)).toBe(true);
      const r = splitObject({ objects: [object], pal, hidden: [] }, object.id);
      expect(r.objects).toHaveLength(MULTI[name].items.length);
      expect(r.ids).toEqual(r.objects.map((o) => o.id));
      expect(r.pal).toEqual(pal);
      expect(sceneColours(r.objects)).toEqual(sceneColours([object]));
      const areas = sceneAreas(r.objects);
      for (const [id, share] of Object.entries(sceneAreas([object])))
        expect(areas[+id]).toBeCloseTo(share, 9);
      expect(r.objects.some(canSplit)).toBe(false);
    },
  );

  it('takes the object’s place, rotation and names, or the file name and number', async () => {
    const { object, pal } = await whole('stacked');
    const before = placedObject(object.source, 'before');
    const turned = { ...object, rot: [1, 0, 0, 0, 0, -1, 0, 1, 0] as const };
    const r = splitObject(
      {
        objects: [before, turned as unknown as typeof object],
        pal,
        hidden: [],
      },
      object.id,
    );
    expect(r.objects.map((o) => o.name)).toEqual([
      'before',
      'stacked 1',
      'stacked 2',
    ]);
    expect(r.objects[1].rot).toEqual(turned.rot);
    expect(r.objects[0]).toBe(before);
  });

  it('gives a see-through colour a row per object, hidden as before', async () => {
    const { object, pal } = await whole('seeThrough');
    const clear: PaletteState = {
      ...pal,
      transparency: { 3: { kind: 'clear' } },
      locked: [3],
    };
    const r = splitObject(
      { objects: [object], pal: clear, hidden: [3] },
      object.id,
    );
    const [window, pane] = r.objects;
    const copy = pane.colours[3];
    expect(window.colours[3]).toBe(3);
    expect(copy).not.toBe(3);
    expect(r.pal.targets[copy]).toBe(r.pal.targets[3]);
    expect(r.pal.recipes[copy]).toEqual(r.pal.recipes[3]);
    expect(r.pal.transparency![copy]).toEqual({ kind: 'clear' });
    expect(r.pal.locked).toEqual([3, copy]);
    expect(r.hidden).toEqual([3, copy]);
  });

  it('does nothing to an object with one item or none', async () => {
    const { object, pal } = await whole('painted');
    const once = splitObject({ objects: [object], pal, hidden: [] }, object.id);
    const again = splitObject(once, once.ids[0]);
    expect(again.objects).toBe(once.objects);
    expect(again.ids).toEqual([]);
  });
});
