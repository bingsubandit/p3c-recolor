import { describe, expect, it } from 'vitest';
import { planCard } from './card';
import {
  acceptedRecipeCells,
  acceptedSet,
  minRecipeCells,
  MIN_RECIPE_CELLS,
} from './cardCells';
import type { MeasuredNub } from './measure';
import type { QualityIssue } from './photoQuality';

const nub = (index: number): MeasuredNub => ({
  index,
  raw: [0.4, 0.4, 0.4],
  lin: [0.4, 0.4, 0.4],
});
const plan = planCard();
const refs = [plan.refs.black!, plan.refs.white!];

describe('accepted recipe cells', () => {
  it('eight recipe cells and two references: ten measurements, eight cells, below the minimum', () => {
    const acc = acceptedSet([...Array(8).keys(), ...refs].map(nub), [], false);
    expect(acc.size).toBe(10);
    expect(acceptedRecipeCells(plan, acc)).toBe(8);
    expect(acceptedRecipeCells(plan, acc)).toBeLessThan(minRecipeCells(plan));
    // the references stay in the accepted set: the fit uses them
    expect(refs.every((r) => acc.has(r))).toBe(true);
  });
  it('a cell named by a blocking issue is not accepted unless overridden; a warning does not reject', () => {
    const block: QualityIssue = {
      code: 'glare',
      severity: 'block',
      message: '',
      retake: '',
      nubs: [0, 1],
    } as QualityIssue;
    const warn = { ...block, severity: 'warn', nubs: [2] } as QualityIssue;
    const all = [...Array(12).keys()].map(nub);
    expect(
      acceptedRecipeCells(plan, acceptedSet(all, [block, warn], false)),
    ).toBe(10);
    expect(
      acceptedRecipeCells(plan, acceptedSet(all, [block, warn], true)),
    ).toBe(12);
  });
  it('the minimum is 10 cells, or all cells of a smaller card (no derivation: kept as typed in aaba89a)', () => {
    expect(MIN_RECIPE_CELLS).toBe(10);
    expect(minRecipeCells({ cells: 16 })).toBe(10);
    expect(minRecipeCells({ cells: 6 })).toBe(6);
  });
});
