// A calibration stored under the legacy key (the built-in set's slot) is applied only when it was made for the
// built-in set's filaments. Otherwise it stays stored, is not applied, and the dialog offers "use it anyway",
// after which the status count and the predictions read the same calibration.
// these tests are about the old built-in spools: their set and its shipped table
import '../../tests/helpers/oldTable';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  builtinModel,
  ownerTable,
} from '../../tests/fixtures/historical/ownerFit';

// the background estimate of a set without a calibration is never started for real here
vi.mock('./filaments', async (orig) => {
  const m = await orig<typeof import('./filaments')>();
  return { ...m, buildSetTable: () => new Promise(() => undefined) };
});

import * as Sets from './sets';
import * as Cal from './calibration/store';
import { legacySet } from './defaultSets';
import { KEYS } from './state/storage';
import { installMemStorage } from '../../tests/helpers/memStorage';

const mem = installMemStorage();

const stash = (identity: string | undefined): string => {
  const c: Cal.Calibration = {
    model: builtinModel(),
    table: ownerTable,
    meta: { fittedAt: '2026-12-10T10:00:00.000Z', identity },
  };
  const text = JSON.stringify(Cal.toFile(c));
  mem.set(Cal.STORAGE_KEY, text);
  mem.set(
    KEYS.setup,
    JSON.stringify({ printers: [], sets: [legacySet()], setId: 'cmykw', v: 2 }),
  );
  return text;
};
const calibratedCount = () =>
  Sets.calibrationStatus().filter((s) => s.calibrated).length;

afterEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests({ old: true });
});

describe('legacy-key calibration of the built-in set', () => {
  it('one made for other filaments is not applied silently, and stays stored', async () => {
    const text = stash('[["Other","Not these",null,null,null]]');
    await Sets.restoreSetup();
    expect(Cal.currentCalibration()).toBeNull();
    expect(calibratedCount()).toBe(0);
    expect(Sets.unmatchedCalibration()).toEqual({
      fittedAt: '2026-12-10T10:00:00.000Z',
    });
    expect(mem.get(Cal.STORAGE_KEY)).toBe(text);
  });

  it('one without a recorded identity is treated the same', async () => {
    stash(undefined);
    await Sets.restoreSetup();
    expect(Cal.currentCalibration()).toBeNull();
    expect(Sets.unmatchedCalibration()).not.toBeNull();
  });

  it('"use it anyway" applies it and the status agrees with the predictions', async () => {
    stash('[["Other","Not these",null,null,null]]');
    await Sets.restoreSetup();
    expect(await Sets.useUnmatchedCalibration()).toBe(true);
    expect(Cal.currentCalibration()).not.toBeNull();
    expect(Sets.unmatchedCalibration()).toBeNull();
    expect(calibratedCount()).toBe(Sets.activeSet().filaments.length);
    // it now counts as made for this set: a reload applies it without asking again
    await Sets.restoreSetup();
    expect(Cal.currentCalibration()).not.toBeNull();
    expect(Sets.unmatchedCalibration()).toBeNull();
    expect(calibratedCount()).toBe(Sets.activeSet().filaments.length);
  });

  it('one that matches the set is applied and counted', async () => {
    stash(Sets.setIdentity(Sets.activeSet()));
    await Sets.restoreSetup();
    expect(Cal.currentCalibration()).not.toBeNull();
    expect(Sets.unmatchedCalibration()).toBeNull();
    expect(calibratedCount()).toBe(Sets.activeSet().filaments.length);
  });
});
