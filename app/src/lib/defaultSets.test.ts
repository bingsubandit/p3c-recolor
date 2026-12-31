// A new browser starts with the unbranded CMYKW set. A stored setup may hold the set of the particular spools, on its
// own shipped table. A setup of another version is not read.
import { afterEach, describe, expect, it } from 'vitest';
import { installMemStorage } from '../../tests/helpers/memStorage';
import { oldShipped } from '../../tests/legacyFiles';
import * as Cal from './calibration/store';
import { genericSet, legacySet } from './defaultSets';
import {
  DEFAULT_SET_ID,
  GENERIC_SET,
  LEGACY_SET_ID,
} from './filaments';
import { defaultTable } from './optimizer';
import * as Sets from './sets';
import { KEYS } from './state/storage';

const mem = installMemStorage();

/** A browser with these records, opened by this version. */
async function open(records: Record<string, unknown> = {}): Promise<void> {
  await Sets.resetSetupForTests();
  mem.clear();
  for (const [k, v] of Object.entries(records))
    mem.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  await Sets.restoreSetup();
}
afterEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests();
});

const stored = () => JSON.parse(mem.get(KEYS.setup) ?? 'null') as unknown;

describe('a new browser', () => {
  it('has one unbranded CMYKW set on its pre-baked table, and computes nothing', async () => {
    await open();
    expect(Sets.allSets()).toEqual([genericSet()]);
    expect(Sets.activeSet().id).toBe(DEFAULT_SET_ID);
    for (const f of Sets.activeSet().filaments) {
      expect(f.brand).toBeUndefined();
      expect(f.td).toBeUndefined();
    }
    expect(Cal.currentTable()).toBe(defaultTable);
    expect(Sets.getEstimateState()).toBe('finished');
    expect(Sets.getRebake()).toBeNull();
    expect(Sets.isQuickTable()).toBe(false);
    // nothing of the user's is stored, and a second visit is as new
    expect(stored()).toBeNull();
    await Sets.restoreSetup();
    expect(Sets.allSets()).toEqual([genericSet()]);
  });

  it('can rename, edit and delete the set; deleting the last one gives a new one', async () => {
    await open();
    await Sets.renameSet(DEFAULT_SET_ID, 'Desk');
    expect(Sets.activeSet().name).toBe('Desk');
    await Sets.editActiveSet((fs) => {
      fs[0].hex = '#123456';
      return fs;
    });
    expect(Sets.allSets()).toHaveLength(1);
    expect(Sets.activeSet().id).toBe(DEFAULT_SET_ID);
    await Sets.deleteSet(DEFAULT_SET_ID);
    const fresh = Sets.activeSet();
    expect(fresh.id).not.toBe(DEFAULT_SET_ID);
    expect(fresh.name).toBe('CMYKW');
    expect(fresh.filaments).toEqual(GENERIC_SET.filaments);
    expect(Sets.allSets()).toEqual([fresh]);
    expect(Cal.currentTable()).toBe(defaultTable);
  });
});

describe('the set of the particular spools, as a stored setup holds it', () => {
  const holding = {
    printers: [],
    sets: [legacySet()],
    printerId: 'bambu-p3c',
    setId: LEGACY_SET_ID,
    v: 2,
  };
  it('is on its own shipped table', async () => {
    await open({ [KEYS.setup]: holding });
    expect(Sets.activeSet()).toEqual(legacySet());
    expect(Cal.currentTable()).toBe(oldShipped.table);
    expect(Cal.currentCalibration()).toBeNull();
    expect(Sets.getEstimateState()).toBe('finished');
    expect(Sets.getRebake()).toBeNull();
  });
  it('is edited in place', async () => {
    await open({ [KEYS.setup]: holding });
    await Sets.editActiveSet((fs) => {
      fs[4].td = 6;
      return fs;
    });
    expect(Sets.allSets()).toHaveLength(1);
    expect(Sets.activeSet().id).toBe(LEGACY_SET_ID);
  });
});

describe('a stored setup of another version', () => {
  it('opens clean, and its text is kept beside its key', async () => {
    const older = JSON.stringify({
      printers: [],
      sets: [legacySet()],
      setId: LEGACY_SET_ID,
    });
    await open({ [KEYS.setup]: older });
    expect(Sets.allSets()).toEqual([genericSet()]);
    const copy = [...mem].find(([k]) => k.startsWith(`${KEYS.setup}.damaged`));
    expect(copy?.[1]).toBe(older);
  });
});
