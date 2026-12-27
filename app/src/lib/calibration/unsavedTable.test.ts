// A calibration table the browser refused: IndexedDB takes it when localStorage is full, and when neither does, the
// status follows the table in use and the built-in set's table is baked again from the stored fits, the same table.
// these tests are about the old built-in spools: their set and its shipped table
import '../../../tests/helpers/oldTable';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installFakeIdb, removeFakeIdb } from '../../../tests/helpers/fakeIdb';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import shipped from '../../assets/generic_table.json';
import { BUILTIN_SET, recipePlanFor } from '../filaments';
import { CALIBRATED_PHOTONS, bakeTable } from '../lightmodel/bake';
import type { Model } from '../lightmodel/model';
import type { Table } from '../optimizer';
import { forgetSet } from '../../../tests/helpers/filamentCalibrations';
import * as Sets from '../sets';
import { KEYS, storageNotice } from '../state/storage';
import * as Cal from './store';

const mem = installMemStorage({ enumerable: true });
const storage = globalThis.localStorage;
const { setItem } = storage;
let idb = installFakeIdb();

beforeEach(() => {
  mem.clear();
  idb = installFakeIdb();
});
afterEach(async () => {
  storage.setItem = setItem;
  await Sets.resetSetupForTests({ old: true });
  await Cal.dropCalibration(KEYS.calibration);
  removeFakeIdb();
});

const refuseTables = () => {
  storage.setItem = (k, v) => {
    if (k === KEYS.calibration)
      throw new DOMException('full', 'QuotaExceededError');
    setItem.call(storage, k, v);
  };
};

/** A fitted model: every filament moved off the estimate the fit started from, as a fit does. */
const fitted = (scale: number): Model => {
  const m = Cal.genericDefaultModel();
  return {
    ...m,
    filaments: m.filaments.map((f) => ({
      mut: f.mut.map((x) => x * scale) as [number, number, number],
      alb: f.alb.map((x) => x * 0.97) as [number, number, number],
    })),
  };
};

const specs = () => {
  const all = recipePlanFor(BUILTIN_SET, 3).specs;
  // a pure, a pair and a triple
  return [1, 2, 3].map((n) => all.find((s) => s.comps.length === n)!);
};

/** What `runCalibration` bakes: the fitted model itself, at the calibrated photons. */
const bakeFit = (model: Model) =>
  bakeTable(model, {
    specs: specs(),
    base: shipped as unknown as Table,
    photons: CALIBRATED_PHOTONS,
    engine90: {},
    workers: 0,
  });

const calibrate = async (
  fittedAt: string,
  table: Table,
  model: Model,
  slots?: number[],
) => {
  await Sets.recordFit(model, slots, undefined, undefined, { fittedAt });
  await Cal.applyCalibration({
    model,
    table,
    meta: { fittedAt, identity: Sets.setIdentity() },
  });
};
const reload = async () => {
  await Sets.resetSetupForTests({ old: true });
  await Sets.restoreSetup();
};
const shown = () => Sets.shownStatus().filter((s) => s.calibrated).length;

