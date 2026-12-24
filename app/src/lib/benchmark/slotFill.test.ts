import { describe, expect, it } from 'vitest';
import {
  fillOptimizerSlots,
  modalPick,
  pooledScores,
  type ArmPicks,
  type SlotFillInput,
} from './slotFill';

const arm = (name: string, ...perCal: (string | null)[][]): ArmPicks => ({
  arm: name,
  picks: perCal,
});
const base = (
  arms: ArmPicks[],
  over: Partial<SlotFillInput> = {},
): SlotFillInput => ({
  nTargets: 2,
  arms,
  alreadyOnCard: new Set(),
  notMeasured: new Set(),
  feasible: () => true,
  ...over,
});

// three arms, target 0 and 1; recipe keys are short strings
const arms = (): ArmPicks[] => [
  arm('coord', ['b', 'x'], ['a', 'x'], ['a', 'y'], ['b', 'x']),
  arm('lmeb', ['a', 'y'], ['a', 'y'], ['c', 'x'], ['c', 'y']),
  arm('lmmap', ['b', 'y'], ['a', 'x'], ['a', 'y'], ['a', 'x']),
];

describe('optimizer slot fill (section 5.2)', () => {
  it('pools the arms with equal weight', () => {
    const F = pooledScores(arms(), 0);
    // a: coord 2/4, lmeb 2/4, lmmap 3/4 -> 7/12
    expect(F.get('a')).toBeCloseTo(7 / 12, 12);
    expect(F.get('b')).toBeCloseTo((2 / 4 + 0 + 1 / 4) / 3, 12);
  });
  it('permuting the arm labels changes nothing', () => {
    const a = arms();
    const ref = fillOptimizerSlots(base(a));
    for (const perm of [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ]) {
      const p = perm.map((i, j) => ({ ...a[i], arm: `L${j}` }));
      expect(fillOptimizerSlots(base(p))).toEqual(ref);
    }
  });
  it('a failed calibration lowers an arm denominator, not its weight', () => {
    const a = arms();
    a[0] = arm('coord', ['a', 'x']); // one successful calibration
    expect(pooledScores(a, 0).get('a')).toBeCloseTo(
      (1 + 2 / 4 + 3 / 4) / 3,
      12,
    );
    a[0] = arm('coord'); // none: contributes 0
    expect(pooledScores(a, 0).get('a')).toBeCloseTo(
      (0 + 2 / 4 + 3 / 4) / 3,
      12,
    );
  });
  it('ties go to the smallest recipe key', () => {
    const r = fillOptimizerSlots(
      base([arm('x', ['q'], ['p']), arm('y', ['p'], ['q'])], { nTargets: 1 }),
    );
    expect(r[0].key).toBe('p');
  });
  it('skips (a) taken, (b) on the card, (c) not measured, (d) infeasible, with reasons, in order', () => {
    const a = [
      arm(
        'x',
        ['a', 'a'],
        ['a', 'a'],
        ['b', 'b'],
        ['c', 'c'],
        ['d', 'd'],
        ['e', 'e'],
      ),
    ];
    const r = fillOptimizerSlots(
      base(a, {
        alreadyOnCard: new Set(['b']),
        notMeasured: new Set(['c']),
        feasible: (k) => k !== 'd',
      }),
    );
    expect(r[0].key).toBe('a');
    expect(r[1].key).toBe('e');
    expect(r[1].skipped.map((s) => [s.key, s.reason])).toEqual([
      ['a', 'already taken'],
      ['b', 'unseen or repeat recipe of the card'],
      ['c', 'not measured on job 1 (Dec 13 card or calibrated sample)'],
      ['d', 'not feasible'],
    ]);
  });
  it('a blank when the list runs out', () => {
    const r = fillOptimizerSlots(
      base([arm('x', ['a', null])], { nTargets: 2 }),
    );
    expect(r[0].key).toBe('a');
    expect(r[1].key).toBeNull();
  });
  it('modal pick, ties by the smallest key', () => {
    expect(modalPick(arm('x', ['b'], ['a'], ['b'], ['a']), 0)).toBe('a');
  });
  it('the input type carries picks, sets and a predicate only: no error or measurement field', () => {
    expect(Object.keys(base([]))).toEqual([
      'nTargets',
      'arms',
      'alreadyOnCard',
      'notMeasured',
      'feasible',
    ]);
  });
});
