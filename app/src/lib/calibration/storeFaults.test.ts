// Cases the review of the migration found. Each states what a user should get.
import '../../../tests/legacyFiles';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// no table is baked here: only which fits and tables are used
vi.mock('../filaments', async (orig) => {
  const m = await orig<typeof import('../filaments')>();
  return { ...m, buildSetTable: () => new Promise(() => undefined) };
});

import { forgetSet } from '../../../tests/helpers/filamentCalibrations';
import * as Sets from '../sets';
import * as Cal from './store';
import { KEYS } from '../state/storage';
import { exportUserStateText, readUserStateFile } from '../userState/file';
import { readLegacyTexts } from '../userState/store';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { installFakeIdb } from '../../../tests/helpers/fakeIdb';
import type { Library } from './library';
import {
  addFits,
  emptyStore,
  forget,
  lookupFit,
  recordNew,
  use,
  type Fit,
} from './records';
import { mergeFileCalibrations } from './recordFile';
import { migrateToRecords } from './recordsMigrate';
import {
  calibrations,
  migrateStored,
  parseStore,
  readStore,
  updateStore,
} from './recordStore';

const mem = installMemStorage({ enumerable: true });
const { stores, quota } = installFakeIdb();
const P = 'bambu-p3c';
const SLOT = KEYS.calibrationSetPrefix;
const DIR = resolve(__dirname, '../../../tests/fixtures/calstore');
const key = (n: string) => `||${n.toLowerCase()}|pla`;
const day = (d: number) =>
  `2026-12-${String(d).padStart(2, '0')}T12:00:00.000Z`;
const alb = (x: number): [number, number, number] => [x, x, x];
const json = (k: string) => JSON.parse(mem.get(k) ?? 'null');
const put = (k: string, v: unknown) => mem.set(k, JSON.stringify(v));
const lib = () => json(KEYS.library) as Library;

async function install(name: string): Promise<void> {
  const f = JSON.parse(readFileSync(resolve(DIR, `${name}.json`), 'utf8')) as {
    local: Record<string, string>;
    idb: Record<string, string>;
  };
  await Sets.resetSetupForTests();
  mem.clear();
  stores.get('kv')?.clear();
  quota.abortWrites = false;
  for (const [k, v] of Object.entries(f.local)) mem.set(k, v);
  if (!stores.has('kv')) stores.set('kv', new Map());
  for (const [k, v] of Object.entries(f.idb)) stores.get('kv')!.set(k, v);
}

const meta = (d: number) => ({
  fittedAt: day(d),
  printerModel: P,
  family: 'v1' as const,
  source: 'calibration' as const,
});
const optics = (a: number) => ({
  key: 'c',
  mut: alb(1),
  alb: alb(a),
});
const inUse = (s: ReturnType<typeof emptyStore>) =>
  lookupFit(s, 'c', P).optics?.alb[0];

describe('a calibration the user makes, loads or chooses is the one used (1)', () => {
  const two = recordNew(
    recordNew(emptyStore(), meta(1), [optics(0.1)]),
    meta(5),
    [optics(0.5)],
  );

  it('loading the older one again', () => {
    expect(inUse(two)).toBe(0.5);
    expect(inUse(recordNew(two, meta(1), [optics(0.1)]))).toBe(0.1);
    expect(recordNew(two, meta(1), [optics(0.1)]).records).toHaveLength(2);
  });

  it('calibrating again with the photos of the first one', () => {
    expect(inUse(recordNew(two, meta(6), [optics(0.1)]))).toBe(0.1);
  });

  it('loading a forgotten one', () => {
    const gone = forget(two, 'c', day(8)).store;
    expect(inUse(gone)).toBeUndefined();
    expect(inUse(recordNew(gone, meta(1), [optics(0.1)]))).toBe(0.1);
  });

  it('choosing an earlier one', () => {
    const first = two.records.find((r) => r.fittedAt === day(1))!;
    expect(inUse(use(two, first.id, 'c'))).toBe(0.1);
  });
});

