// The user-state file and its import: migration from the legacy keys is in userState.test.ts; this covers what the
// app does with the record (export, clear, import, the question before overwriting, reading it back at startup).
// these tests are about the old built-in spools: their set and its shipped table
import '../../../tests/helpers/oldTable';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  builtinModel,
  ownerTable,
} from '../../../tests/fixtures/historical/ownerFit';
import * as Cal from '../calibration/store';
import { PRESETS, type FilamentSet } from '../filaments';
import { cloneModel } from '../lightmodel/model';
import { calibrations } from '../calibration/recordStore';
import * as Sets from '../sets';
import { KEYS } from '../state/storage';
import {
  applyImport,
  exportUserStateText,
  planImport,
  readUserStateFile,
} from './file';
import { hydrateFromStoredUserState, writeUserState } from './runtime';
import { loadUserState } from './store';
import { installMemStorage } from '../../../tests/helpers/memStorage';

const mem = installMemStorage({ enumerable: true });
beforeEach(async () => {
  await Sets.resetSetupForTests({ old: true });
  mem.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T00:00:00Z'));
});
afterEach(async () => {
  vi.useRealTimers();
  await Sets.resetSetupForTests({ old: true });
});

const cmy = (): FilamentSet =>
  JSON.parse(
    JSON.stringify({ ...PRESETS.find((p) => p.id === 'cmy')!, id: 'my-cmy' }),
  );
async function fit(k: number) {
  const m = cloneModel(Cal.currentModel());
  m.filaments.forEach((f, i) => {
    f.mut = [k + i, k + 1, k + 2];
    f.alb = [0.3 + k / 100, 0.5, 0.7];
  });
  m.rback = 0.1 + k / 100;
  await Sets.recordFit(m);
}
const wipe = async () => {
  mem.clear();
  await Sets.resetSetupForTests({ old: true });
};
const view = (s: FilamentSet) => ({
  status: JSON.stringify(Sets.calibrationStatus(s)),
  model: JSON.stringify(Sets.composeModel(s)),
});

describe('export, clear storage, import', () => {
  it('brings back the filament set, its calibration and the built-in table, with the same predictions', async () => {
    await Sets.saveSet(cmy());
    await fit(3);
    // the built-in set's stored table (made for its own filaments)
    await Sets.selectSet('cmykw');
    await Cal.applyCalibration(
      {
        model: builtinModel(),
        table: ownerTable,
        meta: {
          fittedAt: '2026-12-10T10:00:00.000Z',
          identity: Sets.setIdentity(Sets.activeSet()),
        },
      },
      true,
    );
    const before = view(Sets.allSets().find((s) => s.id === 'my-cmy')!);
    const slot = mem.get(Cal.STORAGE_KEY);
    expect(slot).toBeTruthy();
    const text = await exportUserStateText();
    expect(JSON.parse(text)).toMatchObject({ kind: 'user-state', version: 1 });

    await wipe();
    expect(Sets.allSets().some((s) => s.id === 'my-cmy')).toBe(false);
    const plan = await planImport(readUserStateFile(text));
    expect(plan.conflicts).toEqual([]);
    // the added set and the old built-in one, which was used
    expect(plan.added.loadouts).toBe(2);
    const msg = await applyImport(plan, false);
    expect(msg).toContain('Setup loaded');
    expect(msg).toContain('2 filament sets');

    const set = Sets.allSets().find((s) => s.id === 'my-cmy')!;
    expect(set.filaments).toHaveLength(3);
    expect(Sets.calibrationStatus(set).every((f) => f.calibrated)).toBe(true);
    expect(view(set)).toEqual(before);
    // the built-in table came back into its slot
    expect(JSON.parse(mem.get(Cal.STORAGE_KEY)!).table.recipes).toHaveLength(
      ownerTable.recipes.length,
    );
  }, 60_000);

  it('loading the same file again changes nothing', async () => {
    await Sets.saveSet(cmy());
    await fit(3);
    const text = await exportUserStateText();
    await wipe();
    await applyImport(await planImport(readUserStateFile(text)), false);
    const lib = mem.get(KEYS.library);
    const again = await planImport(readUserStateFile(text));
    expect(again.conflicts).toEqual([]);
    expect(again.added).toEqual({
      filaments: 0,
      printers: 0,
      loadouts: 0,
      calibrations: 0,
      corrections: 0,
      printedCards: 0,
      printedSwatches: 0,
    });
    await applyImport(again, false);
    expect(mem.get(KEYS.library)).toBe(lib);
  }, 60_000);

  it('a calibration of a filament shared by two sets comes back for both', async () => {
    await Sets.saveSet(cmy());
    await fit(3);
    const a = Sets.activeSet();
    const two: FilamentSet = {
      ...a,
      id: 'my-two',
      name: 'Two',
      filaments: a.filaments.slice(0, 2),
    };
    await Sets.saveSet(two);
    const text = await exportUserStateText();
    await wipe();
    await applyImport(await planImport(readUserStateFile(text)), false);
    for (const id of ['my-cmy', 'my-two'])
      expect(
        Sets.calibrationStatus(Sets.allSets().find((s) => s.id === id)!).every(
          (f) => f.calibrated,
        ),
      ).toBe(true);
  }, 60_000);

  it('a file that is not a user state, or is from a newer version, is refused with a reason', () => {
    expect(() => readUserStateFile('{')).toThrow(/not valid JSON/);
    expect(() => readUserStateFile('{"kind":"setup"}')).toThrow(
      /Not a setup file/,
    );
    expect(() =>
      readUserStateFile(
        '{"app":"p3c-recolor","kind":"user-state","version":99}',
      ),
    ).toThrow(/newer version/);
  });
});

