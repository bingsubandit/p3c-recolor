// The migration into the one calibration store and its storage, against the stored states of the baseline
// (userState/baseline.test.ts, tests/fixtures/calstore).
import '../../../tests/legacyFiles';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// the background estimate of a set without a stored table never lands (as the baseline was recorded)
vi.mock('../filaments', async (orig) => {
  const m = await orig<typeof import('../filaments')>();
  return { ...m, buildSetTable: () => new Promise(() => undefined) };
});

import * as Sets from '../sets';
import * as Cal from './store';
import { SETUP_VERSION } from '../defaultSets';
import { LEGACY_SET_ID } from '../filaments';
import { KEYS } from '../state/storage';
import { filamentKey, identityOfLegacy } from '../userState/identity';
import { readLegacyTexts } from '../userState/store';
import { parseUserState, emptyUserState } from '../userState/schema';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { installFakeIdb } from '../../../tests/helpers/fakeIdb';
import type { Library, LibraryEntry } from './library';
import {
  addFits,
  emptyStore,
  fitSignature,
  forget,
  isRetired,
  lookupFit,
  type CalibrationStore,
} from './records';
import { mergeFileCalibrations, toFileCalibrations } from './recordFile';
import { migrateToRecords, termsFromReadings } from './recordsMigrate';
import {
  migrateStored,
  parseStore,
  readStore,
  readTable,
  updateStore,
} from './recordStore';

const mem = installMemStorage({ enumerable: true });
const { stores, quota } = installFakeIdb();
const ROOT = resolve(__dirname, '../../../..');
const DIR = resolve(ROOT, 'app/tests/fixtures/calstore');

type Stored = string | { file: string };
interface Fixture {
  local: Record<string, Stored>;
  idb: Record<string, Stored>;
}
const text = (s: Stored) =>
  typeof s === 'string' ? s : readFileSync(resolve(ROOT, s.file), 'utf8');
const names = readdirSync(DIR)
  .filter((f) => f.endsWith('.json') && f !== 'recorded.json')
  .map((f) => f.slice(0, -'.json'.length))
  .sort();
interface Recorded {
  sets: Record<
    string,
    {
      calibrated: boolean[];
      composed: unknown;
      stored: boolean;
    }
  >;
}
const recorded = JSON.parse(
  readFileSync(resolve(DIR, 'recorded.json'), 'utf8'),
) as Record<string, Recorded>;

async function install(name: string): Promise<void> {
  const f = JSON.parse(
    readFileSync(resolve(DIR, `${name}.json`), 'utf8'),
  ) as Fixture;
  await Sets.resetSetupForTests();
  mem.clear();
  stores.get('kv')?.clear();
  for (const [k, v] of Object.entries(f.local)) mem.set(k, text(v));
  for (const [k, v] of Object.entries(f.idb)) {
    if (!stores.has('kv')) stores.set('kv', new Map());
    stores.get('kv')!.set(k, text(v));
  }
}

beforeEach(() => {
  quota.abortWrites = false;
});

/** The records as the library the app composes from today: one container per record. */
function asLibrary(store: CalibrationStore): Library {
  const sets: Record<string, Library> = {};
  for (const r of store.records) {
    const entries: Record<string, LibraryEntry> = {};
    for (const f of r.filaments) {
      if (isRetired(store, r.id, f.key)) continue;
      entries[f.key] = {
        id: f.key,
        name: '',
        material: 'x',
        hex: '',
        optics: { mut: f.mut, alb: f.alb },
        ...(f.base ? { base: f.base } : {}),
        ...(f.g !== undefined ? { g: f.g } : {}),
        fittedAt: r.fittedAt,
        source: r.source,
        printer: r.printerModel,
        family: r.family,
      };
    }
    sets[r.id] = {
      version: 2,
      entries,
      ...(r.shared ? { sharedByFamily: { [r.family]: r.shared } } : {}),
    };
  }
  return { version: 2, entries: {}, sets, perSet: true };
}

/**
 * Per set of a fixture: what the store composes against what was recorded, and whether the set's table, if it has
 * one, still is the one in use (the kept table of exactly these filaments and optics).
 */
