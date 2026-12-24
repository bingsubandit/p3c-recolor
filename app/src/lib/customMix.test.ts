import { afterEach, describe, expect, it } from 'vitest';
import {
  mixGrids,
  moveMix,
  moveRecipe,
  recipeToUnits,
  unitsToRecipe,
} from './customMix';
import { hasRecipe, setPrintProcess } from './optimizer';

const G20 = { step: 20, lo: 3 }; // 5% grid, 15% minimum at 0.2 mm
const sum = (u: number[]) => u.reduce((a, b) => a + b, 0);

afterEach(() => setPrintProcess(0.2, true, false));

describe('mixGrids', () => {
  it('5% grid with at least 15% (ceil of 12% on the grid) at 0.2 mm', () => {
    expect(mixGrids(0.2, true)[0]).toEqual(G20);
  });
  it('20% minimum at 0.12 mm', () => {
    expect(mixGrids(0.12, true)[0].lo).toBe(4);
  });
  it('sub-layer off: only the 10% grid and its 20% subgrid', () => {
    expect(mixGrids(0.2, false).map((g) => g.step)).toEqual([10, 5]);
  });
});

describe('moveMix', () => {
  it('rescales the non-zero others proportionally and keeps the sum', () => {
    // C 10, M 5, Y 5 of 20 -> raise C to 14: M,Y share the remaining 6
    const out = moveMix([10, 5, 5, 0, 0], 0, 14, G20)!;
    expect(out).toEqual([14, 3, 3, 0, 0]);
    expect(sum(out)).toBe(20);
  });
  it('keeps zero at zero', () => {
    const out = moveMix([10, 10, 0, 0, 0], 0, 14, G20)!;
    expect(out).toEqual([14, 6, 0, 0, 0]);
  });
  it('proportion is kept for unequal others (largest remainder)', () => {
    const out = moveMix([8, 8, 4, 0, 0], 0, 4, G20)!;
    expect(sum(out)).toBe(20);
    expect(out[1] / out[2]).toBeGreaterThan(1.5); // 12 split roughly 2:1
    expect(out.every((u) => u === 0 || u >= 3)).toBe(true);
  });
  it('a raised zero component takes its share from the lone filament', () => {
    expect(moveMix([20, 0, 0, 0, 0], 1, 8, G20)).toEqual([12, 8, 0, 0, 0]);
  });
  it('raising a zero takes from the non-zero ones', () => {
    const out = moveMix([12, 8, 0, 0, 0], 2, 6, G20)!;
    expect(sum(out)).toBe(20);
    expect(out[2]).toBe(6);
    expect(out[0]).toBeGreaterThan(out[1]);
  });
  it('below the minimum snaps to 0 or to the minimum', () => {
    expect(moveMix([10, 10, 0, 0, 0], 1, 1, G20)).toEqual([20, 0, 0, 0, 0]);
    expect(moveMix([10, 10, 0, 0, 0], 1, 2, G20)).toEqual([17, 3, 0, 0, 0]);
  });
  it('at most 3 components: a fourth cannot be raised', () => {
    expect(moveMix([8, 6, 6, 0, 0], 3, 6, G20)).toBeNull();
    expect(moveMix([8, 6, 6, 0, 0], 3, 6, G20, 4)).not.toBeNull();
  });
  it('others that cannot keep the minimum drop out, smallest first', () => {
    // C to 18: 2 units left, below one minimum: everything else is 0 and C takes 100%
    expect(moveMix([10, 5, 5, 0, 0], 0, 18, G20)).toEqual([20, 0, 0, 0, 0]);
    // C to 14: 6 units left for two others at minimum 3 each
    expect(moveMix([10, 5, 5, 0, 0], 0, 14, G20)).toEqual([14, 3, 3, 0, 0]);
    // C to 15 leaves 5: only one of the others fits
    const out = moveMix([10, 7, 3, 0, 0], 0, 15, G20)!;
    expect(out).toEqual([15, 5, 0, 0, 0]);
  });
  it('the lone component cannot be lowered (nowhere to put the rest)', () => {
    expect(moveMix([20, 0, 0, 0, 0], 0, 10, G20)).toBeNull();
  });
  it('every result: sum 20, non-zero at least the minimum, at most 3 non-zero', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    let u = [8, 8, 4, 0, 0];
    for (let n = 0; n < 500; n++) {
      const next = moveMix(
        u,
        Math.floor(rnd() * 5),
        Math.floor(rnd() * 21),
        G20,
      );
      if (!next) continue;
      u = next;
      expect(sum(u)).toBe(20);
      expect(u.every((x) => x === 0 || x >= 3)).toBe(true);
      expect(u.filter((x) => x > 0).length).toBeLessThanOrEqual(3);
    }
  });
});

describe('recipe conversion', () => {
  it('round-trips and rejects ratios off the grid', () => {
    const r = { slots: [1, 3], ratios: [0.35, 0.65] };
    const u = recipeToUnits(r, [1, 2, 3, 4, 5], G20)!;
    expect(u).toEqual([7, 0, 13, 0, 0]);
    expect(unitsToRecipe(u, [1, 2, 3, 4, 5], G20)).toEqual(r);
    expect(
      recipeToUnits({ slots: [1, 2], ratios: [0.37, 0.63] }, [1, 2], G20),
    ).toBeUndefined();
  });
});

describe('moveRecipe (shipped table)', () => {
  const slots = [1, 2, 3, 4, 5];
  it('gives a printable recipe that is in the table', () => {
    const r = moveRecipe({ slots: [1, 2], ratios: [0.5, 0.5] }, slots, 1, 70)!;
    expect(r).toEqual({ slots: [1, 2], ratios: [0.7, 0.3] });
    expect(hasRecipe(r)).toBe(true);
  });
  it('adds a third filament and stays in the table', () => {
    const r = moveRecipe({ slots: [1, 2], ratios: [0.5, 0.5] }, slots, 3, 30)!;
    expect(r.slots).toEqual([1, 2, 3]);
    expect(r.ratios.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    expect(hasRecipe(r)).toBe(true);
  });
  it('sub-layer off: lands on the 10% grid', () => {
    setPrintProcess(0.2, false, false);
    const r = moveRecipe({ slots: [1, 2], ratios: [0.5, 0.5] }, slots, 1, 65)!;
    expect(
      r.ratios.every((x) => Math.abs(x * 10 - Math.round(x * 10)) < 1e-9),
    ).toBe(true);
    expect(hasRecipe(r)).toBe(true);
  });
  it('a single filament at 100% is allowed', () => {
    const r = moveRecipe({ slots: [1, 2], ratios: [0.8, 0.2] }, slots, 1, 100)!;
    expect(r).toEqual({ slots: [1], ratios: [1] });
  });
  it('unknown filament: no move', () => {
    expect(moveRecipe({ slots: [1], ratios: [1] }, slots, 9, 50)).toBeNull();
  });
});
