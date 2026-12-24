// A calibration table that cannot be stored is reported, stays usable in this session, and takes nothing with it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIdb } from '../../../tests/helpers/fakeIdb';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { KEYS } from '../state/storage';

const mem = installMemStorage({ enumerable: true });
const setSlot = KEYS.calibrationSetPrefix + 'a';

let S: typeof import('../state/storage');
let Cal: typeof import('./store');
let idb: ReturnType<typeof installFakeIdb>;
/** A table too large for localStorage, so it goes to IndexedDB. */
const big = (meta: object) =>
  JSON.stringify({ meta, pad: 'x'.repeat(Cal.LOCALSTORAGE_LIMIT) });

beforeEach(async () => {
  mem.clear();
  idb = installFakeIdb();
  vi.resetModules();
  S = await import('../state/storage');
  Cal = await import('./store');
});

describe('a calibration table IndexedDB aborts', () => {
  it('is reported by what a reload loses, and the older stored copy stays', async () => {
    const seen = vi.fn();
    S.subscribeStorageFailure(seen);
    mem.set(setSlot, 'older');
    idb.quota.abortWrites = true;
    const text = big({ fittedAt: 'x' });
    await Cal.storeSlotText(setSlot, text);
    expect(S.storageNotice()).toBe('set-table');
    await Cal.storeSlotText(KEYS.calibration, text);
    expect(S.storageNotice()).toBe('builtin-table');
    expect(seen).toHaveBeenCalledTimes(2);
    expect(S.storageFailed()).toBe(false);
    expect(mem.get(setSlot)).toBe('older');
    // this session, and the setup file made from it, still read the new table
    expect(S.lsMem()?.getItem(setSlot)).toBe(text);

    idb.quota.abortWrites = false;
    await Cal.storeSlotText(KEYS.calibration, text);
    await Cal.storeSlotText(setSlot, text);
    expect(S.storageNotice()).toBeNull();
    expect(mem.has(setSlot)).toBe(false);
  });

  it('of plate v3 is not promised back: the rebuild on load bakes v1 optics', async () => {
    idb.quota.abortWrites = true;
    await Cal.storeSlotText(
      setSlot,
      JSON.stringify({ version: 2, meta: {}, pad: 'x'.repeat(5_000_000) }),
    );
    expect(S.storageNotice()).toBe('builtin-table');
  });

  it('says nothing about an estimate, which the next load bakes again', async () => {
    idb.quota.abortWrites = true;
    for (const meta of [{ uncalibrated: true }, { estimateKey: 'k' }])
      await Cal.storeSlotText(setSlot, big(meta));
    expect(S.storageNotice()).toBeNull();
  });

  it('is forgotten when the slot is removed', async () => {
    idb.quota.abortWrites = true;
    await Cal.storeSlotText(setSlot, big({ fittedAt: 'x' }));
    await Cal.dropCalibration(setSlot);
    expect(S.storageNotice()).toBeNull();
  });

  it('for the model files is reported as a storage failure', async () => {
    idb.quota.abortWrites = true;
    expect(await S.idbPut('blobs', 'project-files', [])).toBe(false);
    expect(S.storageNotice()).toBe('all');
  });
});

describe('a calibration table localStorage refuses', () => {
  it('leaves the copy in IndexedDB alone when IndexedDB refuses too', async () => {
    idb.quota.abortWrites = true;
    idb.stores.set('kv', new Map([[setSlot, 'older']]));
    idb.stores.set('blobs', new Map());
    const ls = globalThis.localStorage;
    const { setItem } = ls;
    ls.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    try {
      await Cal.storeSlotText(setSlot, '{}');
    } finally {
      ls.setItem = setItem;
    }
    expect(S.storageNotice()).toBe('set-table');
    // the library, setup and the rest failing as well: the general notice
    S.reportStorageFailure();
    expect(S.storageNotice()).toBe('all');
    expect(idb.stores.get('kv')!.get(setSlot)).toBe('older');
  });
});
