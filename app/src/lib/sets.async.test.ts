// Asynchronous table/calibration results are committed only to the configuration that started them
// (release plan 0B-A). The bake is replaced by deferred promises the test settles by hand: no timers.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BuiltTable, FilamentSet } from './filaments';
import { PRESETS } from './filaments';

type Opts = { signal?: AbortSignal };
interface Pending {
  set: FilamentSet;
  signal?: AbortSignal;
  resolve: () => void;
  reject: (e: Error) => void;
}
const h = vi.hoisted(() => ({
  pending: [] as unknown[],
  realBuild: null as unknown as (s: unknown, o: object) => Promise<unknown>,
}));
const pending = h.pending as Pending[];

vi.mock('./filaments', async (orig) => {
  const m = await orig<typeof import('./filaments')>();
  h.realBuild = m.buildSetTable as never;
  return {
    ...m,
    buildSetTable: (set: FilamentSet, opts: Opts & object) =>
      new Promise<BuiltTable>((res, rej) => {
        pending.push({
          set,
          signal: opts.signal,
          // settles with a real (tiny) bake of the very set the request was started for
          resolve: () =>
            void h
              .realBuild(set, { photons: 100, workers: 0 })
              .then((b) => res(b as BuiltTable), rej),
          reject: rej,
        });
      }),
  };
});

import * as Sets from './sets';
import * as Cal from './calibration/store';
import { SET_CAL_PREFIX } from './sets';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};

const cmy = (id: string, n = 3): FilamentSet => {
  const s = PRESETS.find((p) => p.id === 'cmy')!;
  const c = JSON.parse(JSON.stringify(s)) as FilamentSet;
  return { ...c, id, filaments: c.filaments.slice(0, n) };
};
const flush = () => new Promise<void>((r) => queueMicrotask(r));
/** settle microtasks so a started rebuild has reached its bake */
async function started(n: number): Promise<Pending> {
  for (let i = 0; i < 50 && pending.length < n; i++) await flush();
  expect(pending.length).toBe(n);
  return pending[n - 1];
}
const nFil = () => Cal.currentCalibration()?.model.filaments.length;
const stored = (id: string) => mem.get(SET_CAL_PREFIX + id);
const reload = async () => {
  await Sets.restoreSetup();
};

beforeAll(() => {
  expect(PRESETS.find((p) => p.id === 'cmy')).toBeDefined();
});
afterEach(async () => {
  pending.length = 0;
  mem.clear();
  await Sets.resetSetupForTests();
});

describe('rebuildActiveTable commits only to the originating configuration', () => {
  it('A -> B: a two-filament result never lands under the three-filament key', async () => {
    await Sets.saveSet(cmy('two', 2));
    const first = Sets.rebuildActiveTable();
    const a = await started(1);
    const firstResult = first.then(
      () => 'ok',
      (e: Error) => e.name,
    );
    await Sets.saveSet(cmy('three', 3));
    expect(Cal.getActiveKey()).toBe(SET_CAL_PREFIX + 'three');
    expect(a.signal?.aborted).toBe(true); // obsolete work is cancelled
    a.resolve(); // ... and a late result is dropped even though the mock ignores the abort
    expect(await firstResult).toBe('StaleResultError');
    expect(Cal.currentCalibration()).toBeNull();
    expect(Cal.currentTable().recipes.length).toBeLessThan(231 + 1);
    expect(stored('two')).toBeUndefined();
    expect(stored('three')).toBeUndefined();
    await reload();
    expect(Sets.activeSet().id).toBe('three');
    expect(Cal.currentCalibration()).toBeNull();
    expect(stored('two')).toBeUndefined();
  });

  it('A -> B -> A: the request from the first visit to A is discarded, a new one commits', async () => {
    await Sets.saveSet(cmy('a', 2));
    const first = Sets.rebuildActiveTable();
    const firstResult = first.then(
      () => 'ok',
      (e: Error) => e.name,
    );
    const a1 = await started(1);
    await Sets.saveSet(cmy('b', 3));
    await Sets.saveSet(cmy('a', 2)); // back to A (same id, same content)
    expect(Sets.activeSet().id).toBe('a');
    a1.resolve();
    expect(await firstResult).toBe('StaleResultError');
    expect(Cal.currentCalibration()).toBeNull();
    expect(stored('a')).toBeUndefined();
    const second = Sets.rebuildActiveTable();
    const a2 = await started(2);
    a2.resolve();
    await second;
    expect(nFil()).toBe(2);
    expect(Cal.getActiveKey()).toBe(SET_CAL_PREFIX + 'a');
    await reload();
    expect(nFil()).toBe(2);
    expect(stored('b')).toBeUndefined();
  });

  it('an edit to the same set id discards the result of the old configuration', async () => {
    const s = cmy('x', 3);
    await Sets.saveSet(s);
    const r = Sets.rebuildActiveTable().then(
      () => 'ok',
      (e: Error) => e.name,
    );
    const old = await started(1);
    const edited = JSON.parse(JSON.stringify(s)) as FilamentSet;
    edited.filaments[0].hex = '#112233';
    edited.filaments[0].td = 7;
    await Sets.saveSet(edited);
    expect(old.signal?.aborted).toBe(true);
    old.resolve();
    expect(await r).toBe('StaleResultError');
    expect(Cal.currentCalibration()).toBeNull();
    expect(stored('x')).toBeUndefined();
    // the rebuild of the edited set does commit, and survives a reload
    const again = Sets.rebuildActiveTable();
    (await started(2)).resolve();
    await again;
    expect(stored('x')).toBeDefined();
    await reload();
    expect(Sets.activeSet().filaments[0].hex).toBe('#112233');
    expect(nFil()).toBe(3);
  });

  it('a reset while the bake runs discards its result', async () => {
    await Sets.saveSet(cmy('r', 3));
    const r = Sets.rebuildActiveTable().then(
      () => 'ok',
      (e: Error) => e.name,
    );
    const p = await started(1);
    await Cal.resetCalibration();
    expect(p.signal?.aborted).toBe(true);
    p.resolve();
    expect(await r).toBe('StaleResultError');
    expect(Cal.currentCalibration()).toBeNull();
    expect(stored('r')).toBeUndefined();
    await reload();
    expect(Cal.currentCalibration()).toBeNull();
  });

  it('a newer rebuild of the same configuration supersedes an older one finishing last', async () => {
    await Sets.saveSet(cmy('s', 3));
    const r1 = Sets.rebuildActiveTable().then(
      () => 'ok',
      (e: Error) => e.name,
    );
    const p1 = await started(1);
    const r2 = Sets.rebuildActiveTable();
    const p2 = await started(2);
    expect(p1.signal?.aborted).toBe(true);
    p2.resolve();
    await r2;
    const meta = Cal.currentCalibration()?.meta.fittedAt;
    p1.resolve();
    expect(await r1).toBe('StaleResultError');
    expect(Cal.currentCalibration()?.meta.fittedAt).toBe(meta);
  });

  it('a stale failure neither shows its error nor disturbs the current state', async () => {
    await Sets.saveSet(cmy('f2', 2));
    const old = Sets.rebuildActiveTable().then(
      () => 'ok',
      (e: Error) => `${e.name}:${e.message}`,
    );
    const p1 = await started(1);
    await Sets.saveSet(cmy('f3', 3));
    const cur = Sets.rebuildActiveTable();
    const p2 = await started(2);
    p1.reject(new Error('boom from the old request'));
    const msg = await old;
    expect(msg.startsWith('StaleResultError')).toBe(true);
    expect(msg).not.toContain('boom');
    p2.resolve();
    await cur;
    expect(nFil()).toBe(3);
    expect(stored('f2')).toBeUndefined();
    await reload();
    expect(nFil()).toBe(3);
  });

  it('a failure of the current request is still reported as its own error', async () => {
    await Sets.saveSet(cmy('g', 3));
    const r = Sets.rebuildActiveTable().then(
      () => 'ok',
      (e: Error) => e.message,
    );
    (await started(1)).reject(new Error('real failure'));
    expect(await r).toBe('real failure');
  });
});

