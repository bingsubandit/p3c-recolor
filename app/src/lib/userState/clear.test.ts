// Clearing the setup deletes user data: every record must come back byte for byte, and no interruption, full
// storage or other tab may lose one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIdb, removeFakeIdb } from '../../../tests/helpers/fakeIdb';
import { fakeLocks } from '../../../tests/helpers/fakeLocks';
import { KEYS } from '../state/storage';

// ---- storage that can be told to die ------------------------------------------------------------------------

/** Writes left before the storage stops taking any (a tab that is closed); null = never. */
let budget: number | null = null;
let fullIdb = false;
/** Run once, before the next removal from localStorage. */
let beforeRemove: (() => void) | null = null;
const spend = () => {
  if (budget === null) return;
  if (budget <= 0) throw new Error('gone');
  budget--;
};

class Records extends Map<string, unknown> {
  override set(k: string, v: unknown): this {
    if (fullIdb) throw new Error('quota');
    spend();
    return super.set(k, v);
  }
  override delete(k: string): boolean {
    spend();
    return super.delete(k);
  }
}

const local = new Map<string, string>();
let kv: Records;
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => local.get(k) ?? null,
    setItem: (k: string, v: string) => {
      spend();
      local.set(k, v);
    },
    removeItem: (k: string) => {
      const hook = beforeRemove;
      beforeRemove = null;
      hook?.();
      spend();
      local.delete(k);
    },
    key: (i: number) => [...local.keys()][i] ?? null,
    get length() {
      return local.size;
    },
  },
});

type Clear = typeof import('./clear');
let Clear: Clear;
/** A new page load over the same storage. */
const load = async () => {
  vi.resetModules();
  Clear = await import('./clear');
};

// ---- records of every kind, spaced oddly so that only a byte-for-byte copy equals them ------------------------

const slot = KEYS.calibrationSetPrefix + 'mine';
const big = KEYS.calibrationSetPrefix + 'big';
const SEEDED: [string, string][] = [
  [
    KEYS.setup,
    '{"v":2,"printers":[{"id":"p1","name":"Own","template":{}}], "sets":[{"id":"mine","name":"Mine","filaments":[{"slot":1,"name":"A","hex":"#123456"}]},{"id":"big","name":"Big","filaments":[]}],"printerId":"p1","setId":"mine"}',
  ],
  [
    KEYS.calibrations,
    '{ "version":1,"records":[],"retired":[],"aliases":{},"tables":[],"aside":[{"id":"x"}]}',
  ],
  [KEYS.correctionsBySet, '{"version":2,"sets":{ }}'],
  [KEYS.correctionsQuarantine, '{"version":1,"observed":{ }}'],
  [KEYS.corrections, '{"observed": {}}'],
  [KEYS.printedCards, '[ ]'],
  [KEYS.printedSwatches, '[  ]'],
  [KEYS.savedFile, '{"at":"2026-12-20T00:00:00Z","hash":"h"}'],
  [KEYS.calibration, 'starter table  '],
  [slot, 'own table\n'],
  [KEYS.userState, '{"derived":true}'],
];
const KEPT: [string, string][] = [
  [KEYS.session, '{"v":3, "project":null}'],
  [KEYS.viewerLight, '{"preset":"x"}'],
  // a key an earlier version wrote: nothing of the setup, so it is left alone
  ['p3c-recolor.guide', 'done'],
  ['someone-else', 'theirs'],
];

function seed() {
  for (const [k, v] of [...SEEDED, ...KEPT]) local.set(k, v);
  Map.prototype.set.call(kv, big, 'a table too large for localStorage');
  Map.prototype.set.call(kv, KEYS.readings, '{"blocks": [1]}');
}

/** Every record of the setup as it is stored (the clear's own records and the stamp aside). */
const stored = () =>
  JSON.stringify([
    [...local].filter(([k]) => k !== KEYS.userState).sort(),
    [...kv].filter(([k]) => !k.startsWith('p3c-recolor.cleared-setup')).sort(),
  ]);

beforeEach(async () => {
  local.clear();
  budget = null;
  fullIdb = false;
  beforeRemove = null;
  vi.stubGlobal('navigator', { locks: fakeLocks() });
  const { stores } = installFakeIdb();
  stores.set('kv', (kv = new Records()));
  stores.set('blobs', new Map());
  seed();
  await load();
});
afterEach(() => removeFakeIdb());

const expectCleared = () => {
  expect(JSON.parse(local.get(KEYS.setup)!)).toMatchObject({
    printers: [],
    sets: [],
  });
  expect([...local.keys()].sort()).toEqual(
    [KEYS.setup, ...KEPT.map(([k]) => k)].sort(),
  );
  expect(
    [...kv.keys()].filter((k) => !k.startsWith('p3c-recolor.cleared-setup')),
  ).toEqual([]);
};

