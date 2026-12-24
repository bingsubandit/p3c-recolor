import { describe, expect, it } from 'vitest';
import { deltaE00 } from '../color';
import {
  CLASS_IDS,
  SEED_SETS,
  buildManifest,
  generateCase,
  REPEAT_NOISE_DE00,
  generateSet,
  packedToLab,
  setHash,
  shippedCandidateLabs,
} from './testset';
import { pinOwnerTable } from '../../../tests/helpers/ownerTable';

// historical expectations of the owner's 2026-12-10 table (tests/helpers/ownerTable.ts)
pinOwnerTable();

// Hashes of the pre-registered sets (generator version 2). Changing the generator changes them on purpose:
// bump GENERATOR_VERSION and update them in the same commit, before any scoring (honest-evaluation rule).
const FROZEN_A =
  '744aa3b9fbb2a8c3cb61f5140397ae65cdcde902bde56ed23a9f71baacf972e8';
const FROZEN_B =
  'e6b157544c918058b3c45204775eaf553f6622014a14e6889a0ffc83c2b6c68e';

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
  it('class 1 is reachable by construction, class 2 is farther than the noise figure from every candidate', () => {
    const cands = shippedCandidateLabs();
    const reach = (p: number) => {
      const l = packedToLab(p);
      return Math.min(...cands.map((c) => deltaE00(l, c)));
    };
    for (const c of generateSet('A').filter((x) => x.cls === 1 || x.cls === 2))
      for (const x of c.colors)
        c.cls === 1
          ? expect(reach(x.packed)).toBeLessThanOrEqual(
              REPEAT_NOISE_DE00 + 1e-9,
            )
          : expect(reach(x.packed)).toBeGreaterThan(REPEAT_NOISE_DE00);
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