describe('the migration', () => {
  it('leaves a table that names no filament with its filaments when the set is edited later (2)', async () => {
    await install('one-set');
    mem.delete(KEYS.library);
    const j = json(SLOT + 'one');
    delete j.meta.identity;
    put(SLOT + 'one', j);
    const first = (await migrateStored()).store;
    expect(lookupFit(first, key('Magenta'), P).state).toBe('calibrated');
    const setup = json(KEYS.setup);
    const f = setup.sets[1].filaments[1];
    f.name = 'Green';
    f.hex = '#00aa00';
    put(KEYS.setup, setup);
    const again = (await migrateStored()).store;
    expect(lookupFit(again, key('Green'), P).state).toBe('estimate');
  });

  it('keeps the calibration of a filament renamed just before the update (3)', async () => {
    await install('one-set');
    const setup = json(KEYS.setup);
    setup.sets[1].filaments[0].name = 'Sky';
    put(KEYS.setup, setup);
    const { store } = await migrateStored();
    expect(lookupFit(store, key('Sky'), P).optics?.alb).toEqual(
      json(SLOT + 'one').model.albedo[0],
    );
    expect(lookupFit(store, key('Cyan'), P).state).toBe('calibrated');
  });

  it('takes an active copy over a retired one, whatever the dates (4)', () => {
    const copy = (d: number, retired: boolean): Fit => ({
      meta: meta(d),
      optics: optics(0.2),
      retired,
    });
    const s = addFits(emptyStore(), [copy(1, true), copy(3, false)]);
    expect(lookupFit(s, 'c', P).record?.fittedAt).toBe(day(3));
  });

  it('keeps what only the table of a deleted set holds out of use (5)', async () => {
    await install('one-set');
    mem.delete(KEYS.library);
    mem.set(SLOT + 'gone', mem.get(SLOT + 'one')!);
    mem.delete(SLOT + 'one');
    const { store } = await migrateStored();
    expect(store.records).toHaveLength(1);
    expect(lookupFit(store, key('Cyan'), P).state).toBe('estimate');
  });

  it('writes only what it can read again, and keeps the rest aside (6)', async () => {
    await install('one-set');
    const l = lib();
    l.sets!.one.entries[key('Cyan')].optics.mut = [1, 1] as never;
    l.sets!.one.entries[key('Magenta')].fittedAt = '';
    put(KEYS.library, l);
    expect((await migrateStored()).saved).toBe(true);
    const read = parseStore(mem.get(KEYS.calibrations)!);
    expect(read.whole).toBe(true);
    expect(read.store.aside).toHaveLength(1);
    expect(lookupFit(read.store, key('Magenta'), P).state).toBe('calibrated');
  });

  it('is not blocked by one damaged record (6)', async () => {
    await install('one-set');
    await migrateStored();
    const j = json(KEYS.calibrations);
    j.records.push({ id: 'z' });
    put(KEYS.calibrations, j);
    expect(updateStore((s) => s)).toBe(true);
    expect(readStore().store.aside).toEqual([{ id: 'z' }]);
    expect(readStore().store.records).toHaveLength(1);
  });

  it('saves the records without room for a table, and adds the table later (7)', async () => {
    await install('one-set');
    quota.abortWrites = true;
    const real = localStorage.setItem.bind(localStorage);
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
      if (k.startsWith(KEYS.calibrationTablePrefix)) throw new Error('full');
      real(k, v);
    });
    const first = await migrateStored();
    spy.mockRestore();
    quota.abortWrites = false;
    expect(first.saved).toBe(true);
    expect(first.store.tables).toEqual([]);
    expect(lookupFit(first.store, key('Cyan'), P).state).toBe('calibrated');
    updateStore((s) => forget(s, key('Cyan'), day(26)).store);
    const next = (await migrateStored()).store;
    expect(next.tables).toHaveLength(1);
    expect(lookupFit(next, key('Cyan'), P).state).toBe('estimate');
  });

  it('writes no table again at a second start (2, 7)', async () => {
    await install('one-set');
    await migrateStored();
    const set = vi.spyOn(stores.get('kv')!, 'set');
    await migrateStored();
    expect(set).not.toHaveBeenCalled();
    set.mockRestore();
  });

  it('counts a fit only a table holds where the filament has no other (12)', async () => {
    await install('two-sets');
    const l = lib();
    delete l.sets!.a.entries[key('Cyan')];
    l.sets!.b.entries[key('Cyan')].fittedAt = day(5);
    l.sets!.a.entries[key('Magenta')].fittedAt = day(7);
    put(KEYS.library, l);
    const slot = json(SLOT + 'a');
    slot.meta.fittedAt = day(7);
    put(SLOT + 'a', slot);
    const { store } = await migrateStored();
    expect(lookupFit(store, key('Cyan'), P).record!.fittedAt).toBe(day(5));
  });

  it('stores a calibration that names no filament retired, and it can still be used (13)', async () => {
    await install('one-set');
    const j = json(SLOT + 'one');
    delete j.meta.identity;
    mem.delete(SLOT + 'one');
    mem.delete(KEYS.library);
    put(KEYS.calibration, j);
    const { fits } = migrateToRecords(await readLegacyTexts());
    expect(fits.length).toBeGreaterThan(0);
    expect(fits.every((f) => f.retired)).toBe(true);
  });
});

