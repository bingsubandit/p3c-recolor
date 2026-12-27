import { describe, expect, it } from 'vitest';
import { MULTI, multi3mf } from '../../../tests/helpers/multi3mf';
import { buildGroups, type PaletteState } from '../palette';
import { unshareSeeThrough } from './join';
import { load } from '../threemf/load';
import type { ModelRef } from '../undo/modelRef';
import { ownSeeThrough, placedObject, sceneAreas, sceneColours } from './scene';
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

describe('see-through colours merged and locked before a split', () => {
  const clear = { kind: 'clear' as const };
  /** the seeThrough fixture: Window prints colours 1 and 3, Pane colour 3 */
  const merged = async (a: number, b: number) => {
    const { object, pal } = await whole('seeThrough');
    const state: PaletteState = {
      ...pal,
      transparency: { [a]: clear, [b]: clear },
      links: [[a, b]],
      locked: [a],
      custom: [a],
    };
    return splitObject(
      { objects: [object], pal: state, hidden: [] },
      object.id,
    );
  };

  it('locks each object’s row, and keeps them merged within an object', async () => {
    const r = await merged(1, 3);
    const rows = buildGroups(r.pal, sceneAreas(r.objects));
    const [window, pane] = r.objects.map((o) => Object.values(o.colours));
    for (const own of [window, pane]) {
      const of = rows.filter((g) => g.members.some((id) => own.includes(id)));
      expect(of).toHaveLength(1);
      expect(of[0]).toMatchObject({ locked: true, custom: true });
      expect(of[0].members.every((id) => own.includes(id))).toBe(true);
    }
  });

  it('locks the second object’s colour when the two objects share no colour', async () => {
    const { object } = await whole('painted');
    const two = [1, 2].map((id) =>
      placedObject(object.source, `${id}`, { colours: { 1: id } }),
    );
    const out = unshareSeeThrough(two, {
      targets: { 1: '#ff0000', 2: '#0000ff' },
      recipes: {},
      locked: [1],
      links: [[1, 2]],
      separated: [],
      transparency: { 1: clear, 2: clear },
    });
    expect(buildGroups(out, {}).map((g) => [g.members, g.locked])).toEqual([
      [[1], true],
      [[2], true],
    ]);
  });
});

describe('see-through colours of an object that shares one of them', () => {
  it('stay merged and locked within that object', async () => {
    const { object } = await whole('painted');
    const clear = { kind: 'clear' as const };
    const first = placedObject(object.source, 'first', { colours: { 1: 1 } });
    const second = placedObject(object.source, 'second', {
      colours: { 1: 1, 2: 3 },
    });
    const own = ownSeeThrough([first, second], {
      targets: { 1: '#ff0000', 3: '#0000ff' },
      recipes: {},
      locked: [1],
      links: [[1, 3]],
      separated: [],
      transparency: { 1: clear, 3: clear },
    });
    const out = unshareSeeThrough(own.objects, own.pal);
    const copy = own.objects[1].colours[1];
    expect(buildGroups(out, {}).map((g) => [g.members, g.locked])).toEqual([
      [[1], true],
      [[3, copy], true],
    ]);
  });
});
