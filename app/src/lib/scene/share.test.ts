import { describe, expect, it } from 'vitest';
import { MULTI, multi3mf, onlyItems } from '../../../tests/helpers/multi3mf';
import { load } from '../threemf/load';
import type { ModelRef } from '../undo/modelRef';
import { shareOf, type ShareRaw } from './share';

const refOf = async (bytes: Uint8Array): Promise<ModelRef> => ({
  loaded: await load(bytes),
  source: null,
  texInfo: null,
  files: [{ name: 'a.3mf', data: bytes.buffer as ArrayBuffer }],
});

/** part ids counted from the first one */
const parts = (ids: Uint32Array) => Array.from(ids, (p) => p - ids[0]);

describe('a share of a file', () => {
  it.each(Object.keys(MULTI))(
    '%s: each object equals the file with only that item, on the bed',
    async (name) => {
      const ref = await refOf(await multi3mf(MULTI[name]));
      expect(ref.loaded.items).toHaveLength(MULTI[name].items.length);
      for (const { item } of ref.loaded.items!) {
        const share = shareOf(ref, [item]).loaded;
        const only = await load(await multi3mf(onlyItems(MULTI[name], [item])));
        const drop = (share.raw as ShareRaw).drop;
        expect(Array.from(share.positions)).toEqual(
          Array.from(only.positions, (v, i) => (i % 3 === 2 ? v - drop : v)),
        );
        expect(share.states).toEqual(only.states);
        expect(parts(share.partIds!)).toEqual(parts(only.partIds!));
        expect(share.usedExtruders).toEqual(only.usedExtruders);
        expect(share.groupKinds).toEqual(only.groupKinds);
        expect(share.repeats).toEqual(only.repeats);
        expect(share.sourcePalette).toEqual(ref.loaded.sourcePalette);
      }
    },
  );

  it('is views into the file and the same reference every time', async () => {
    const ref = await refOf(await multi3mf(MULTI.painted));
    const share = shareOf(ref, [1]);
    expect(shareOf(ref, [1])).toBe(share);
    expect(share.files).toBe(ref.files);
    for (const key of ['positions', 'states', 'partIds'] as const)
      expect(share.loaded[key]!.buffer).toBe(ref.loaded[key]!.buffer);
  });

  it('that starts above the bed is lowered onto it', async () => {
    const ref = await refOf(await multi3mf(MULTI.stacked));
    const [below, above] = [0, 1].map((i) => shareOf(ref, [i]).loaded);
    expect((below.raw as ShareRaw).drop).toBe(0);
    expect((above.raw as ShareRaw).drop).toBe(10);
    expect(above.positions.buffer).not.toBe(ref.loaded.positions.buffer);
    expect(above.states.buffer).toBe(ref.loaded.states.buffer);
    expect(Math.min(...above.positions.filter((_, i) => i % 3 === 2))).toBe(0);
    // the file's own arrays are as they were
    expect(
      Math.max(...ref.loaded.positions.filter((_, i) => i % 3 === 2)),
    ).toBe(20);
  });

  it('of two items has both, with the copies among them', async () => {
    const ref = await refOf(await multi3mf(MULTI.copies));
    const both = shareOf(ref, [0, 1]).loaded;
    expect(both.positions).toEqual(ref.loaded.positions);
    expect(both.repeats).toEqual(ref.loaded.repeats);
    expect(ref.loaded.repeats).toHaveLength(1);
    expect(shareOf(ref, [0]).loaded.repeats).toBeUndefined();
  });

  it('names its items from the settings; a file with one item has none', async () => {
    const ref = await refOf(await multi3mf(MULTI.painted));
    expect(ref.loaded.items!.map((i) => i.name)).toEqual(['Body', 'Lid']);
    const unnamed = await load(await multi3mf(MULTI.stacked));
    expect(unnamed.items!.map((i) => i.name)).toEqual([undefined, undefined]);
    const one = await load(await multi3mf(onlyItems(MULTI.painted, [0])));
    expect(one.items).toBeUndefined();
  });
});
