// A set whose filaments were calibrated with different shared terms (per-filament-calibration.md, section 1). The
// reference of every solid is the one the filament's own fit predicts under its own terms: a model calculation.
import '../../tests/legacyFiles';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const bake = vi.fn();
vi.mock('./filaments', async (orig) => {
  const m = await orig<typeof import('./filaments')>();
  return {
    ...m,
    // the table itself is not the subject: the model is composed as the bake would, the table is the quick one
    buildSetTable: async (
      set: Parameters<typeof m.buildSetTable>[0],
      o: NonNullable<Parameters<typeof m.buildSetTable>[1]>,
    ) => {
      bake(set.id);
      return {
        model: m.modelFromSet(set, o.modelOptions),
        table: m.quickTable(set, o.maxComponents),
      };
    },
  };
});

import * as Sets from './sets';
import * as Cal from './calibration/store';
import {
  addFits,
  emptyStore,
  type CalibrationStore,
} from './calibration/records';
import { calibrations } from './calibration/recordStore';
import { fitsFrom } from '../../tests/helpers/storedFits';
import { deltaE00, linToLab } from './color';
import { filamentCalStates } from './filamentStatus';
import { genericShared } from './genericOptics';
import { bakeTable } from './lightmodel/bake';
import type { Model } from './lightmodel/model';
import { BAKE_TARGET_DE00 } from './lightmodel/photonBudget';
import { trustState } from './trust';
import {
  applyImport,
  exportUserStateText,
  planImport,
  readUserStateFile,
} from './userState/file';
import { installMemStorage } from '../../tests/helpers/memStorage';
import { installFakeIdb, removeFakeIdb } from '../../tests/helpers/fakeIdb';

const mem = installMemStorage({ enumerable: true });
installFakeIdb();
afterAll(removeFakeIdb);

const OLD = { rback: 0.935, ri: 0.6, layer: 0.2, depth: 1.2000000000000002 };
const CUR = genericShared();
type Terms = typeof OLD;
type RGB = [number, number, number];
interface Fit {
  name: string;
  hex: string;
  mut: RGB;
  alb: RGB;
}

const fixture = JSON.parse(
  readFileSync(
    resolve(__dirname, '../../tests/fixtures/calstore/mixed-terms.json'),
    'utf8',
  ),
) as { local: Record<string, string> };

const STORE = 'p3c-recolor.calibrations.v1';
const SETUP = 'p3c-recolor.setup.v1';

const stored = () => JSON.parse(fixture.local[STORE]) as CalibrationStore;
/**
 * The fixture with more translucent filaments: its own move by under the tolerance when the terms are swapped, so
 * they cannot show the fault by themselves. No stored tables, which would hold the fixture's optics.
 */
function translucent(): {
  local: Record<string, string>;
  store: CalibrationStore;
} {
  const store = stored();
  for (const r of store.records)
    for (const f of r.filaments) f.mut = [0.8, 1, 1.5];
  store.tables = [];
  delete store.taken;
  const local = Object.fromEntries(
    Object.entries(fixture.local).filter(([k]) => !k.includes('.set.')),
  );
  return { local: { ...local, [STORE]: JSON.stringify(store) }, store };
}
const keyOf = (name: string) => `||${name.toLowerCase()}|pla`;
const opticsOf = (store: CalibrationStore, name: string) =>
  store.records.flatMap((r) => r.filaments).find((f) => f.key === keyOf(name))!;

async function start(local: Record<string, string>): Promise<void> {
  await Sets.resetSetupForTests();
  mem.clear();
  for (const [k, v] of Object.entries(local)) mem.set(k, v);
  await Sets.restoreSetup();
}

/** The solid wall of filament `i` of a model, as the table bake computes it (its photons and seed). */
async function solid(m: Model, i: number): Promise<RGB> {
  const t = await bakeTable(m, {
    specs: [{ comps: [i], ratios: [1] }],
    angles: [90],
    engine90: { mcTarget: BAKE_TARGET_DE00 },
    workers: 0,
  });
  return t.recipes[0].lin![0] as RGB;
}
/** the solid the stored fit of a filament predicts under the terms it was made with */
const ownSolid = (f: { mut: RGB; alb: RGB }, t: Terms): Promise<RGB> =>
  solid(
    {
      filaments: [{ mut: [...f.mut], alb: [...f.alb] }],
      ...t,
      dark: [],
      white: [],
    },
    0,
  );
