import { describe, expect, it } from 'vitest';
import {
  CLASS_IDS,
  SEED_SETS,
  buildManifest,
  generateCase,
  generateSet,
  setHash,
} from './testset';

// Hashes of the pre-registered sets (generator version 1). Changing the generator changes them on purpose:
// bump GENERATOR_VERSION and update them in the same commit, before any scoring (honest-evaluation rule).
const FROZEN_A =
  'ba39ef59a1f41c81f10b32b74e42df4ddd58904044341d595826abe1a2f31634';
const FROZEN_B =
  '44f0c5846ff0a1e0731888e1e38722aa5568d3abacde29ca7a1b265391bc1fbd';

describe('test-set generator', () => {
  it('is deterministic: same seeds, same hash', () => {
    expect(setHash(generateSet('A'))).toBe(setHash(generateSet('A')));
    expect(setHash(generateSet('B'))).toBe(setHash(generateSet('B')));
    expect(setHash(generateSet('A'))).not.toBe(setHash(generateSet('B')));
  });
  it('a different seed gives a different case', () => {
    const a = generateCase('A', 1, 1),
      b = generateCase('A', 2, 1);
    expect(a.colors).not.toEqual(b.colors);
  });
  it('covers every class once per seed with valid colours and integer weights', () => {
    const s = generateSet('A');
    expect(s.length).toBe(SEED_SETS.A.length * CLASS_IDS.length);
    for (const c of s) {
      expect(c.colors.length).toBeGreaterThan(1);
      for (const x of c.colors) {
        expect(x.packed).toBeGreaterThanOrEqual(0);
        expect(x.packed).toBeLessThanOrEqual(0xffffff);
        expect(Number.isInteger(x.w) && x.w >= 1).toBe(true);
      }
    }
  });
  it('ramps are ordered 48 steps, textures have thousands of colours', () => {
    const s = generateSet('A');
    for (const c of s.filter((x) => x.cls === 4)) {
      expect(c.ordered).toBe(true);
      expect(c.colors.length).toBe(48);
    }
    for (const c of s.filter((x) => x.cls === 6))
      expect(c.colors.length).toBeGreaterThan(1000);
  });
  it('matches the frozen hashes', () => {
    const m = buildManifest();
    expect(m.hashes.A).toBe(FROZEN_A);
    expect(m.hashes.B).toBe(FROZEN_B);
  });
});
