import { describe, expect, it } from 'vitest';
import modelJson from '../../../assets/model_cone.json';
import { modelFromJson, type ModelJson } from '../../lightmodel/model';
import { v1ToV2 } from '../../lightmodel/v2/model';
import type { ModelV2 } from '../../lightmodel/v2/types';
import { buildLayout, startVector } from './params';
import {
  barrierTest,
  confirmOptimum,
  latinHypercube,
  lhsStarts,
  mulberry32,
  rankEndpoints,
  startBox,
} from './multistart';

const shippedV2 = (): ModelV2 => ({
  ...v1ToV2(modelFromJson(modelJson as unknown as ModelJson)),
  interior: { kind: 'cavity' },
});

const layout = () =>
  buildLayout({ ...shippedV2(), dark: [] }, [], {
    blackModel: 'patch',
    free: [0, 2, 4],
    interior: 'cavity',
    general: { deposit: 'shared', rLoop: true },
  });

describe('latin hypercube', () => {
  it('has one point in each stratum of every coordinate and is deterministic', () => {
    const a = latinHypercube(8, 5, mulberry32(3));
    const b = latinHypercube(8, 5, mulberry32(3));
    expect(a).toEqual(b);
    for (let d = 0; d < 5; d++) {
      const strata = a.map((p) => Math.floor(p[d] * 8)).sort((x, y) => x - y);
      expect(strata).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    }
  });
});

describe('lhsStarts', () => {
  it('draws model parameters inside their box and keeps the nuisance at the start', () => {
    const l = layout();
    const x0 = startVector(l);
    const xs = lhsStarts(l, x0, 8, 20261209);
    expect(xs).toHaveLength(8);
    expect(xs).toEqual(lhsStarts(l, x0, 8, 20261209));
    const box = startBox(l);
    const drawn = new Set(box.map((b) => b.index));
    expect(box.some((b) => b.key === 'deposit')).toBe(true);
    expect(box.some((b) => b.key === 'rLoop')).toBe(true);
    for (const x of xs)
      l.defs.forEach((d, i) => {
        if (!drawn.has(i)) expect(x[i]).toBe(x0[i]);
        else if (d.kind === 'general') {
          expect(x[i]).toBeGreaterThanOrEqual(d.ulo);
          expect(x[i]).toBeLessThanOrEqual(d.uhi);
        }
      });
    const dep = box.find((b) => b.key === 'deposit')!;
    const vals = xs.map((x) => x[dep.index]).sort((a, b) => a - b);
    vals.forEach((v, k) => {
      expect(v).toBeGreaterThanOrEqual(dep.lo + (k / 8) * (dep.hi - dep.lo));
      expect(v).toBeLessThanOrEqual(dep.lo + ((k + 1) / 8) * (dep.hi - dep.lo));
    });
  });
});

const ep = (tag: string, cost: number, costSd = 0.25, converged = true) => ({
  tag,
  cost,
  costSd,
  converged,
});

/** Synthetic double well along the segment: minima 300 at t=0 and 300.2 at t=1, a barrier of `h` in the middle. */
const seg = (h: number, sd = 0.25) =>
  [1, 2, 3, 4, 5].map((k) => {
    const t = k / 6;
    return {
      t,
      cost: 300 + h * Math.sin(Math.PI * t) ** 2,
      costSd: sd,
    };
  });

describe('barrierTest and confirmOptimum', () => {
  it('ranks by cost, ties by tag', () => {
    expect(
      rankEndpoints([ep('b', 2), ep('a', 2), ep('c', 1)]).map((e) => e.tag),
    ).toEqual(['c', 'a', 'b']);
  });
  it('sees no barrier on a flat valley and a barrier on a double well', () => {
    expect(barrierTest(ep('a', 300), ep('b', 300.2), seg(0.2)).connected).toBe(
      true,
    );
    const bt = barrierTest(ep('a', 300), ep('b', 300.2), seg(40));
    expect(bt.connected).toBe(false);
    expect(bt.worstT).toBeCloseTo(0.5, 1);
  });
  it('confirms the lowest optimum when a second start is connected to it at equal cost', () => {
    const r = confirmOptimum([ep('s', 300), ep('t', 300.2), ep('u', 330)], {
      '0:1': seg(0.2),
      '0:2': seg(0.2),
    });
    expect(r.best.tag).toBe('s');
    expect(r.confirmedBy).toEqual(['s', 't']);
    expect(r.confirmed).toBe(true);
  });
  it('does not confirm across a barrier, a cost gap, a missing segment or a non-converged start', () => {
    expect(
      confirmOptimum([ep('s', 300), ep('t', 300.2)], { '0:1': seg(40) })
        .confirmed,
    ).toBe(false);
    expect(
      confirmOptimum([ep('s', 300), ep('t', 330)], { '0:1': seg(0.2) })
        .confirmed,
    ).toBe(false);
    expect(confirmOptimum([ep('s', 300), ep('t', 300.1)], {}).confirmed).toBe(
      false,
    );
    expect(
      confirmOptimum([ep('s', 300), ep('t', 300.1, 0.25, false)], {
        '0:1': seg(0.1),
      }).confirmed,
    ).toBe(false);
  });
  it('joins basins through a third endpoint (connected components)', () => {
    const r = confirmOptimum([ep('s', 300), ep('t', 300.1), ep('u', 300.2)], {
      '0:1': seg(0.1),
      '0:2': seg(40),
      '1:2': seg(0.1),
    });
    expect(r.confirmedBy.sort()).toEqual(['s', 't', 'u']);
  });
});
