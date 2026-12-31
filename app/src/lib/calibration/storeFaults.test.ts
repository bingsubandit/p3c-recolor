// Cases the review of the one store found. Each states what a user should get.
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
import { readStoredTexts } from '../userState/store';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { installFakeIdb } from '../../../tests/helpers/fakeIdb';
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
import { slotFits } from './slotFits';
import {
  calibrations,
  syncStore,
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

/** A stored state of the fixtures; without its store, the sets' stored calibrations are all there is to read. */
async function install(name: string, keepStore = false): Promise<void> {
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
  if (keepStore) return;
  mem.delete(KEYS.calibrations);
  for (const k of [...stores.get('kv')!.keys()])
    if (String(k).startsWith(KEYS.calibrationTablePrefix))
      stores.get('kv')!.delete(k);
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

describe('reading the stored calibrations', () => {
  it('takes an active copy over a retired one, whatever the dates (4)', () => {
    const copy = (d: number, retired: boolean): Fit => ({
      meta: meta(d),
      optics: optics(0.2),
      retired,
    });
    const s = addFits(emptyStore(), [copy(1, true), copy(3, false)]);
    expect(lookupFit(s, 'c', P).record?.fittedAt).toBe(day(3));
  });

  it('is not blocked by one damaged record (6)', async () => {
    await install('one-set');
    await syncStore();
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
    const first = await syncStore();
    spy.mockRestore();
    quota.abortWrites = false;
    expect(first.saved).toBe(true);
    expect(first.store.tables).toEqual([]);
    expect(lookupFit(first.store, key('Cyan'), P).state).toBe('calibrated');
    updateStore((s) => forget(s, key('Cyan'), day(26)).store);
    const next = (await syncStore()).store;
    expect(next.tables).toHaveLength(1);
    expect(lookupFit(next, key('Cyan'), P).state).toBe('estimate');
  });

  it('writes no table again at a second start (2, 7)', async () => {
    await install('one-set');
    await syncStore();
    const set = vi.spyOn(stores.get('kv')!, 'set');
    await syncStore();
    expect(set).not.toHaveBeenCalled();
    set.mockRestore();
  });

  it('counts a fit only a table holds where the filament has no other (12)', async () => {
    await install('two-sets');
    updateStore((s) =>
      recordNew(s, meta(5), [
        { key: key('Cyan'), mut: alb(1), alb: alb(0.3) },
      ]),
    );
    const { store } = await syncStore();
    expect(lookupFit(store, key('Cyan'), P).record!.fittedAt).toBe(day(5));
  });

});

describe('the setup file', () => {
  it('takes the terms of the readings over the label (8)', async () => {
    await install('one-set');
    const [e] = slotFits(await readStoredTexts()).fits;
    const start = { rback: 0.935, ri: 0.6, layer: 0.2, depth: 1.2 };
    const fit = e.optics;
    const back = mergeFileCalibrations(emptyStore(), {
      calibrations: [
        {
          id: 'x',
          ...meta(1),
          fittedAt: e.meta.fittedAt,
          shared: { ...e.meta.shared! },
          filaments: [fit],
          readings: {
            schema: 1,
            id: 'b',
            fittedAt: e.meta.fittedAt,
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
    await syncStore();
    const own = json(KEYS.calibrations);
    for (const r of own.records) r.printerModel = 'bambu-x1c';
    put(KEYS.calibrations, own);
    const j = json(SLOT + 'one');
    delete j.meta.printer;
    j.meta.estimateKey = 'k';
    put(SLOT + 'one', j);
    await syncStore();
    const back = mergeFileCalibrations(
      emptyStore(),
      readUserStateFile(await exportUserStateText()),
    ).store;
    expect(lookupFit(back, key('Cyan'), 'bambu-x1c').state).toBe('calibrated');
  });

  it('carries the tables verbatim', async () => {
    await install('one-set');
    const slot = mem.get(SLOT + 'one')!;
    await syncStore();
    const file = readUserStateFile(await exportUserStateText());
    expect(file.tables!.map((t) => t.text)).toEqual([slot]);
    const back = mergeFileCalibrations(emptyStore(), file);
    expect(Object.values(back.tableTexts)).toEqual([slot]);
  });
});

describe('the app after the update', () => {
  it('keeps the table in use for one filament in two slots (11)', async () => {
    await install('one-set', true);
    const setup = json(KEYS.setup);
    const set = setup.sets[1];
    set.filaments[1] = { ...set.filaments[0], slot: 2 };
    put(KEYS.setup, setup);
    const slot = json(SLOT + 'one');
    const id = JSON.parse(slot.meta.identity);
    id[1] = id[0];
    slot.meta.identity = JSON.stringify(id);
    put(SLOT + 'one', slot);
    const own = json(KEYS.calibrations);
    own.records[0].filaments = own.records[0].filaments.flatMap(
      (f: { key: string }) =>
        f.key === key('Magenta')
          ? []
          : f.key === key('Cyan')
            ? [{ ...f, mut: slot.model.mut[1], alb: slot.model.albedo[1] }]
            : [f],
    );
    put(KEYS.calibrations, own);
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
