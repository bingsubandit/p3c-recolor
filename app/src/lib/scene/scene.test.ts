import { describe, expect, it } from 'vitest';
import { surfaceAreas } from '../palette';
import type { ModelRef } from '../undo/modelRef';
import type { ColorAssignment, LoadedModel } from '../types';
import {
  cachedView,
  identityColours,
  localAssignments,
  localIds,
  localRecord,
  newObjectId,
  placedObject,
  sameObjects,
  sceneAreas,
  sceneColours,
} from './scene';

/** one right triangle per entry: [extruder, leg length] */
function model(
  tris: [number, number][],
  groupKinds: LoadedModel['groupKinds'] = undefined,
): ModelRef {
  const positions = new Float32Array(9 * tris.length);
  tris.forEach(([, s], i) => positions.set([0, 0, 0, s, 0, 0, 0, s, 0], 9 * i));
  return {
    loaded: {
      positions,
      states: new Uint16Array(tris.map(([e]) => e)),
      sourcePalette: ['#111111', '#222222', '#333333'],
      usedExtruders: [...new Set(tris.map(([e]) => e))].sort(),
      groupKinds,
      raw: null,
    },
    source: null,
    texInfo: null,
    files: null,
  };
}

const A = model(
  [
    [1, 1],
    [3, 2],
  ],
  { 1: 'part', 3: 'part' },
);
const B = model(
  [
    [1, 3],
    [2, 1],
  ],
  { 1: 'part', 2: 'paint' },
);

describe('the plate', () => {
  it('a plate of one object has that model’s colours and shares', () => {
    const o = placedObject(A, 'a');
    expect(o.colours).toEqual(identityColours(A.loaded));
    expect(o.plate).toBe(0);
    const m = A.loaded;
    expect(sceneAreas([o])).toEqual(surfaceAreas(m.positions, m.states, 1));
    const c = sceneColours([o]);
    expect(c.usedExtruders).toEqual(m.usedExtruders);
    for (const e of m.usedExtruders)
      expect(c.sourcePalette[e - 1]).toBe(m.sourcePalette[e - 1]);
    expect(c.groupKinds).toEqual(m.groupKinds);
  });

  it('sums absolute areas per colour id over the objects', () => {
    // A's 1 and B's 1 share colour 1; B's 2 is new colour 4
    const objects = [
      placedObject(A, 'a'),
      placedObject(B, 'b', { colours: { 1: 1, 2: 4 } }),
    ];
    // areas 0.5, 2 (A) and 4.5, 0.5 (B) of 7.5
    const s = sceneAreas(objects);
    expect(s[1]).toBeCloseTo(5 / 7.5, 12);
    expect(s[3]).toBeCloseTo(2 / 7.5, 12);
    expect(s[4]).toBeCloseTo(0.5 / 7.5, 12);
    expect(sceneColours(objects).usedExtruders).toEqual([1, 3, 4]);
  });

  it('a colour is a part only if it is one everywhere', () => {
    const paintOne = model([[1, 1]]);
    const kinds = sceneColours([
      placedObject(A, 'a'),
      placedObject(paintOne, 'p'),
    ]).groupKinds;
    expect(kinds).toEqual({ 1: 'paint', 3: 'part' });
  });

  it('gives each object its own numbers back', () => {
    const colours = { 1: 1, 2: 4 };
    expect(localIds(colours, [4, 3])).toEqual([2]);
    expect(localRecord(colours, { 1: 'x', 3: 'y', 4: 'z' })).toEqual({
      1: 'x',
      2: 'z',
    });
    const a = (sourceExtruder: number, previewHex: string) =>
      ({
        sourceExtruder,
        previewHex,
        recipe: { slots: [1], ratios: [1] },
      }) as ColorAssignment;
    expect(
      localAssignments(colours, [a(1, '#a'), a(3, '#c'), a(4, '#d')]),
    ).toEqual([a(1, '#a'), a(2, '#d')]);
  });

  it('a local view keeps its identity while value and colour map do', () => {
    const view = cachedView((c, ids: number[]) => localIds(c, ids));
    const colours = { 1: 1 };
    const ids = [1];
    expect(view(colours, ids)).toBe(view(colours, ids));
    expect(view({ 1: 1 }, ids)).not.toBe(view(colours, ids));
  });

  it('ids are not used again, and plates compare sources by identity', () => {
    const o = placedObject(A, 'a', { id: 1000 });
    expect(newObjectId()).toBeGreaterThan(1000);
    expect(sameObjects([o], [{ ...o }])).toBe(true);
    expect(
      sameObjects([o], [{ ...o, rot: [0, 1, 0, -1, 0, 0, 0, 0, 1] }]),
    ).toBe(false);
    expect(sameObjects([o], [{ ...o, source: { ...A } }])).toBe(false);
    expect(sameObjects([o], [])).toBe(false);
  });
});