async function compare(name: string, store: CalibrationStore) {
  await install(name);
  // the sets the app lists (the old built-in one is listed because its calibration is stored)
  await Sets.restoreSetup();
  const setup = JSON.stringify({
    ...Sets.getSetupState(),
    v: SETUP_VERSION,
  });
  await Sets.resetSetupForTests();
  mem.set(KEYS.setup, setup);
  for (const k of [...mem.keys()])
    if (k.startsWith(KEYS.calibration)) mem.delete(k);
  stores.get('kv')?.clear();
  mem.set(KEYS.library, JSON.stringify(asLibrary(store)));
  await Sets.restoreSetup();
  const changed: string[] = [];
  for (const [id, want] of Object.entries(recorded[name].sets)) {
    await Sets.selectSet(id);
    const set = Sets.activeSet();
    const composed = Sets.composeModelFor(set);
    expect(JSON.parse(JSON.stringify(composed)), `${name}/${id}`).toEqual(
      want.composed,
    );
    expect(
      Sets.calibrationStatus(set).map((x) => x.calibrated),
      `${name}/${id}`,
    ).toEqual(want.calibrated);
    if (!want.stored) continue;
    // the table in use today is the set's stored slot; it stays in use when it is kept verbatim for exactly
    // these filaments with the optics the store composes
    const keys = set.filaments.map((f) => filamentKey(identityOfLegacy(f)));
    const slot = slotText(name, id);
    const kept = store.tables.find(
      (t) =>
        JSON.stringify(t.order) === JSON.stringify(keys) &&
        tableTexts.get(t.id) === slot,
    );
    expect(kept, `${name}/${id}`).toBeDefined();
    const c = Cal.parseCalibration(slot);
    const same = (c.modelV2 ?? c.model).filaments.every(
      (f, i) =>
        !want.calibrated[i] ||
        JSON.stringify([f.mut, f.alb]) ===
          JSON.stringify([
            composed.filaments[i].mut,
            composed.filaments[i].alb,
          ]),
    );
    if (!same) changed.push(`${name}/${id}`);
  }
  return changed;
}

/** A set's stored calibration as the fixture holds it. */
function slotText(name: string, id: string): string {
  const f = JSON.parse(
    readFileSync(resolve(DIR, `${name}.json`), 'utf8'),
  ) as Fixture;
  const key =
    id === LEGACY_SET_ID ? KEYS.calibration : KEYS.calibrationSetPrefix + id;
  return text(f.local[key] ?? f.idb[key]);
}

const tableTexts = new Map<string, string>();
async function migrate(name: string): Promise<CalibrationStore> {
  await install(name);
  const before = [...mem];
  const beforeIdb = [...(stores.get('kv') ?? [])];
  const { store, saved } = await migrateStored();
  expect(saved).toBe(true);
  // the old keys are only read
  for (const [k, v] of before) expect(mem.get(k)).toBe(v);
  for (const [k, v] of beforeIdb) expect(stores.get('kv')!.get(k)).toBe(v);
  expect(readStore()).toEqual({ store, whole: true });
  for (const t of store.tables) tableTexts.set(t.id, (await readTable(t.id))!);
  return store;
}

