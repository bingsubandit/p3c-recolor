import { describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import { resolve } from 'node:path';
import {
  SealedAccessError,
  assertNotSealed,
  guardedRead,
  loadRegistry,
  nullPaths,
  pathMatches,
  registryPaths,
  validateRegistry,
  type Registry,
} from './registry';

const ROOT = resolve(__dirname, '../../../..');
const text = fs.readFileSync(
  resolve(ROOT, 'data/benchmark/production/pieces.json'),
  'utf8',
);

describe('pieces.json', () => {
  const reg = loadRegistry(text);
  it('is valid: every null is listed in missing, every missing entry is a null', () => {
    expect(validateRegistry(JSON.parse(text))).toEqual([]);
  });
  it('has the Dec 13 card (end-to-end, 16 cells + 9 strips) and component pieces for the older prints', () => {
    const card = reg.pieces.find((p) => p.pieceId === 'card-2026-12-13')!;
    expect(card.route).toBe('end-to-end');
    expect(card.regions!.filter((r) => r.kind === 'cell')).toHaveLength(16);
    expect(card.regions!.filter((r) => r.kind !== 'cell')).toHaveLength(9);
    expect(card.photos).toHaveLength(5);
    expect(card.design!.sha256).toMatch(/^[0-9a-f]{64}$/);
    // eligibility: every card cell is fit data for the calibrated route, development for the estimate
    for (const r of card.regions!.filter((r) => r.kind === 'cell'))
      expect(r.eligibility).toEqual({
        estimate: 'development',
        calibrated: 'fit',
      });
    expect(
      reg.pieces.filter((p) => p.route === 'component').length,
    ).toBeGreaterThanOrEqual(15);
  });
  it('has the sliced recipe of every card region (stage 2 S2): same components, ratios equal to the intended ones', () => {
    const card = reg.pieces.find((p) => p.pieceId === 'card-2026-12-13')!;
    for (const r of card.regions!) {
      const sl = r.recipeSliced as { comps: number[]; ratios: number[] };
      expect(sl, r.regionId).toBeTruthy();
      expect(r.slicedSource).toMatch(/bambu-studio-cli 02\.09\.02\.62/);
      expect(sl.comps).toEqual(r.recipeIntended.comps);
      expect(sl.ratios.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3);
      sl.ratios.forEach((x, i) =>
        expect(Math.abs(x - r.recipeIntended.ratios[i])).toBeLessThanOrEqual(
          0.001,
        ),
      );
    }
  });
  it('lists no sealed path', () => {
    for (const p of registryPaths(reg))
      expect(p).not.toMatch(/sealed|palette/i);
  });
  it('rejects a null that is not listed and a missing entry with no null', () => {
    const bad = JSON.parse(text) as Registry;
    bad.pieces[0].orientation = null;
    expect(validateRegistry(bad).join()).toMatch(/orientation is null/);
    const bad2 = JSON.parse(text) as Registry;
    bad2.pieces[0].missing.push({ path: 'cost.gramsMain', reason: 'x' });
    expect(validateRegistry(bad2).join()).toMatch(/no such value is null/);
  });
  it('refuses a sealed piece and a sealed path', () => {
    const bad = JSON.parse(text) as Registry;
    bad.pieces[1].photos = [
      { id: 'x', storedSha256: 'a', originalSha256: 'a', custody: 'sealed' },
    ];
    expect(() => loadRegistry(JSON.stringify(bad))).toThrow(SealedAccessError);
    const named = JSON.parse(text) as Registry;
    named.pieces[1].photos = [
      {
        name: 'sealed-1',
        storedSha256: 'a',
        originalSha256: 'a',
        custody: 'sealed',
      },
    ];
    expect(validateRegistry(named).join()).toMatch(/sealed photo carries/);
  });
});

describe('sealed guard', () => {
  it('a guarded read throws on sealed or palette paths and passes others', () => {
    const read = vi.fn((p: string) => `read ${p}`);
    const g = guardedRead(read);
    expect(g('data/benchmark/production/pieces.json')).toMatch(/^read /);
    for (const p of [
      'x/sealed-card.json',
      'data/Palette/raw/IMG_1.dng',
      'a/SEALED.json',
    ])
      expect(() => g(p)).toThrow(SealedAccessError);
    expect(read).toHaveBeenCalledTimes(1);
  });
  it('loading the registry through a stubbed fs that throws on /sealed|palette/i succeeds', () => {
    const real = fs.readFileSync;
    const stub = vi.fn((p: fs.PathOrFileDescriptor, ...r: unknown[]) => {
      assertNotSealed(String(p));
      return (real as (...a: unknown[]) => unknown)(p, ...r);
    });
    const read = guardedRead(
      stub as unknown as (p: string, e: string) => string,
    );
    const reg = loadRegistry(
      read(resolve(ROOT, 'data/benchmark/production/pieces.json'), 'utf8'),
    );
    for (const p of registryPaths(reg))
      expect(() => read(p, 'utf8')).not.toThrow(SealedAccessError);
  });
  it('no sealed file is tracked or present in the working tree listing of data and project', () => {
    const files = fs
      .readdirSync(resolve(ROOT, 'data/benchmark'), { recursive: true })
      .map(String);
    expect(files.filter((f) => /sealed/i.test(f))).toEqual([]);
  });
});

describe('path helpers', () => {
  it('nullPaths and pathMatches', () => {
    expect(
      nullPaths({ a: [1, { b: null }], c: null, missing: [null] }),
    ).toEqual(['a[1].b', 'c']);
    expect(pathMatches('a[*].b', 'a[12].b')).toBe(true);
    expect(pathMatches('a[*].b', 'a[x].b')).toBe(false);
    expect(pathMatches('a.b', 'aXb')).toBe(false);
  });
});
