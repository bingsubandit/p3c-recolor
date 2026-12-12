import { describe, expect, it } from 'vitest';
import { recipeText } from './optimizer';

describe('recipeText', () => {
  it('writes filament names, never short codes', () => {
    expect(recipeText({ slots: [1, 5], ratios: [0.15, 0.85] })).toBe(
      'Cyan 15% · White 85%',
    );
  });
  it('a single filament', () => {
    expect(recipeText({ slots: [5], ratios: [1] })).toBe('White 100%');
  });
});
