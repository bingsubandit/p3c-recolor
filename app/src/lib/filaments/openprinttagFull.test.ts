import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isHex } from '../filaments';
import {
  expand,
  fullListUrl,
  loadFullOpenPrintTag,
  loadOpenPrintTag,
  OPENPRINTTAG_META,
  resetFullOpenPrintTag,
  searchFilaments,
} from './openprinttag';

const fullPath = new URL(
  '../../../public/openprinttag-full.json',
  import.meta.url,
);
const fullText = readFileSync(fullPath, 'utf8');
const fullDoc = JSON.parse(fullText);

const reply = (body: string, status = 200) =>
  ({
    ok: status === 200,
    status,
    json: async () => JSON.parse(body),
  }) as Response;

afterEach(() => resetFullOpenPrintTag());

describe('openprinttag full list file', () => {
  const full = expand(fullDoc);
  it('carries the same pin, licence and columns as the bundled subset', () => {
    expect(fullDoc.meta.commit).toBe(OPENPRINTTAG_META.commit);
    expect(fullDoc.meta.licence).toBe('MIT');
    expect(fullDoc.meta.copyright).toContain('PRUSA RESEARCH');
    expect(fullDoc.meta.sourceTotalFff).toBe(OPENPRINTTAG_META.sourceTotalFff);
    expect(fullDoc.meta.columns).toEqual([
      'brand',
      'material',
      'name',
      'hex',
      'td',
      'density',
      'flags',
    ]); // fmt: skip
  });
  it('counts match the file and the source total', () => {
    expect(full.length).toBe(fullDoc.entries.length);
    expect(full.length).toBeLessThanOrEqual(fullDoc.meta.sourceTotalFff);
    expect(full.length).toBeGreaterThan(16_000);
    expect(fullDoc.brands.length).toBe(new Set(full.map((e) => e.brand)).size);
    expect(full.filter((e) => e.td !== undefined).length).toBe(
      fullDoc.entries.filter((r: unknown[]) => r[4] !== null).length,
    );
  });
  it('contains every entry of the bundled subset', () => {
    const key = (e: {
      brand: string;
      name: string;
      hex?: string;
      td?: number;
    }) => `${e.brand}|${e.name}|${e.hex}|${e.td}`;
    const have = new Map<string, number>();
    for (const e of full) have.set(key(e), (have.get(key(e)) ?? 0) + 1);
    for (const e of loadOpenPrintTag()) {
      const n = have.get(key(e)) ?? 0;
      expect(n, key(e)).toBeGreaterThan(0);
      have.set(key(e), n - 1);
    }
  });
  it('keeps every entry with a TD, has valid hexes and no entry without colour and TD', () => {
    for (const e of full) {
      if (e.hex !== undefined) expect(isHex(e.hex), e.name).toBe(true);
      expect(e.hex !== undefined || e.td !== undefined, e.name).toBe(true);
      if (e.td !== undefined) expect(e.td).toBeGreaterThan(0);
    }
    expect(full.filter((e) => e.td !== undefined).length).toBe(125);
  });
  it('has brands the subset lacks, and finds them', () => {
    const sub = new Set(loadOpenPrintTag().map((e) => e.brand));
    expect(sub.has('Fiberlogy')).toBe(false);
    const hits = searchFilaments('fiberlogy', { entries: full, limit: 5 });
    expect(hits.length).toBe(5);
    expect(hits.every((e) => e.brand === 'Fiberlogy')).toBe(true);
  });
  it('searches the full list within a budget per query', () => {
    searchFilaments('warm', { entries: full });
    const t = performance.now();
    for (const q of ['fib', 'pla basic jade white', 'silk', 'zzz'])
      searchFilaments(q, { entries: full });
    expect((performance.now() - t) / 4).toBeLessThan(100);
  });
});

describe('loadFullOpenPrintTag', () => {
  it('fetches once and caches in memory', async () => {
    const f = vi.fn(async () => reply(fullText));
    const a = await loadFullOpenPrintTag({ fetch: f, url: 'x' });
    const b = await loadFullOpenPrintTag({ fetch: f, url: 'x' });
    expect(f).toHaveBeenCalledTimes(1);
    expect(b).toBe(a);
    expect(a.length).toBe(fullDoc.entries.length);
  });
  it('shares one request between concurrent callers', async () => {
    const f = vi.fn(async () => reply(fullText));
    await Promise.all([
      loadFullOpenPrintTag({ fetch: f }),
      loadFullOpenPrintTag({ fetch: f }),
    ]);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('rejects on a network error, an HTTP error and a wrong file, and retries afterwards', async () => {
    await expect(
      loadFullOpenPrintTag({
        fetch: async () => Promise.reject(new TypeError('offline')),
      }),
    ).rejects.toThrow('offline');
    await expect(
      loadFullOpenPrintTag({ fetch: async () => reply('', 404) }),
    ).rejects.toThrow('404');
    await expect(
      loadFullOpenPrintTag({ fetch: async () => reply('{"entries":[]}') }),
    ).rejects.toThrow('expected file');
    const wrongPin = {
      ...fullDoc,
      meta: { ...fullDoc.meta, commit: '0'.repeat(40) },
    };
    await expect(
      loadFullOpenPrintTag({
        fetch: async () => reply(JSON.stringify(wrongPin)),
      }),
    ).rejects.toThrow('expected file');
    const ok = vi.fn(async () => reply(fullText));
    expect((await loadFullOpenPrintTag({ fetch: ok })).length).toBeGreaterThan(
      16_000,
    );
    expect(ok).toHaveBeenCalledTimes(1);
  });
  it('resolves the url beside the page, under the Pages base path', () => {
    vi.stubEnv('BASE_URL', './'); // the production build's base (vite.config.ts)
    vi.stubGlobal('location', {
      href: 'https://bingsubandit.github.io/p3c-recolor/?x=1#y',
    });
    expect(fullListUrl()).toBe(
      'https://bingsubandit.github.io/p3c-recolor/openprinttag-full.json',
    );
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});
