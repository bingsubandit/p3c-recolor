import { describe, expect, it } from 'vitest';
import { deltaE00, type Lab } from '../color';
import {
  cam16,
  chromaWeightedHueError,
  deltaHPrime00,
  hueDiffDeg,
  maxConsecutiveJump,
  wastedSlots,
  weightedMean,
  weightedQuantile,
} from './metrics';

describe('weighted statistics (hand-computed)', () => {
  it('mean', () =>
    expect(weightedMean([1, 2, 3], [1, 1, 2])).toBeCloseTo(2.25, 12));
  it('quantile: equal weights', () =>
    expect(weightedQuantile([4, 1, 3, 2], [1, 1, 1, 1], 0.95)).toBe(4));
  it('quantile: a heavy small value', () => {
    // total 11, 0.95 * 11 = 10.45 > 10 (weight of the value 1), so P95 is the value 5
    expect(weightedQuantile([1, 5], [10, 1], 0.95)).toBe(5);
    // 0.9 * 11 = 9.9 <= 10, so P90 is the value 1
    expect(weightedQuantile([1, 5], [10, 1], 0.9)).toBe(1);
  });
});

describe('hue measures', () => {
  it('hue difference wraps', () => {
    expect(hueDiffDeg(350, 10)).toBe(20);
    expect(hueDiffDeg(10, 350)).toBe(20);
    expect(hueDiffDeg(90, 270)).toBe(180);
  });
  it("ΔH'00 is 0 for the same hue at a different lightness and chroma", () => {
    // a' = (1 + G) a for both colours, so b/a (the hue) is unchanged
    expect(deltaHPrime00([50, 10, 5], [70, 20, 10])).toBeCloseTo(0, 9);
  });
  it("ΔH'00 of a 90 degree hue step at tiny chroma", () => {
    // C1 = 0.2, C2 = 0.3, mean 0.25: G = 0.5 (1 - 1e-7 level) = 0.5; a1' = 0.3, a2' = 0
    // C1' = C2' = 0.3, h' 0 and 90 degrees: ΔH' = 2 * 0.3 * sin(45 deg) = 0.6 / sqrt(2)
    expect(deltaHPrime00([50, 0.2, 0], [50, 0, 0.3])).toBeCloseTo(
      0.6 / Math.SQRT2,
      6,
    );
  });
  it("ΔH'00 is signed and 0 against a neutral", () => {
    expect(deltaHPrime00([50, 0.2, 0], [50, 0, 0.3])).toBeGreaterThan(0);
    expect(deltaHPrime00([50, 0, 0.3], [50, 0.2, 0])).toBeLessThan(0);
    expect(deltaHPrime00([50, 0, 0], [50, 20, 20])).toBe(0);
  });
});

describe('CAM16', () => {
  it('white and grays are achromatic, white is J = 100', () => {
    expect(cam16([1, 1, 1]).J).toBeCloseTo(100, 3);
    // D < 1 (incomplete adaptation at L_A = 4 cd/m2) leaves a small colourfulness on the white itself
    expect(cam16([1, 1, 1]).M).toBeLessThan(0.1 * cam16([1, 0, 0]).M);
    expect(cam16([0.2, 0.2, 0.2]).M).toBeLessThan(0.1 * cam16([1, 0, 0]).M);
  });
  it('sRGB primaries have the usual CAM16 hue angles (loose sanity ranges)', () => {
    const h = (l: [number, number, number]) => cam16(l).h;
    expect(h([1, 0, 0])).toBeGreaterThan(20);
    expect(h([1, 0, 0])).toBeLessThan(40);
    expect(h([0, 1, 0])).toBeGreaterThan(125);
    expect(h([0, 1, 0])).toBeLessThan(155);
    expect(h([0, 0, 1])).toBeGreaterThan(265);
    expect(h([0, 0, 1])).toBeLessThan(295);
  });
  it('chroma-weighted hue error: 0 for equal colours, weights by colourfulness of the original', () => {
    const red: [number, number, number] = [1, 0, 0],
      blue: [number, number, number] = [0, 0, 1],
      grey: [number, number, number] = [0.2, 0.2, 0.2];
    expect(
      chromaWeightedHueError([red, blue], [red, blue], [1, 1]),
    ).toBeCloseTo(0, 9);
    const dh = hueDiffDeg(cam16(red).h, cam16(blue).h);
    // original red -> reproduced blue (error dh), original grey (M ~ 0) -> reproduced red: the grey adds
    // almost no weight, so the weighted error is close to dh
    const e = chromaWeightedHueError([red, grey], [blue, red], [1, 1]);
    expect(Math.abs(e - dh)).toBeLessThan(
      (cam16(grey).M / (cam16(red).M + cam16(grey).M)) * 180,
    );
    // exact: sum w M |dh| / sum w M with M from cam16
    const mr = cam16(red).M,
      mg = cam16(grey).M;
    const dg = hueDiffDeg(cam16(grey).h, cam16(red).h);
    expect(e).toBeCloseTo((mr * dh + mg * dg) / (mr + mg), 9);
  });
});

describe('ramp continuity and wasted slots', () => {
  it('largest consecutive ΔE00', () => {
    const l: Lab[] = [
      [50, 0, 0],
      [60, 0, 0],
      [61, 0, 0],
    ];
    // L-only ΔE00 between 50 and 60: Lbar = 55, SL = 1 + 0.015 * 25 / sqrt(20 + 25), dE = 10 / SL
    const sl = 1 + (0.015 * 25) / Math.sqrt(45);
    expect(maxConsecutiveJump(l)).toBeCloseTo(10 / sl, 9);
    expect(maxConsecutiveJump(l)).toBeCloseTo(deltaE00(l[0], l[1]), 9);
    expect(maxConsecutiveJump([[50, 0, 0]])).toBe(0);
  });
  it('wasted slots = N minus distinct recipes', () => {
    expect(wastedSlots(4, ['a', 'b', 'a', 'c'])).toBe(1);
    expect(wastedSlots(4, ['a', 'b', 'c', 'd'])).toBe(0);
    expect(wastedSlots(4, ['a', 'b'])).toBe(2);
  });
});
