// A new browser starts with the unbranded CMYKW set; one that used the old built-in set keeps those spools, with
// what was stored for them, as an ordinary set.
import { afterEach, describe, expect, it } from 'vitest';
import { installMemStorage } from '../../tests/helpers/memStorage';
import { oldShipped } from '../../tests/legacyFiles';
import { legacyTable } from './benchmark/legacyTable';
import * as Cal from './calibration/store';
import { genericSet, legacySet, upgradeSetup, usedOldSet } from './defaultSets';
import {
  BUILTIN_SET,
  DEFAULT_SET_ID,
  GENERIC_SET,
  LEGACY_SET_ID,
} from './filaments';
import { defaultTable } from './optimizer';
import * as Sets from './sets';
import { KEYS } from './state/storage';
import {
  exportUserStateText,
  planImport,
  readUserStateFile,
} from './userState/file';
import { applyImport } from './userState/file';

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

const stored = () =>
  JSON.parse(mem.get(KEYS.setup) ?? 'null') as {
    v: number;
    setId: string;
    sets: { id: string; name: string; filaments: unknown[] }[];
  } | null;
const oldSetup = (extra: Record<string, unknown> = {}) => ({
  printers: [],
  sets: [],
  printerId: 'bambu-p3c',
  setId: LEGACY_SET_ID,
  ...extra,
});
const custom = {
  id: 'set-mine',
  name: 'Mine',
  filaments: [{ slot: 1, name: 'Red', hex: '#d32f2f' }],
};
const calibrationText = () =>
  JSON.stringify({
    app: 'p3c-recolor',
    kind: 'calibration',
    version: 1,
    meta: {
      fittedAt: '2026-12-01T00:00:00.000Z',
      identity: Sets.setIdentity(BUILTIN_SET),
    },
    model: {
      mut: BUILTIN_SET.filaments.map(() => [3, 3, 3]),
      albedo: BUILTIN_SET.filaments.map(() => [0.5, 0.5, 0.5]),
      rback: 0.57,
      ri: 0.57,
      layer: 0.2,
      depth: 1.2,
    },
    table: {
      ...legacyTable,
      version: 'my own calibration',
      uncalibrated: undefined,
    },
  });

