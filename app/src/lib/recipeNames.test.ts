import { describe, expect, it } from 'vitest';
import { recipeNamesText, recipeText } from './optimizer';

describe('recipeNamesText', () => {
  it('writes filament names, not short codes', () => {
    const r = { slots: [1, 5], ratios: [0.15, 0.85] };
    expect(recipeNamesText(r)).toBe('Cyan 15% · White 85%');
    expect(recipeText(r)).toBe('C 15% · W 85%'); // the print legends keep the short form
  });
  it('a single filament', () => {
    expect(recipeNamesText({ slots: [5], ratios: [1] })).toBe('White 100%');
  });
});
