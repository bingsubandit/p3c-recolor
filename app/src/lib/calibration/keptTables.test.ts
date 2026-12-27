// What the setup file carries of a calibration's own table, and what it says is calibrated.
import '../../../tests/legacyFiles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// no table is baked here: only which table is used
vi.mock('../filaments', async (orig) => {
  const m = await orig<typeof import('../filaments')>();
  return { ...m, buildSetTable: () => new Promise(() => undefined) };
});

import * as Sets from '../sets';
import * as Cal from './store';
import { PRESETS, type FilamentSet } from '../filaments';
import { cloneModel } from '../lightmodel/model';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { installFakeIdb } from '../../../tests/helpers/fakeIdb';
import {
  applyImport,
  exportUserStateText,
  planImport,
  readUserStateFile,
} from '../userState/file';

const mem = installMemStorage({ enumerable: true });
const { stores } = installFakeIdb();
const set = (): FilamentSet =>
  JSON.parse(
    JSON.stringify({ ...PRESETS.find((p) => p.id === 'cmy')!, id: 'iso-a' }),
  );
const wipe = async () => {
  await Sets.resetSetupForTests();
  mem.clear();
  stores.get('kv')?.clear();
  await Sets.restoreSetup();
};
beforeEach(wipe);
afterEach(() => Sets.resetSetupForTests());

/** A calibration of the given slots, the others held at their estimates, as runCalibration applies it. */
async function calibrate(free: number[], of: FilamentSet = set()) {
  await Sets.saveSet(of);
  const m = cloneModel(Cal.currentModel());
  for (const i of free) {
    m.filaments[i].mut = [3 + i, 4 + i, 5 + i];
    m.filaments[i].alb = [0.3, 0.5, 0.7];
  }
  const at = '2026-12-05T00:00:00.000Z';
  await Sets.recordFit(m, free, undefined, undefined, { fittedAt: at });
  // a table no bake gives: it has to travel as it is
  const table = JSON.parse(JSON.stringify(Cal.currentTable()));
  table.marker = 'own';
  await Cal.applyCalibration({
    model: m,
    table,
    meta: {
      fittedAt: at,
      identity: Sets.setIdentity(),
      ...(free.length < m.filaments.length
        ? { partial: true, calibratedKeys: Sets.calibratedKeys() }
        : {}),
    },
  });
  await Sets.keepActiveTable();
}
const saveClearLoad = async () => {
  const text = await exportUserStateText();
  await wipe();
  await applyImport(await planImport(readUserStateFile(text)), false);
  await Sets.restoreSetup();
  await Sets.selectSet('iso-a');
  return text;
};
const marker = () =>
  (Cal.currentTable() as unknown as { marker?: string }).marker;

describe('one filament in two slots', () => {
  it('keeps the table of a partly calibrated set, also after switching sets', async () => {
    const twice = set();
    twice.filaments[1] = { ...twice.filaments[0], slot: 2 };
    await calibrate([0, 1], twice);
    const table = JSON.stringify(Cal.currentTable());
    const state = Sets.getEstimateState();
    await Sets.selectSet('cmykw');
    await Sets.selectSet('iso-a');
    expect([
      JSON.stringify(Cal.currentTable()),
      Sets.getEstimateState(),
    ]).toEqual([table, state]);
    await saveClearLoad();
    expect(marker()).toBe('own');
    expect(Sets.getEstimateState()).toBe(state);
  });
});

describe('a renamed spool that stays the same spool', () => {
  it.each([
    ['every filament fitted', [0, 1, 2]],
    ['filaments held fixed', [0, 1]],
  ])('keeps the calibration’s own table (%s)', async (_, free) => {
    await calibrate(free);
    const table = JSON.stringify(Cal.currentTable());
    const calibrated = Sets.calibrationStatus().map((s) => s.calibrated);
    const next = { ...Sets.activeSet().filaments[0], name: 'Sky' };
    expect(Sets.losesCalibration(0, next)).toBe(true);
    await Sets.keepSpool(0, next);
    expect(Sets.activeSet().filaments[0].name).toBe('Sky');
    expect(Sets.calibrationStatus().map((s) => s.calibrated)).toEqual(
      calibrated,
    );
    expect(JSON.stringify(Cal.currentTable())).toBe(table);
    expect(Sets.getLostCalibration()).toBeUndefined();
  });
});

describe('save, clear, load', () => {
  it.each([
    ['every filament fitted', [0, 1, 2]],
    ['filaments held fixed', [0, 1]],
  ])(
    'brings the calibration’s own table back (%s)',
    async (_, free) => {
      await calibrate(free);
      const table = JSON.stringify(Cal.currentTable());
      const calibrated = Sets.calibrationStatus().map((s) => s.calibrated);
      await saveClearLoad();
      expect(marker()).toBe('own');
      expect(JSON.stringify(Cal.currentTable())).toBe(table);
      expect(Sets.calibrationStatus().map((s) => s.calibrated)).toEqual(
        calibrated,
      );
    },
    60_000,
  );

  it('does not list the held filaments of a partial table as calibrated', async () => {
    await calibrate([0]);
    const file = readUserStateFile(await exportUserStateText());
    expect(
      file.calibrations.flatMap((c) => c.filaments.map((f) => f.key)),
    ).toEqual(['||cyan|pla']);
  }, 60_000);
});

describe('a file saved before the one store', () => {
  /** its shape: a partial table listed as a record of all its filaments, beside the real fit of one */
  const old = (withReadings: boolean) => {
    const optics = (key: string, a: number) => ({
      key,
      mut: [a, a, a],
      alb: [0.3, 0.5, 0.7],
    });
    const at = '2026-12-05T00:00:00.000Z';
    const meta = {
      fittedAt: at,
      printerModel: 'bambu-p3c',
      family: 'v1',
      source: 'calibration',
    };
    const fitted = optics('||cyan|pla', 3);
    return {
      calibrations: [
        {
          ...meta,
          id: 'table',
          setId: 'iso-a',
          summary: { partial: true },
          filaments: [fitted, optics('||magenta|pla', 9)],
        },
        ...(withReadings ? [{ ...meta, id: 'fit', filaments: [fitted] }] : []),
      ],
    };
  };

  it.each([
    ['with the fit listed elsewhere', true, ['||magenta|pla']],
    ['with nothing else to tell', false, ['||cyan|pla', '||magenta|pla']],
  ])('offers what it cannot confirm (%s)', async (_, more, held) => {
    const { mergeFileCalibrations } = await import('./recordFile');
    const { emptyStore } = await import('./records');
    const { store } = mergeFileCalibrations(emptyStore(), old(more) as never);
    expect(store.retired.filter((r) => r.held).map((r) => r.key)).toEqual(held);
  });
});
