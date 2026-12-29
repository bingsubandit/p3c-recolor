import { fromEntry } from './slotEdit';
import { statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isHex } from '../filaments';
import {
  expand,
  loadOpenPrintTag,
  OPENPRINTTAG_META,
  searchFilaments,
  toFilamentDraft,
  type OpenPrintTagEntry,
} from './openprinttag';

const all = loadOpenPrintTag();
const mk = (o: Partial<OpenPrintTagEntry>): OpenPrintTagEntry => ({
  brand: 'B',
  name: 'N',
  multiColor: false,
  ...o,
});

describe('openprinttag snapshot', () => {
  it('has the schema and provenance', () => {
    expect(OPENPRINTTAG_META.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(OPENPRINTTAG_META.licence).toBe('MIT');
    expect(OPENPRINTTAG_META.copyright).toContain('PRUSA RESEARCH');
    expect(all.length).toBeGreaterThan(1000);
    for (const e of all) {
      expect(typeof e.brand).toBe('string');
      expect(e.brand.length).toBeGreaterThan(0);
      expect(e.name.length).toBeGreaterThan(0);
      expect(typeof e.multiColor).toBe('boolean');
    }
  });
  it('has valid hexes and numeric positive TD and density', () => {
    for (const e of all) {
      if (e.hex !== undefined)
        expect(isHex(e.hex), `${e.brand} ${e.name}`).toBe(true);
      if (e.td !== undefined) {
        expect(Number.isFinite(e.td)).toBe(true);
        expect(e.td).toBeGreaterThan(0);
      }
      if (e.density !== undefined) expect(e.density).toBeGreaterThan(0);
    }
    expect(all.filter((e) => e.td !== undefined).length).toBeGreaterThanOrEqual(
      120,
    );
  });
  it('covers the brands the app cares about', () => {
    for (const b of ['BambuLab', 'Overture', 'SUNLU', 'Prusament', 'Polymaker'])
      expect(
        all.some((e) => e.brand === b),
        b,
      ).toBe(true);
  });
  it('is under 150 KB raw', () => {
    const p = new URL('../../assets/openprinttag.json', import.meta.url);
    expect(statSync(p).size).toBeLessThan(150_000);
  });
  it('expands rows with null fields to undefined', () => {
    const [e] = expand({
      meta: OPENPRINTTAG_META,
      brands: ['X'],
      materials: ['PLA'],
      entries: [[0, -1, 'Foo', '', null, null, 1]],
    });
    expect(e).toEqual({
      brand: 'X',
      material: undefined,
      name: 'Foo',
      hex: undefined,
      multiColor: true,
      td: undefined,
      density: undefined,
    });
  });
});

describe('searchFilaments', () => {
  const pool = [
    mk({
      brand: 'Acme',
      name: 'PLA Jade White',
      material: 'PLA',
      hex: '#ffffff',
      td: 5,
    }),
    mk({ brand: 'Acme', name: 'PETG White', material: 'PETG' }),
    mk({ brand: 'White Labs', name: 'PLA Black', material: 'PLA' }),
    mk({ brand: 'Acme', name: 'PLA Whitewash', material: 'PLA' }),
  ];
  it('is case-insensitive and needs every word', () => {
    expect(
      searchFilaments('JADE white', { entries: pool }).map((e) => e.name),
    ).toEqual(['PLA Jade White']);
    expect(searchFilaments('zzz', { entries: pool })).toEqual([]);
  });
  it('ranks exact word over brand match over substring', () => {
    const r = searchFilaments('white', { entries: pool }).map((e) => e.name);
    expect(r.slice(0, 2)).toEqual(['PLA Jade White', 'PETG White']);
    expect(r.indexOf('PLA Black')).toBeGreaterThan(r.indexOf('PETG White'));
    expect(r.indexOf('PLA Whitewash')).toBeLessThan(r.indexOf('PLA Black'));
  });
  it('filters by material and limits', () => {
    expect(
      searchFilaments('white', { entries: pool, material: 'petg' }),
    ).toHaveLength(1);
    expect(searchFilaments('', { entries: pool, limit: 2 })).toHaveLength(2);
  });
  it('finds real entries', () => {
    const r = searchFilaments('prusament pla galaxy black', { limit: 5 });
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((e) => e.brand === 'Prusament')).toBe(true);
    expect(
      searchFilaments('bambu', { material: 'PLA' }).length,
    ).toBeGreaterThan(10);
  });
});

describe('toFilamentDraft', () => {
  it('copies hex and TD and leaves unknowns undefined', () => {
    expect(
      toFilamentDraft(mk({ brand: 'A', name: 'X', hex: '#112233', td: 1.5 })),
    ).toEqual({
      brand: 'A',
      name: 'X',
      hex: '#112233',
      td: 1.5,
    });
    const d = toFilamentDraft(mk({}));
    expect(d.hex).toBeUndefined();
    expect(d.td).toBeUndefined();
  });
});

describe('see-through tags', () => {
  const picked = (name: string) => {
    const e = loadOpenPrintTag().find(
      (x) => x.brand === 'ELEGOO' && x.name === name,
    );
    return fromEntry(5, e!);
  };
  it('takes clear or tinted from the colour of a `transparent` or `translucent` entry', () => {
    expect(picked('PLA Clear').transparency).toEqual({ kind: 'clear' });
    // tagged `translucent`, colourless
    expect(picked('PLA Plus Clear').transparency).toEqual({ kind: 'clear' });
    const [blue, unknown] = expand({
      meta: {} as never,
      brands: ['B'],
      materials: ['PLA'],
      entries: [
        [0, 0, 'Blue', '0066d9', null, null, 4],
        [0, 0, 'Unknown', '', null, null, 4],
      ],
    });
    expect(blue.seeThrough).toBe('tinted');
    expect(unknown.seeThrough).toBe('tinted');
  });
  it('counts a coloured filament tagged `transparent` as tinted', () => {
    const [clear, red, smoke] = expand({
      meta: {} as never,
      brands: ['B'],
      materials: ['PLA'],
      entries: [
        [0, 0, 'Clear', 'e4e7e5', null, null, 2],
        [0, 0, 'Red', 'e02a25', null, null, 2],
        [0, 0, 'Smoke', '313132', null, null, 2],
      ],
    });
    expect(clear.seeThrough).toBe('clear');
    expect(red.seeThrough).toBe('tinted');
    expect(smoke.seeThrough).toBe('tinted');
  });
  it('guesses nothing from the name of an untagged entry', () => {
    expect(picked('PC Clear Black').transparency).toBeUndefined();
  });
});
