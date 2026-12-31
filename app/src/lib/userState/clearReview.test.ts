// Review of redesign-clear: each test states what must hold; a failure is a finding.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIdb, removeFakeIdb } from '../../../tests/helpers/fakeIdb';
import { builtinModel } from '../../../tests/fixtures/historical/ownerFit';
import { fakeLocks } from '../../../tests/helpers/fakeLocks';
import { KEYS } from '../state/storage';

const LIB = KEYS.library;
const local = new Map<string, string>();
let kv: Map<string, unknown>;
let afterRemove: ((k: string) => void) | null = null;
let quota = Infinity; // characters localStorage takes
let idbFull = false;
let idbReadFails = false;
let onIdbSet: ((k: string) => void) | null = null;
class Kv extends Map<string, unknown> {
  override get(k: string) {
    if (idbReadFails && k.includes('cleared-setup.v1.'))
      throw new Error('read');
    return super.get(k);
  }
  override set(k: string, v: unknown) {
    if (idbFull) throw new Error('quota');
    super.set(k, v);
    onIdbSet?.(k);
    return this;
  }
}
const used = () => [...local].reduce((n, [k, v]) => n + k.length + v.length, 0);
(globalThis as any).localStorage = {
  getItem: (k: string) => local.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (
      used() -
        (local.has(k) ? k.length + local.get(k)!.length : 0) +
        k.length +
        v.length >
      quota
    )
      throw new Error('QuotaExceeded');
    local.set(k, v);
  },
  removeItem: (k: string) => {
    local.delete(k);
    afterRemove?.(k);
  },
  key: (i: number) => [...local.keys()][i] ?? null,
  get length() {
    return local.size;
  },
};
const load = async () => {
  vi.resetModules();
  return import('./clear');
};
async function tab() {
  vi.resetModules();
  const Sets = await import('../sets');
  const Clear = await import('./clear');
  await Sets.restoreSetup();
  return { Sets, Clear };
}
beforeEach(() => {
  local.clear();
  quota = Infinity;
  idbFull = false;
  idbReadFails = false;
  afterRemove = null;
  onIdbSet = null;
  vi.stubGlobal('navigator', { locks: fakeLocks() });
  const { stores } = installFakeIdb();
  stores.set('kv', (kv = new Kv()));
  stores.set('blobs', new Map());
});
afterEach(() => removeFakeIdb());
const SETUP =
  '{"v":2,"printers":[],"sets":[{"id":"mine","name":"Mine","filaments":[{"slot":1,"name":"A","hex":"#123456"}]}],"printerId":"bambu-p3c","setId":"mine"}';
const seed = () => {
  local.set(KEYS.setup, SETUP);
  local.set(LIB, '{"version":2,"entries":{"OLD":{}}}');
  local.set(KEYS.printedCards, '["old"]');
};
/** anywhere the app can still reach the old fits: in place, or through Restore */
const reachable = async (C: any, text: string) =>
  [...local.values()].some((v) => v.includes(text)) ||
  JSON.stringify((await C.backup()) ?? '').includes(text);

describe('R1 a fit recorded by another tab while a clear runs', () => {
  it('the earlier calibrations are still there or restorable', async () => {
    const a = await tab();
    await a.Sets.editActiveSet((fs) =>
      fs.map((f, i) => (i === 4 ? { ...f, name: 'Ivory' } : f)),
    );
    await a.Sets.recordFit(builtinModel(), undefined, undefined, undefined, {
      fittedAt: '2026-01-01T00:00:00.000Z',
    });
    kv.set(KEYS.readings, '{"blocks":[1]}');
    const b = await tab(); // second tab, its calibration finishes just after the library was removed
    afterRemove = (k) => {
      if (k === LIB) {
        afterRemove = null;
        setTimeout(() => void b.Sets.recordFit(builtinModel(), [0]), 0);
      }
    };
    const err = await a.Clear.clearSetup().then(
      () => null,
      (e) => e,
    );
    await new Promise((r) => setTimeout(r, 50));
    console.log(
      'R1 clear:',
      err?.reason,
      err?.message,
      '| old fits in place:',
      local.get(LIB)?.includes('2026-01-01'),
      '| backup:',
      !!(await a.Clear.backup()),
    );
    expect(await reachable(a.Clear, '2026-01-01')).toBe(true);
  }, 60000);
});

