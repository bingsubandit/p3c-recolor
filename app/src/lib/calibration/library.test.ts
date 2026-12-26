import { defaultModel } from '../../../tests/fixtures/historical/ownerFit';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUILTIN_SET, PRESETS, type FilamentSet } from '../filaments';
import * as Sets from '../sets';
import { lookupFit } from './records';
import { calibrations } from './recordStore';
import * as Cal from './store';
import {
  LIBRARY_KEY,
  filamentId,
  fitKey,
  loadLibrary,
  lookupOptics,
} from './library';
import { cloneModel } from '../lightmodel/model';
import { NOMINAL_PROCESS_HEX } from '../publishedFilaments';
import { installMemStorage } from '../../../tests/helpers/memStorage';

const mem = installMemStorage();
beforeEach(() => mem.clear());
afterEach(async () => {
  await Sets.resetSetupForTests();
});

const cmy = (): FilamentSet =>
  JSON.parse(
    JSON.stringify({ ...PRESETS.find((p) => p.id === 'cmy')!, id: 'lib-cmy' }),
  ) as FilamentSet;

/** a distinctive "fitted" model for a 3-filament set */
async function fitted(_set: FilamentSet) {
  const m = cloneModel(Cal.currentModel());
  m.filaments.forEach((f, i) => {
    f.mut = [3 + i, 4 + i, 5 + i];
    f.alb = [0.5 + i / 20, 0.6, 0.7];
  });
  m.rback = 0.123;
  m.depth = 4.5;
  await Sets.recordFit(m);
  return m;
}

