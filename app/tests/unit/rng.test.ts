import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../src/lib/rng';

// The generators that used to be copied into modules and tests, kept verbatim as references: each must give the same
// stream as the one shared mulberry32, so replacing a copy changes no fixture.
const copyUnsigned = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
// the inline form of cardCoverage.test.ts and coverageDecision.test.ts (signed state)
const copySigned = (seed: number) => {
  let st = seed;
  return () => {
    st = (st + 0x6d2b79f5) | 0;
    let t = Math.imul(st ^ (st >>> 15), 1 | st);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
// the string-seeded form of calibration/v3/uncertainty.ts
const copyFromString = (seed: string) => {
  let h = 1779033703;
  for (let i = 0; i < seed.length; i++)
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
  let a = (h ^ (h >>> 16)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const stringSeed = (seed: string): number => {
  let h = 1779033703;
  for (let i = 0; i < seed.length; i++)
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
  return h ^ (h >>> 16);
};
const same = (a: () => number, b: () => number, n = 5000) => {
  for (let i = 0; i < n; i++) if (a() !== b()) return false;
  return true;
};
const SEEDS = [0, 1, 7, 1234, 20261215, 20261216, 0x7fffffff, 0xffffffff, -5];

describe('mulberry32', () => {
  it('is uniform in [0, 1) and starts as it always did', () => {
    const r = mulberry32(1);
    const v = Array.from({ length: 4 }, r);
    for (const x of v) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
    expect(v).toEqual(Array.from({ length: 4 }, copyUnsigned(1)));
  });
  it('gives the stream of every copy it replaced', () => {
    for (const s of SEEDS)
      expect(same(mulberry32(s), copyUnsigned(s))).toBe(true);
    for (const s of [20261216, 1, 0, 2 ** 31 + 5])
      expect(same(mulberry32(s), copySigned(s | 0))).toBe(true);
    for (const s of ['a', 'job1', 'card-photo-3', ''])
      expect(same(mulberry32(stringSeed(s)), copyFromString(s))).toBe(true);
  });
});
