// WS9: model families in the library, sets and calibration store; migration of v1 data.
// these tests are about the old built-in spools: their set and its shipped table
import '../../tests/helpers/oldTable';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PRESETS, type FilamentSet } from './filaments';
import { builtinModel } from '../../tests/fixtures/historical/ownerFit';
import { heldCount } from '../../tests/helpers/filamentCalibrations';
import * as Sets from './sets';
import * as Cal from './calibration/store';
import { lookupFit } from './calibration/records';
import {
  migrateStored,
  calibrations,
  updateStore,
} from './calibration/recordStore';
import {
  LIBRARY_KEY,
  filamentId,
  fitKey,
  fitsOf,
  loadLibrary,
  lookupOptics,
  saveLibrary,
  sharedV1,
  sharedV2,
  upgradeLibrary,
  type Library,
} from './calibration/library';
import { cloneModel } from './lightmodel/model';
import {
  DEFAULT_DEPOSIT,
  modelV2FromJson,
  modelV2ToJson,
  v1ToV2,
} from './lightmodel/v2/model';
import { composeMaterials } from './lightmodel/v2/materials';
import type { ModelV2 } from './lightmodel/v2/types';
import { installMemStorage } from '../../tests/helpers/memStorage';

const mem = installMemStorage();
beforeEach(() => mem.clear());
afterEach(async () => {
  await Sets.resetSetupForTests({ old: true });
});

const cmy = (): FilamentSet =>
  JSON.parse(
    JSON.stringify({ ...PRESETS.find((p) => p.id === 'cmy')!, id: 'ws9-cmy' }),
  ) as FilamentSet;

/** a v2 model for the 3 filaments of the active set, with recognisable optics */
function v2Model(): ModelV2 {
  const m = v1ToV2(cloneModel(Cal.currentModel()));
  m.filaments.forEach((f, i) => {
    f.mut = [2 + i, 3 + i, 4 + i];
    f.alb = [0.4 + i / 10, 0.5, 0.6];
    f.g = 0.1 * i;
  });
  m.interior = { kind: 'cavity' };
  m.blackModel = 'physical';
  m.black = { dK: 0.002, dC: 0.004, hW: 0.1, hC: 0.3 };
  m.depth = 1.2;
  return m;
}

const SET_ID = 'ws9-cmy';
/** a library of the old shape (one shared record per filament) as the fits of one set */
const ownedBy = (old: Library, setId: string): Library => ({
  version: 2,
  entries: {},
  sets: {
    [setId]: {
      version: 2,
      entries: old.entries,
      ...(old.shared ? { shared: old.shared } : {}),
    },
  },
});

