// Stored data of an older version: the app opens clean, says so once and deletes nothing.
import { beforeEach, describe, expect, it } from 'vitest';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { emptyStore } from '../calibration/records';
import { KEYS } from '../state/storage';
import { setAsideOlderStorage } from './olderStorage';

const mem = installMemStorage({ enumerable: true });
beforeEach(() => mem.clear());

const copies = (key: string) =>
  [...mem].filter(([k]) => k.startsWith(`${key}.damaged.`)).map(([, v]) => v);
const library =
  '{"version":2,"entries":{"a":{"fittedAt":"2026-12-01T00:00:00Z"}}}';
const setup = '{"v":2,"sets":[],"printers":[]}';

describe('older stored data', () => {
  it.each([
    ['a setup without the current version', KEYS.setup, '{"sets":[]}'],
    ['an older session', KEYS.session, '{"v":3,"project":null}'],
    [
      'an older user state',
      KEYS.userState,
      '{"app":"p3c-recolor","kind":"user-state","version":1,"calibrations":[{"id":"a","printerModel":"bambu-p3c","family":"v1","fittedAt":"x","filaments":[{"key":"k","mut":[1,1,1],"alb":[1,1,1]}],"setId":"s"}]}',
    ],
  ])('%s is kept as a copy and its key cleared', (_name, key, text) => {
    mem.set(key, text);
    expect(setAsideOlderStorage()).toBe(true);
    expect(mem.has(key)).toBe(false);
    expect(copies(key)).toEqual([text]);
    expect(setAsideOlderStorage()).toBe(false);
  });

  it('fits from before the one store are left where they are, once', () => {
    mem.set(KEYS.library, library);
    mem.set(KEYS.setup, setup);
    expect(setAsideOlderStorage()).toBe(true);
    expect(mem.get(KEYS.library)).toBe(library);
    expect(copies(KEYS.setup)).toEqual([setup]);
    expect(setAsideOlderStorage()).toBe(false);
  });

  it('today’s storage and an empty one are left alone', () => {
    expect(setAsideOlderStorage()).toBe(false);
    mem.set(KEYS.setup, setup);
    mem.set(KEYS.session, '{"v":5,"project":null}');
    mem.set(KEYS.library, library);
    mem.set(KEYS.calibrations, JSON.stringify(emptyStore()));
    const before = [...mem];
    expect(setAsideOlderStorage()).toBe(false);
    expect([...mem]).toEqual(before);
  });
});