describe('clearing the setup', () => {
  it('removes every record of it and nothing else, and undo gives back the same bytes', async () => {
    const before = stored();
    expect(await Clear.clearSetup()).toBe(true);
    expectCleared();
    for (const [k, v] of KEPT) expect(local.get(k)).toBe(v);
    expect(await Clear.restoreCleared()).toBe(true);
    expect(stored()).toBe(before);
    expect(local.get(KEYS.userState)).toBe('{"derived":true}');
  });

  it('keeps the pictures of photos while the backup can bring their readings back, then deletes them', async () => {
    const picture = (block: string) =>
      `${KEYS.photoPrefix}2026-12-20T00:00:00.000Z|${block}|1`;
    Map.prototype.set.call(kv, KEYS.readings, '{"blocks":[{"id":"old"}]}');
    Map.prototype.set.call(kv, picture('old'), 'pixels');
    await Clear.clearSetup();
    expect(kv.get(picture('old'))).toBe('pixels');
    await Clear.restoreCleared();
    expect(kv.get(picture('old'))).toBe('pixels');
    // cleared again, then other work: the next clear replaces the backup that named the old block
    await Clear.clearSetup();
    expect(kv.get(picture('old'))).toBe('pixels');
    Map.prototype.set.call(kv, KEYS.readings, '{"blocks":[{"id":"new"}]}');
    Map.prototype.set.call(kv, picture('new'), 'pixels');
    await Clear.clearSetup();
    expect(kv.has(picture('old'))).toBe(false);
    expect(kv.get(picture('new'))).toBe('pixels');
  });

  it.each([
    ['a setup without a version', KEYS.setup, '{"sets":[{"id":"x"}]}'],
    ['fits from before the one store', KEYS.library, '{"a":{"fittedAt":1}}'],
  ])('refuses a backup with %s and changes nothing', async (_n, key, text) => {
    local.clear();
    kv.clear();
    local.set(key, text);
    await Clear.clearSetup();
    const cleared = stored();
    await expect(Clear.restoreCleared()).rejects.toMatchObject({
      reason: 'version',
    });
    expect(stored()).toBe(cleared);
    expect((await Clear.backup())?.ls[key]).toBe(text);
  });

  it('can be restored after a reload', async () => {
    const before = stored();
    await Clear.clearSetup();
    await load();
    expect(await Clear.recover()).toBe('none');
    expect((await Clear.backup())?.ls[KEYS.setup]).toBe(SEEDED[0][1]);
    expect(await Clear.restoreCleared()).toBe(true);
    expect(stored()).toBe(before);
  });

  it('a second clear with nothing of the user’s keeps the first copy', async () => {
    const before = stored();
    await Clear.clearSetup();
    expect(await Clear.clearSetup()).toBe(false);
    await Clear.restoreCleared();
    expect(stored()).toBe(before);
  });

  it('restoring over newer work keeps that work as the next copy', async () => {
    const before = stored();
    await Clear.clearSetup();
    local.set(KEYS.printedCards, '["new"]');
    const newer = stored();
    await Clear.restoreCleared();
    expect(stored()).toBe(before);
    await Clear.restoreCleared();
    expect(stored()).toBe(newer);
  });

  it.each([
    ['full', () => void (fullIdb = true)],
    ['missing', () => removeFakeIdb()],
  ])(
    'does not remove anything when the copy cannot be stored (IndexedDB %s)',
    async (_name, block) => {
      block();
      const before = [...local];
      expect(await Clear.readiness()).toBe('no-copy');
      await expect(Clear.clearSetup()).rejects.toMatchObject({
        reason: 'no-copy',
      });
      expect([...local]).toEqual(before);
    },
  );

  it('without Web Locks other tabs cannot be seen, and nothing is cleared', async () => {
    vi.stubGlobal('navigator', {});
    const before = stored();
    expect(await Clear.readiness()).toBe('unsupported');
    await expect(Clear.clearSetup()).rejects.toMatchObject({ reason: 'tabs' });
    expect(stored()).toBe(before);
  });

  it('a record written during it stays, and the earlier setup stays restorable', async () => {
    const before = stored();
    beforeRemove = () => local.set(KEYS.library, '{"newer":true}');
    await expect(Clear.clearSetup()).rejects.toMatchObject({ reason: 'kept' });
    expect(local.get(KEYS.library)).toBe('{"newer":true}');
    expect(await Clear.restoreCleared()).toBe(true);
    expect(stored()).toBe(before);
  });

  it('interrupted after any write, the next start finds the old setup whole or the cleared one with its copy', async () => {
    const before = stored();
    let finished = false;
    for (let writes = 0; !finished; writes++) {
      local.clear();
      kv.clear();
      seed();
      await load();
      budget = writes;
      finished = await Clear.clearSetup().then(
        () => budget! > 0,
        () => false,
      );
      budget = null;
      await load();
      await Clear.recover();
      if (stored() === before) continue;
      expectCleared();
      expect(await Clear.restoreCleared()).toBe(true);
      expect(stored(), `interrupted after ${writes} writes`).toBe(before);
    }
  });

  it.each([false, true])(
    'a restore interrupted after any write loses neither setup (newer work: %s)',
    async (newer) => {
      const before = stored();
      let finished = false;
      for (let writes = 0; !finished; writes++) {
        local.clear();
        kv.clear();
        seed();
        await load();
        await Clear.clearSetup();
        if (newer) local.set(KEYS.printedCards, '["new"]');
        const made = stored();
        budget = writes;
        finished = await Clear.restoreCleared().then(
          () => budget! > 0,
          () => false,
        );
        budget = null;
        await load();
        await Clear.recover();
        const now = stored();
        expect([before, made], `after ${writes} writes`).toContain(now);
        if (now === made) {
          await Clear.restoreCleared();
          expect(stored()).toBe(before);
        }
        if (newer) {
          await Clear.restoreCleared();
          expect(stored(), `after ${writes} writes`).toBe(made);
        }
      }
    },
  );
});

describe('what the dialog lists', () => {
  it('counts what goes', async () => {
    const v = Clear.inventory(await Clear.snapshot());
    // the two added sets
    expect(v).toMatchObject({ sets: 2, addedPrinters: 1, kept: true });
  });
});

describe('the keys of the app', () => {
  it('are each either cleared or kept', () => {
    for (const key of Object.values(KEYS))
      expect(
        [Clear.CLEARED, Clear.KEPT].filter((l) => l.includes(key)),
        key,
      ).toHaveLength(1);
  });
});
