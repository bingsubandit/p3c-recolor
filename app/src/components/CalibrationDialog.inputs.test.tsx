// @vitest-environment jsdom
// Step 8 of the stage 1 plan: the dialog gets its bases from lib/calibration/inputs.calibrationInputs (the function
// the benchmark's arms call too). The spy shows what the dialog passed in and that the bases it hands to the photo
// measurement are the ones the dialog computed inline before the extraction.
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { currentModel } from '../lib/calibration/store';
import {
  BUILTIN_SET,
  opaqueDarkSlot,
  type FilamentSet,
} from '../lib/filaments';
import { getRoles } from '../lib/optimizer';

let current: FilamentSet = BUILTIN_SET;
vi.mock('../lib/sets', async (orig) => ({
  ...(await orig<typeof import('../lib/sets')>()),
  activeSet: () => current,
}));
vi.mock('../lib/download', () => ({
  saveFile: vi.fn(async (filename: string) => ({ filename })),
}));
const spy = vi.fn();
vi.mock('../lib/calibration/inputs', async (orig) => {
  const real = await orig<typeof import('../lib/calibration/inputs')>();
  return {
    ...real,
    calibrationInputs: (...a: Parameters<typeof real.calibrationInputs>) => {
      const out = real.calibrationInputs(...a);
      spy(a, out);
      return out;
    },
  };
});

import { CalibrationDialog } from './CalibrationDialog';

afterEach(() => {
  cleanup();
  spy.mockClear();
  current = BUILTIN_SET;
});

describe('CalibrationDialog uses calibrationInputs', () => {
  it('passes the current model’s measured base and the active set, and gets the bases the dialog computed before', () => {
    render(<CalibrationDialog onClose={() => {}} />);
    expect(spy).toHaveBeenCalled();
    const [args, out] = spy.mock.calls[0];
    expect(args[0]).toEqual({ measuredBase: currentModel().measuredBase });
    expect(args[1]).toBe(BUILTIN_SET);
    // the inline formula of the dialog before the extraction
    const m = currentModel();
    const r = getRoles();
    const dark = opaqueDarkSlot(BUILTIN_SET);
    expect(out.bases).toEqual({
      whiteBase:
        r.white !== undefined ? m.measuredBase?.[r.white - 1] : undefined,
      blackBase: dark !== undefined ? m.measuredBase?.[dark - 1] : undefined,
    });
    expect(out.bases.whiteBase).toBeDefined();
    expect(out.bases.blackBase).toBeDefined();
  });

  it('the dialog calls it again for another set (the active set, not a snapshot)', () => {
    current = { ...BUILTIN_SET, id: 'other' };
    render(<CalibrationDialog onClose={() => {}} />);
    expect(spy.mock.calls[0][0][1]).toBe(current);
  });
});
