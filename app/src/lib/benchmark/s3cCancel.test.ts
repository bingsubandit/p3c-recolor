import { describe, expect, it } from 'vitest';
import { linToLab, type RGB } from '../color';
import {
  CELLS,
  cancelCheck,
  divergence,
  mde,
  reduce,
  type CellId,
  type CellValues,
  type CouponAtNu,
} from './s3cCancel';

const lab = (v: RGB) => linToLab(v);
type Refl = Extract<CellValues, { kind: 'reflected' }>;
type Back = Extract<CellValues, { kind: 'backlit' }>;
const same = (v: RGB): Refl => ({
  kind: 'reflected',
  bg: 'K',
  lab: Object.fromEntries(CELLS.map((c) => [c, lab(v)])) as Refl['lab'],
});
const flatT = (t: number): Back => ({
  kind: 'backlit',
  T: Object.fromEntries(CELLS.map((c) => [c, t])) as Record<CellId, number>,
});

describe('s3c cancel check', () => {
  it('mde uses the S9 factor', () => {
    expect(mde(0.01)).toBeCloseTo(0.02486, 6);
    expect(mde(0.03, 0.04)).toBeCloseTo(2.486 * 0.05, 6);
  });

  it('identical cells give zero divergence and cancel', () => {
    const rows: CouponAtNu[] = [
      {
        coupon: 'a',
        nu: { n: 1.5, rd: 0.5 },
        obs: [reduce(same([0.5, 0.4, 0.3])), reduce(flatT(0.7))],
      },
    ];
    expect(divergence(rows[0].obs[0])).toBe(0);
    expect(rows[0].obs[0].pairs).toHaveLength(6);
    const v = cancelCheck(rows, { T: 0.025, dE: 7.5 });
    expect(v.cancel).toBe(true);
    expect(v.unconditional).toBe(false);
    expect(v.nonSeparating).toHaveLength(1);
  });

  it('one diverging cell separates a coupon; unconditional when it does at every nu', () => {
    const t = flatT(0.7);
    t.T.AF = 0.7 + 0.04;
    const rows: CouponAtNu[] = [0.2, 0.8].map((rd) => ({
      coupon: 'a',
      nu: { n: 1.5, rd },
      obs: [reduce(t)],
    }));
    const v = cancelCheck(rows, { T: 0.025, dE: 7.5 });
    expect(v.cancel).toBe(false);
    expect(v.unconditional).toBe(true);
    expect(v.cancelThreshold.T).toBeCloseTo(0.04, 12);
    // above the threshold the same data would cancel
    expect(cancelCheck(rows, { T: 0.05, dE: 7.5 }).cancel).toBe(true);
  });

  it('conditional when only some nu separate', () => {
    const rows: CouponAtNu[] = [0.2, 0.8].map((rd) => {
      const t = flatT(0.5);
      if (rd > 0.5) t.T.BF = 0.9;
      return { coupon: 'a', nu: { n: 1.5, rd }, obs: [reduce(t)] };
    });
    const v = cancelCheck(rows, { T: 0.025, dE: 7.5 });
    expect(v.unconditional).toBe(false);
    expect(v.cancel).toBe(false);
    expect(v.nonSeparating).toEqual([{ n: 1.5, rd: 0.2 }]);
  });

  it('a reflected divergence is measured in dE00', () => {
    const o = same([0.5, 0.5, 0.5]);
    o.lab.A0 = lab([0.2, 0.2, 0.2]);
    expect(divergence(reduce(o))).toBeGreaterThan(20);
  });
});
