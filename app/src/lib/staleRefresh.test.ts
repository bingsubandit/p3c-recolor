import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS, hasRecipe } from './optimizer';
import {
  emptyState,
  buildGroups,
  mergeManual,
  setCustomMix,
  solve,
  toggleLock,
  type PaletteState,
} from './palette';
import { isStale, refreshStale } from './staleRefresh';

const TARGETS = { 1: '#D8402A', 2: '#3A7BC8', 3: '#E8C23A', 4: '#7A3E9D' };
const AREAS = { 1: 0.4, 2: 0.3, 3: 0.2, 4: 0.1 };
// a slot the table has no recipe for: what a filament set without that head leaves behind
const GONE = { slots: [99], ratios: [1] };

const solved = (): PaletteState => {
  const s = emptyState([1, 2, 3, 4], TARGETS);
  return {
    ...s,
    recipes: solve(s, AREAS, DEFAULT_PARAMS, { force: true }).recipes,
  };
};

describe('refreshStale', () => {
  it('a drawable palette is not stale; one with an unknown recipe is', () => {
    const p = solved();
    expect(isStale(p)).toBe(false);
    expect(isStale({ ...p, recipes: { ...p.recipes, 2: GONE } })).toBe(true);
  });

  it('keeps targets, merges, size and settings, and solves every automatic colour again', () => {
    let p = mergeManual(solved(), 1, 3);
    p = { ...p, size: 3, lambda: 1, targets: { ...p.targets, 2: '#112233' } };
    const stale = { ...p, recipes: { 1: GONE, 2: GONE, 3: GONE, 4: GONE } };
    const r = refreshStale(stale, AREAS, DEFAULT_PARAMS);
    expect(r.targets).toEqual(stale.targets);
    expect(r.links).toEqual(stale.links);
    expect(r.size).toBe(3);
    expect(r.lambda).toBe(1);
    expect(Object.values(r.recipes).every(hasRecipe)).toBe(true);
    expect(r.recipes[1]).toEqual(r.recipes[3]);
  });

  it('keeps a lock and a hand-set mix whose recipe the table still draws', () => {
    const p0 = solved();
    let p = toggleLock(p0, buildGroups(p0, AREAS), 1);
    p = setCustomMix(p, buildGroups(p, AREAS), 2, p0.recipes[3]);
    const stale = { ...p, recipes: { ...p.recipes, 4: GONE } };
    const r = refreshStale(stale, AREAS, DEFAULT_PARAMS);
    expect(r.locked).toEqual(p.locked);
    expect(r.custom).toEqual(p.custom);
    expect(r.recipes[1]).toEqual(p.recipes[1]);
    expect(r.recipes[2]).toEqual(p.recipes[2]);
    expect(isStale(r)).toBe(false);
  });

  it('a lock or hand-set mix the table cannot draw becomes automatic again', () => {
    const p0 = solved();
    let p = toggleLock(p0, buildGroups(p0, AREAS), 1);
    p = setCustomMix(p, buildGroups(p, AREAS), 2, p0.recipes[3]);
    const stale = { ...p, recipes: { ...p.recipes, 1: GONE, 2: GONE } };
    const r = refreshStale(stale, AREAS, DEFAULT_PARAMS);
    expect(r.locked).toEqual([]);
    expect(r.custom ?? []).toEqual([]);
    expect(isStale(r)).toBe(false);
  });
});