describe('R2 an interrupted clear, then another open tab (or the dialog after a failed recovery)', () => {
  const interrupt = async () => {
    seed();
    const C = await load();
    kv.set(KEYS.readings, '{"blocks":[1]}');
    // the tab dies after the library was removed: freeze the state as it is then
    let froze: [Map<string, string>, Map<string, unknown>] | null = null;
    afterRemove = (k) => {
      if (k === LIB) froze = [new Map(local), new Map(kv)];
    };
    await C.clearSetup();
    afterRemove = null;
    local.clear();
    froze![0].forEach((v, k) => local.set(k, v));
    kv.clear();
    froze![1].forEach((v, k) => kv.set(k, v));
    expect(local.has(LIB)).toBe(false);
  };
  it('control: recover alone puts it back', async () => {
    await interrupt();
    const C = await load();
    await C.recover();
    expect(local.get(LIB)).toContain('OLD');
  });
  it('opening the Clear dialog (canCopy) does not overwrite the only copy', async () => {
    await interrupt();
    const C = await load();
    await C.readiness();
    await (await load()).recover();
    expect(await reachable(C, 'OLD')).toBe(true);
  });
  it('one failed read of the copy at the start does not give up on it', async () => {
    await interrupt();
    let C = await load();
    idbReadFails = true;
    await C.recover();
    idbReadFails = false;
    C = await load();
    await C.recover();
    expect(await reachable(C, 'OLD')).toBe(true);
  });
  it('a fit made in another tab before the next start does not displace the old ones', async () => {
    await interrupt();
    local.set(LIB, '{"version":2,"entries":{"NEW":{}}}');
    const C = await load();
    await C.recover();
    expect(await reachable(C, 'OLD')).toBe(true);
  });
});

describe('R3 a clear without room for a copy', () => {
  it('removes nothing', async () => {
    seed();
    const C = await load();
    await C.clearSetup();
    local.set(KEYS.setup, SETUP);
    local.set(LIB, '{"version":2,"entries":{"SECOND":{}}}');
    idbFull = true;
    expect(await C.readiness()).toBe('no-copy');
    await expect(C.clearSetup()).rejects.toThrow();
    idbFull = false;
    expect(local.get(LIB)).toContain('SECOND');
  });
});

describe('R4 restore with localStorage nearly full', () => {
  it('a new setup and the old one that each fit can still be swapped', async () => {
    quota = 5_000_000;
    seed();
    local.set(KEYS.calibrationSetPrefix + 'mine', 'x'.repeat(3_000_000));
    const C = await load();
    await C.clearSetup();
    local.set(KEYS.calibrationSetPrefix + 'other', 'y'.repeat(3_000_000));
    await expect(C.restoreCleared()).resolves.toBe(true);
  });
});

describe('R5 a fit recorded by another tab while a restore runs', () => {
  it('is kept in place or in the kept copy', async () => {
    seed();
    const C = await load();
    await C.clearSetup();
    local.set(LIB, '{"version":2,"entries":{"NEWER":{}}}');
    onIdbSet = (k) => {
      if (/v1\.[ab]$/.test(k)) {
        onIdbSet = null;
        local.set(LIB, '{"version":2,"entries":{"NEWER":{},"FRESHFIT":{}}}');
      }
    };
    await C.restoreCleared().catch(() => {});
    expect(await reachable(C, 'FRESHFIT')).toBe(true);
  });
});

describe('R6 the file that is the only copy', () => {
  it('an unreadable or unmapped record is reported, not dropped, when the file replaces the copy', async () => {
    seed();
    local.set(LIB, '{"version":2,"entries":{"OLD":{}}'); // cut off
    vi.resetModules();
    const F = await import('./file');
    // the file format cannot carry what cannot be read: saving says so
    expect(await F.unreadRecords()).toBeGreaterThan(0);
  });
});