const de = (a: RGB, b: RGB) => deltaE00(linToLab(a), linToLab(b));

const storedFit = (name: string) =>
  calibrations()
    .records.flatMap((r) => r.filaments)
    .find((f) => f.key === keyOf(name))!;

/** storage of two one-filament sets with fits under the given terms, and the set "both" that holds the two */
function two(a: Fit & { terms: Terms }, b: Fit & { terms: Terms }) {
  const setOf = (id: string, fs: Fit[]) => ({
    id,
    name: id,
    filaments: fs.map((f, i) => ({ slot: i + 1, name: f.name, hex: f.hex })),
  });
  const fits = (f: Fit & { terms: Terms }, day: number) => {
    const fittedAt = `2026-12-0${day}T12:00:00.000Z`;
    return fitsFrom({ fittedAt, shared: { ...f.terms, fittedAt } }, [
      { key: keyOf(f.name), mut: f.mut, alb: f.alb },
    ]);
  };
  return {
    [SETUP]: JSON.stringify({
      printers: [],
      sets: [setOf('a', [a]), setOf('b', [b]), setOf('both', [a, b])],
      printerId: 'bambu-p3c',
      setId: 'both',
      v: 2,
    }),
    [STORE]: JSON.stringify(
      addFits(emptyStore(), [...fits(a, 1), ...fits(b, 2)]),
    ),
  };
}

beforeEach(() => bake.mockClear());