const expectOldSet = () => {
  const s = Sets.activeSet();
  expect(s.id).toBe(LEGACY_SET_ID);
  expect(s.name).toBe('CMYKW');
  expect(s.filaments).toEqual(BUILTIN_SET.filaments);
  expect(Sets.allSets().filter((x) => x.id === DEFAULT_SET_ID)).toEqual([]);
};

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

  it('keeps its set on a later visit, also with a model open', async () => {
    await open();
    mem.set(KEYS.session, JSON.stringify({ v: 3, project: { name: 'x' } }));
    await Sets.restoreSetup();
    expect(Sets.activeSet().id).toBe(DEFAULT_SET_ID);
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

describe('a browser that used the old built-in set', () => {
  it('keeps its calibration', async () => {
    await open({ [KEYS.calibration]: calibrationText() });
    expectOldSet();
    expect(Cal.currentTable().version).toBe('my own calibration');
    expect(Cal.getActiveKey()).toBe(KEYS.calibration);
    expect(stored()).toMatchObject({ v: 2, setId: LEGACY_SET_ID });
  });

  it('keeps it beside its own sets when another is active', async () => {
    await open({
      [KEYS.setup]: oldSetup({ sets: [custom], setId: custom.id }),
      [KEYS.calibration]: calibrationText(),
    });
    expect(Sets.allSets().map((s) => s.id)).toEqual([LEGACY_SET_ID, custom.id]);
    expect(Sets.activeSet().id).toBe(custom.id);
    await Sets.selectSet(LEGACY_SET_ID);
    expect(Cal.currentTable().version).toBe('my own calibration');
  });

  it('keeps it for colour corrections and for printed cards', async () => {
    const bucket = JSON.stringify([
      'snapmaker|translucent|cyan|pla',
      'bambu|basic|jade white|pla',
    ]);
    await open({
      [KEYS.setup]: oldSetup({ sets: [custom], setId: custom.id }),
      [KEYS.correctionsBySet]: { version: 2, sets: { [bucket]: {} } },
    });
    expect(Sets.allSets()[0]).toEqual(legacySet());
    expect(usedOldSet({ [KEYS.printedCards]: '[{"planId":"a"}]' })).toBe(true);
  });

  it('keeps it when the set was only active, never calibrated, on its own shipped table', async () => {
    await open({ [KEYS.setup]: oldSetup() });
    expectOldSet();
    expect(Cal.currentTable()).toBe(oldShipped.table);
    expect(Cal.currentCalibration()).toBeNull();
    expect(Sets.getEstimateState()).toBe('finished');
    expect(Sets.getRebake()).toBeNull();
  });

  it('keeps it when only a model was open', async () => {
    await open({ [KEYS.session]: { v: 3, project: { name: 'x' } } });
    expectOldSet();
  });

  it('keeps it when a set of theirs holds one of its spools', async () => {
    const fork = {
      id: 'set-fork',
      name: 'My filaments (from CMYKW)',
      filaments: BUILTIN_SET.filaments.slice(0, 2),
    };
    await open({ [KEYS.setup]: oldSetup({ sets: [fork], setId: fork.id }) });
    expect(Sets.allSets().map((s) => s.id)).toEqual([LEGACY_SET_ID, fork.id]);
  });

  it('gets the unbranded set in the old place when nothing shows use of the built-in one', async () => {
    await open({
      [KEYS.setup]: oldSetup({ sets: [custom], setId: custom.id }),
    });
    expect(Sets.allSets().map((s) => s.id)).toEqual([
      DEFAULT_SET_ID,
      custom.id,
    ]);
    expect(Sets.activeSet().id).toBe(custom.id);
    // a stored setup that names the built-in set as the active one refers to it
    expect(upgradeSetup(oldSetup(), false)).toMatchObject({
      sets: [legacySet()],
      setId: LEGACY_SET_ID,
    });
  });

  it('is asked once: a deleted old set stays deleted', async () => {
    await open({ [KEYS.calibration]: calibrationText() });
    await Sets.deleteSet(LEGACY_SET_ID);
    await Sets.restoreSetup();
    expect(Sets.allSets().map((s) => s.id)).not.toContain(LEGACY_SET_ID);
  });

  it('edits it in place and undoes nothing else', async () => {
    await open({ [KEYS.setup]: oldSetup() });
    await Sets.editActiveSet((fs) => {
      fs[4].td = 6;
      return fs;
    });
    expect(Sets.allSets()).toHaveLength(1);
    expect(Sets.activeSet().id).toBe(LEGACY_SET_ID);
  });
});

describe('files of an earlier version', () => {
  /** A user-state file as the old version wrote it: the built-in set listed under its long name. */
  async function oldFile(records: Record<string, unknown>): Promise<string> {
    await open(records);
    const file = JSON.parse(await exportUserStateText()) as {
      loadouts: { id: string; name: string; heads: string[] }[];
    };
    const old = file.loadouts.find((l) => l.id === LEGACY_SET_ID);
    if (old) old.name = BUILTIN_SET.name;
    else
      file.loadouts.unshift({
        id: LEGACY_SET_ID,
        name: BUILTIN_SET.name,
        heads: [
          'snapmaker|translucent|cyan|pla',
          'snapmaker|translucent|magenta|pla',
          'snapmaker|translucent|yellow|pla',
          'overture|basic|black|pla',
          'bambu|basic|jade white|pla',
        ],
      });
    return JSON.stringify(file);
  }

  it('bring the old set and its calibration to a new browser', async () => {
    const text = await oldFile({ [KEYS.calibration]: calibrationText() });
    await open();
    await applyImport(await planImport(readUserStateFile(text)), false);
    expectOldSet();
    expect(Cal.currentCalibration()).not.toBeNull();
  });

  it('that show no use of the built-in set leave it out', async () => {
    const text = await oldFile({});
    await open();
    const plan = await planImport(readUserStateFile(text));
    expect(plan.conflicts).toEqual([]);
    await applyImport(plan, false);
    expect(Sets.allSets()).toEqual([genericSet()]);
  });
});
