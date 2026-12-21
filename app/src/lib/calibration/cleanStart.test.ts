// Stage 2 plan section 1 (R1): a calibration starts from the clean estimate of the filaments it fits, not from the last fit.
import { describe, expect, it } from 'vitest';
import { cleanStartModel } from './inputs';
import { modelFromSet, type FilamentSet } from '../filaments';
import { ESTIMATE_SEED } from '../genericOptics';

const SET: FilamentSet = {
  id: 'two',
  name: 'two',
  filaments: [
    { slot: 1, name: 'Black', hex: '#0D110E', td: 0.3 },
    { slot: 2, name: 'Blue', hex: '#1F4FBF' },
  ],
};

describe('cleanStartModel', () => {
  const clean = modelFromSet(SET, { seed: ESTIMATE_SEED });
  const afterFit = (k: number) => {
    const m = structuredClone(clean);
    m.filaments[0].mut = [3 * k, 3 * k, 3 * k];
    m.filaments[1].mut = [5 * k, 5 * k, 5 * k];
    return m;
  };

  it('a second calibration starts from the clean estimate whatever the previous fit was', async () => {
    const a = await cleanStartModel(afterFit(1), SET, [0, 1]);
    const b = await cleanStartModel(afterFit(2), SET, [0, 1]);
    expect(a).toEqual(b);
    expect(a.filaments).toEqual(clean.filaments);
  });

  it('only the filaments being fitted are reset; the others and the shared terms keep the model', async () => {
    const prev = afterFit(2);
    const s = await cleanStartModel(prev, SET, [1]);
    expect(s.filaments[0]).toEqual(prev.filaments[0]);
    expect(s.filaments[1]).toEqual(clean.filaments[1]);
    expect(s.ri).toBe(prev.ri);
    expect(s.measuredBase).toEqual(prev.measuredBase);
  });

  it('nothing to fit: the model is returned as it is', async () => {
    const prev = afterFit(2);
    expect(await cleanStartModel(prev, SET, [])).toBe(prev);
  });
});