describe('stored states after the migration', () => {
  it('give the recorded colours', async () => {
    const changed: string[] = [];
    for (const name of names)
      changed.push(...(await compare(name, await migrate(name))));
    // recorded.json holds the colours of the app that reads the store: set a takes set b's newer Cyan and Magenta
    expect(changed).toEqual([]);
  }, 300_000);

  it.each(names)('%s: nothing is lost, and twice is once', async (name) => {
    const store = await migrate(name);
    const have = new Set(
      store.records.flatMap((r) =>
        r.filaments.map((f) => fitSignature(r.family, f)),
      ),
    );
    const lib = JSON.parse(mem.get(KEYS.library) ?? '{}') as Library;
    for (const l of Object.values(lib.sets ?? {}))
      for (const [key, e] of Object.entries(l.entries))
        expect(have).toContain(
          fitSignature(e.family ?? 'v1', { key, ...e.optics, g: e.g }),
        );
    expect((await migrateStored()).store).toEqual(store);
    expect(migrateToRecords(await readLegacyTexts())).toEqual(
      migrateToRecords(await readLegacyTexts()),
    );
    expect(parseStore(JSON.stringify(store))).toEqual({ store, whole: true });
  });

  it.each(names)('%s: round trip through a setup file', async (name) => {
    const store = await migrate(name);
    const file = toFileCalibrations(store, Object.fromEntries(tableTexts));
    const read = parseUserState(
      JSON.parse(JSON.stringify({ ...emptyUserState('x'), ...file })),
    );
    expect(read.problems).toEqual([]);
    const back = mergeFileCalibrations(emptyStore(), read.state!);
    expect(back.store.records).toEqual(store.records);
    expect(back.store.retired).toEqual(store.retired);
    for (const t of back.store.tables) {
      expect(store.tables).toContainEqual(t);
      expect(Cal.parseCalibration(back.tableTexts[t.id]).table).toEqual(
        Cal.parseCalibration(tableTexts.get(t.id)!).table,
      );
    }
    // the same file on the device it came from changes nothing
    expect(mergeFileCalibrations(store, read.state!).store).toEqual(store);
  });

  it('carries a forgotten filament through a setup file', async () => {
    const all = await migrate('owner-file');
    const key = all.records[0].filaments[0].key;
    const { store } = forget(all, key, '2026-12-20T00:00:00.000Z');
    const back = mergeFileCalibrations(
      emptyStore(),
      toFileCalibrations(store, Object.fromEntries(tableTexts)),
    ).store;
    expect(lookupFit(back, key, 'bambu-p3c').state).toBe('estimate');
    expect(back.records).toEqual(store.records);
    expect(back.tables).toHaveLength(1);
  });
});

/** The fixture of one set, its library changed. */
async function withLibrary(change: (lib: Library) => void) {
  await install('one-set');
  const lib = JSON.parse(mem.get(KEYS.library)!) as Library;
  change(lib);
  mem.set(KEYS.library, JSON.stringify(lib));
}
const cyan = '||cyan|pla';
const P = 'bambu-p3c';

describe('old shapes', () => {
  it('keeps quarantined and reset fits, out of matching', async () => {
    await withLibrary((lib) => {
      const e = lib.sets!.one.entries[cyan];
      const at = (alb: number, day: string) => ({
        ...e,
        optics: {
          mut: e.optics.mut,
          alb: [alb, alb, alb] as typeof e.optics.alb,
        },
        fittedAt: `2026-12-${day}T00:00:00.000Z`,
      });
      lib.quarantine = { entries: { [`${cyan}|v1`]: at(0.3, '05') } };
      lib.history = { entries: { [`${cyan}|v1|x`]: at(0.4, '06') } };
    });
    const { store } = await migrateStored();
    expect(store.retired).toHaveLength(2);
    expect(lookupFit(store, cyan, P).record?.fittedAt).toBe(
      '2026-12-01T12:00:00.000Z',
    );
    expect(store.records.map((r) => r.filaments[0].alb[0])).toEqual(
      expect.arrayContaining([0.3, 0.4]),
    );
  });

  it('places the entries from before fits were per set', async () => {
    await withLibrary((lib) => {
      const own = lib.sets!.one;
      lib.entries = own.entries;
      lib.shared = own.shared;
      delete lib.sets;
      delete lib.sharedByFamily;
    });
    const { store } = await migrateStored();
    expect(store.retired).toEqual([]);
    expect(lookupFit(store, cyan, P).state).toBe('calibrated');
    expect(store.records).toHaveLength(1);
  });

  it('records a calibration that only a table holds', async () => {
    await install('one-set');
    mem.delete(KEYS.library);
    const { store } = await migrateStored();
    expect(lookupFit(store, cyan, P).state).toBe('calibrated');
    expect(store.tables).toHaveLength(1);
  });

  it('takes no estimate of a partial table for a calibration', async () => {
    await install('partial');
    mem.delete(KEYS.library);
    const { store } = await migrateStored();
    expect(store.records.flatMap((r) => r.filaments.map((f) => f.key))).toEqual(
      [cyan, '||magenta|pla'],
    );
    expect(lookupFit(store, cyan, P).state).toBe('estimate');
  });

  it("takes a fit's terms from its readings over the label it carries", async () => {
    await withLibrary(() => {});
    const e = (JSON.parse(mem.get(KEYS.library)!) as Library).sets!.one.entries[
      cyan
    ];
    const texts = await readLegacyTexts();
    const { fits } = migrateToRecords(texts);
    expect(fits[0].meta.shared?.ri).not.toBe(0.6);
    const block = {
      schema: 1,
      id: 'b',
      fittedAt: e.fittedAt,
      printer: P,
      fit: { family: 'v1' },
      start: { rback: 0.935, ri: 0.6, layer: 0.2, depth: 1.2 },
      fitted: [{ key: cyan, ...e.optics }],
    };
    expect(
      termsFromReadings(
        [block as never],
        fits.find((f) => f.optics.key === cyan)!,
      ),
    ).toMatchObject({ rback: 0.935, ri: 0.6 });
  });
});

