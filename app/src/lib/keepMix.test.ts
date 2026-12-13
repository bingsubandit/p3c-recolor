import { describe, expect, it } from 'vitest';
import { toggleKeepMix } from './keepMix';
import {
  buildGroups,
  emptyState,
  setCustomMix,
  solve,
  type PaletteState,
} from './palette';

const areas = { 1: 0.6, 2: 0.4 };
const start = (): PaletteState => {
  const s = emptyState([1, 2], { 1: '#D8402A', 2: '#3A7BC8' });
  return { ...s, recipes: solve(s, areas, undefined, { force: true }).recipes };
};

describe('toggleKeepMix', () => {
  it('locking keeps the mix the colour has and asks for no solve', () => {
    const s = start();
    const r = toggleKeepMix(s, buildGroups(s, areas), 1);
    expect(r.solve).toBe(false);
    expect(r.state.locked).toEqual([1]);
    expect(r.state.recipes[1]).toEqual(s.recipes[1]);
  });

  it('unlocking a hand-set mix drops it and its custom mark, so the next solve gives the automatic mix', () => {
    const s0 = start();
    const hand = { slots: [4, 5], ratios: [0.5, 0.5] };
    const s = setCustomMix(s0, buildGroups(s0, areas), 1, hand);
    expect(s.custom).toContain(1);
    const r = toggleKeepMix(s, buildGroups(s, areas), 1);
    expect(r.solve).toBe(true);
    expect(r.state.locked).toEqual([]);
    expect(r.state.custom ?? []).toEqual([]);
    expect(r.state.recipes[1]).toBeUndefined();
    // the other colour is untouched
    expect(r.state.recipes[2]).toEqual(s.recipes[2]);
    const solved = solve(r.state, areas).recipes;
    expect(solved[1]).toEqual(s0.recipes[1]);
  });

  it('works from any member of a merged group', () => {
    const s0 = start();
    const merged: PaletteState = { ...s0, links: [[1, 2]] };
    const groups = buildGroups(merged, areas);
    const k = toggleKeepMix(merged, groups, 2);
    expect(groups).toHaveLength(1);
    expect(k.state.locked).toEqual([1]);
  });
});
