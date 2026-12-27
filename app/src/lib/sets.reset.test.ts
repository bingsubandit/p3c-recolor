// "Reset to default calibration" forgets the fit of the active set's filaments, not only its stored table.
// these tests are about the old built-in spools: their set and its shipped table
import '../../tests/helpers/oldTable';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { forgetSet, heldCount } from '../../tests/helpers/filamentCalibrations';
import * as Sets from './sets';
import { BUILTIN_SET } from './filaments';
import * as Cal from './calibration/store';
import { migrateStored, calibrations } from './calibration/recordStore';
import {
  fitsForWrite,
  loadLibrary,
  putOptics,
  saveLibrary,
} from './calibration/library';
import { installMemStorage } from '../../tests/helpers/memStorage';

const mem = installMemStorage();
beforeEach(async () => {
  await Sets.resetSetupForTests({ old: true });
  mem.clear();
});
afterEach(async () => {
  await Sets.resetSetupForTests({ old: true });
});

/** a fit of every filament of `set`, stored as that set's own */
const calibrate = async (set: {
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
  // as at the start of the app
  await migrateStored();
};

describe('resetActiveCalibration', () => {
  it('turns a calibrated set back into an estimate', async () => {
    await calibrate(BUILTIN_SET);
    expect(Sets.calibrationStatus().every((s) => s.calibrated)).toBe(true);
    await forgetSet();
    expect(Sets.calibrationStatus().some((s) => s.calibrated)).toBe(false);
    // retired, not deleted; the old library stays as it was
    expect(calibrations().records).not.toEqual([]);
    expect(calibrations().retired).toHaveLength(5);
  });
});

// Decision 1 (Maia, Dec 21: calibrations match per filament) replaced the earlier invariant that no set reads another
// set's fits: calibrating or resetting X changes exactly the sets that contain X.
describe('reset follows the filament into every set that holds it', () => {
  const setB = () => ({
    id: 'b',
    name: 'B',
    // cyan, magenta and white of the built-in set
    filaments: [0, 1, 4].map((i, k) => ({
      ...BUILTIN_SET.filaments[i],
      slot: k + 1,
    })),
  });
  const flags = (s: Parameters<typeof Sets.calibrationStatus>[0]) =>
    Sets.calibrationStatus(s).map((x) => x.calibrated);

  it('a fit made in A calibrates B, Reset in B removes it from A too (and names A), and the filaments only A holds stay', async () => {
    await calibrate(BUILTIN_SET);
    await Sets.saveSet(setB());
    expect(flags(undefined)).toEqual([true, true, true]);

    // A's stored table was baked from fits that are about to go
    mem.set(Cal.STORAGE_KEY, '{}');
    const affected = await forgetSet();
    expect(affected).toEqual(['CMYKW']);
    expect(mem.has(Cal.STORAGE_KEY)).toBe(false);
    // nothing is deleted silently: the reset fits are kept as history, out of matching and not offered as held fits
    expect(calibrations().retired).not.toHaveLength(0);
    expect(heldCount()).toBe(0);
    expect(flags(undefined)).toEqual([false, false, false]);
    // A: cyan, magenta and white are reset with B; yellow and black are not in B and keep their fit
    expect(flags(BUILTIN_SET)).toEqual([false, false, true, true, false]);

    // the reset survives a reload
    await Sets.restoreSetup();
    expect(flags(undefined)).toEqual([false, false, false]);

    // a new fit in B calibrates its filaments, and A reads it for the ones it shares
    await Sets.recordFit(Cal.currentModel(), [0, 1, 2]);
    expect(flags(undefined)).toEqual([true, true, true]);
    expect(flags(BUILTIN_SET)).toEqual([true, true, true, true, true]);
  });
});
