// The cache of baked tables and converted fits: deleting it changes nothing but time.
import '../../../tests/legacyFiles';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const pool = vi.hoisted(() => ({ size: 1, made: 0 }));
vi.mock('../workers', async (orig) => ({
  ...(await orig<typeof import('../workers')>()),
  defaultWorkerCount: () => pool.size,
}));
// the conversion worker, on this thread; the later of two jobs answers first
vi.mock('./sharedTerms.worker?worker&inline', async () => {
  const { convertFit } = await import('./sharedTermsConvert');
  return {
    default: class {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      terminate() {}
      postMessage(job: Parameters<typeof convertFit>[0]) {
        setTimeout(
          () => this.onmessage!({ data: convertFit(job) }),
          Math.max(0, 40 - 10 * pool.made++),
        );
      }
    },
  };
});

import { installMemStorage } from '../../../tests/helpers/memStorage';
import { installFakeIdb } from '../../../tests/helpers/fakeIdb';
import { genericShared } from '../genericOptics';
import * as Sets from '../sets';
import * as Cal from './store';
import { PRESETS, recipePlanFor, type FilamentSet } from '../filaments';
import { cloneModel } from '../lightmodel/model';
import { KEYS, idbWrite } from '../state/storage';
import { cacheClear, cacheGet, cachePut } from './cache';
import {
  chooseTerms,
  clearConversions,
  prepareConversions,
  type TermsFit,
} from './sharedTerms';

installMemStorage();
const { stores, quota } = installFakeIdb();
const entries = () =>
  [...(stores.get('kv')?.keys() ?? [])].filter((k) =>
    String(k).startsWith(KEYS.cachePrefix),
  );
beforeEach(async () => {
  vi.stubGlobal('Worker', class {});
  quota.abortWrites = false;
  await cacheClear();
});

describe('converted fits', () => {
  const now = genericShared();
  const other = { ...now, rback: 0.935, ri: 0.6 };
  const fit = (a: number, terms: typeof now): TermsFit => ({
    optics: { mut: [2, 3, 5], alb: [a, 0.8, 0.89] },
    terms,
    own: false,
    at: 1,
  });
  const fits = [
    fit(0.6, now),
    fit(0.65, now),
    fit(0.5, other),
    fit(0.7, other),
  ];
  const run = async () => {
    clearConversions();
    pool.made = 0;
    await prepareConversions(fits);
    const workers = pool.made;
    return { text: JSON.stringify(chooseTerms(fits)), workers };
  };

  it('are the same from one worker, four workers and the cache', async () => {
    pool.size = 1;
    const one = await run();
    expect(one.workers).toBeGreaterThan(0);
    await vi.waitFor(() => expect(entries()).toHaveLength(one.workers));
    const cached = await run();
    expect(cached).toEqual({ text: one.text, workers: 0 });
    await cacheClear();
    pool.size = 4;
    expect(await run()).toEqual(one);
  }, 120_000);
});

describe('the cache', () => {
  it('returns what was put for these inputs only, and nothing once cleared', async () => {
    await cachePut('a', { n: 1 });
    expect(await cacheGet('a')).toEqual({ n: 1 });
    expect(await cacheGet('b')).toBeUndefined();
    await cacheClear();
    expect(await cacheGet('a')).toBeUndefined();
  });

  it('makes room for stored data', async () => {
    await cachePut('a', 1);
    const kv = stores.get('kv')!;
    const set = kv.set.bind(kv);
    kv.set = (k, v) => {
      if (entries().length)
        throw new DOMException('full', 'QuotaExceededError');
      return set(k, v);
    };
    try {
      expect(await idbWrite('kv', 'stored', 'x')).toBe(true);
    } finally {
      kv.set = set;
    }
    expect(await cacheGet('a')).toBeUndefined();
  });

  it('gives up quietly when the browser takes nothing', async () => {
    await cachePut('a', 1);
    quota.abortWrites = true;
    await cachePut('b', 2);
    expect(await cacheGet('b')).toBeUndefined();
  });
});

describe('baked tables', () => {
  const cmy = (): FilamentSet =>
    JSON.parse(
      JSON.stringify({ ...PRESETS.find((p) => p.id === 'cmy')!, id: 'iso-a' }),
    );

  it('are the same baked, from the cache, and baked again without it', async () => {
    vi.stubGlobal('Worker', undefined);
    await Sets.restoreSetup();
    await Sets.saveSet(cmy());
    const m = cloneModel(Cal.currentModel());
    for (const f of m.filaments) f.alb = [0.3, 0.5, 0.7];
    await Sets.recordFit(m);
    const all = recipePlanFor(cmy(), 3).specs;
    const opts = {
      specs: [1, 2, 3].map((n) => all.find((s) => s.comps.length === n)!),
      workers: 0,
    };
    const bake = async () => {
      await Cal.dropCalibration(Cal.getActiveKey());
      const t = performance.now();
      const built = await Sets.rebuildActiveTable(opts);
      return { text: JSON.stringify(built), ms: performance.now() - t };
    };
    const first = await bake();
    await vi.waitFor(() => expect(entries().length).toBeGreaterThan(0));
    expect((await bake()).text).toBe(first.text);
    await cacheClear();
    expect((await bake()).text).toBe(first.text);
  }, 180_000);
});
