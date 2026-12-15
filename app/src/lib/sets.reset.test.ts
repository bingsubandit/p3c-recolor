// "Reset to default calibration" forgets the fit of the active set's filaments, not only its stored table.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Sets from './sets';
import { BUILTIN_SET } from './filaments';
import * as Cal from './calibration/store';
import { filamentId } from './calibration/library';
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

describe('reset in one set never touches another set that shares filaments', () => {
  const calibrateBuiltin = () => {
    const lib = loadLibrary();
    for (const f of BUILTIN_SET.filaments)
      putOptics(lib, f, {
        optics: { mut: [1, 1, 1], alb: [0.5, 0.5, 0.5] },
        fittedAt: '2026-12-01T00:00:00Z',
        source: 'calibration',
      });
    saveLibrary(lib);
  };
  const setB = () => ({
    id: 'b',
    name: 'B',
    // cyan, magenta and white of the built-in set
    filaments: [0, 1, 4].map((i, k) => ({
      ...BUILTIN_SET.filaments[i],
      slot: k + 1,
    })),
  });
  const snapshotA = () => ({
    status: JSON.stringify(Sets.calibrationStatus(BUILTIN_SET)),
    entries: JSON.stringify(
      BUILTIN_SET.filaments.map((f) => loadLibrary().entries[filamentId(f)]),
    ),
    table: mem.get(Cal.STORAGE_KEY) ?? null,
  });

  it('A stays byte-identical after Reset in B, B is un-calibrated, a new fit in B clears its mask, a new fit in A leaves B alone', async () => {
    calibrateBuiltin();
    await Sets.saveSet(setB());
    const A = snapshotA();
    expect(Sets.calibrationStatus().every((s) => s.calibrated)).toBe(true);

    await Sets.resetActiveCalibration();
    expect(Sets.calibrationStatus().some((s) => s.calibrated)).toBe(false);
    expect(snapshotA()).toEqual(A);
    expect(Sets.calibrationStatus(BUILTIN_SET).every((s) => s.calibrated)).toBe(
      true,
    );

    // the mask is stored with the setup and survives a reload
    await Sets.restoreSetup();
    expect(Sets.calibrationStatus().some((s) => s.calibrated)).toBe(false);

    // a fit made in A does not apply in B while B is reset
    calibrateBuiltin();
    expect(Sets.calibrationStatus().some((s) => s.calibrated)).toBe(false);

    // a new calibration run in B clears B's mask; A's status is unchanged
    const model = Cal.currentModel();
    await Sets.recordFit(model, [0, 1, 2]);
    expect(Sets.calibrationStatus().every((s) => s.calibrated)).toBe(true);
    expect(JSON.stringify(Sets.calibrationStatus(BUILTIN_SET))).toBe(A.status);
    expect(snapshotA().table).toBe(A.table);

    // calibrating A again leaves B on its own fit
    calibrateBuiltin();
    expect(Sets.calibrationStatus().every((s) => s.calibrated)).toBe(true);
  });
});
