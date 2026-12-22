import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Sets from './sets';
import { KEYS } from './state/storage';
import { installMemStorage } from '../../tests/helpers/memStorage';

const mem = installMemStorage({ enumerable: true });
const slot = (id: string) => KEYS.calibrationSetPrefix + id;
const file = (meta: object) => JSON.stringify({ meta, table: {} });
const setup = (ids: string[]) =>
  JSON.stringify({ sets: ids.map((id) => ({ id })) });

beforeEach(() => mem.clear());
afterEach(async () => {
  await Sets.resetSetupForTests();
});

describe('pruneOrphanTables', () => {
  it('removes the estimate table of a set that is not in the stored setup', () => {
    mem.set(KEYS.setup, setup(['kept']));
    mem.set(slot('kept'), file({ uncalibrated: true }));
    mem.set(slot('gone'), file({ uncalibrated: true }));
    Sets.pruneOrphanTables();
    expect([...mem.keys()].sort()).toEqual([KEYS.setup, slot('kept')].sort());
  });

  it('keeps calibrations, partial tables, unreadable slots and every other key', () => {
    mem.set(KEYS.setup, setup([]));
    mem.set(slot('fitted'), file({ fittedAt: 'x' }));
    mem.set(slot('partial'), file({ uncalibrated: true, partial: true }));
    mem.set(slot('junk'), 'not json');
    mem.set(KEYS.calibration, file({ uncalibrated: true }));
    mem.set(KEYS.library, '{}');
    mem.set(KEYS.userState, '{}');
    mem.set('p3c-recolor.unknown', 'x');
    const before = new Map(mem);
    Sets.pruneOrphanTables();
    expect(mem).toEqual(before);
  });

  it('does nothing when the setup is missing or does not parse', () => {
    mem.set(slot('gone'), file({ uncalibrated: true }));
    Sets.pruneOrphanTables();
    expect(mem.has(slot('gone'))).toBe(true);
    for (const bad of ['{oops', '{"sets":3}', '{"sets":[{"id":1}]}', 'null']) {
      mem.set(KEYS.setup, bad);
      Sets.pruneOrphanTables();
      expect(mem.has(slot('gone'))).toBe(true);
    }
  });

  it('does not throw when storage throws (quota or blocked)', () => {
    mem.set(KEYS.setup, setup([]));
    mem.set(slot('gone'), file({ uncalibrated: true }));
    const ls = globalThis.localStorage;
    const { removeItem, key } = ls;
    ls.removeItem = () => {
      throw new DOMException('quota', 'QuotaExceededError');
    };
    try {
      expect(() => Sets.pruneOrphanTables()).not.toThrow();
      expect(mem.has(slot('gone'))).toBe(true);
      ls.key = () => {
        throw new Error('blocked');
      };
      expect(() => Sets.pruneOrphanTables()).not.toThrow();
    } finally {
      ls.removeItem = removeItem;
      ls.key = key;
    }
  });

  it('runs at startup, before the setup is activated', async () => {
    mem.set(KEYS.setup, setup([]));
    mem.set(slot('gone'), file({ uncalibrated: true }));
    await Sets.restoreSetup();
    expect(mem.has(slot('gone'))).toBe(false);
  });
});
