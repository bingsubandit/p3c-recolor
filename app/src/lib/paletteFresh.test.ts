import { describe, expect, it } from 'vitest';
import { freshPalette, paletteHasEdits } from './paletteFresh';
import type { LoadedModel } from './types';

const model = {
  usedExtruders: [1, 2, 3],
  sourcePalette: ['#ff0000', '#00ff00', '#0000ff'],
} as unknown as LoadedModel;

describe('paletteHasEdits', () => {
  const pal = () => ({
    ...freshPalette(model),
    recipes: { 1: [[1, 1]] } as never,
  });
  it('a palette as the conversion made it has no edits, whatever its recipes, size, simpler-mixes or see-through settings', () => {
    expect(paletteHasEdits(pal(), model)).toBe(false);
    expect(
      paletteHasEdits(
        { ...pal(), size: 3, lambda: 2, transparency: { 1: {} as never } },
        model,
      ),
    ).toBe(false);
  });
  it.each([
    ['a locked colour', { locked: [2] }],
    ['a hand-set mix', { custom: [1], locked: [1] }],
    ['a merge', { links: [[1, 2]] as [number, number][] }],
    ['a separation', { separated: [3] }],
    [
      'a changed target',
      { targets: { 1: '#ff0001', 2: '#00ff00', 3: '#0000ff' } },
    ],
  ])('%s is an edit', (_n, change) => {
    expect(paletteHasEdits({ ...pal(), ...change }, model)).toBe(true);
  });
});