describe('the setup file', () => {
  it('takes the terms of the readings over the label (8)', async () => {
    await install('one-set');
    const e = lib().sets!.one.entries[key('Cyan')];
    const start = { rback: 0.935, ri: 0.6, layer: 0.2, depth: 1.2 };
    const fit = { key: key('Cyan'), ...e.optics };
    const back = mergeFileCalibrations(emptyStore(), {
      calibrations: [
        {
          id: 'x',
          ...meta(1),
          fittedAt: e.fittedAt,
          shared: { ...lib().sets!.one.shared! },
          filaments: [fit],
          readings: {
            schema: 1,
            id: 'b',
            fittedAt: e.fittedAt,
            printer: P,
            fit: { family: 'v1' },
            start,
            fitted: [fit],
          } as never,
        },
      ],
    }).store;
    expect(back.records[0].shared).toMatchObject(start);
  });

  it('keeps the printer of a fit whose table was baked again without one (9)', async () => {
    await install('one-set');
    const l = lib();
    for (const e of Object.values(l.sets!.one.entries)) e.printer = 'bambu-x1c';
    put(KEYS.library, l);
    const j = json(SLOT + 'one');
    delete j.meta.printer;
    j.meta.estimateKey = 'k';
    put(SLOT + 'one', j);
    await migrateStored();
    const back = mergeFileCalibrations(
      emptyStore(),
      readUserStateFile(await exportUserStateText()),
    ).store;
    expect(lookupFit(back, key('Cyan'), 'bambu-x1c').state).toBe('calibrated');
  });

  it('carries the tables verbatim', async () => {
    await install('one-set');
    const slot = mem.get(SLOT + 'one')!;
    await migrateStored();
    const file = readUserStateFile(await exportUserStateText());
    expect(file.tables!.map((t) => t.text)).toEqual([slot]);
    const back = mergeFileCalibrations(emptyStore(), file);
    expect(Object.values(back.tableTexts)).toEqual([slot]);
  });
});

describe('the app after the update', () => {
  it('keeps the table in use for one filament in two slots (11)', async () => {
    await install('one-set');
    const setup = json(KEYS.setup);
    const set = setup.sets[1];
    set.filaments[1] = { ...set.filaments[0], slot: 2 };
    put(KEYS.setup, setup);
    const slot = json(SLOT + 'one');
    const id = JSON.parse(slot.meta.identity);
    id[1] = id[0];
    slot.meta.identity = JSON.stringify(id);
    put(SLOT + 'one', slot);
    const l = lib();
    l.sets!.one.entries[key('Cyan')].optics = {
      mut: slot.model.mut[1],
      alb: slot.model.albedo[1],
    };
    delete l.sets!.one.entries[key('Magenta')];
    put(KEYS.library, l);
    await Sets.restoreSetup();
    await Sets.selectSet('one');
    expect(Sets.tableHoldsFits()).toBe(true);
    expect(Cal.currentModel().filaments[0].alb).toEqual(slot.model.albedo[0]);
  });

  it('keeps a forgotten filament forgotten over a restart (5)', async () => {
    await install('one-set');
    mem.set(SLOT + 'gone', mem.get(SLOT + 'one')!);
    await Sets.restoreSetup();
    await Sets.selectSet('one');
    const m = Cal.currentModel();
    m.filaments = m.filaments.map((f) => ({ ...f, alb: alb(0.4) }));
    await Sets.recordFit(m, undefined, undefined, undefined, {
      fittedAt: day(20),
    });
    await forgetSet();
    await Sets.restoreSetup();
    expect(Sets.calibrationStatus().some((s) => s.calibrated)).toBe(false);
    expect(lookupFit(calibrations(), key('Cyan'), P).state).toBe('estimate');
  });
});
