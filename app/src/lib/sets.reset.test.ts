// "Reset to default calibration" forgets the fit of the active set's filaments, not only its stored table.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Sets from './sets';
import { BUILTIN_SET } from './filaments';
import * as Cal from './calibration/store';
import {
  filamentId,
  fitsForWrite,
  fitsOf,
  loadLibrary,
  putOptics,
  saveLibrary,
} from './calibration/library';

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

/** a fit of every filament of `set`, stored as that set's own */
const calibrate = (set: {
  id: string;
  filaments: typeof BUILTIN_SET.filaments;
}) => {
  const lib = loadLibrary();
  for (const f of set.filaments)
    putOptics(fitsForWrite(lib, set.id), f, {
      optics: { mut: [1, 1, 1], alb: [0.5, 0.5, 0.5] },
      fittedAt: '2026-12-01T00:00:00Z',
      source: 'calibration',
      setId: set.id,
    });
  saveLibrary(lib);
};

describe('resetActiveCalibration', () => {
  it('turns a calibrated set back into an estimate', async () => {
    calibrate(BUILTIN_SET);
    expect(Sets.calibrationStatus().every((s) => s.calibrated)).toBe(true);
    await Sets.resetActiveCalibration();
    expect(Sets.calibrationStatus().some((s) => s.calibrated)).toBe(false);
    expect(Object.keys(loadLibrary().entries)).toEqual([]);
    expect(loadLibrary().sets).toBeUndefined();
  });
});

describe('reset in one set never touches another set that shares filaments', () => {
  const calibrateBuiltin = () => calibrate(BUILTIN_SET);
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
      BUILTIN_SET.filaments.map(
        (f) => fitsOf(loadLibrary(), BUILTIN_SET.id).entries[filamentId(f)],
      ),
    ),
    table: mem.get(Cal.STORAGE_KEY) ?? null,
  });

  it('A stays byte-identical after Reset in B, B is un-calibrated, a new fit in B clears its mask, a new fit in A leaves B alone', async () => {
    calibrateBuiltin();
    await Sets.saveSet(setB());
    // B shares filaments with A but has no fit of its own: it is not calibrated by A's
    expect(Sets.calibrationStatus().some((s) => s.calibrated)).toBe(false);
    calibrate(setB());
    const A = snapshotA();
    expect(Sets.calibrationStatus().every((s) => s.calibrated)).toBe(true);

    await Sets.resetActiveCalibration();
    expect(Sets.calibrationStatus().some((s) => s.calibrated)).toBe(false);
    expect(snapshotA()).toEqual(A);
    expect(Sets.calibrationStatus(BUILTIN_SET).every((s) => s.calibrated)).toBe(
      true,
    );

    // B's own fits are gone for good: that survives a reload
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
