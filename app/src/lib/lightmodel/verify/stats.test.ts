import { describe, expect, it } from 'vitest';
import { chi2Sf, compare, fisherCombine, studentTTwoSided } from './stats';

describe('verify/stats', () => {
  it('chi2 survival matches tabulated values', () => {
    expect(chi2Sf(3.841458820694124, 1)).toBeCloseTo(0.05, 6);
    expect(chi2Sf(18.307038053275146, 10)).toBeCloseTo(0.05, 6);
    expect(chi2Sf(124.3421134, 100)).toBeCloseTo(0.05, 4);
  });
  it('student t two-sided p matches tabulated values', () => {
    expect(studentTTwoSided(2.228138851986274, 10)).toBeCloseTo(0.05, 6);
    expect(studentTTwoSided(12.706204736432095, 1)).toBeCloseTo(0.05, 6);
    expect(studentTTwoSided(1.959963984540054, 1e6)).toBeCloseTo(0.05, 4);
  });
  it('compare separates different means and accepts equal ones', () => {
    const a = [1.0, 1.1, 0.9, 1.05, 0.95, 1.0];
    expect(
      compare(
        a,
        a.map((x) => x + 0.001),
      ).p,
    ).toBeGreaterThan(0.5);
    expect(
      compare(
        a,
        a.map((x) => x + 0.3),
      ).p,
    ).toBeLessThan(1e-4);
  });
  it('fisher combination of uniform-ish p-values is not extreme', () => {
    expect(fisherCombine([0.2, 0.5, 0.8, 0.35])).toBeGreaterThan(0.1);
    expect(fisherCombine([0.02, 0.03, 0.04, 0.05])).toBeLessThan(0.01);
  });
});
