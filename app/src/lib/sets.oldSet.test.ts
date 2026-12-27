// The old built-in set keeps its shipped table until the user forgets a calibration; then it is a set like any other.
// Calibrated with the historical fit file of the old spools.
import '../../tests/legacyFiles';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// which table is used is the subject: a bake is the quick table of the composed model
vi.mock('./filaments', async (orig) => {
  const m = await orig<typeof import('./filaments')>();
  return { ...m, buildSetTable: () => new Promise(() => undefined) };
});

import * as Sets from './sets';
import * as Cal from './calibration/store';
import { calibrations, changeCalibrations } from './calibration/recordStore';
import { recordNew, retire } from './calibration/records';
import { BUILTIN_SET } from './filaments';
import { KEYS } from './state/storage';
import { installMemStorage } from '../../tests/helpers/memStorage';
import { installFakeIdb } from '../../tests/helpers/fakeIdb';

const mem = installMemStorage({ enumerable: true });
installFakeIdb();
const owner = readFileSync(
  resolve(__dirname, '../../../project/calibrations/owner-p3c-2026-12-10.json'),
  'utf8',
);
/** the storage of a browser that used the old spools and loaded their calibration */
let local: [string, string][];
const state = () => ({
  calibrated: Sets.calibrationStatus().map((s) => s.calibrated),
  table: JSON.stringify(Cal.currentTable()),
});
const cyan = () => Sets.activeSet().filaments[0];
const reload = async () => {
  await Sets.resetSetupForTests();
  await Sets.restoreSetup();
};

const start = async (items: [string, string][]) => {
  await Sets.resetSetupForTests();
  mem.clear();
  for (const [k, v] of items) mem.set(k, v);
  await Sets.restoreSetup();
};
const bare: [string, string][] = [
  [KEYS.setup, JSON.stringify({ printers: [], sets: [], setId: 'cmykw' })],
];

beforeAll(async () => {
  await start(bare);
  await Sets.importCalibration(Cal.parseCalibration(owner));
  local = [...mem];
});
beforeEach(() => start(local));

describe('the old built-in set', () => {
  it('forgetting one filament leaves the four others calibrated; undo brings the earlier table back', async () => {
    expect(Sets.activeSet().id).toBe(BUILTIN_SET.id);
    const before = state();
    expect(before.calibrated).toEqual([true, true, true, true, true]);
    const entries = await Sets.forgetCalibration(cyan());
    const rest = [false, true, true, true, true];
    expect(state().calibrated).toEqual(rest);
    expect(Sets.shownStatus().map((s) => s.calibrated)).toEqual(rest);
    expect(Sets.usesShippedTable()).toBe(false);
    // the fifth is the estimate, the four are their fits
    const model = Sets.composeModel(Sets.activeSet());
    await reload();
    expect(state().calibrated).toEqual(rest);
    expect(Sets.composeModel(Sets.activeSet())).toEqual(model);
    await Sets.undoForget(entries);
    expect(state()).toEqual(before);
  });

  it('"Use" after a reload brings the earlier table back too', async () => {
    const before = state();
    await Sets.forgetCalibration(cyan());
    await reload();
    const [record] = Sets.filamentHistory(cyan());
    await Sets.useCalibration(cyan(), record.id);
    expect(state()).toEqual(before);
    await reload();
    expect(state()).toEqual(before);
  });

  it('with every filament forgotten it shows the shipped estimate', async () => {
    await Sets.forgetCalibration(...Sets.activeSet().filaments);
    expect(Sets.usesShippedTable()).toBe(true);
  });

  it.each([
    ['one filament calibrated in another set', false],
    ['a filament reset by an earlier version', true],
  ])(
    'is untouched where nothing was forgotten from the menu: %s',
    async (_, reset) => {
      await start(bare);
      const shipped = state();
      changeCalibrations((s) => {
        const next = recordNew(
          s,
          {
            fittedAt: '2026-12-02T00:00:00.000Z',
            printerModel: 'bambu-p3c',
            family: 'v1',
            source: 'calibration',
          },
          [0, 1].map((i) => ({
            key: Sets.filamentKeyOf(Sets.activeSet().filaments[i]),
            mut: [1, 1, 1],
            alb: [0.5, 0.5, 0.5],
          })),
        );
        return reset
          ? retire(next, next.records[0].id, Sets.filamentKeyOf(cyan()))
          : next;
      });
      await reload();
      expect(calibrations().records).toHaveLength(1);
      expect(Sets.usesShippedTable()).toBe(true);
      expect(state().table).toBe(shipped.table);
      expect(Sets.shownStatus().some((x) => x.calibrated)).toBe(false);
    },
  );
});
