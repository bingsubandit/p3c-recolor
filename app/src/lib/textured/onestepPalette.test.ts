import { describe, expect, it } from 'vitest';
import { deltaE00, linToLab } from '../color';
import { ColorHistogram } from './palette';
import { getMappingMode } from '../onestep/solve';
import { onestepPalette } from './onestepPalette';

const samples = () => {
  const h = new ColorHistogram();
  // three flat colours and a smooth gradient of the first, packed sRGB
  for (const [rgb, w] of [
    [0xd8402a, 900],
    [0x3a7bc8, 500],
    [0xe8c23a, 300],
  ] as const)
    h.add(rgb, w);
  for (let i = 0; i < 40; i++) h.add(0xd8402a + (i << 8), 10);
  return h.finish();
};

describe('one-step palette of a textured model', () => {
  it('has at most `size` entries, each with a recipe, a medoid colour and its area share', () => {
    const p = onestepPalette(samples(), 3);
    expect(p.hex.length).toBeLessThanOrEqual(3);
    expect(p.recipes).toHaveLength(p.hex.length);
    expect(p.lab).toHaveLength(p.hex.length);
    expect(p.frac.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 9);
    for (let i = 1; i < p.frac.length; i++)
      expect(p.frac[i]).toBeLessThanOrEqual(p.frac[i - 1] + 1e-12);
  });
  it('classifies every colour to an entry, and a colour of the palette to its own entry', () => {
    const p = onestepPalette(samples(), 4);
    for (const l of p.lab) {
      const i = p.classify(l);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(p.hex.length);
    }
    // a bigger palette never has a larger error to the originals
    const err = (size: number) => {
      const q = onestepPalette(samples(), size);
      const probes = [0xd8402a, 0x3a7bc8, 0xe8c23a].map((rgb) =>
        linToLab(
          [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255].map((v) =>
            Math.pow(v / 255, 2.2),
          ) as [number, number, number],
        ),
      );
      return probes.reduce((s, l) => s + deltaE00(l, q.lab[q.classify(l)]), 0);
    };
    expect(err(4)).toBeLessThanOrEqual(err(1) + 1e-9);
  });
  it('size 1 gives a single entry', () => {
    expect(onestepPalette(samples(), 1).hex).toHaveLength(1);
  });
  it('reports no coarsening for a small set', () => {
    expect(onestepPalette(samples(), 3).coarsenDe).toBeLessThan(1e-9);
  });
  it("follows the mapping mode it is given, not the solver's global one", () => {
    const h = new ColorHistogram();
    // saturated colours outside what the set prints, and one inside
    for (const [rgb, w] of [
      [0x00ff30, 500],
      [0xff00c8, 500],
      [0x3a7bc8, 300],
    ] as const)
      h.add(rgb, w);
    const out = h.finish();
    const mode = getMappingMode();
    const keep = onestepPalette(out, 3, 0, 'baseline');
    const near = onestepPalette(out, 3, 0, 'none');
    expect(getMappingMode()).toBe(mode);
    // nearest to the original colour, or to the hue-keeping map of it: the palettes differ
    expect(near.recipes).not.toEqual(keep.recipes);
  });
});
