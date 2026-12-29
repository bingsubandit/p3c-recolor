import { describe, expect, it } from 'vitest';
import { genericShared } from '../../genericOptics';
import { FORM_INDEX, formOptics, SEE_THROUGH_FORM } from '../../seeThrough';
import { adValue } from './ad';
import { runKernel } from './kernel';
import {
  computeSlabTable,
  recipeSlabOptics,
  SLAB_NODES,
  SLAB_TMAX,
  slabAt,
  slabIndex,
  slabInput,
  slabKey,
  slabLookup,
  slabThickness,
  type SlabOptics,
} from './slabTable';
import { cachedLightRow, loadLightRow } from './slabTableRun';
import { Family } from './testStats';
import { transparentOptics } from './transparent';

const ri = genericShared().ri;
const tint = transparentOptics({ kind: 'tinted' }, '#0086d6');
const optics: SlabOptics = {
  mut: tint.mut as [number, number, number],
  alb: tint.alb as [number, number, number],
  n: FORM_INDEX,
  ri,
};
const THICK = [0.2, 1.2, 4];
/** the Monte Carlo comparisons below: per thickness three channels of R, T and two backings */
const fam = new Family(THICK.length * 3 * 3);

/** The adding-doubling discretisation of one value, from its change to a finer grid. */
function slack(inp: ReturnType<typeof slabInput>, want: 'r' | 't'): number {
  const [a, b] = [16, 24].map((n) => {
    const v = adValue(inp, { n });
    return want === 'r' ? v.value : v.diffuser!.ts;
  });
  return Math.abs(a - b);
}

/** R and T of the table's wall against the Monte Carlo kernel on slabs over black and white. */
describe('slab table against the kernel', () => {
  for (const mm of THICK)
    it(`${mm} mm wall`, () => {
      const t = slabAt(optics, mm);
      for (let c = 0; c < 3; c++) {
        const input = (want: 'r' | 't', paper = 0) => {
          const inp = slabInput(optics, mm, c, want);
          if (want === 'r')
            inp.geometry.backing = {
              kind: 'air',
              then: { kind: 'lambert', r: paper },
            };
          return inp;
        };
        const mc = (inp: ReturnType<typeof slabInput>) =>
          runKernel({ ...inp, photons: 30_000, seed: 11 + c });
        const check = (
          label: string,
          value: number,
          variance: number,
          want: number,
          eps: number,
        ) => {
          const got = fam.agree(label, value, variance, want, 0, eps);
          expect(got.ok, got.msg).toBe(true);
        };
        const black = mc(input('r'));
        check(
          'R',
          black.value,
          black.variance!,
          t.r[c],
          slack(input('r'), 'r'),
        );
        const d = mc(input('t')).diffuser!;
        check('T', d.ts, d.tsVar, t.t[c], slack(input('t'), 't'));
        const white = input('r', 0.85);
        const w = mc(white);
        check(
          'over white',
          w.value,
          w.variance!,
          adValue(white).value,
          slack(white, 'r'),
        );
      }
    }, 120_000);
});

describe('slab table', () => {
  it('nodes and index are inverse, and clamp', () => {
    for (let k = 0; k < SLAB_NODES; k++)
      expect(slabIndex(slabThickness(k))).toBeCloseTo(k, 9);
    expect(slabThickness(SLAB_NODES - 1)).toBeCloseTo(SLAB_TMAX, 6);
    expect(slabIndex(-1)).toBe(0);
    expect(slabIndex(1e6)).toBe(SLAB_NODES - 1);
  });

  it('interpolates within one 8-bit step of the kernel', () => {
    const table = computeSlabTable(optics);
    // the largest step of an 8-bit sRGB value in linear light (at white)
    const step = 1 - ((254 / 255 + 0.055) / 1.055) ** 2.4;
    for (let k = 1; k < SLAB_NODES - 1; k++) {
      const mm = Math.sqrt(slabThickness(k) * slabThickness(k + 1));
      const got = slabLookup(table, mm);
      const want = slabAt(optics, mm);
      for (let c = 0; c < 3; c++) {
        expect(Math.abs(got.r[c] - want.r[c])).toBeLessThan(step);
        expect(Math.abs(got.t[c] - want.t[c])).toBeLessThan(step);
      }
    }
  }, 60_000);

  it('mixes by volume and takes the registered form for see-through filaments', () => {
    const source = {
      filaments: [
        { mut: [1, 2, 3], alb: [0.5, 0.5, 0.5] },
        { mut: [3, 2, 1], alb: [0, 1, 0.5] },
      ] as { mut: [number, number, number]; alb: [number, number, number] }[],
    };
    const set = [
      { slot: 1, hex: '#0086d6', transparency: { kind: 'tinted' as const } },
      { slot: 2, hex: '#ffffff' },
    ];
    const recipe = { slots: [1, 2], ratios: [0.25, 0.75] };
    // no print result yet: the light model's optics, refracting surface
    expect(SEE_THROUGH_FORM).toBeNull();
    const now = recipeSlabOptics(recipe, source, set, ri);
    expect(now.mut).toEqual([2.5, 2, 1.5]);
    expect(now.alb[0]).toBeCloseTo((0.25 * 0.5) / 2.5, 12);
    expect(now.n).toBe(FORM_INDEX);
    const form = { surface: false, muaClear: 0.1, musClear: 0.2, tint: 1 };
    const then = recipeSlabOptics(recipe, source, set, ri, form);
    const f = formOptics(set[0], form);
    expect(then.mut[0]).toBeCloseTo(0.25 * f.mut[0] + 0.75 * 3, 12);
    expect(then.n).toBe(0);
    expect(slabKey(then)).not.toBe(slabKey(now));
  });

  it('is cached by optics and wall depth', async () => {
    expect(cachedLightRow(optics, 1.2)).toBeUndefined();
    const [a, b] = await Promise.all([
      loadLightRow(optics, 1.2),
      loadLightRow({ ...optics }, 1.2),
    ]);
    expect(a).toBe(b);
    expect(cachedLightRow(optics, 1.2)).toBe(a);
    expect(cachedLightRow(optics, 0.8)).toBeUndefined();
  }, 60_000);
});
