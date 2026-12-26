import { describe, expect, it } from 'vitest';
import { buildGroups, emptyState } from '../palette';
import type { LoadedModel } from '../types';
import type { ModelRef } from '../undo/modelRef';
import {
  joinObject,
  plateHasEdits,
  removeObject,
  unshareSeeThrough,
} from './join';
import { placedObject, type PlacedObject } from './scene';

const ref = (
  colours: string[],
  kinds?: Record<number, 'part' | 'paint'>,
): ModelRef => ({
  loaded: {
    usedExtruders: colours.map((_, i) => i + 1),
    sourcePalette: colours,
    groupKinds: kinds,
  } as unknown as LoadedModel,
  source: null,
  texInfo: null,
  files: null,
});

const red = '#ff0000',
  blue = '#0000ff',
  green = '#00ff00';

function plate(...models: ModelRef[]) {
  let state = {
    objects: [placedObject(models[0], 'a')] as PlacedObject[],
    pal: emptyState(
      models[0].loaded.usedExtruders,
      Object.fromEntries(
        models[0].loaded.sourcePalette.map((c, i) => [i + 1, c]),
      ),
    ),
  };
  for (const m of models.slice(1))
    state = joinObject(state.objects, state.pal, placedObject(m, 'b'));
  return state;
}
const rows = (s: ReturnType<typeof plate>) =>
  buildGroups(s.pal, {}).map((g) => g.members);

describe('joinObject', () => {
  it('equal colours of two objects share a row; others are new ones', () => {
    const s = plate(ref([red, blue]), ref([blue, '#0000fe', red]));
    expect(rows(s)).toEqual([[1, 5], [2, 3], [4]]);
    expect(plateHasEdits(s.objects, s.pal)).toBe(false);
  });

  it('takes the mix of the row it joins', () => {
    const a = plate(ref([red]));
    a.pal.recipes[1] = { slots: [2], ratios: [1] };
    const s = joinObject(a.objects, a.pal, placedObject(ref([red]), 'b'));
    expect(s.pal.recipes[2]).toEqual(a.pal.recipes[1]);
  });

  it('a part and a painted colour, or an edited colour, do not share', () => {
    expect(rows(plate(ref([red], { 1: 'part' }), ref([red])))).toHaveLength(2);
    const a = plate(ref([red]));
    a.pal.targets[1] = green;
    const s = joinObject(a.objects, a.pal, placedObject(ref([red]), 'b'));
    expect(rows(s)).toHaveLength(2);
  });
});

describe('removeObject', () => {
  it('takes its colours out and keeps the rows the others share, locked', () => {
    const s = plate(ref([red, blue]), ref([red]), ref([red, green]));
    s.pal.locked = [1];
    const out = removeObject(s.objects, s.pal, s.objects[0].id);
    expect(Object.keys(out.pal.targets)).toEqual(['3', '4', '5']);
    expect(buildGroups(out.pal, {}).map((g) => g.members)).toEqual([
      [3, 4],
      [5],
    ]);
    expect(out.pal.locked).toEqual([3]);
    expect(out.rows(1)).toBe(3);
    expect(out.rows(2)).toBeUndefined();
    // the middle one: the row stays whole
    const mid = removeObject(s.objects, s.pal, s.objects[1].id);
    expect(buildGroups(mid.pal, {})[0].members).toEqual([1, 4]);
  });
});

describe('unshareSeeThrough', () => {
  it('splits a see-through row by object', () => {
    const part = { 1: 'part' as const };
    const s = plate(ref([red], part), ref([red], part));
    expect(rows(s)).toEqual([[1, 2]]);
    const clear = { kind: 'clear' as const };
    const out = unshareSeeThrough(s.objects, {
      ...s.pal,
      transparency: { 1: clear, 2: clear },
    });
    expect(buildGroups(out, {}).map((g) => g.members)).toEqual([[1], [2]]);
    // and a see-through colour is not shared by a later object
    const next = joinObject(
      s.objects,
      out,
      placedObject(ref([red], part), 'c'),
    );
    expect(buildGroups(next.pal, {})).toHaveLength(3);
  });
});