describe('library migration (v1 data keeps loading)', () => {
  const v1Lib = (): Library => {
    const [a, b, c] = cmy().filaments;
    const entries: Library['entries'] = {};
    [a, b, c].forEach((f, i) => {
      const id = filamentId(f);
      entries[id] = {
        id,
        name: f.name,
        hex: f.hex,
        ...(f.td !== undefined ? { td: f.td } : {}),
        optics: { mut: [7 + i, 7, 7], alb: [0.5, 0.5, 0.5] },
        fittedAt: '2026-01-01T00:00:00.000Z',
        source: 'calibration',
      };
    });
    return {
      version: 1,
      entries,
      shared: {
        rback: 0.9,
        ri: 0.05,
        layer: 0.08,
        depth: 1.2,
        fittedAt: '2026-01-01T00:00:00.000Z',
        roofWeight: 0.3,
      },
    };
  };

  it('a stored v1 library loads: entries unchanged, shared mirrored per family, nothing dropped', () => {
    const stored = v1Lib();
    mem.set(LIBRARY_KEY, JSON.stringify(stored));
    const lib = loadLibrary();
    expect(lib.version).toBe(2);
    expect(lib.entries).toEqual(stored.entries);
    expect(lib.shared).toEqual(stored.shared);
    expect(sharedV1(lib)).toEqual(stored.shared);
    expect(sharedV2(lib)).toBeUndefined();
    const f = cmy().filaments[0];
    expect(lookupOptics(f, lib)?.optics.mut).toEqual([7, 7, 7]);
    expect(lookupOptics(f, lib, 'v2')).toBeUndefined();
    // saving the upgraded library keeps the v1 fields
    saveLibrary(lib);
    const raw = JSON.parse(mem.get(LIBRARY_KEY)!) as Library;
    expect(raw.shared).toEqual(stored.shared);
    expect(raw.entries).toEqual(stored.entries);
  });
  it('a raw old top-level library goes through the per-set migration: no table owns it, so it is held, the flag is set and nothing is lost', async () => {
    const old = v1Lib();
    mem.set(LIBRARY_KEY, JSON.stringify(old));
    await Sets.saveSet(cmy());
    await migrateStored();
    // the old keys are only read
    expect(mem.get(LIBRARY_KEY)).toBe(JSON.stringify(old));
    expect(heldCount()).toBe(3);
    const { records, retired } = calibrations();
    expect(retired.filter((r) => r.held)).toHaveLength(3);
    expect(
      records.flatMap((r) => r.filaments.map((f) => f.mut[0])).sort(),
    ).toEqual([7, 8, 9]);
    for (const r of records) expect(r.shared).toMatchObject(old.shared!);
    expect(Sets.calibrationStatus(cmy()).some((f) => f.calibrated)).toBe(false);
  }, 60_000);
  it('upgradeLibrary is idempotent and rejects nothing it should keep', () => {
    const once = upgradeLibrary(v1Lib());
    expect(upgradeLibrary(once)).toEqual(once);
  });
  it('a v1 library is composed as v1 and the set reports family v1', async () => {
    mem.set(LIBRARY_KEY, JSON.stringify(ownedBy(v1Lib(), SET_ID)));
    const set = cmy();
    await Sets.saveSet(set);
    await migrateStored();
    expect(Sets.setFamily(set).family).toBe('v1');
    const m = Sets.composeModelFor(set);
    expect('family' in m).toBe(false);
    expect(Sets.composeModel(set).rback).toBe(0.9);
    expect(Sets.calibrationStatus(set).every((s) => s.family === 'v1')).toBe(
      true,
    );
  }, 60_000);
  it('a v1 fit recorded after the upgrade writes shared and sharedByFamily.v1', async () => {
    mem.set(LIBRARY_KEY, JSON.stringify(ownedBy(v1Lib(), SET_ID)));
    await Sets.saveSet(cmy());
    await migrateStored();
    const m = cloneModel(Cal.currentModel());
    m.rback = 0.77;
    await Sets.recordFit(m);
    const f = lookupFit(
      calibrations(),
      fitKey(cmy().filaments[0]),
      'bambu-p3c',
    );
    expect(f.record!.shared).toMatchObject({ rback: 0.77, roofWeight: 0.3 });
  }, 60_000);
});

