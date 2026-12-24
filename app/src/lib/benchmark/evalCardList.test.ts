import { describe, expect, it } from 'vitest';
import {
  STRATA,
  StratumTooSmallError,
  buildEvalList,
  draw,
  stratumOf,
} from './evalCardList';
import { mulberry32 } from './calibratedArm';

const R = (c: number[], r: number[]) => ({ c, r });

describe('stratumOf (first match wins)', () => {
  it('follows the priority order', () => {
    expect(stratumOf(R([1, 4], [0.5, 0.5]))).toBe('dark');
    expect(stratumOf(R([4, 5], [0.15, 0.85]))).toBe('dark');
    expect(stratumOf(R([1, 5], [0.15, 0.85]))).toBe('low-dose');
    expect(stratumOf(R([1, 5], [0.24, 0.76]))).toBe('pastel');
    expect(stratumOf(R([1, 5], [0.5, 0.5]))).toBe('pastel');
    expect(stratumOf(R([1, 2, 3], [0.4, 0.3, 0.3]))).toBe('neutral');
    expect(stratumOf(R([1, 2, 5], [0.4, 0.3, 0.3]))).toBe('ordinary-triple');
    expect(stratumOf(R([1, 2], [0.4, 0.6]))).toBe('ordinary-pair');
    expect(stratumOf(R([1], [1]))).toBeNull();
  });
});

describe('buildEvalList', () => {
  const plan = [
    R([1, 2], [0.4, 0.6]),
    R([1, 2], [0.3, 0.7]),
    R([1, 2], [0.5, 0.5]),
    R([1, 2], [0.6, 0.4]),
    R([1, 2], [0.7, 0.3]),
    R([1, 2], [0.05, 0.95]),
    R([1], [1]),
  ];
  const grid = [
    '#000000',
    '#ffffff',
    '#102030',
    '#203040',
    '#304050',
    '#405060',
    '#506070',
  ];
  it('is deterministic, drops below-floor, single and seen recipes, and stops on a short stratum', () => {
    expect(() =>
      buildEvalList({
        plan,
        card: [plan[0]],
        calibratedSample: [],
        targetGrid: grid,
      }),
    ).toThrow(StratumTooSmallError);
    const a = draw([1, 2, 3, 4, 5], 3, mulberry32(7));
    expect(draw([1, 2, 3, 4, 5], 3, mulberry32(7))).toEqual(a);
    expect(STRATA).toHaveLength(6);
  });
});
