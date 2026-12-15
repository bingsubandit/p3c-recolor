import { describe, expect, it } from 'vitest';
import { changedColours, forceChange, recipesHash } from './exportGuard';
import { emptyState, type PaletteState } from './palette';
import type { Recipe } from './types';

const rec = (slots: number[], ratios: number[]): Recipe => ({ slots, ratios });
const state = (recipes: Record<number, Recipe>): PaletteState => ({
  ...emptyState([1, 2], { 1: '#ff0000', 2: '#00ff00' }),
  recipes,
});
const A = { 1: rec([1], [1]), 2: rec([2], [1]) };

describe('export guard', () => {
  it('a hash does not depend on the order of the entries and changes with a recipe', () => {
    expect(recipesHash({ 2: A[2], 1: A[1] })).toBe(recipesHash(A));
    expect(recipesHash({ ...A, 2: rec([3], [1]) })).not.toBe(recipesHash(A));
  });
  it('counts only colours whose recipe differs: nothing changed means zero (no notice)', () => {
    const s = state(A);
    expect(changedColours(s, { 1: 1, 2: 1 }, A)).toBe(0);
    expect(
      changedColours(s, { 1: 1, 2: 1 }, { ...A, 2: rec([2, 3], [0.5, 0.5]) }),
    ).toBe(1);
  });
  it('the test hook changes exactly one unlocked colour', () => {
    const s = state(A);
    const out = forceChange(s, { 1: 1, 2: 1 }, A);
    expect(changedColours(s, { 1: 1, 2: 1 }, out)).toBe(1);
  });
});
