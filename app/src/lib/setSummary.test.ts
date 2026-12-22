import { describe, expect, it } from 'vitest';
import { BUILTIN_SET } from './filaments';
import { filamentLine } from './setSummary';

describe('filamentLine', () => {
  it('names the starter set by brand, from the set itself', () => {
    expect(filamentLine(BUILTIN_SET.filaments)).toBe(
      'Snapmaker cyan, magenta, yellow · Overture black · Bambu white',
    );
  });
  it('groups a brand that comes back, keeps first-appearance order', () => {
    expect(
      filamentLine([
        { brand: 'A', name: 'Red' },
        { brand: 'B', name: 'Blue' },
        { brand: 'A', name: 'Green' },
      ]),
    ).toBe('A red, green · B blue');
  });
  it('handles no brand, a brand already in the name and acronyms', () => {
    expect(
      filamentLine([
        { name: 'Cyan' },
        { brand: 'Bambu', name: 'Bambu White' },
        { brand: 'X', name: 'PETG Clear' },
      ]),
    ).toBe('cyan · Bambu white · X PETG Clear');
    expect(filamentLine([])).toBe('');
  });
});