describe('families in sets', () => {
  it('recording a v2 fit stores v2 entries and sharedByFamily.v2; composeModelFor returns a ModelV2', async () => {
    await Sets.saveSet(cmy());
    const m = v2Model();
    await Sets.recordFitV2({ model: m }, undefined, {
      photos: [{ raw: false }, { raw: true }],
    });
    const set = Sets.activeSet();
    const e = lookupFit(
      calibrations(),
      fitKey(set.filaments[1]),
      'bambu-p3c',
      'v2',
    );
    expect(e.record!.family).toBe('v2');
    expect(e.optics!.mut).toEqual([3, 4, 5]);
    expect(e.optics!.g).toBeCloseTo(0.1);
    expect(e.record!.shared).toMatchObject({
      plate: 'v3',
      interior: { kind: 'cavity' },
      blackModel: 'physical',
      photos: [{ raw: false }, { raw: true }],
    });
    expect(Sets.setFamily(set).family).toBe('v2');
    const c = Sets.composeModelFor(set) as ModelV2;
    expect(c.family).toBe('v2');
    expect(c.interior).toEqual({ kind: 'cavity' });
    expect(c.blackModel).toBe('physical');
    expect(c.black).toEqual(m.black);
    expect(c.filaments.map((f) => f.mut)).toEqual(
      m.filaments.map((f) => f.mut),
    );
    expect(c.filaments[2].g).toBeCloseTo(0.2);
    expect(Sets.calibrationStatus().every((s) => s.family === 'v2')).toBe(true);
  }, 60_000);

  it('deposit round-trips through the stored library and the model JSON; absent loads the P3C default', async () => {
    await Sets.saveSet(cmy());
    const m = v2Model();
    m.deposit = 0.0123;
    await Sets.recordFitV2({ model: m });
    const stored = () => calibrations().records.map((r) => r.shared?.deposit);
    expect(stored()).toEqual([0.0123]);
    expect((Sets.composeModelFor(Sets.activeSet()) as ModelV2).deposit).toBe(
      0.0123,
    );
    expect(modelV2FromJson(modelV2ToJson(m)).deposit).toBe(0.0123);
    // a record written before the field existed
    updateStore((s) => ({
      ...s,
      records: s.records.map((r) => {
        const { deposit: _d, ...shared } = r.shared!;
        return { ...r, shared };
      }),
    }));
    expect(stored()).toEqual([undefined]);
    const c = Sets.composeModelFor(Sets.activeSet()) as ModelV2;
    expect(c.deposit).toBe(DEFAULT_DEPOSIT);
    expect(DEFAULT_DEPOSIT).toBe(0.0041);
  }, 60_000);

  it('a stored deposit changes the v2 stack as materials.ts specifies, d = 0 does not', async () => {
    await Sets.saveSet(cmy());
    const m = v2Model();
    m.deposit = 0.03;
    await Sets.recordFitV2({ model: m });
    const withD = Sets.composeModelFor(Sets.activeSet()) as ModelV2;
    const zero = { ...withD, deposit: 0 };
    const rec = { comps: [0, 1, 2], ratios: [0.6, 0.3, 0.1] };
    const th = (mm: ModelV2) => {
      const c = composeMaterials(mm, [rec], 0, 0.2).stacks[0];
      const out: Record<number, number> = {};
      let prev = 0;
      c.mat.forEach((mat, i) => {
        out[mat] = c.zend[i] - prev;
        prev = c.zend[i];
      });
      return out;
    };
    const a = th(withD);
    const b = th(zero);
    const tot = 0.2 + 3 * 0.03;
    // r_i' = (r_i P + d) / (P + 3 d), from the d = 0 stack of the same model
    [0, 1, 2].forEach((i) => {
      expect(a[i]).toBeCloseTo(((b[i] + 0.03) / tot) * 0.2, 12);
    });
    expect(a[2]).toBeGreaterThan(b[2]);
  }, 60_000);

  it('a v2 fit keeps the v1 record beside it and each family reads its own', async () => {
    await Sets.saveSet(cmy());
    const m1 = cloneModel(Cal.currentModel());
    m1.filaments[0].mut = [9, 9, 9];
    await Sets.recordFit(m1);
    await Sets.recordFitV2({ model: v2Model() });
    const key = fitKey(Sets.activeSet().filaments[0]);
    const mut = (family: 'v1' | 'v2') =>
      lookupFit(calibrations(), key, 'bambu-p3c', family).optics?.mut;
    expect(mut('v1')).toEqual([9, 9, 9]);
    expect(mut('v2')).toEqual([2, 3, 4]);
    // and the other order: a later v1 fit does not delete the v2 record
    m1.filaments[0].mut = [8, 8, 8];
    await Sets.recordFit(m1);
    expect(mut('v1')).toEqual([8, 8, 8]);
    expect(mut('v2')).toEqual([2, 3, 4]);
    for (const family of ['v1', 'v2'] as const)
      expect(
        lookupFit(calibrations(), key, 'bambu-p3c', family).record?.shared,
      ).toBeDefined();
  }, 60_000);

  it('mixed families: one v1 and the others v2 compose v1 and the status says to recalibrate', async () => {
    await Sets.saveSet(cmy());
    const m1 = cloneModel(Cal.currentModel());
    await Sets.recordFit(m1, [0]);
    await Sets.recordFitV2({ model: v2Model() }, [1, 2]);
    const set = Sets.activeSet();
    const fam = Sets.setFamily(set);
    expect(fam).toMatchObject({ family: 'v1', blockedBy: [0], anyV2: true });
    const st = Sets.calibrationStatus(set);
    expect(st[0].note).toBe(Sets.RECALIBRATE_V3);
    expect(st[1].note).toBeUndefined();
    // filaments 1 and 2 have no v1 records: the v1 composition does not take v2 optics
    expect(st.map((s) => s.calibrated)).toEqual([true, false, false]);
  }, 60_000);

  it('"new filaments only" with v3 is rejected while the others are v1 and allowed when v2', async () => {
    await Sets.saveSet(cmy());
    await Sets.recordFit(cloneModel(Cal.currentModel()), [0, 1]);
    const rej = Sets.newOnlyV3Check([2]);
    expect(rej.ok).toBe(false);
    if (!rej.ok) expect(rej.reason).toMatch(/v1 optics/);
    await Sets.recordFitV2({ model: v2Model() }, [0, 1]);
    expect(Sets.newOnlyV3Check([2]).ok).toBe(true);
    expect(Sets.newOnlyV3Check([0, 1, 2]).ok).toBe(true);
  }, 60_000);
});

