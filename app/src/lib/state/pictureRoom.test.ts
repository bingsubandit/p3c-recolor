// A full browser store: the pictures of calibration photos make room for readings and calibrations, never the
// other way round (storage.ts idbWrite, calibration/pictureOrder.ts).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIdb } from '../../../tests/helpers/fakeIdb';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { pictureKey } from '../calibration/photos';
import '../calibration/pictureOrder';
import { addFits, emptyStore, type Fit } from '../calibration/records';
import {
  KEYS,
  askToKeepStorage,
  idbWrite,
  keepingStored,
  roomFor,
} from './storage';

const mem = installMemStorage();
const { stores } = installFakeIdb();

/** A store that holds `room` entries. */
let room = Infinity;
class Full extends Map<string, unknown> {
  override set(k: string, v: unknown): this {
    if (!this.has(k) && this.size >= room) throw new Error('quota');
    return super.set(k, v);
  }
}

const day = (d: number) => `2026-12-0${d}T12:00:00.000Z`;
const fit = (d: number, key: string, alb: number): Fit => ({
  meta: {
    fittedAt: day(d),
    printerModel: 'bambu-p3c',
    family: 'v1',
    source: 'calibration',
  },
  optics: { key, mut: [1, 1, 1], alb: [alb, alb, alb] },
  retired: false,
});

// day 1 is in use (filament a), day 2 was replaced by day 3 (filament b), day 4 is the calibration being written
const old1 = pictureKey(day(1), 'one', 1),
  replaced = pictureKey(day(2), 'two', 1),
  newest = pictureKey(day(3), 'three', 1);
let kv: Full;

beforeEach(() => {
  mem.clear();
  mem.set(
    KEYS.calibrations,
    JSON.stringify(
      addFits(emptyStore(), [
        fit(1, 'a', 0.1),
        fit(2, 'b', 0.2),
        fit(3, 'b', 0.3),
        fit(4, 'c', 0.4),
      ]),
    ),
  );
  kv = new Full();
  stores.set('kv', kv);
  room = Infinity;
  for (const k of [old1, replaced, newest]) kv.set(k, 'pixels');
  kv.set(`${KEYS.cachePrefix}x`, 'cache');
  room = kv.size;
});

const pictures = () =>
  [...kv.keys()].filter((k) => k.startsWith(KEYS.photoPrefix)).sort();

describe('a full store', () => {
  it('gives up the cache first, then pictures of replaced calibrations, then the oldest in use', async () => {
    expect(await idbWrite('kv', KEYS.readings, 'r')).toBe(true);
    expect(pictures()).toEqual([old1, replaced, newest]);
    expect(await idbWrite('kv', `${KEYS.calibrationTablePrefix}t`, 't')).toBe(
      true,
    );
    expect(pictures()).toEqual([old1, newest]);
    expect(await idbWrite('kv', `${KEYS.calibrationTablePrefix}u`, 'u')).toBe(
      true,
    );
    expect(pictures()).toEqual([newest]);
    expect(kv.get(KEYS.readings)).toBe('r');
  });

  it('gives up no picture while work in the background keeps what is stored', async () => {
    kv.delete(`${KEYS.cachePrefix}x`);
    room = kv.size;
    expect(await keepingStored(() => idbWrite('kv', KEYS.readings, 'r'))).toBe(
      false,
    );
    expect(pictures()).toEqual([old1, replaced, newest]);
    expect(await idbWrite('kv', KEYS.readings, 'r')).toBe(true);
    expect(pictures()).toEqual([old1, newest]);
  });

  it('says whether there is room, and leaves nothing behind', async () => {
    const before = [...kv.keys()];
    expect(await roomFor(10)).toBe(false);
    room = Infinity;
    expect(await roomFor(10)).toBe(true);
    expect([...kv.keys()]).toEqual(before);
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(await roomFor(10)).toBe(false);
    spy.mockRestore();
  });

  it('never gives up a picture in use, or anything else, for a new picture', async () => {
    room = Infinity;
    kv.set(KEYS.readings, 'r');
    kv.delete(`${KEYS.cachePrefix}x`);
    const next = pictureKey(day(4), 'four', 1);
    room = kv.size;
    expect(await idbWrite('kv', next, 'pixels')).toBe(true);
    expect(pictures()).toEqual([old1, newest, next]);
    expect(await idbWrite('kv', pictureKey(day(4), 'four', 2), 'pixels')).toBe(
      false,
    );
    expect(pictures()).toEqual([old1, newest, next]);
    expect(kv.get(KEYS.readings)).toBe('r');
  });

  it('keeps the pictures when a cache or the loaded model does not fit', async () => {
    kv.delete(`${KEYS.cachePrefix}x`);
    room = kv.size;
    for (const k of [`${KEYS.cachePrefix}y`, `${KEYS.slopeColumnsPrefix}1`])
      expect(await idbWrite('kv', k, 'x')).toBe(false);
    stores.set('blobs', new Full());
    room = 0;
    expect(await idbWrite('blobs', 'model', 'x')).toBe(false);
    expect(pictures()).toEqual([old1, replaced, newest]);
  });
});

describe('keeping the storage', () => {
  it('is asked of the browser once, and a refusal or a browser without it breaks nothing', async () => {
    const persist = vi.fn(() => Promise.reject(new Error('no')));
    vi.stubGlobal('navigator', {});
    askToKeepStorage();
    vi.stubGlobal('navigator', { storage: { persist } });
    askToKeepStorage();
    askToKeepStorage();
    await Promise.resolve();
    expect(persist).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