describe('damaged and refused storage', () => {
  it('skips a damaged part with its reason and leaves it as it is', async () => {
    await install('two-sets');
    mem.set(`${KEYS.calibrationSetPrefix}a`, '{nope');
    mem.set(KEYS.library, '{nope');
    const m = migrateToRecords(await readLegacyTexts());
    expect(m.skipped.map((p) => p.where).sort()).toEqual([
      `${KEYS.calibrationSetPrefix}a`,
      KEYS.library,
    ]);
    // set b's table still gives its fits
    expect(m.fits).toHaveLength(3);
    expect(mem.get(KEYS.library)).toBe('{nope');
  });

  it('sets a damaged store text aside, a copy kept', async () => {
    await install('one-set');
    mem.set(KEYS.calibrations, '{nope');
    expect(updateStore((s) => s)).toBe(false);
    expect((await migrateStored()).saved).toBe(true);
    const copies = [...mem.keys()].filter((k) =>
      k.startsWith(`${KEYS.calibrations}.damaged`),
    );
    expect(copies.map((k) => mem.get(k))).toEqual(['{nope']);
  });

  it.each(['{"version":2,"records":[]}'])(
    'never writes over the store of a newer version (%s)',
    async (stored) => {
      await install('one-set');
      mem.set(KEYS.calibrations, stored);
      expect(updateStore((s) => s)).toBe(false);
      const m = await migrateStored();
      expect(m.saved).toBe(false);
      expect(lookupFit(m.store, cyan, P).state).toBe('calibrated');
      expect(mem.get(KEYS.calibrations)).toBe(stored);
    },
  );

  it('reports a full storage and keeps the old keys for the session', async () => {
    await install('one-set');
    const s = globalThis.localStorage;
    const set = s.setItem.bind(s);
    s.setItem = () => {
      throw new Error('full');
    };
    try {
      const m = await migrateStored();
      expect(m.saved).toBe(false);
      expect(mem.has(KEYS.calibrations)).toBe(false);
      expect(lookupFit(m.store, cyan, P).state).toBe('calibrated');
    } finally {
      s.setItem = set;
    }
    expect((await migrateStored()).saved).toBe(true);
  });
});

describe('two tabs', () => {
  it('both changes stay', async () => {
    await migrate('one-set');
    const a = readStore().store;
    updateStore((s) => forget(s, cyan, '2026-12-20T00:00:00.000Z').store);
    updateStore((s) => forget(s, '||magenta|pla', 'x').store);
    const now = readStore().store;
    expect(now.retired).toHaveLength(2);
    expect(now.records).toEqual(a.records);
  });

  it('picks up what an old tab wrote since, and keeps what was forgotten', async () => {
    await migrate('one-set');
    updateStore((s) => forget(s, cyan, '2026-12-20T00:00:00.000Z').store);
    const lib = JSON.parse(mem.get(KEYS.library)!) as Library;
    const e = lib.sets!.one.entries['||yellow|pla'];
    e.fittedAt = '2026-12-21T00:00:00.000Z';
    e.optics.alb = [0.25, 0.25, 0.25];
    mem.set(KEYS.library, JSON.stringify(lib));
    const { store, saved } = await migrateStored();
    expect(saved).toBe(true);
    expect(lookupFit(store, '||yellow|pla', P).optics?.alb[0]).toBe(0.25);
    expect(lookupFit(store, cyan, P).state).toBe('estimate');
    expect(addFits(store, [])).toEqual(store);
  });
});
