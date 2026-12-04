import { describe, expect, it } from 'vitest';
import { encodedToLinearSrgb } from './photoDecode';
import { samplePatch, type ImageLike } from './measure';
import { srgbToLinear } from '../color';

const close = (a: number[], b: number[], eps = 1e-6) =>
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i], -Math.log10(eps)));

describe('encodedToLinearSrgb', () => {
  it('sRGB is a pure passthrough of the textbook curve', () => {
    for (const v of [0, 1, 17, 128, 200, 255]) {
      const l = encodedToLinearSrgb(v, 255 - v, v / 2, 'srgb');
      expect(l).toEqual([
        srgbToLinear(v / 255),
        srgbToLinear((255 - v) / 255),
        srgbToLinear(v / 2 / 255),
      ]);
    }
  });
  it('P3 white and black map to sRGB white and black', () => {
    close(encodedToLinearSrgb(255, 255, 255, 'display-p3'), [1, 1, 1], 1e-9);
    close(encodedToLinearSrgb(0, 0, 0, 'display-p3'), [0, 0, 0], 1e-12);
  });
  it('P3 greys stay grey', () => {
    const l = encodedToLinearSrgb(128, 128, 128, 'display-p3');
    close(l, [l[0], l[0], l[0]], 1e-9);
    expect(l[0]).toBeCloseTo(srgbToLinear(128 / 255), 6);
  });
  it('P3 primaries land outside the sRGB gamut and are not clamped', () => {
    const r = encodedToLinearSrgb(255, 0, 0, 'display-p3');
    expect(r[0]).toBeCloseTo(1.2249401763, 6);
    expect(r[1]).toBeCloseTo(-0.0420569547, 6);
    expect(r[2]).toBeCloseTo(-0.0196375546, 6);
    const g = encodedToLinearSrgb(0, 255, 0, 'display-p3');
    expect(g[0]).toBeCloseTo(-0.2249401763, 6);
    expect(g[1]).toBeCloseTo(1.0420569547, 6);
    const b = encodedToLinearSrgb(0, 0, 255, 'display-p3');
    expect(b[2]).toBeCloseTo(1.0982736001, 6);
    expect(b[0]).toBeCloseTo(0, 9);
  });
  it('a saturated P3 cyan keeps a negative red and a green above 1', () => {
    const [r, g, b] = encodedToLinearSrgb(0, 255, 255, 'display-p3');
    expect(r).toBeLessThan(-0.2);
    expect(g).toBeGreaterThan(1);
    expect(b).toBeGreaterThan(1);
  });
});

describe('samplePatch colour space', () => {
  const mk = (rgb: number[], colorSpace?: 'srgb' | 'display-p3'): ImageLike => {
    const data = new Uint8ClampedArray(4 * 4 * 4);
    for (let i = 0; i < 16; i++) data.set([...rgb, 255], i * 4);
    return { width: 4, height: 4, data, colorSpace };
  };
  it('untagged and srgb-tagged images measure identically', () => {
    const a = samplePatch(mk([10, 200, 90]), 2, 2, 1);
    const b = samplePatch(mk([10, 200, 90], 'srgb'), 2, 2, 1);
    expect(b).toEqual(a);
    expect(a[1]).toBe(srgbToLinear(200 / 255));
  });
  it('a P3 patch is converted, keeping out-of-gamut values', () => {
    const l = samplePatch(mk([0, 255, 255], 'display-p3'), 2, 2, 1);
    expect(l[0]).toBeLessThan(0);
    expect(l[1]).toBeGreaterThan(1);
  });
});