describe('the mixed-terms set of the baseline', () => {
  const BOTH: [string, Terms][] = [
    ['Cyan', OLD],
    ['Magenta', OLD],
    ['Yellow', CUR],
    ['White', CUR],
  ];

  it('keeps every solid at what its own calibration predicts, and no stored fit changes', async () => {
    await start(translucent().local);
    const before = calibrations().records;
    const m = Sets.composeModel(Sets.activeSet());
    expect(Sets.calibrationStatus().map((s) => s.calibrated)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    for (const [i, [name, terms]] of BOTH.entries()) {
      const own = await ownSolid(storedFit(name), terms);
      expect(de(await solid(m, i), own), name).toBeLessThanOrEqual(
        BAKE_TARGET_DE00,
      );
    }
    expect(calibrations().records).toEqual(before);
  }, 120_000);

  it('bakes a table of the old vote again, once, and leaves a set with equal terms its own', async () => {
    const identity = async (id: string) => {
      await start(fixture.local);
      await Sets.selectSet(id);
      return Sets.setIdentity();
    };
    const slot = 'p3c-recolor.calibration.v1.set.';
    const a = JSON.parse(fixture.local[`${slot}a`]) as {
      model: object;
      table: object;
      meta: object;
    };
    // what an estimate of "both" left behind before: all calibrated, so neither uncalibrated nor partial
    const m = JSON.parse(fixture.local[`${slot}b`]) as {
      model: { mut: number[][]; albedo: number[][] };
      table: object;
    };
    const mut = [...a.model['mut' as never], ...m.model.mut] as number[][];
    const albedo = [
      ...(a.model['albedo' as never] as number[][]),
      ...m.model.albedo,
    ];
    const meta = {
      fittedAt: '2026-12-03T12:00:00.000Z',
      identity: await identity('both'),
      estimateKey: 'of the vote',
    };
    const stale = JSON.stringify({
      ...m,
      model: { ...m.model, mut, albedo, measuredBase: undefined },
      meta,
    });
    await start({ ...fixture.local, [`${slot}both`]: stale });
    expect(mem.get(`${slot}both`) ?? '').not.toBe(stale);
    // its converted optics never come back as fits of their own
    expect(calibrations().records).toEqual(stored().records);
    expect(await Sets.finishEstimate()).toBe('finished');
    expect(bake.mock.calls).toEqual([['both']]);
    expect(Cal.currentCalibration()?.meta.sharedTerms).toBeDefined();
    bake.mockClear();
    await Sets.selectSet('a');
    await Sets.selectSet('both');
    expect(await Sets.finishEstimate()).toBe('finished');
    await Sets.selectSet('a');
    expect(await Sets.finishEstimate()).toBe('finished');
    expect(mem.get(`${slot}a`)).toBe(fixture.local[`${slot}a`]);
    expect(bake).not.toHaveBeenCalled();
  }, 120_000);

  it('knows a copy of a fit by its optics, whatever terms the copy sits with', async () => {
    // an earlier version recorded a baked table of "both" as that set's own fits, all with the vote's terms
    const { local, store } = translucent();
    const at = '2026-12-03T12:00:00.000Z';
    const copied = addFits(
      store,
      fitsFrom(
        { fittedAt: at, source: 'migrated', shared: { ...CUR, fittedAt: at } },
        store.records.flatMap((r) => r.filaments),
      ),
    );
    await start({ ...local, [STORE]: JSON.stringify(copied) });
    const m = Sets.composeModel(Sets.activeSet());
    const own = await ownSolid(storedFit('Cyan'), OLD);
    expect(de(await solid(m, 0), own)).toBeLessThanOrEqual(BAKE_TARGET_DE00);
  }, 120_000);

  it('a fit with new terms leaves the set’s other fits theirs, also through a setup file', async () => {
    const { local, store } = translucent();
    // Cyan and Magenta (old terms) outnumber Yellow (current terms); White has no fit
    const record = (names: string[], day: number, terms: Terms) => {
      const fittedAt = `2026-12-0${day}T12:00:00.000Z`;
      return fitsFrom(
        { fittedAt, shared: { ...terms, fittedAt } },
        names.map((n) => opticsOf(store, n)),
      );
    };
    const three = addFits(emptyStore(), [
      ...record(['Cyan', 'Magenta'], 1, OLD),
      ...record(['Yellow'], 2, CUR),
    ]);
    await start({ ...local, [STORE]: JSON.stringify(three) });
    const own = await ownSolid(storedFit('Yellow'), CUR);
    const model = Sets.composeModel(Sets.activeSet());
    expect(model.rback).toBe(OLD.rback);
    // White is calibrated now: its fit takes the model's terms
    await Sets.recordFit(model, [3]);
    const check = async () => {
      const m = Sets.composeModel(Sets.activeSet());
      expect(de(await solid(m, 2), own)).toBeLessThanOrEqual(BAKE_TARGET_DE00);
    };
    await check();
    const file = await exportUserStateText();
    await start({});
    await applyImport(await planImport(readUserStateFile(file)), false);
    await Sets.selectSet('both');
    await check();
  }, 120_000);
});

describe('no terms that every fit can be converted to', () => {
  // bright under a reflective back: not reachable under the current one; thin and dark under the current one: not
  // reachable over the reflective back
  const bright = {
    name: 'Cyan',
    hex: '#0086d6',
    mut: [3, 3, 3] as RGB,
    alb: [0.99999, 0.99999, 0.99999] as RGB,
    terms: OLD,
  };
  const dark = {
    name: 'Magenta',
    hex: '#ec008c',
    mut: [0.3, 0.3, 0.3] as RGB,
    alb: [0, 0, 0] as RGB,
    terms: CUR,
  };

  it('shows the filament as an estimate everywhere and predicts it as one', async () => {
    await start(two(bright, dark));
    // the newest of the two terms wins
    const status = Sets.calibrationStatus();
    expect(status.map((s) => s.calibrated)).toEqual([false, true]);
    expect(Sets.calibratedKeys()).toEqual(['||magenta|pla']);
    await Sets.finishEstimate();
    expect(Sets.shownStatus()).toEqual(status);
    expect(filamentCalStates(status).map((s) => s.state)).toEqual([
      'uncalibrated',
      'calibrated',
    ]);
    expect(trustState(Sets.shownStatus())).toMatchObject({
      kind: 'partial',
      estimatedSlots: [1],
    });
    const m = Sets.composeModel(Sets.activeSet());
    expect(m.filaments[0].alb).not.toEqual(bright.alb);
    expect(m.filaments[1]).toEqual({ mut: dark.mut, alb: dark.alb });
    expect(Cal.currentCalibration()?.meta.partial).toBe(true);
    // the other set, with one kind of terms, still shows its fit
    expect(Sets.calibrationStatus(Sets.allSets()[1])[0].calibrated).toBe(true);
  }, 120_000);
});
