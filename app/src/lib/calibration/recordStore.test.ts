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
import { readStoredTexts } from '../userState/store';
import { parseUserState, emptyUserState } from '../userState/schema';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { installFakeIdb } from '../../../tests/helpers/fakeIdb';
import {
  emptyStore,
  forget,
  lookupFit,
  type CalibrationStore,
} from './records';
import { mergeFileCalibrations, toFileCalibrations } from './recordFile';
import { slotFits, termsFromReadings } from './slotFits';
import {
  syncStore,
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
  mem.set(KEYS.calibrations, JSON.stringify(store));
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
  const { store, saved } = await syncStore();
  expect(saved).toBe(true);
  // the stored slots are only read
  for (const [k, v] of before)
    if (k !== KEYS.calibrations) expect(mem.get(k)).toBe(v);
  for (const [k, v] of beforeIdb) expect(stores.get('kv')!.get(k)).toBe(v);
  expect(readStore()).toEqual({ store, whole: true });
  for (const t of store.tables) tableTexts.set(t.id, (await readTable(t.id))!);
  return store;
}

describe('stored calibrations of today', () => {
  it('give the recorded colours', async () => {
    const changed: string[] = [];
    for (const name of names)
      changed.push(...(await compare(name, await migrate(name))));
    // recorded.json holds the colours of the app that reads the store: set a takes set b's newer Cyan and Magenta
    expect(changed).toEqual([]);
  }, 300_000);

  it.each(names)('%s: nothing is lost, and twice is once', async (name) => {
    const store = await migrate(name);
    expect((await syncStore()).store).toEqual(store);
    expect(slotFits(await readStoredTexts())).toEqual(
      slotFits(await readStoredTexts()),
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

const cyan = '||cyan|pla';
const P = 'bambu-p3c';

describe('a calibration only the stored slot holds', () => {
  const slotOnly = async (name: string) => {
    await install(name);
    mem.delete(KEYS.calibrations);
    stores.get('kv')?.delete(KEYS.calibrations);
  };

  it('records a calibration that only a table holds', async () => {
    await slotOnly('one-set');
    const { store } = await syncStore();
    expect(lookupFit(store, cyan, P).state).toBe('calibrated');
    expect(store.tables).toHaveLength(1);
  });

  it('takes no estimate of a partial table for a calibration', async () => {
    await slotOnly('partial');
    const { store } = await syncStore();
    expect(store.records.flatMap((r) => r.filaments.map((f) => f.key))).toEqual(
      [cyan, '||magenta|pla'],
    );
    expect(lookupFit(store, cyan, P).state).toBe('estimate');
  });

  it("takes a fit's terms from its readings over the label it carries", async () => {
    await slotOnly('one-set');
    const texts = await readStoredTexts();
    const { fits } = slotFits(texts);
    const fit = fits.find((f) => f.optics.key === cyan)!;
    expect(fit.meta.shared?.ri).not.toBe(0.6);
    const block = {
      schema: 1,
      id: 'b',
      fittedAt: fit.meta.fittedAt,
      printer: P,
      fit: { family: 'v1' },
      start: { rback: 0.935, ri: 0.6, layer: 0.2, depth: 1.2 },
      fitted: [fit.optics],
    };
    expect(termsFromReadings([block as never], fit)).toMatchObject({
      rback: 0.935,
      ri: 0.6,
    });
  });
});

describe('damaged and refused storage', () => {
  it('skips a damaged part with its reason and leaves it as it is', async () => {
    await install('two-sets');
    mem.set(`${KEYS.calibrationSetPrefix}a`, '{nope');
    const m = slotFits(await readStoredTexts());
    expect(m.skipped.map((p) => p.where)).toEqual([
      `${KEYS.calibrationSetPrefix}a`,
    ]);
    // set b's table still gives its fits
    expect(m.fits).toHaveLength(3);
    expect(mem.get(`${KEYS.calibrationSetPrefix}a`)).toBe('{nope');
  });

  it('sets a damaged store text aside, a copy kept', async () => {
    await install('one-set');
    mem.set(KEYS.calibrations, '{nope');
    expect(updateStore((s) => s)).toBe(false);
    expect((await syncStore()).saved).toBe(true);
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
      const m = await syncStore();
      expect(m.saved).toBe(false);
      expect(lookupFit(m.store, cyan, P).state).toBe('calibrated');
      expect(mem.get(KEYS.calibrations)).toBe(stored);
    },
  );

  it('reports a full storage and keeps the stored slots for the session', async () => {
    await install('one-set');
    mem.delete(KEYS.calibrations);
    const s = globalThis.localStorage;
    const set = s.setItem.bind(s);
    s.setItem = () => {
      throw new Error('full');
    };
    try {
      const m = await syncStore();
      expect(m.saved).toBe(false);
      expect(mem.has(KEYS.calibrations)).toBe(false);
      expect(lookupFit(m.store, cyan, P).state).toBe('calibrated');
    } finally {
      s.setItem = set;
    }
    expect((await syncStore()).saved).toBe(true);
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
});
