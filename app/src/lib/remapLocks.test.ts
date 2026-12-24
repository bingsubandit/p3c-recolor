import { describe, expect, it } from 'vitest';
import { emptyState, remapLocks, type PaletteState } from './palette';
import {
  coveringOptics,
  quickOptics,
  setHasTranslucent,
} from './previewOptics';

const state = (): PaletteState => ({
  ...emptyState([1, 2, 3], { 1: '#ff0000', 2: '#00ff00', 3: '#0000ff' }),
  recipes: {
    1: { slots: [2, 4], ratios: [0.7, 0.3] },
    2: { slots: [3], ratios: [1] },
    3: { slots: [1, 2], ratios: [0.5, 0.5] },
  },
  locked: [1, 2],
  custom: [1],
});

describe('kept mixes when the set changes', () => {
  it('follow their filaments to the new slots', () => {
    const next = remapLocks(
      state(),
      ['c', 'm', 'y', 'w'],
      ['w', 'y', 'm', 'c'],
    );
    expect(next.recipes[1]).toEqual({ slots: [1, 3], ratios: [0.3, 0.7] });
    expect(next.recipes[2]).toEqual({ slots: [2], ratios: [1] });
    expect(next.locked).toEqual([1, 2]);
    expect(next.custom).toEqual([1]);
    // unlocked colours are solved again anyway
    expect(next.recipes[3]).toEqual(state().recipes[3]);
  });

  it('are released when one of their filaments is gone', () => {
    const next = remapLocks(state(), ['c', 'm', 'y', 'w'], ['c', 'm', 'y']);
    expect(next.locked).toEqual([2]);
    expect(next.custom).toEqual([]);
    expect(next.recipes[1]).toBeUndefined();
    expect(next.recipes[2]).toEqual({ slots: [3], ratios: [1] });
  });

  it('are untouched by the same filaments', () => {
    const s = state();
    expect(remapLocks(s, ['c', 'm'], ['c', 'm'])).toBe(s);
  });
});

describe('the optics of a set that is still being made active', () => {
  it('never lack a slot of the set', () => {
    const f = { hex: '#ffffff', td: 5 };
    const three = quickOptics({ filaments: [f, f, f] });
    const five = { filaments: [f, f, f, f, f] };
    expect(() => setHasTranslucent(five, three)).toThrow();
    expect(() =>
      setHasTranslucent(five, coveringOptics(three, five)),
    ).not.toThrow();
  });
});
