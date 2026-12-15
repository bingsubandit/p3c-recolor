// "Reset to default calibration" forgets the fit of the active set's filaments, not only its stored table.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Sets from './sets';
import { BUILTIN_SET } from './filaments';
import { loadLibrary, putOptics, saveLibrary } from './calibration/library';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
beforeEach(() => mem.clear());
afterEach(async () => {
  await Sets.resetSetupForTests();
});

describe('resetActiveCalibration', () => {
  it('turns a calibrated set back into an estimate', async () => {
    const lib = loadLibrary();
    for (const f of BUILTIN_SET.filaments)
      putOptics(lib, f, {
        optics: { mut: [1, 1, 1], alb: [0.5, 0.5, 0.5] },
        fittedAt: '2026-12-01T00:00:00Z',
        source: 'calibration',
      });
    saveLibrary(lib);
    expect(Sets.calibrationStatus().every((s) => s.calibrated)).toBe(true);
    await Sets.resetActiveCalibration();
    expect(Sets.calibrationStatus().some((s) => s.calibrated)).toBe(false);
    expect(Object.keys(loadLibrary().entries)).toEqual([]);
  });
});
