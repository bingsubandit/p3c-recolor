import { describe, expect, it } from 'vitest';
import { deltaE00, type Lab } from '../color';
import { rowMedoids, weightedMedoid } from './medoid';

const labs: Lab[] = [
  [50, 0, 0],
  [52, 3, -2],
  [55, 10, 5],
  [80, -20, 40],
  [30, 15, -40],
  [51, 1, 1],
];
const sum = (c: number, w: number[]): number =>
  labs.reduce((s, l, k) => s + w[k] * deltaE00(labs[c], l), 0);

describe('weighted ΔE00 medoid', () => {
  it('is the member with the smallest weighted sum (brute force)', () => {
    for (const w of [
      [1, 1, 1, 1, 1, 1],
      [5, 1, 1, 9, 1, 2],
      [1, 1, 1, 100, 1, 1],
      [0.5, 3, 2, 1, 7, 1],
    ]) {
      const m = weightedMedoid(labs, w);
      const costs = labs.map((_, c) => sum(c, w));
      expect(m.cost).toBeCloseTo(Math.min(...costs), 9);
      expect(costs[m.index]).toBeCloseTo(m.cost, 9);
    }
  });
  it('one member: itself with cost 0; heavy weight wins', () => {
    expect(weightedMedoid(labs, [1, 1, 1, 1, 1, 1], [4])).toEqual({
      index: 4,
      cost: 0,
    });
    expect(weightedMedoid(labs, [1, 1, 1, 1000, 1, 1]).index).toBe(3);
  });
  it('ignores weight scaling and is a member of the subset', () => {
    const w = [3, 1, 4, 1, 5, 9];
    const a = weightedMedoid(labs, w, [0, 2, 3, 5]);
    const b = weightedMedoid(
      labs,
      w.map((x) => x * 7),
      [0, 2, 3, 5],
    );
    expect(a.index).toBe(b.index);
    expect([0, 2, 3, 5]).toContain(a.index);
    expect(b.cost).toBeCloseTo(7 * a.cost, 8);
  });
  it('ties go to the lowest index; an empty row is an error', () => {
    expect(weightedMedoid([labs[0], labs[0]], [1, 1]).index).toBe(0);
    expect(() => weightedMedoid(labs, [1, 1, 1, 1, 1, 1], [])).toThrow();
  });
  it('rowMedoids groups by row', () => {
    const r = rowMedoids(
      labs,
      [1, 1, 1, 1, 1, 1],
      ['a', 'a', 'a', 'b', 'b', 'a'],
    );
    expect(r.size).toBe(2);
    expect(['a', 'b'].map((k) => r.get(k)!.index)).toEqual([
      weightedMedoid(labs, [1, 1, 1, 1, 1, 1], [0, 1, 2, 5]).index,
      weightedMedoid(labs, [1, 1, 1, 1, 1, 1], [3, 4]).index,
    ]);
    expect(r.get('a')!.meanDe).toBeGreaterThan(0);
  });
});
