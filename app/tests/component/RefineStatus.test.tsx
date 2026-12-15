// @vitest-environment jsdom
import { defaultModel } from '../../src/lib/historical/ownerFit';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RefineStatus } from '../../src/components/RefineStatus';
import { StatusBar } from '../../src/components/StatusBar';
import { cloneModel } from '../../src/lib/lightmodel/model';
import { defaultTable } from '../../src/lib/optimizer';
import {
  clearRefineCache,
  requestRefine,
  setRefineDeps,
  tick,
} from '../../src/lib/calibration/refine';
import {
  applyCalibration,
  resetCalibration,
} from '../../src/lib/calibration/store';
import type { RGB } from '../../src/lib/color';
import './setup';

// The refining state: a quiet note while the used recipes are re-baked after a calibration, gone when they are in.
let restore: () => void;
beforeEach(async () => {
  clearRefineCache();
  await resetCalibration();
  restore = setRefineDeps({ debounceMs: 0 });
});
afterEach(async () => {
  cleanup();
  restore();
  await resetCalibration();
});

describe('RefineStatus', () => {
  it('is absent when idle', () => {
    render(<RefineStatus />);
    expect(screen.queryByTestId('refining')).toBeNull();
  });
  it('shows the progress while the recipes are refined and disappears after', async () => {
    let release: (v: RGB[]) => void = () => {};
    let progress: (d: number, t: number) => void = () => {};
    setRefineDeps({
      bake: (_m, _s, o) => {
        progress = o.onProgress;
        return new Promise<RGB[]>((r) => (release = r));
      },
    });
    render(<StatusBar trust={<span />} note="n" noteTip="t" credits={null} />);
    await applyCalibration(
      {
        model: cloneModel(defaultModel),
        table: { ...defaultTable, version: 'fitted' },
        meta: { fittedAt: '2026-12-13T00:00:00.000Z' },
      },
      false,
    );
    const t = defaultTable.recipes[200];
    let run!: Promise<void>;
    act(() => {
      requestRefine([{ slots: t.c, ratios: t.r }]);
      run = tick();
    });
    const note = await screen.findByTestId('refining');
    expect(note).toHaveAttribute('role', 'status');
    expect(note.textContent).toBe('Refining colours 0/1');
    act(() => progress(1, 1));
    expect(screen.getByTestId('refining').textContent).toBe(
      'Refining colours 1/1',
    );
    await act(async () => {
      release([[0.1, 0.2, 0.3]]);
      await run;
    });
    expect(screen.queryByTestId('refining')).toBeNull();
  });
});