describe('calibration file', () => {
  const table = () => Cal.currentTable();
  it('a v2 calibration round-trips with its family', () => {
    const m = v2Model();
    const file = Cal.toFile({
      model: cloneModel(Cal.currentModel()),
      modelV2: m,
      table: table(),
      meta: { fittedAt: '2026-12-03T00:00:00.000Z' },
    });
    expect(file.version).toBe(2);
    expect((file.model as { family?: string }).family).toBe('v2');
    const back = Cal.parseCalibration(JSON.stringify(file));
    expect(back.modelV2).toEqual(m);
    expect(back.model.filaments[1].mut).toEqual(m.filaments[1].mut);
  });
  it('a v1 file still imports, as v1', () => {
    const legacy = Cal.toFile({
      model: builtinModel(),
      table: table(),
      meta: { fittedAt: '2026-01-02T00:00:00.000Z' },
    });
    expect(legacy.version).toBe(1);
    const back = Cal.parseCalibration(JSON.stringify(legacy));
    expect(back.modelV2).toBeUndefined();
    expect(back.model.rback).toBe(builtinModel().rback);
  });
  it('a hand-written v1 file without the version field imports', () => {
    const legacy = JSON.parse(
      JSON.stringify(
        Cal.toFile({
          model: builtinModel(),
          table: table(),
          meta: { fittedAt: 'x' },
        }),
      ),
    );
    delete legacy.version;
    expect(() => Cal.parseCalibration(JSON.stringify(legacy))).not.toThrow();
  });
  it('rejects a file from a newer app and a v2 file with a bad model', () => {
    const f = JSON.parse(
      JSON.stringify(
        Cal.toFile({
          model: builtinModel(),
          modelV2: v2Model(),
          table: table(),
          meta: { fittedAt: 'x' },
        }),
      ),
    );
    expect(() =>
      Cal.parseCalibration(JSON.stringify({ ...f, version: 3 })),
    ).toThrow(/newer/);
    f.model.blackModel = 'nonsense';
    expect(() => Cal.parseCalibration(JSON.stringify(f))).toThrow();
  });
  it('a v2 calibration is not adopted into the v1 library from its legacy view', async () => {
    const set = cmy();
    await Sets.saveSet(set);
    const key = 'p3c-recolor.calibration.v1.set.' + set.id;
    mem.set(
      key,
      JSON.stringify(
        Cal.toFile({
          model: cloneModel(Cal.currentModel()),
          modelV2: v2Model(),
          table: table(),
          meta: { fittedAt: '2026-05-05T00:00:00.000Z' },
        }),
      ),
    );
    await migrateStored();
    expect(
      lookupOptics(set.filaments[0], fitsOf(loadLibrary(), set.id), 'v1'),
    ).toBeUndefined();
  }, 60_000);
});
