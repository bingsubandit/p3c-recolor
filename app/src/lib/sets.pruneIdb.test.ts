// The IndexedDB half of pruning: which stored tables of unknown sets go, and when nothing may be removed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIdb, removeFakeIdb } from '../../tests/helpers/fakeIdb';
import { installMemStorage } from '../../tests/helpers/memStorage';
import { KEYS } from './state/storage';

const mem = installMemStorage({ enumerable: true });
const slot = (id: string) => KEYS.calibrationSetPrefix + id;
const file = (meta: object) => JSON.stringify({ meta, table: {} });
const estimate = file({ uncalibrated: true });

/** The part of the Web Locks API the tab check uses; `others` shared holders stand for other tabs of the app. */
function fakeLocks(others: number) {
  let shared = others;
  return {
    request: (
      _name: string,
      opts: { mode?: 'shared'; ifAvailable?: boolean },
      job: (lock: object | null) => unknown,
    ) => {
      if (opts.mode === 'shared') shared++;
      return Promise.resolve(job(opts.ifAvailable && shared ? null : {}));
    },
  };
}
const withLocks = (locks: unknown) => vi.stubGlobal('navigator', { locks });

let kv: Map<string, unknown>;
let Sets: typeof import('./sets');
let Tabs: typeof import('./state/tabs');
/** A new page load over the same storage. */
const load = async () => {
  vi.resetModules();
  Sets = await import('./sets');
  Tabs = await import('./state/tabs');
};
const start = () => Tabs.atPageLoadIfOnlyTab(Sets.pruneOrphanIdbTables);

beforeEach(async () => {
  mem.clear();
  const { stores } = installFakeIdb();
  stores.set('kv', (kv = new Map()));
  stores.set('blobs', new Map());
  await load();
  mem.set(KEYS.setup, JSON.stringify({ sets: [{ id: 'kept' }] }));
  kv.set(slot('kept'), estimate);
  kv.set(slot('gone'), estimate);
});
afterEach(() => {
  removeFakeIdb();
  vi.unstubAllGlobals();
});

describe('pruning the tables in IndexedDB', () => {
  it('removes the estimate of a set nothing refers to and keeps the stored setup’s', async () => {
    withLocks(fakeLocks(0));
    await start();
    expect([...kv.keys()]).toEqual([slot('kept')]);
  });

  it('drops the computed slope colours of a deleted set with it', async () => {
    withLocks(fakeLocks(0));
    const cache = (id: string) => KEYS.slopeColumnsPrefix + slot(id);
    kv.set(cache('kept'), {});
    kv.set(cache('gone'), {});
    kv.set(KEYS.slopeColumnsPrefix + KEYS.calibration, {});
    await start();
    expect([...kv.keys()]).toEqual([
      slot('kept'),
      cache('kept'),
      KEYS.slopeColumnsPrefix + KEYS.calibration,
    ]);
  });

  it('keeps a set the stored user state names, as a loadout or by a calibration', async () => {
    withLocks(fakeLocks(0));
    mem.set(
      KEYS.userState,
      JSON.stringify({
        loadouts: [{ id: 'gone' }],
        calibrations: [{ setId: 'fit' }],
      }),
    );
    kv.set(slot('fit'), estimate);
    await start();
    expect([...kv.keys()]).toEqual([slot('kept'), slot('gone'), slot('fit')]);
  });

  it('keeps calibrations, partial tables, unreadable values and keys that are no set slot', async () => {
    withLocks(fakeLocks(0));
    kv.clear();
    kv.set(slot('fitted'), file({ fittedAt: 'x' }));
    kv.set(slot('partial'), file({ uncalibrated: true, partial: true }));
    kv.set(slot('junk'), 'not json');
    kv.set(KEYS.calibration, estimate);
    kv.set(KEYS.readings, '{}');
    const before = new Map(kv);
    await start();
    expect(kv).toEqual(before);
  });

  it('removes nothing when the setup or the user state does not read', async () => {
    for (const [key, text] of [
      [KEYS.setup, '{oops'],
      [KEYS.userState, '{oops'],
    ]) {
      await load();
      withLocks(fakeLocks(0));
      mem.set(key, text);
      await start();
      expect(kv.has(slot('gone'))).toBe(true);
      mem.set(KEYS.setup, JSON.stringify({ sets: [] }));
    }
  });

  it('removes nothing while another tab is open, or when tabs cannot be seen', async () => {
    withLocks(fakeLocks(1));
    await start();
    expect(kv.has(slot('gone'))).toBe(true);
    await load();
    withLocks(undefined);
    await start();
    expect(kv.has(slot('gone'))).toBe(true);
  });

  it('runs once per page load, so a set that undo can bring back later keeps its table', async () => {
    withLocks(fakeLocks(0));
    await start();
    mem.set(KEYS.setup, JSON.stringify({ sets: [] })); // deleted in this session
    await start();
    expect([...kv.keys()]).toEqual([slot('kept')]);
  });

  it('runs when the setup is restored at startup', async () => {
    withLocks(fakeLocks(0));
    await Sets.restoreSetup();
    await vi.waitFor(() => expect(kv.has(slot('gone'))).toBe(false));
  });
});
