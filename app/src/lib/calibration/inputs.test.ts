import { describe, expect, it } from 'vitest';
import { BUILTIN_SET, modelFromSet, opaqueDarkSlot } from '../filaments';
import { currentModel } from './store';
import { getRoles } from '../optimizer';
import { FIT_ROUNDS, calibrationInputs, fitOptions } from './inputs';

describe('fit options (the values the dialog passed before the extraction)', () => {
  it('normal run: two rounds, the free filaments, nothing else', () => {
    expect(fitOptions([1, 4])).toEqual({ rounds: 2, free: [1, 4] });
    expect(FIT_ROUNDS).toBe(2);
  });
  it('?calphotons: fixed photons, final round at twice that', () => {
    expect(fitOptions([2], 900)).toEqual({
      photons: 900,
      rounds: 2,
      finalPhotons: 1800,
      free: [2],
    });
  });
});

describe('bases (the dialog formula before the extraction)', () => {
  it('equal measuredBase of the white role and of the opaque dark filament', () => {
    const m = currentModel();
    const r = getRoles();
    const dark = opaqueDarkSlot(BUILTIN_SET);
    const before = {
      whiteBase:
        r.white !== undefined ? m.measuredBase?.[r.white - 1] : undefined,
      blackBase: dark !== undefined ? m.measuredBase?.[dark - 1] : undefined,
    };
    expect(calibrationInputs(m, BUILTIN_SET).bases).toEqual(before);
    expect(before.whiteBase).toBeDefined();
    expect(before.blackBase).toBeDefined();
  });
  it('the clean estimate model of the set carries the generic bases (0.85 white, 0.02 black) at the role slots', () => {
    const m = modelFromSet(BUILTIN_SET, { photons: 2000, seed: 1 });
    const { whiteBase, blackBase } = calibrationInputs(m, BUILTIN_SET).bases;
    expect(whiteBase).toEqual(m.measuredBase![4]);
    expect(blackBase).toEqual(m.measuredBase![3]);
    expect(whiteBase).toEqual([0.85, 0.85, 0.85]);
    expect(blackBase).toEqual([0.02, 0.02, 0.02]);
  });
  it('a model without measured bases gives undefined bases', () => {
    const m = { ...currentModel(), measuredBase: undefined };
    expect(calibrationInputs(m, BUILTIN_SET).bases).toEqual({
      whiteBase: undefined,
      blackBase: undefined,
    });
  });
});
