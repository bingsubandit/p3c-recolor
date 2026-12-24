import { describe, expect, it } from 'vitest';
import { defaultTable, parseRecipeKey, recipeKey } from './optimizer';

describe('recipe key codec', () => {
  it('keeps the stored key format', () => {
    expect(recipeKey({ slots: [1, 3], ratios: [0.75, 0.25] })).toBe(
      '1+3@0.7500/0.2500',
    );
    expect(recipeKey({ slots: [2], ratios: [1] })).toBe('2@1.0000');
  });

  it('decodes back to the same key for every recipe of the shipped table', () => {
    expect(defaultTable.recipes.length).toBeGreaterThan(0);
    for (const t of defaultTable.recipes) {
      const key = recipeKey({ slots: t.c, ratios: t.r });
      const parsed = parseRecipeKey(key);
      expect(parsed, key).toBeDefined();
      expect(recipeKey(parsed!), key).toBe(key);
    }
  });

  it('refuses malformed keys', () => {
    for (const k of ['', '1', '1@', '@1', '1+2@1.0000', '1@x', 'a@1'])
      expect(parseRecipeKey(k), k).toBeUndefined();
  });
});