describe('filament library', () => {
  it('entries saved under the old builtin keys (black #000000, white without TD) still match', () => {
    const [, , , K, W] = BUILTIN_SET.filaments;
    expect(K.hex).toBe('#0d110e');
    expect(K.td).toBe(0.7);
    expect(W.td).toBe(5);
    const entry = (f: typeof K, hex: string, td?: number) => {
      const old = { ...f, hex, td };
      if (td === undefined) delete old.td;
      const id = filamentId(old);
      return {
        id,
        e: {
          id,
          brand: f.brand,
          name: f.name,
          hex,
          ...(td !== undefined ? { td } : {}),
          optics: { mut: [7, 7, 7], alb: [0.5, 0.5, 0.5] },
          fittedAt: '2026-01-01T00:00:00.000Z',
          source: 'calibration',
        },
      };
    };
    const k = entry(K, '#000000');
    const w = entry(W, '#ffffff');
    expect(k.id).not.toBe(filamentId(K));
    const lib = {
      version: 1 as const,
      entries: { [k.id]: k.e, [w.id]: w.e },
    } as ReturnType<typeof loadLibrary>;
    expect(lookupOptics(K, lib)?.optics.mut).toEqual([7, 7, 7]);
    expect(lookupOptics(K, lib)?.source).toBe('calibration');
    expect(lookupOptics(W, lib)?.optics.mut).toEqual([7, 7, 7]);
    // hex is not identity: the same filament with a corrected hex keeps its fit; another name does not
    expect(lookupOptics({ ...K, hex: '#111111' }, lib)?.optics.mut).toEqual([
      7, 7, 7,
    ]);
    expect(lookupOptics({ ...K, name: 'Other black' }, lib)).toBeUndefined();
    // an entry under the current key wins
    const cur = { ...k.e, id: filamentId(K), hex: K.hex, td: K.td };
    cur.optics = { mut: [9, 9, 9], alb: [0.4, 0.4, 0.4] };
    lib.entries[cur.id] = cur as (typeof lib.entries)[string];
    expect(lookupOptics(K, lib)?.optics.mut).toEqual([9, 9, 9]);
    // with an empty library there is no fit (0B-B: no owner-fitted fallback)
    expect(lookupOptics(K, { version: 1, entries: {} })).toBeUndefined();
  });

  it('optics stored for the built-in C, M, Y under their nominal hexes (before the FOGRA39 stand-ins) are still found', () => {
    NOMINAL_PROCESS_HEX.forEach((hex, i) => {
      const f = BUILTIN_SET.filaments[i];
      expect(f.hex).not.toBe(hex);
      const id = filamentId({ ...f, hex });
      const lib = {
        version: 1 as const,
        entries: {
          [id]: {
            id,
            brand: f.brand,
            name: f.name,
            hex,
            optics: { mut: [3, 3, 3], alb: [0.5, 0.5, 0.5] },
            fittedAt: '2026-01-01T00:00:00.000Z',
            source: 'calibration',
          },
        },
      } as ReturnType<typeof loadLibrary>;
      expect(lookupOptics(f, lib)?.optics.mut).toEqual([3, 3, 3]);
      // hex is not identity (a corrected hex keeps the fit); another name is another filament
      expect(lookupOptics({ ...f, hex: '#123456' }, lib)?.optics.mut).toEqual([
        3, 3, 3,
      ]);
      expect(lookupOptics({ ...f, name: 'Other' }, lib)).toBeUndefined();
    });
  });

  it('with an empty library no built-in entry has a fit, in either family', () => {
    const empty = { version: 1 as const, entries: {} };
    for (const f of BUILTIN_SET.filaments) {
      expect(lookupOptics(f, empty)).toBeUndefined();
      expect(lookupOptics(f, empty, 'v2')).toBeUndefined();
    }
  });

  it('an estimate is unchanged by calibrations of unrelated sets', async () => {
    const y = cmy();
    const estimate = () => {
      const m = Sets.composeModel(y);
      return JSON.stringify(m);
    };
    await Sets.saveSet(y);
    const clean = estimate();
    mem.clear();
    await Sets.resetSetupForTests();
    const x: FilamentSet = {
      ...JSON.parse(JSON.stringify(BUILTIN_SET)),
      id: 'other-x',
      builtin: false,
    };
    await Sets.saveSet(x);
    await fitted(x);
    await Sets.saveSet(y);
    expect(estimate()).toBe(clean);
  });

  it('swapping one filament keeps the others optics and the shared terms', async () => {
    const set = cmy();
    await Sets.saveSet(set);
    const m = await fitted(set);
    expect(Sets.calibrationStatus().every((f) => f.calibrated)).toBe(true);
    const swapped: FilamentSet = {
      ...Sets.activeSet(),
      filaments: Sets.activeSet().filaments.map((f, i) =>
        i === 2 ? { ...f, name: 'Other yellow', hex: '#FFD500' } : f,
      ),
    };
    // a hex change makes it a different filament; renames alone keep the id'd filament
    await Sets.saveSet(swapped);
    const st = Sets.calibrationStatus();
    expect(st.map((f) => f.calibrated)).toEqual([true, true, false]);
    const model = Sets.composeModel(Sets.activeSet());
    expect(model.filaments[0]).toEqual(m.filaments[0]);
    expect(model.filaments[1]).toEqual(m.filaments[1]);
    expect(model.filaments[2]).not.toEqual(m.filaments[2]);
    expect(model.rback).toBe(0.123);
    expect(model.depth).toBe(4.5);
    // the new filament starts from hex + TD defaults
    expect(model.filaments[2].mut[0]).toBeCloseTo(
      Sets.composeModel({
        ...swapped,
        filaments: [swapped.filaments[2]],
      }).filaments[0].mut[0],
      6,
    );
  }, 60_000);

  it('a calibration follows the filament: another set holding it is calibrated by it, and swapping it out and back returns it', async () => {
    const set = cmy();
    await Sets.saveSet(set);
    const m = await fitted(set);
    const cur = Sets.activeSet();
    // a different colour name is a different filament (identity is brand, line, colour and material)
    await Sets.saveSet({
      ...cur,
      filaments: cur.filaments.map((f, i) =>
        i === 0 ? { ...f, name: 'Renamed' } : f,
      ),
    });
    expect(Sets.calibrationStatus().map((f) => f.calibrated)).toEqual([
      false,
      true,
      true,
    ]);
    // swapping it back finds the fit again (identity by name, not by an id stamped on the first fit)
    await Sets.saveSet(cur);
    expect(Sets.calibrationStatus().every((f) => f.calibrated)).toBe(true);
    const other: FilamentSet = {
      id: 'lib-other',
      name: 'Other',
      filaments: [{ ...Sets.activeSet().filaments[1], slot: 1 }],
    };
    // per-filament matching (Maia, Dec 21): a set holding the filament is calibrated by the fit made in another set
    expect(Sets.calibrationStatus(other)[0].calibrated).toBe(true);
    expect(Sets.composeModel(other).filaments[0].mut).toEqual(
      m.filaments[1].mut,
    );
    // an unrelated filament is not calibrated
    expect(
      Sets.calibrationStatus({
        ...other,
        filaments: [{ slot: 1, name: 'Mystery', hex: '#123456' }],
      })[0].calibrated,
    ).toBe(false);
  });

  it('re-bakes the table from the kept optics after a swap', async () => {
    const set = cmy();
    await Sets.saveSet(set);
    const m = await fitted(set);
    const cur = Sets.activeSet();
    await Sets.saveSet({
      ...cur,
      filaments: cur.filaments.map((f, i) =>
        i === 1 ? { ...f, name: 'Other magenta', hex: '#FF00FF' } : f,
      ),
    });
    expect(Sets.isQuickTable()).toBe(true);
    const b = await Sets.rebuildActiveTable({ photons: 100, workers: 1 });
    expect(b.table.uncalibrated).toBeUndefined();
    const cal = Cal.currentCalibration()!;
    expect(cal.meta.partial).toBe(true);
    expect(cal.model.filaments[0]).toEqual(m.filaments[0]);
    expect(cal.model.filaments[2]).toEqual(m.filaments[2]);
    expect(cal.model.rback).toBe(0.123);
  }, 120_000);

  it("migrates the old per-set calibration into that set's own fits without losing it", async () => {
    const m = cloneModel(defaultModel);
    m.filaments[3].mut = [9, 9, 9];
    m.rback = 0.321;
    const legacy = Cal.toFile({
      model: m,
      // a fitted table, not the estimate that is current here
      table: { ...Cal.currentTable(), uncalibrated: false },
      // a calibration made for the built-in set carries its identity (one without is not adopted, sets.legacyKey.test.ts)
      meta: {
        fittedAt: '2026-01-02T00:00:00.000Z',
        before: 6,
        after: 2,
        identity: Sets.setIdentity(BUILTIN_SET),
      },
      roofWeight: 0.4,
    });
    localStorage.setItem(Cal.STORAGE_KEY, JSON.stringify(legacy));
    expect(loadLibrary().entries).toEqual({});
    await Sets.restoreSetup();
    const fit = (i: number) =>
      lookupFit(calibrations(), fitKey(BUILTIN_SET.filaments[i]), 'bambu-p3c');
    expect(fit(3).optics!.mut).toEqual([9, 9, 9]);
    expect(fit(3).record!.fittedAt).toBe('2026-01-02T00:00:00.000Z');
    expect([0, 1, 2, 3, 4].map((i) => fit(i).state)).toEqual(
      Array(5).fill('calibrated'),
    );
    expect(fit(3).record!.shared).toMatchObject({
      rback: 0.321,
      roofWeight: 0.4,
    });
    // the legacy slot is still there and still active
    expect(localStorage.getItem(Cal.STORAGE_KEY)).toBe(JSON.stringify(legacy));
    expect(Cal.currentModel().filaments[3].mut).toEqual([9, 9, 9]);
    // a copy of CMYKW with a swapped black keeps the migrated C, M, Y, W
    const copy = await Sets.copySet(BUILTIN_SET, 'copy');
    await Sets.saveSet({
      ...copy,
      filaments: copy.filaments.map((f, i) =>
        i === 3 ? { ...f, name: 'Other black', hex: '#111111' } : f,
      ),
    });
    expect(Sets.calibrationStatus().map((f) => f.calibrated)).toEqual([
      true,
      true,
      true,
      false,
      true,
    ]);
    expect(filamentId(BUILTIN_SET.filaments[0])).toBeTruthy();
    // the calibrations are in the one store, the old library is never written
    expect(mem.has(LIBRARY_KEY)).toBe(false);
  }, 120_000);
});
