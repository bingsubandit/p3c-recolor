// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PeelSetup } from '../lib/peelSetup';
import type { OpticsSource } from '../lib/previewOptics';
import type { ColorAssignment } from '../lib/types';
import { usePeelRows } from './usePeelObject';

// tables by the first slot of a recipe, made when the test lets them
const tables = new Map<number, object>();
const waiting = new Map<number, () => void>();

vi.mock('../lib/lightmodel/v2/slabTable', () => ({
  recipeSlabOptics: (r: { slots: number[] }) => ({
    slot: r.slots[0],
    mut: [1, 1, 1],
    alb: [0.5, 0.5, 0.5],
  }),
  slabLookup: () => ({ t: [1, 1, 1] }),
}));
vi.mock('../lib/lightmodel/v2/slabTableRun', () => ({
  cachedLightRow: (o: { slot: number }) => tables.get(o.slot),
  loadLightRow: (o: { slot: number }) =>
    new Promise<void>((done) =>
      waiting.set(o.slot, () => {
        tables.set(o.slot, { slot: o.slot });
        done();
      }),
    ),
}));

afterEach(cleanup);

const peel = { print: { wall: 1 }, filaments: [] } as unknown as PeelSetup;
const optics = {} as OpticsSource;
const mix = (slot: number) =>
  [
    { sourceExtruder: 1, recipe: { slots: [slot], ratios: [1] } },
  ] as ColorAssignment[];

describe('usePeelRows', () => {
  it('keeps drawing a part with its last table while a changed mix has none yet', async () => {
    const solid = [1];
    const view = renderHook(
      ({ a }) => usePeelRows(peel, a, optics, undefined, solid),
      { initialProps: { a: mix(1) } },
    );
    expect(view.result.current?.size).toBe(0);
    waiting.get(1)!();
    await waitFor(() => expect(view.result.current?.get(1)).toBeDefined());
    view.rerender({ a: mix(2) });
    expect(view.result.current?.get(1)).toBe(tables.get(1));
    waiting.get(2)!();
    await waitFor(() =>
      expect(view.result.current?.get(1)).toBe(tables.get(2)),
    );
  });
});
