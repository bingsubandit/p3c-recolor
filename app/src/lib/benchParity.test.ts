// The benchmark (app/scripts/benchLib.ts) rebuilds the uncalibrated model without the bake worker import
// that filaments.ts needs; this keeps the two builders in step. The script builder inverts on the v1 kernel, so the
// comparison runs the v1 option of modelFromSet (the production estimate inverts on the engine since stage 2 S1).
import { describe, expect, it } from 'vitest';
import { BUILTIN_SET, modelFromSet } from './filaments';
import {
  BUILTIN_HEXES,
  BUILTIN_TDS,
  uncalibratedModel,
} from '../../scripts/benchLib';

describe('benchmark uncalibrated model', () => {
  it('matches filaments.ts modelFromSet', () => {
    const a = modelFromSet(BUILTIN_SET, {
      kernel: 'v1',
      photons: 500,
      iters: 6,
      seed: 7,
    });
    const b = uncalibratedModel(BUILTIN_HEXES, {
      td: BUILTIN_TDS,
      photons: 500,
      iters: 6,
      seed: 7,
    });
    expect(b.filaments).toEqual(a.filaments);
    expect(b.dark).toEqual(a.dark);
    expect(b.white).toEqual(a.white);
    expect(b.measuredBase).toEqual(a.measuredBase);
  });
});
