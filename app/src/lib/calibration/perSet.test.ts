// Migration of the old one-fit-per-filament library to per-set fits: assignment by the stored calibration table
// each set was made with, quarantine for what no table was made with, and idempotence.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PRESETS, type FilamentSet } from '../filaments';
import * as Sets from '../sets';
import * as Cal from './store';
import { calibrations } from './recordStore';
import {
  fitsForWrite,
  loadLibrary,
  putOptics,
  saveLibrary,
  setSharedV1,
  sharedOf,
} from './library';
import { cloneModel, type Model } from '../lightmodel/model';
import { installMemStorage } from '../../../tests/helpers/memStorage';

const mem = installMemStorage();
beforeEach(() => mem.clear());
afterEach(async () => {
  await Sets.resetSetupForTests();
});

const cmy = (id: string, take = 3): FilamentSet => {
  const s = JSON.parse(
    JSON.stringify({ ...PRESETS.find((p) => p.id === 'cmy')!, id }),
  ) as FilamentSet;
  return { ...s, name: id, filaments: s.filaments.slice(0, take) };
};
/** the optics a fit gives filament i of a set (k tells fits apart) */
const optics = (k: number) => ({
  mut: [k, k + 1, k + 2] as [number, number, number],
  alb: [0.4, 0.5, 0.1 + k / 100] as [number, number, number],
});
const modelOf = (ks: number[], rback = 0.2): Model => {
  const m = cloneModel(Cal.currentModel());
  m.filaments = ks.map((k) => ({ ...m.filaments[0], ...optics(k) }));
  m.rback = rback;
  return m;
};
const storeTable = (
  set: FilamentSet,
  ks: number[],
  rback = 0.2,
  fittedAt = '2026-11-01T00:00:00.000Z',
) =>
  mem.set(
    Sets.SET_CAL_PREFIX + set.id,
    JSON.stringify(
      Cal.toFile({
        model: modelOf(ks, rback),
        // a fitted table, not the estimate that is current here
        table: { ...Cal.currentTable(), uncalibrated: false },
        meta: { fittedAt },
      }),
    ),
  );
/** the old shared library: one entry per filament */
const oldLibrary = (fits: [FilamentSet['filaments'][number], number][]) => {
  const lib = loadLibrary();
  for (const [f, k] of fits)
    putOptics(lib, f, {
      optics: optics(k),
      fittedAt: `2026-11-0${k % 9}T00:00:00.000Z`,
      source: 'calibration',
    });
  setSharedV1(lib, sharedOf(modelOf([1], 0.2), '2026-11-01T00:00:00.000Z'));
  saveLibrary(lib);
};
const reload = () => Sets.restoreSetup();
// what the app uses: the old library is only read now
const setOf = (id: string) => Sets.allSets().find((s) => s.id === id)!;
const countIn = (id: string) =>
  Sets.calibrationStatus(setOf(id)).filter((f) => f.calibrated).length;
const opticsOf = (id: string, i: number) => {
  const { mut, alb } = Sets.composeModel(setOf(id)).filaments[i];
  return { mut, alb };
};
const held = () => calibrations().retired.filter((r) => r.held);
const heldMut = () =>
  held()
    .map(
      (r) =>
        calibrations()
          .records.find((x) => x.id === r.record)!
          .filaments.find((f) => f.key === r.key)!.mut[0],
    )
    .sort();