describe('guarded writers', () => {
  it('applyCalibration with a stale context writes and persists nothing', async () => {
    await Sets.saveSet(cmy('p', 3));
    const ctx = Cal.captureContext();
    const r = Sets.rebuildActiveTable();
    (await started(1)).resolve();
    await r;
    const good = Cal.currentCalibration()!;
    await Sets.saveSet(cmy('q', 3));
    const before = mem.get(SET_CAL_PREFIX + 'p');
    expect(await Cal.applyCalibration(good, true, ctx)).toBe(false);
    expect(Cal.currentCalibration()).toBeNull();
    expect(mem.get(SET_CAL_PREFIX + 'q')).toBeUndefined();
    expect(mem.get(SET_CAL_PREFIX + 'p')).toBe(before);
  });

  it('a fit started for one set is refused after the set changed (recordFit)', async () => {
    await Sets.saveSet(cmy('m', 3));
    const t = Sets.captureTicket();
    await Sets.saveSet(cmy('n', 3));
    const r = Sets.rebuildActiveTable();
    (await started(1)).resolve();
    await r;
    await expect(
      Sets.recordFit(Cal.currentCalibration()!.model, [0], undefined, t),
    ).rejects.toBeInstanceOf(Sets.StaleResultError);
  });
});

describe('importing a calibration made for other filaments', () => {
  it('is matched filament by filament: one shared filament is enough, none or no recorded identity is refused', async () => {
    await Sets.saveSet(cmy('src', 3));
    const r = Sets.rebuildActiveTable();
    (await started(1)).resolve();
    await r;
    const cal = Cal.currentCalibration()!;
    expect(Sets.calibrationCompatibility(cal)).toEqual({ ok: true });
    // another set with the same number of filaments, one of them swapped: the other two still match
    const other = cmy('dst', 3);
    other.filaments[0] = {
      ...other.filaments[0],
      name: 'Other red',
      hex: '#FF0000',
    };
    await Sets.saveSet(other);
    const part = Sets.matchCalibration(cal);
    expect(part.ok && part.pairs.map((p) => p.slot)).toEqual([1, 2]);
    expect(part.ok && part.full).toBe(false);
    // a set sharing no filament with the file is refused
    const none = cmy('none', 3);
    none.filaments = none.filaments.map((f, i) => ({
      ...f,
      name: `Unrelated ${i}`,
    }));
    await Sets.saveSet(none);
    expect(Sets.calibrationCompatibility(cal).ok).toBe(false);
    // an older file without identity cannot be matched either
    const legacy = { ...cal, meta: { ...cal.meta, identity: undefined } };
    await Sets.saveSet(cmy('src', 3));
    expect(Sets.calibrationCompatibility(legacy).ok).toBe(false);
    // a different count of filaments no longer refuses: the shared ones are matched
    await Sets.saveSet(cmy('two', 2));
    expect(Sets.calibrationCompatibility(cal).ok).toBe(true);
  });
});
