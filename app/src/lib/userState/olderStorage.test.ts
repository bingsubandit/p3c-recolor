// Stored data of another version: the app says so once and deletes nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { emptyStore } from '../calibration/records';
import { KEYS, lsMem, lsWriteJSON, releaseOriginals } from '../state/storage';
import { setAsideOlderStorage } from './olderStorage';

const mem = installMemStorage({ enumerable: true });
beforeEach(() => {
  mem.clear();
  releaseOriginals();
});
afterEach(() => vi.restoreAllMocks());

const copies = (key: string) =>
  [...mem].filter(([k]) => k.startsWith(`${key}.damaged.`)).map(([, v]) => v);
const library =
  '{"version":2,"entries":{"a":{"fittedAt":"2026-12-01T00:00:00Z"}}}';
const setup = '{"v":2,"sets":[],"printers":[]}';
const userState =
  '{"app":"p3c-recolor","kind":"user-state","version":1,"calibrations":[{"id":"a","printerModel":"bambu-p3c","family":"v1","fittedAt":"x","filaments":[{"key":"k","mut":[1,1,1],"alb":[1,1,1]}],"setId":"s"}]}';

describe('stored data of another version', () => {
  it.each([
    ['a setup without a version', KEYS.setup, '{"sets":[]}', 'setup'],
    ['a setup of a newer version', KEYS.setup, '{"v":3}', 'setup'],
    ['an older session', KEYS.session, '{"v":3,"project":null}', 'other'],
    ['an older user state', KEYS.userState, userState, 'other'],
    ['corrections by slot', KEYS.corrections, '{"observed":{}}', 'other'],
    ['held corrections', KEYS.correctionsQuarantine, '{"a":1}', 'other'],
  ])('%s is kept as a copy and its key cleared', (_name, key, text, found) => {
    mem.set(key, text);
    expect(setAsideOlderStorage()).toBe(found);
    expect(mem.has(key)).toBe(false);
    expect(copies(key)).toEqual([text]);
    expect(setAsideOlderStorage()).toBeUndefined();
  });

  it('fits from before the one store are said once; the current setup stays', () => {
    mem.set(KEYS.library, library);
    mem.set(KEYS.setup, setup);
    expect(setAsideOlderStorage()).toBe('other');
    expect(mem.get(KEYS.library)).toBe(library);
    expect(mem.get(KEYS.setup)).toBe(setup);
    expect(setAsideOlderStorage()).toBeUndefined();
  });

  it.each([
    [KEYS.setup, '{"sets":["mine"]}'],
    [KEYS.session, '{"v":3,"project":null}'],
    [KEYS.userState, userState],
  ])(
    '%s is not written over while the browser takes no copy of it',
    (key, text) => {
      mem.set(key, text);
      vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });
      expect(setAsideOlderStorage()).toBeDefined();
      vi.restoreAllMocks();
      expect(lsMem()!.getItem(key)).toBeNull();
      expect(lsWriteJSON(key, { v: 'new' })).toBe(false);
      expect(lsMem()!.getItem(key)).toBe('{"v":"new"}');
      lsMem()!.removeItem(key);
      expect(mem.get(key)).toBe(text);
    },
  );

  it('today’s storage and an empty one are left alone', () => {
    expect(setAsideOlderStorage()).toBeUndefined();
    mem.set(KEYS.setup, setup);
    mem.set(KEYS.session, '{"v":5,"project":null}');
    mem.set(KEYS.library, library);
    mem.set(KEYS.calibrations, JSON.stringify(emptyStore()));
    const before = [...mem];
    expect(setAsideOlderStorage()).toBeUndefined();
    expect([...mem]).toEqual(before);
  });
});