describe('per-set migration', () => {
  it('a single set: its fits move to it, the shared terms follow, nothing is left over', async () => {
    const x = cmy('mx');
    await Sets.saveSet(x);
    storeTable(x, [10, 11, 12]);
    oldLibrary(x.filaments.map((f, i) => [f, 10 + i]));
    await reload();
    expect(countIn('mx')).toBe(3);
    expect(held()).toEqual([]);
    expect(Sets.composeModel(setOf('mx')).rback).toBe(0.2);
    expect(opticsOf('mx', 1)).toEqual(optics(11));
  });

  it('two sets sharing a fit both get it; a fit made in neither goes to quarantine', async () => {
    const x = cmy('mx');
    const y = cmy('my', 2);
    await Sets.saveSet(x);
    await Sets.saveSet(y);
    // both tables were made with the same cyan and magenta optics; X's yellow is its own
    storeTable(x, [10, 11, 12]);
    storeTable(y, [10, 11]);
    const stray = PRESETS.find((p) => p.id === 'cmyk') ?? PRESETS[0];
    const orphan = {
      ...stray.filaments[stray.filaments.length - 1],
      name: 'Stray',
    };
    oldLibrary([
      [x.filaments[0], 10],
      [x.filaments[1], 11],
      [x.filaments[2], 12],
      [orphan, 99],
    ]);
    await reload();
    expect(countIn('mx')).toBe(3);
    expect(countIn('my')).toBe(2);
    expect(opticsOf('my', 0)).toEqual(optics(10));
    expect(Sets.quarantinedFitCount()).toBe(1);
  });

  it('a set whose table was made with other optics does not receive the fit (it is quarantined, not applied)', async () => {
    const x = cmy('mx');
    await Sets.saveSet(x);
    storeTable(x, [50, 51, 52]); // not the library's numbers
    oldLibrary(x.filaments.map((f, i) => [f, 10 + i]));
    await reload();
    // the set keeps what its own table holds (a migrated fit of those numbers), never the library's fit
    expect(opticsOf('mx', 0)).toEqual(optics(50));
    expect(Sets.quarantinedFitCount()).toBe(3);
  });

  it('a reset set (no stored table) does not get back the fit it ignored', async () => {
    const x = cmy('mx');
    await Sets.saveSet(x);
    oldLibrary(x.filaments.map((f, i) => [f, 10 + i]));
    await reload();
    expect(countIn('mx')).toBe(0);
    expect(Sets.quarantinedFitCount()).toBe(3);
  });

  it('running it twice changes nothing', async () => {
    const x = cmy('mx');
    const y = cmy('my', 2);
    await Sets.saveSet(x);
    await Sets.saveSet(y);
    storeTable(x, [10, 11, 12]);
    storeTable(y, [10, 11]);
    oldLibrary([
      ...x.filaments.map((f, i): [FilamentSet['filaments'][number], number] => [
        f,
        10 + i,
      ]),
      [{ ...x.filaments[0], name: 'Stray', hex: '#123456' }, 77],
    ]);
    await reload();
    const once = mem.get('p3c-recolor.filament-library.v1');
    const stored = JSON.stringify(calibrations());
    await reload();
    await Sets.migrateLegacyCalibrations();
    expect(mem.get('p3c-recolor.filament-library.v1')).toBe(once);
    expect(JSON.stringify(calibrations())).toBe(stored);
  });

  it('the quarantine can be attached to a set that has the filament, or discarded', async () => {
    const x = cmy('mx');
    await Sets.saveSet(x);
    oldLibrary(x.filaments.map((f, i) => [f, 10 + i])); // no stored table: nobody owns them
    await reload();
    expect(Sets.quarantinedFitCount()).toBe(3);
    expect(countIn('mx')).toBe(0);
    expect(Sets.calibrationStatus().some((f) => f.calibrated)).toBe(false);
    const before = Cal.currentModel().filaments.map((f) => f.mut[0]);
    expect(before).not.toEqual([10, 11, 12]);
    expect((await Sets.attachQuarantinedFits()).attached).toBe(3);
    expect(Sets.quarantinedFitCount()).toBe(0);
    // the active table is composed from the attached fits again (table, status and export agree)
    expect(Cal.currentModel().filaments.map((f) => f.mut[0])).toEqual([
      10, 11, 12,
    ]);
    expect(Sets.calibrationStatus().every((f) => f.calibrated)).toBe(true);
    expect(Sets.composeModel(Sets.activeSet()).rback).toBe(0.2);
    // discard
    mem.clear();
    await Sets.resetSetupForTests();
    await Sets.saveSet(x);
    oldLibrary(x.filaments.map((f, i) => [f, 10 + i]));
    await reload();
    Sets.discardQuarantinedFits();
    expect(Sets.quarantinedFitCount()).toBe(0);
    expect(Sets.calibrationStatus().some((f) => f.calibrated)).toBe(false);
  });

  it('attaching never overwrites a filament that has a newer fit of its own: it is kept, named, and the held fit stays', async () => {
    const x = cmy('mx');
    await Sets.saveSet(x);
    // the set's own fits (adopted from its table), newer than the library's
    storeTable(x, [50, 51, 52], 0.2, '2026-11-10T00:00:00.000Z');
    oldLibrary(x.filaments.map((f, i) => [f, 10 + i])); // older fits, quarantined
    await reload();
    expect(Sets.quarantinedFitCount()).toBe(3);
    const r = await Sets.attachQuarantinedFits();
    expect(r.attached).toBe(0);
    expect(r.kept).toEqual(x.filaments.map((f) => f.name));
    expect(opticsOf('mx', 0)).toEqual(optics(50));
    expect(Sets.quarantinedFitCount()).toBe(3); // nothing lost
    expect(Cal.currentModel().filaments.map((f) => f.mut[0])).toEqual([
      50, 51, 52,
    ]);
    expect(Sets.calibrationStatus().every((f) => f.calibrated)).toBe(true);
  });

  it('a mixed attach keeps the filament with its own fit, attaches the rest and rebakes the table from both', async () => {
    const x = cmy('mx');
    await Sets.saveSet(x);
    oldLibrary(x.filaments.map((f, i) => [f, 10 + i]));
    await reload(); // no stored table: all three quarantined
    const l = loadLibrary();
    putOptics(fitsForWrite(l, 'mx'), x.filaments[0], {
      optics: optics(99),
      fittedAt: '2026-11-05T00:00:00.000Z',
      source: 'calibration',
    });
    saveLibrary(l);
    await reload();
    const r = await Sets.attachQuarantinedFits();
    expect(r.attached).toBe(2);
    expect(r.kept).toEqual([x.filaments[0].name]);
    expect(Sets.quarantinedFitCount()).toBe(1);
    expect(Cal.currentModel().filaments.map((f) => f.mut[0])).toEqual([
      99, 11, 12,
    ]);
    expect(Sets.composeModel(Sets.activeSet()).filaments[0].mut[0]).toBe(99);
  });

  it('a re-run after old top-level entries reappear keeps the held ones, and adds nothing twice', async () => {
    const x = cmy('mx');
    await Sets.saveSet(x);
    oldLibrary(x.filaments.map((f, i) => [f, 10 + i]));
    await reload();
    expect(heldMut()).toEqual([10, 11, 12]);
    // an old tab writes different top-level entries for the same filaments
    oldLibrary(x.filaments.map((f, i) => [f, 20 + i]));
    await reload();
    expect(heldMut()).toEqual([10, 11, 12, 20, 21, 22]);
    // the same entries again add nothing
    oldLibrary(x.filaments.map((f, i) => [f, 20 + i]));
    await reload();
    expect(heldMut()).toEqual([10, 11, 12, 20, 21, 22]);
  });

  it('old persisted reset masks are dropped from the setup once migrated', async () => {
    const x = cmy('mx');
    await Sets.saveSet(x);
    const setup = JSON.parse(mem.get(Sets.SETUP_KEY)!);
    mem.set(
      Sets.SETUP_KEY,
      JSON.stringify({ ...setup, resetMasks: { mx: ['a'] } }),
    );
    await reload();
    expect(JSON.parse(mem.get(Sets.SETUP_KEY)!).resetMasks).toBeUndefined();
  });
});
