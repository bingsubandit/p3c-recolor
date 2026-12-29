// The stage stamps (stages.ts) in stored data: a table of an older light model is outdated, yet stays in use until
// its fits are recalculated; what a newer build stored is carried along.
import '../../../tests/legacyFiles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// no table is baked here: only which table is used
vi.mock('../filaments', async (orig) => {
  const m = await orig<typeof import('../filaments')>();
  return { ...m, buildSetTable: () => new Promise(() => undefined) };
});

import generic from '../../assets/generic_table.json';
import legacy from '../../../public/legacy/table.json';
import * as Sets from '../sets';
import { PRESETS, type FilamentSet } from '../filaments';
import { cloneModel } from '../lightmodel/model';
import { v1ToV2 } from '../lightmodel/v2/model';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { installFakeIdb } from '../../../tests/helpers/fakeIdb';
import {
  applyImport,
  exportUserStateText,
  planImport,
  readUserStateFile,
} from '../userState/file';
import { cacheGet, cachePut } from './cache';
import { calibrations, parseStore } from './recordStore';
import { STAGES, stamps, versionOf } from './stages';
import * as Cal from './store';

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
afterEach(async () => {
  STAGES.model = 1;
  await Sets.resetSetupForTests();
});

const fitted = () => {
  const m = cloneModel(Cal.currentModel());
  m.filaments.forEach((f, i) => {
    f.mut = [3 + i, 4 + i, 5 + i];
    f.alb = [0.3, 0.5, 0.7];
  });
  return m;
};

/** A calibration of the whole set, with a table no bake gives. */
async function calibrate() {
  await Sets.saveSet(set());
  const m = fitted();
  const at = '2026-12-05T00:00:00.000Z';
  await Sets.recordFit(m, undefined, undefined, undefined, { fittedAt: at });
  await applyOwnTable(at);
  await Sets.keepActiveTable();
}
async function applyOwnTable(at: string) {
  const table = JSON.parse(JSON.stringify(Cal.currentTable()));
  table.marker = 'own';
  await Cal.applyCalibration({
    model: fitted(),
    table,
    meta: { fittedAt: at, identity: Sets.setIdentity() },
  });
}
const marker = () =>
  (Cal.currentTable() as unknown as { marker?: string }).marker;
const reload = async () => {
  await Sets.restoreSetup();
  await Sets.selectSet('iso-a');
};

it('a fit made now is recorded with its stamps, also when its time is given', async () => {
  await Sets.saveSet(set());
  const at = '2026-12-06T00:00:00.000Z';
  await Sets.recordFit(fitted(), undefined, undefined, undefined, {
    fittedAt: at,
  });
  const record = calibrations().records.find((r) => r.fittedAt === at)!;
  expect([record.fit, record.model]).toEqual([STAGES.fit, undefined]);
});

describe('a table of an older light model', () => {
  it('stays in use while its fits are of that model: the stored one and the kept one', async () => {
    await calibrate();
    STAGES.model = 2;
    await reload();
    expect(marker()).toBe('own');
    expect(Sets.tableHoldsFits()).toBe(true);
    // the kept table, on a browser that only has the file
    const text = await exportUserStateText();
    await wipe();
    await applyImport(await planImport(readUserStateFile(text)), false);
    await reload();
    expect(marker()).toBe('own');
  }, 60_000);

  it('is replaced once its fits are of today’s model', async () => {
    await Sets.saveSet(set());
    STAGES.model = 2;
    const at = '2026-12-05T00:00:00.000Z';
    await Sets.recordFit(fitted(), undefined, undefined, undefined, undefined);
    await applyOwnTable(at);
    expect(Sets.tableHoldsFits()).toBe(false);
  }, 60_000);

  it('has another estimate key, and keeps today’s at version 1', () => {
    const before = Sets.estimateKey(set());
    expect(before).not.toContain('"model"');
    STAGES.model = 2;
    expect(Sets.estimateKey(set())).not.toBe(before);
    expect(Sets.estimateKey(set(), undefined, 1)).toBe(before);
  });
});

it('the pre-baked tables are of today’s light model', () => {
  for (const t of [generic, legacy])
    expect(versionOf((t as { model?: number }).model)).toBe(STAGES.model);
});

it('writes no stamp at version 1', () => {
  expect(stamps('fit', 'model')).toEqual({ fit: 4 });
  STAGES.model = 2;
  expect(stamps('fit', 'model')).toEqual({ fit: 4, model: 2 });
});

it('keeps what a newer build added to the store', () => {
  const { store, whole } = parseStore(
    JSON.stringify({ version: 1, records: [], later: { x: 1 } }),
  );
  expect(whole).toBe(true);
  expect(store).toMatchObject({ later: { x: 1 } });
});

it('keeps cached values across builds, not across light models', async () => {
  await cachePut('table|a', 1);
  expect(await cacheGet('table|a')).toBe(1);
  STAGES.model = 2;
  expect(await cacheGet('table|a')).toBeUndefined();
});

it('offers no retry where a plate-v3 calibration cannot be brought into a table', async () => {
  await calibrate();
  expect(Sets.fitsNotInUse()).toBe(false);
  const v2 = v1ToV2(fitted());
  v2.filaments.forEach((f) => (f.alb = [0.4, 0.6, 0.8]));
  await Sets.recordFitV2({ model: v2 });
  expect(Sets.tableHoldsFits()).toBe(false);
  expect(Sets.fitsNotInUse()).toBe(false);
  expect(Sets.shownStatus().some((s) => s.calibrated)).toBe(false);
}, 60_000);