describe('a calibration table that cannot be stored', () => {
  it('goes to IndexedDB when localStorage is full, and the older copy goes', async () => {
    mem.set(KEYS.calibration, 'older');
    refuseTables();
    await Cal.storeSlotText(KEYS.calibration, '{"meta":{}}');
    expect(idb.stores.get('kv')!.get(KEYS.calibration)).toBe('{"meta":{}}');
    expect(mem.has(KEYS.calibration)).toBe(false);
    expect(storageNotice()).toBeNull();
  });

  it('does not show as calibrated after a reload, and the bake from the fits gives the same table', async () => {
    await Sets.restoreSetup();
    const model = fitted(1.1);
    const made = await bakeFit(model);
    refuseTables();
    idb.quota.abortWrites = true;
    await calibrate('2026-02-02T00:00:00.000Z', made as Table, model);
    expect(storageNotice()).toBe('builtin-table');
    storage.setItem = setItem;
    idb.quota.abortWrites = false;
    // the reload: what was only in memory is gone
    await Cal.dropCalibration(KEYS.calibration);
    await reload();
    expect(Cal.currentCalibration()).toBeNull();
    expect(Sets.tableHoldsFits()).toBe(false);
    expect(shown()).toBe(0);
    expect(Sets.getEstimateState()).toBe('provisional');

    await Sets.rebuildActiveTable({ specs: specs(), workers: 0 });
    expect(Cal.currentTable().recipes).toEqual(made.recipes);
    expect(Sets.tableHoldsFits()).toBe(true);
    expect(shown()).toBe(5);
    expect(Sets.getEstimateState()).toBe('finished');
  }, 120_000);

  it('drops an older table once there is a newer calibration', async () => {
    await Sets.restoreSetup();
    const old = { ...(shipped as unknown as Table) };
    await calibrate('2026-01-01T00:00:00.000Z', old, fitted(1.05));
    await Sets.recordFit(fitted(1.2), undefined, undefined, undefined, {
      fittedAt: '2026-02-02T00:00:00.000Z',
    });
    await reload();
    // the table is to be baked again from the newer fit
    expect(Cal.currentCalibration()).toBeNull();
    expect(Sets.tableHoldsFits()).toBe(false);
    expect(shown()).toBe(0);
  });

  it('takes the newer calibration another set measured of the same filaments', async () => {
    await Sets.restoreSetup();
    await calibrate(
      '2026-01-01T00:00:00.000Z',
      shipped as unknown as Table,
      fitted(1.05),
    );
    await Sets.saveSet({ ...BUILTIN_SET, id: 'b', name: 'b', builtin: false });
    await Sets.recordFit(fitted(1.2), undefined, undefined, undefined, {
      fittedAt: '2026-02-02T00:00:00.000Z',
    });
    const told = Sets.getColoursChanged();
    await Sets.selectSet(BUILTIN_SET.id);
    // one message, however often the set is shown again
    expect(Sets.getColoursChanged()).toBe(told + 1);
    await Sets.selectSet('b');
    await Sets.selectSet(BUILTIN_SET.id);
    expect(Sets.getColoursChanged()).toBe(told + 1);
    expect(Cal.currentCalibration()).toBeNull();
    expect(Sets.tableHoldsFits()).toBe(false);
    expect(shown()).toBe(0);
    expect(Sets.calibrationStatus().every((f) => f.calibrated)).toBe(true);
  });

  it('does not show a newer fit from another set as part of a partial table', async () => {
    await Sets.restoreSetup();
    // the starter's table measured cyan only; another set measures all five later
    await calibrate(
      '2026-01-01T00:00:00.000Z',
      shipped as unknown as Table,
      fitted(1.05),
      [0],
    );
    await Sets.saveSet({ ...BUILTIN_SET, id: 'b', name: 'b', builtin: false });
    await Sets.recordFit(fitted(1.2), undefined, undefined, undefined, {
      fittedAt: '2026-02-02T00:00:00.000Z',
    });
    await Sets.selectSet(BUILTIN_SET.id);
    // the table holds the older cyan only, until the estimate run replaces it
    expect(Sets.tableHoldsFits()).toBe(false);
    expect(shown()).toBe(0);
  });

  it('is not missed where a Reset removed it on purpose', async () => {
    await Sets.restoreSetup();
    await Sets.recordFit(fitted(1.1), undefined, undefined, undefined, {
      fittedAt: '2026-01-01T00:00:00.000Z',
    });
    // the same set with another white
    await Sets.saveSet({
      ...BUILTIN_SET,
      id: 'b',
      name: 'b',
      builtin: false,
      filaments: BUILTIN_SET.filaments.map((f) =>
        f.slot === 5 ? { ...f, name: 'Other White' } : f,
      ),
    });
    await Sets.recordFit(fitted(1.1), [0], undefined, undefined, {
      fittedAt: '2026-01-01T00:00:00.000Z',
    });
    // takes cyan's fit from the starter too, and the starter's table with it
    await forgetSet();
    await Sets.selectSet(BUILTIN_SET.id);
    expect(Sets.tableHoldsFits()).toBe(true);
    // the white's fit is kept, but the table it was in is gone: nothing shows as calibrated
    expect(Sets.calibrationStatus().some((s) => s.calibrated)).toBe(true);
    expect(shown()).toBe(0);
  });

  it('for a partial fit of the built-in set stays not in use: the bake would differ', async () => {
    await Sets.restoreSetup();
    await Sets.recordFit(fitted(1.1), [0, 1]);
    expect(Sets.tableHoldsFits()).toBe(false);
    expect(Sets.getEstimateState()).toBe('finished');
    await expect(Sets.rebuildActiveTable()).rejects.toThrow(/pre-baked/);
  });
});
