import { describe, expect, it } from 'vitest';
import {
  SHEET_ALBEDOS,
  SHEET_DEPTHS,
  exactSheet,
  sheetAlbedo,
  sheetAt,
  sheetDepth,
  sheetPercent,
  sheetSlab,
} from './sheetTable';
import { slabAt } from './slabTable';

/** the largest step of an 8-bit sRGB value in linear light (at white) */
const STEP = 1 - ((254 / 255 + 0.055) / 1.055) ** 2.4;

describe('sheetTable', () => {
  it('serves every extinction and thickness of one optical depth', () => {
    const o = (mut: number, mm: number) =>
      slabAt(
        { mut: [mut, mut, mut], alb: [0.8, 0.8, 0.8], n: 1.459, ri: 0 },
        mm,
      );
    const a = o(0.2, 6);
    const b = o(1.2, 1);
    expect(a.r[0]).toBeCloseTo(b.r[0], 10);
    expect(a.t[0]).toBeCloseTo(b.t[0], 10);
    const got = sheetSlab({ mut: [0.2, 0.2, 0.2], alb: [0.8, 0.8, 0.8] }, 6);
    expect(Math.abs(got.r[0] - a.r[0])).toBeLessThan(STEP);
    expect(Math.abs(got.t[0] - a.t[0])).toBeLessThan(STEP);
  });

  it('is adding-doubling at every node', () => {
    let worst = 0;
    for (let i = 0; i < SHEET_DEPTHS; i++)
      for (let j = 0; j < SHEET_ALBEDOS; j++) {
        const got = sheetAt(sheetDepth(i), sheetAlbedo(j));
        const want = exactSheet(sheetDepth(i), sheetAlbedo(j));
        worst = Math.max(
          worst,
          Math.abs(got.r - want.r),
          Math.abs(got.t - want.t),
        );
      }
    expect(worst).toBeLessThan(1e-9);
  }, 120_000);

  it('is within one 8-bit step over white, dark and black at random points', () => {
    let seed = 7;
    const random = () =>
      (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    let worst = 0;
    for (let n = 0; n < 300; n++) {
      const tau = 0.001 * (600 / 0.001) ** random();
      // a third of them next to a pure scatterer, where R is steepest in the albedo
      const alb = n % 3 === 0 ? 1 - 0.01 * random() : random();
      const got = sheetAt(tau, alb);
      const want = exactSheet(tau, alb);
      for (const behind of [0, 0.226, 0.85])
        worst = Math.max(
          worst,
          Math.abs(got.r - want.r + (got.t - want.t) * behind),
        );
    }
    expect(worst).toBeLessThan(STEP);
  }, 120_000);

  it('gives 100 percent for nothing over black and white, 0 for what hides them', () => {
    expect(sheetPercent([0.85, 0.85, 0.85], [0, 0, 0])).toBe(100);
    expect(sheetPercent([0.3, 0.2, 0.1], [0.3, 0.2, 0.1])).toBe(0);
  });
});