describe('import asks before it overwrites', () => {
  it('lists what differs, keeps this device by default and replaces only when asked', async () => {
    await Sets.saveSet(cmy());
    const text = await exportUserStateText();
    // this device renames the set after the file was saved
    await Sets.saveSet({ ...cmy(), name: 'Renamed here' });
    const plan = await planImport(readUserStateFile(text));
    expect(plan.conflicts).toEqual([
      { kind: 'loadout', id: 'my-cmy', name: cmy().name },
    ]);
    const keep = await applyImport(plan, false);
    expect(keep).toContain('differing from the file kept');
    expect(Sets.allSets().find((s) => s.id === 'my-cmy')!.name).toBe(
      'Renamed here',
    );
    const use = await applyImport(
      await planImport(readUserStateFile(text)),
      true,
    );
    expect(use).toContain('replaced from the file');
    expect(Sets.allSets().find((s) => s.id === 'my-cmy')!.name).toBe(
      cmy().name,
    );
  }, 60_000);

  it('an older setup file asks too (Sets.setupImportConflicts), and keeps this device on request', async () => {
    await Sets.saveSet(cmy());
    const old = Sets.exportSetup();
    await Sets.saveSet({ ...cmy(), name: 'Renamed here' });
    expect(Sets.setupImportConflicts(old)).toEqual([cmy().name]);
    expect(Sets.importSetup(old, { keepExisting: true })).toEqual({
      printers: 0,
      sets: 0,
    });
    expect(Sets.allSets().find((s) => s.id === 'my-cmy')!.name).toBe(
      'Renamed here',
    );
    // the file holds the old built-in set too
    expect(Sets.importSetup(old)).toEqual({ printers: 0, sets: 2 });
    expect(Sets.allSets().find((s) => s.id === 'my-cmy')!.name).toBe(
      cmy().name,
    );
  }, 60_000);
});

describe('the stored user state', () => {
  it('is written from the setup, without the baked tables, and read back when the older keys are gone', async () => {
    await Sets.saveSet(cmy());
    await fit(3);
    expect(await writeUserState()).toBe(true);
    const stored = loadUserState().state!;
    expect(stored.loadouts.some((l) => l.id === 'my-cmy')).toBe(true);
    expect(stored.calibrations.length).toBeGreaterThan(0);
    expect(stored.calibrations.every((c) => c.legacyTable === undefined)).toBe(
      true,
    );
    const userState = mem.get(KEYS.userState)!;
    mem.clear();
    mem.set(KEYS.userState, userState);
    await Sets.resetSetupForTests({ old: true });
    expect(await hydrateFromStoredUserState()).toBe(true);
    const set = Sets.allSets().find((s) => s.id === 'my-cmy')!;
    expect(Sets.calibrationStatus(set).every((f) => f.calibrated)).toBe(true);
    expect(calibrations().records.flatMap((r) => r.filaments)).toHaveLength(3);
  }, 60_000);

  it('is not read back when the browser still has its older keys, or has nothing worth restoring', async () => {
    await Sets.saveSet(cmy());
    await writeUserState();
    expect(await hydrateFromStoredUserState()).toBe(false); // the setup key is there
    await wipe();
    await writeUserState(); // only the built-in setup
    mem.delete(KEYS.setup);
    expect(await hydrateFromStoredUserState()).toBe(false);
  }, 60_000);
});

