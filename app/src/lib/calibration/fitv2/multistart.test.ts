import { describe, expect, it } from 'vitest';
import modelJson from '../../../assets/model_cone.json';
import { modelFromJson, type ModelJson } from '../../lightmodel/model';
import { v1ToV2 } from '../../lightmodel/v2/model';
import type { ModelV2 } from '../../lightmodel/v2/types';
import { buildLayout, startVector } from './params';
import {
  confirmOptimum,
  latinHypercube,
  lhsStarts,
  mulberry32,
  rankEndpoints,
  startBox,
  type Endpoint,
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

const ep = (tag: string, cost: number, v: number, costSd = 0.25): Endpoint => ({
  tag,
  cost,
  costSd,
  params: { a: v, b: 2 * v },
  sd: { a: 0.1, b: 0.2 },
});

describe('confirmOptimum', () => {
  it('ranks by cost, ties by tag', () => {
    expect(
      rankEndpoints([ep('b', 2, 0), ep('a', 2, 0), ep('c', 1, 0)]).map(
        (e) => e.tag,
      ),
    ).toEqual(['c', 'a', 'b']);
  });
  it('confirms when a second start reaches the best within 2 sd of cost and 1 sd of parameters', () => {
    const r = confirmOptimum([
      ep('s', 300, 1),
      ep('t', 300.4, 1.05),
      ep('u', 330, 3),
    ]);
    expect(r.best.tag).toBe('s');
    expect(r.confirmedBy).toEqual(['s', 't']);
    expect(r.confirmed).toBe(true);
  });
  it('does not confirm a lone optimum, nor a start at equal cost but another place', () => {
    expect(confirmOptimum([ep('s', 300, 1), ep('t', 330, 1)]).confirmed).toBe(
      false,
    );
    expect(
      confirmOptimum([ep('s', 300, 1), ep('t', 300.1, 1.5)]).confirmed,
    ).toBe(false);
  });
});
