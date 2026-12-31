import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIdb, removeFakeIdb } from '../../../tests/helpers/fakeIdb';
import { fakeLocks } from '../../../tests/helpers/fakeLocks';
import { KEYS } from '../state/storage';
const local = new Map<string, string>();
let kv: Map<string, unknown>;
let n = 0;
let at = -1;
let act: (() => void) | null = null;
const tick = () => {
  if (n++ === at) act?.();
};
class Kv extends Map<string, unknown> {
  override get(k: string) {
    tick();
    return super.get(k);
  }
  override set(k: string, v: unknown) {
    tick();
    return super.set(k, v);
  }
  override delete(k: string) {
    tick();
    return super.delete(k);
  }
}
(globalThis as any).localStorage = {
  getItem: (k: string) => local.get(k) ?? null,
  setItem: (k: string, v: string) => {
    tick();
    local.set(k, v);
  },
  removeItem: (k: string) => {
    tick();
    local.delete(k);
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
beforeEach(() => {
  local.clear();
  at = -1;
  n = 0;
  act = null;
  vi.stubGlobal('navigator', { locks: fakeLocks() });
  const { stores } = installFakeIdb();
  stores.set('kv', (kv = new Kv()));
  stores.set('blobs', new Map());
});
afterEach(() => removeFakeIdb());
const put = (tag: string) => {
  local.set(
    KEYS.setup,
    `{"v":2,"printers":[],"sets":[{"id":"${tag}","name":"${tag}","filaments":[]}]}`,
  );
  local.set(KEYS.library, `{"version":2,"entries":{"${tag}lib":{}}}`);
  local.set(KEYS.printedCards, `["${tag}card"]`);
  Map.prototype.set.call(kv, KEYS.calibrationSetPrefix + tag, `${tag}big`);
  Map.prototype.set.call(kv, KEYS.readings, `{"blocks":["${tag}read"]}`);
};
const TAGS = (t: string) => ['lib', 'card', 'big', 'read'].map((x) => t + x);
const reach = async (C: any) =>
  JSON.stringify([...local]) +
  JSON.stringify([...kv].filter(([k]) => !k.includes('cleared-setup'))) +
  JSON.stringify((await C.backup()) ?? '');
const foreign: [string, () => void][] = [
  [
    'write',
    () => {
      const j = JSON.parse(
        local.get(KEYS.library) ?? '{"version":2,"entries":{}}',
      );
      j.entries.NEWFIT = {};
      local.set(KEYS.library, JSON.stringify(j));
    },
  ],
  [
    'error',
    () => {
      throw new Error('transient');
    },
  ],
  // the same write by a tab of this version: it joins the tabs first, so it waits for a change under way
  [
    'locked write',
    () => {
      locked = navigator.locks.request(
        'p3c-recolor.tab',
        { mode: 'shared' },
        () => foreign[0][1](),
      );
    },
  ],
];
let locked: Promise<unknown> | null = null;
// A tab on the version before the tab lock writes without it. localStorage has no compare-and-swap, so at the one step
// where that write lands between the last comparison of a record and its removal or replacement, it is lost.
const UNLOCKED_LOSSES: Record<string, string[]> = {
  clear: ['step 14 ok/none: NEWFIT'],
  restore: ['step 15 ok/none: NEWFIT', 'step 26 ok/none: NEWFIT'],
};
describe.each(foreign)('one %s at any step', (kind, doIt) => {
  it.each(['clear', 'restore'])(
    '%s loses nothing',
    async (op) => {
      const bad: string[] = [];
      let steps = 1e9;
      for (let i = 0; i < steps; i++) {
        local.clear();
        Map.prototype.clear.call(kv);
        at = -1;
        put('A');
        let C = await load();
        const need = [...TAGS('A')];
        if (op === 'restore') {
          await C.clearSetup();
          put('B');
          need.push(...TAGS('B'));
        }
        n = 0;
        at = i;
        locked = null;
        act = () => {
          act = null;
          doIt();
        };
        const r = await (op === 'clear'
          ? C.clearSetup()
          : C.restoreCleared()
        ).then(
          () => 'ok',
          (e: any) => e.reason ?? String(e),
        );
        const ran = act === null;
        if (!ran) steps = i;
        at = -1;
        await locked;
        if (kind !== 'error' && ran) need.push('NEWFIT');
        C = await load();
        const rep = await C.recover();
        const have = await reach(C);
        const lost = need.filter((t) => !have.includes(t));
        if (lost.length) bad.push(`step ${i} ${r}/${rep}: ${lost}`);
      }
      console.log(
        kind,
        op,
        'steps',
        steps,
        'bad',
        bad.length,
        bad.slice(0, 40),
      );
      expect(bad).toEqual(kind === 'write' ? UNLOCKED_LOSSES[op] : []);
    },
    120000,
  );
});
describe('tabs', () => {
  it('the tab that loses a simultaneous try does not go on while the other works', async () => {
    vi.resetModules();
    const a = await import('../state/tabs');
    vi.resetModules();
    const b = await import('../state/tabs');
    await a.joinTabs();
    await b.joinTabs();
    const log: string[] = [];
    const work =
      (t: string) =>
      async () => {
        log.push(t + ' starts');
        await new Promise((r) => setTimeout(r, 30));
        log.push(t + ' ends');
      };
    await Promise.all([
      a.asOnlyTab(work('a')).then((r) => log.push('a back ' + !!r)),
      b.asOnlyTab(work('b')).then((r) => log.push('b back ' + !!r)),
    ]);
    console.log('TABS', log);
    const s = log.findIndex((x) => x.endsWith('starts'));
    const lose = log.findIndex((x) => x.endsWith('back false'));
    const e = log.findIndex((x) => x.endsWith('ends'));
    expect(s < 0 || lose > e || lose < 0).toBe(true);
  });
});
describe('an interrupted change, work done before it is repaired', () => {
  it.each(['clear', 'restore'])(
    '%s: old and new fits are both reachable',
    async (op) => {
      const bad: string[] = [];
      for (let i = 0; i < 40; i++) {
        local.clear();
        Map.prototype.clear.call(kv);
        at = -1;
        put('A');
        let C = await load();
        const need = [...TAGS('A'), 'NEWFIT'];
        if (op === 'restore') {
          await C.clearSetup();
          put('B');
          need.push(...TAGS('B'));
        }
        let shot: any = null;
        n = 0;
        at = i;
        act = () => {
          act = null;
          shot = [new Map(local), new Map(kv)];
        };
        await (op === 'clear' ? C.clearSetup() : C.restoreCleared());
        at = -1;
        if (!shot) break;
        local.clear();
        shot[0].forEach((v: string, k: string) => local.set(k, v));
        Map.prototype.clear.call(kv);
        shot[1].forEach((v: unknown, k: string) =>
          Map.prototype.set.call(kv, k, v),
        );
        vi.stubGlobal('navigator', { locks: fakeLocks() });
        const other = await (async () => {
          vi.resetModules();
          return import('../state/tabs');
        })();
        await other.joinTabs();
        C = await load();
        const r1 = await C.recover();
        foreign[0][1](); // two tabs open: not repaired; a calibration is saved
        vi.stubGlobal('navigator', { locks: fakeLocks() });
        C = await load();
        const r2 = await C.recover();
        const have = await reach(C);
        const lost = need.filter((t) => !have.includes(t));
        if (lost.length) bad.push(`step ${i} ${r1}/${r2}: ${lost}`);
      }
      console.log('INTERRUPTED', op, bad.length, bad.join(' ; '));
      expect(bad).toEqual([]);
    },
    120000,
  );
});