describe('calibration files are matched filament by filament', () => {
  it('a file made for other filaments in another order is imported for the filaments it shares', async () => {
    await Sets.saveSet(cmy());
    await fit(3); // cyan 3, magenta 4, yellow 5
    const src = Cal.currentCalibration() ?? {
      model: Cal.currentModel(),
      table: Cal.currentTable(),
      meta: { fittedAt: '2026-12-01T00:00:00.000Z' },
    };
    const file: Cal.Calibration = {
      ...src,
      model: cloneModel(Cal.currentModel()),
      table: Cal.currentTable(),
      meta: {
        fittedAt: '2026-12-05T00:00:00.000Z',
        printer: 'bambu-x1c',
        identity: Sets.setIdentity(Sets.activeSet()),
      },
    };
    // the set now holds magenta and a new filament: only magenta is in the file
    const a = Sets.activeSet();
    await Sets.saveSet({
      ...a,
      id: 'my-other',
      name: 'Other',
      filaments: [
        { ...a.filaments[1], slot: 1 },
        { slot: 2, name: 'New green', hex: '#2E9E4F' },
      ],
    });
    const r = await Sets.importCalibration(file);
    expect(r).toMatchObject({ matched: 1, recorded: 1, tableApplied: false });
    expect(Sets.calibrationStatus().map((f) => f.calibrated)).toEqual([
      true,
      false,
    ]);
    // the file's own printer is recorded with the fit, not the active one
    const own = calibrations().records.filter(
      (r) => r.fittedAt === '2026-12-05T00:00:00.000Z',
    );
    expect(own.map((r) => r.printerModel)).toEqual(['bambu-x1c']);
  }, 60_000);

  it('a partial file records the fits it says it measured, and none when it does not say', async () => {
    await Sets.saveSet(cmy());
    const keys = Sets.calibratedKeys; // none yet
    expect(keys()).toEqual([]);
    const model = cloneModel(Cal.currentModel());
    model.filaments[0].mut = [9, 9, 9];
    const file = (calibratedKeys?: string[]): Cal.Calibration => ({
      model,
      table: Cal.currentTable(),
      meta: {
        fittedAt: '2026-12-05T00:00:00.000Z',
        identity: Sets.setIdentity(Sets.activeSet()),
        partial: true,
        ...(calibratedKeys ? { calibratedKeys } : {}),
      },
    });
    const none = await Sets.importCalibration(file());
    expect(none).toMatchObject({ recorded: 0, unknownFits: true });
    expect(Sets.calibrationStatus().some((f) => f.calibrated)).toBe(false);
    const cyan = JSON.parse(Sets.setIdentity(Sets.activeSet()))[0];
    const key = Sets.identityKeys(JSON.stringify([cyan]))![0];
    const some = await Sets.importCalibration(file([key]));
    expect(some).toMatchObject({ recorded: 1, unknownFits: false });
    expect(Sets.calibrationStatus().map((f) => f.calibrated)).toEqual([
      true,
      false,
      false,
    ]);
    expect(Sets.calibratedKeys()).toEqual([key]);
  }, 60_000);

  it('a file with no filament in common is refused with a reason', async () => {
    await Sets.saveSet(cmy());
    const other: Cal.Calibration = {
      model: Cal.currentModel(),
      table: Cal.currentTable(),
      meta: {
        fittedAt: '2026-12-05T00:00:00.000Z',
        identity: '[["X","Nothing in common",null,null,null]]',
      },
    };
    other.model.filaments.length = 1;
    await expect(Sets.importCalibration(other)).rejects.toThrow(
      /None of the filaments/,
    );
  }, 60_000);
});
