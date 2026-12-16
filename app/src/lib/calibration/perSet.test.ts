// Migration of the old one-fit-per-filament library to per-set fits: assignment by the stored calibration table
// each set was made with, quarantine for what no table was made with, and idempotence.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PRESETS, type FilamentSet } from '../filaments';
import * as Sets from '../sets';
import * as Cal from './store';
import {
  fitsForWrite,
  fitsOf,
  loadLibrary,
  lookupOptics,
  putOptics,
  saveLibrary,
  setSharedV1,
  sharedOf,
  type Library,
} from './library';
import { cloneModel, type Model } from '../lightmodel/model';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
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
const storeTable = (set: FilamentSet, ks: number[], rback = 0.2) =>
  mem.set(
    Sets.SET_CAL_PREFIX + set.id,
    JSON.stringify(
      Cal.toFile({
        model: modelOf(ks, rback),
        table: Cal.currentTable(),
        meta: { fittedAt: '2026-11-01T00:00:00.000Z' },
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
const lib = (): Library => loadLibrary();
const countIn = (id: string) => Object.keys(fitsOf(lib(), id).entries).length;

describe('per-set migration', () => {
  it('a single set: its fits move to it, the shared terms follow, nothing is left over', async () => {
    const x = cmy('mx');
    await Sets.saveSet(x);
    storeTable(x, [10, 11, 12]);
    oldLibrary(x.filaments.map((f, i) => [f, 10 + i]));
    await reload();
    const l = lib();
    expect(countIn('mx')).toBe(3);
    expect(l.entries).toEqual({});
    expect(l.shared).toBeUndefined();
    expect(l.quarantine).toBeUndefined();
    expect(fitsOf(l, 'mx').shared?.rback).toBe(0.2);
    const e = lookupOptics(x.filaments[1], fitsOf(l, 'mx'))!;
    expect(e.optics).toEqual(optics(11));
    expect(e.setId).toBe('mx');
    expect(
      Sets.calibrationStatus(Sets.allSets().find((s) => s.id === 'mx')).every(
        (f) => f.calibrated,
      ),
    ).toBe(true);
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
    const l = lib();
    expect(countIn('mx')).toBe(3);
    expect(countIn('my')).toBe(2);
    expect(lookupOptics(y.filaments[0], fitsOf(l, 'my'))?.optics).toEqual(
      optics(10),
    );
    expect(Object.keys(l.quarantine!.entries)).toHaveLength(1);
    expect(Sets.quarantinedFitCount()).toBe(1);
    expect(l.entries).toEqual({});
  });

  it('a set whose table was made with other optics does not receive the fit (it is quarantined, not applied)', async () => {
    const x = cmy('mx');
    await Sets.saveSet(x);
    storeTable(x, [50, 51, 52]); // not the library's numbers
    oldLibrary(x.filaments.map((f, i) => [f, 10 + i]));
    await reload();
    // the set keeps what its own table holds (a migrated fit of those numbers), never the library's fit
    expect(lookupOptics(x.filaments[0], fitsOf(lib(), 'mx'))?.optics).toEqual(
      optics(50),
    );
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
    await reload();
    await Sets.migrateLegacyCalibrations();
    expect(mem.get('p3c-recolor.filament-library.v1')).toBe(once);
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
    expect(fitsOf(lib(), 'mx').shared?.rback).toBe(0.2);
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

  it('attaching never overwrites a filament that has its own fit: it is kept, named, and the held fit stays', async () => {
    const x = cmy('mx');
    await Sets.saveSet(x);
    storeTable(x, [50, 51, 52]); // the set's own fits (adopted from its table)
    oldLibrary(x.filaments.map((f, i) => [f, 10 + i])); // older fits, quarantined
    await reload();
    expect(Sets.quarantinedFitCount()).toBe(3);
    const r = await Sets.attachQuarantinedFits();
    expect(r.attached).toBe(0);
    expect(r.kept).toEqual(x.filaments.map((f) => f.name));
    expect(lookupOptics(x.filaments[0], fitsOf(lib(), 'mx'))?.optics).toEqual(
      optics(50),
    );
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
    const l = lib();
    putOptics(fitsForWrite(l, 'mx'), x.filaments[0], {
      optics: optics(99),
      fittedAt: '2026-11-05T00:00:00.000Z',
      source: 'calibration',
    });
    saveLibrary(l);
    const r = await Sets.attachQuarantinedFits();
    expect(r.attached).toBe(2);
    expect(r.kept).toEqual([x.filaments[0].name]);
    expect(Sets.quarantinedFitCount()).toBe(1);
    expect(Cal.currentModel().filaments.map((f) => f.mut[0])).toEqual([
      99, 11, 12,
    ]);
    expect(Sets.composeModel(Sets.activeSet()).filaments[0].mut[0]).toBe(99);
  });

  it('sets the perSet flag, and a re-run after old top-level entries reappear never overwrites a held entry', async () => {
    const x = cmy('mx');
    await Sets.saveSet(x);
    oldLibrary(x.filaments.map((f, i) => [f, 10 + i]));
    await reload();
    expect(lib().perSet).toBe(true);
    const held = JSON.stringify(lib().quarantine!.entries);
    // an old tab writes different top-level entries for the same filaments
    oldLibrary(x.filaments.map((f, i) => [f, 20 + i]));
    expect(Object.keys(lib().entries).length).toBe(3);
    await reload();
    const q = lib().quarantine!.entries;
    expect(Object.keys(lib().entries).length).toBe(0);
    expect(Object.keys(q).length).toBe(6);
    const first = JSON.parse(held) as typeof q;
    for (const [k, e] of Object.entries(first)) expect(q[k]).toEqual(e);
    expect(
      Object.values(q)
        .map((e) => e.optics.mut[0])
        .sort(),
    ).toEqual([10, 11, 12, 20, 21, 22]);
    // the same entries again add nothing
    oldLibrary(x.filaments.map((f, i) => [f, 20 + i]));
    await reload();
    expect(Object.keys(lib().quarantine!.entries).length).toBe(6);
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
