import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  loadFilamentColors,
  mergeFilamentColors,
  resetFilamentColors,
  tdSourceLabel,
  tdText,
  type FilamentColorsFile,
} from './filamentcolors';
import { type OpenPrintTagEntry } from './openprinttag';

const text = readFileSync(
  new URL('../../../public/filamentcolors.json', import.meta.url),
  'utf8',
);
const doc = JSON.parse(text) as FilamentColorsFile & {
  meta: Record<string, unknown>;
};
const script = new URL(
  '../../../../tools/build_filamentcolors.py',
  import.meta.url,
).pathname;

describe('filamentcolors.json', () => {
  it('names its source, licence, author, date and changes', () => {
    expect(doc.meta).toMatchObject({
      source: 'https://filamentcolors.xyz/',
      licence: 'CC BY 4.0',
      licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
      author: 'filamentcolors.xyz, Joe Kaufeld',
      schema: 1,
      tdTop: 100,
    });
    expect(doc.meta.retrieved).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(String(doc.meta.changes)).toMatch(/reduced to/);
  });

  it('has valid rows: columns, TD in (0, 100], flag only at 100, colour, unique swatch ids', () => {
    const ids = new Set<number>();
    const rows = [
      ...doc.attach.map((r) => ({
        td: r[3],
        flag: r[4],
        id: r[5],
        n: r.length,
      })),
      ...doc.entries.map((r) => ({
        td: r[4],
        flag: r[5],
        id: r[6],
        n: r.length,
      })),
    ];
    expect(rows.length).toBeGreaterThan(500);
    for (const r of rows) {
      expect(r.td).toBeGreaterThan(0);
      expect(r.td).toBeLessThanOrEqual(100);
      expect(r.flag).toBe(r.td === 100 ? 1 : 0);
      expect(ids.has(r.id)).toBe(false);
      ids.add(r.id);
    }
    expect(doc.attach.every((r) => r.length === 6)).toBe(true);
    expect(doc.entries.every((r) => r.length === 8)).toBe(true);
    // the source has no tags: see-through by name
    const see = doc.entries.filter((r) => r[7]).map((r) => r[2]);
    expect(see).toContain('PLA Transparent');
    for (const name of see)
      expect(name).toMatch(/transparen|translucen|\bclear$/i);
    expect(doc.entries.filter((r) => /nuclear/i.test(r[2]))).not.toEqual([]);
    expect(see.filter((n) => /nuclear/i.test(n))).toEqual([]);
    for (const r of doc.entries) {
      expect(r[3]).toMatch(/^[0-9a-f]{6}$/);
      expect(doc.brands[r[0]]).toBeTruthy();
    }
    expect(rows.some((r) => r.flag === 1)).toBe(true);
  });

  it('carries no Pantone, PMS or RAL codes, images, notes or links', () => {
    expect(Object.keys(doc).sort()).toEqual(
      ['attach', 'brands', 'entries', 'materials', 'meta'].sort(),
    );
    // a colour's own name may say "Pantone"; what must not be there are the code fields, links and images
    expect(text).not.toMatch(
      /closest_|"notes"|purchase|image_|"(pms|ral)|https?:\/\/(?!filamentcolors\.xyz\/|creativecommons\.org\/)/i,
    );
  });

  it('leaves the sealed Bambu palette out', () => {
    const names = [
      ...doc.attach.map((r) => `${r[0]} ${r[2]}`),
      ...doc.entries.map((r) => `${doc.brands[r[0]]} ${r[2]}`),
    ];
    expect(names.filter((n) => /palette/i.test(n))).toEqual([]);
  });

  it('loads through the loader and rejects a different file', async () => {
    resetFilamentColors();
    const ok = await loadFilamentColors({
      fetch: (async () => ({
        ok: true,
        status: 200,
        json: async () => doc,
      })) as unknown as typeof fetch,
    });
    expect(ok.meta.licence).toBe('CC BY 4.0');
    resetFilamentColors();
    await expect(
      loadFilamentColors({
        fetch: (async () => ({
          ok: true,
          status: 200,
          json: async () => ({ entries: [] }),
        })) as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/not the expected file/);
    resetFilamentColors();
    await expect(
      loadFilamentColors({
        fetch: (async () => ({
          ok: false,
          status: 404,
        })) as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/404/);
    resetFilamentColors();
  });
});

const entry = (o: Partial<OpenPrintTagEntry>): OpenPrintTagEntry => ({
  brand: 'Acme',
  material: 'PLA',
  name: 'PLA Red',
  hex: '#ff0000',
  multiColor: false,
  ...o,
});

describe('mergeFilamentColors', () => {
  const fc: FilamentColorsFile = {
    meta: doc.meta as unknown as FilamentColorsFile['meta'],
    brands: ['Zeta'],
    materials: ['PLA'],
    attach: [
      ['Acme', 'PLA', 'PLA Red', 2.5, 0, 1],
      ['Acme', 'PLA', 'PLA Green', 9, 0, 2],
      ['Acme', 'PLA', 'PLA Clear', 100, 1, 3],
    ],
    entries: [
      [0, 0, 'PLA Teal', '008080', 100, 1, 4, 0],
      [0, 0, 'PLA Transparent', 'cecabf', 100, 1, 5, 1],
    ],
  };
  const merged = mergeFilamentColors(
    [
      entry({}),
      entry({ name: 'PLA Green', td: 3, tdSource: 'openprinttag' }),
      entry({ name: 'PLA Blue' }),
      entry({ name: 'PLA Clear' }),
    ],
    fc,
  );
  it('gives an entry without TD the filamentcolors one, marked with its source', () => {
    expect(merged[0]).toMatchObject({ td: 2.5, tdSource: 'filamentcolors' });
    expect(merged[0].tdAtLeast).toBeUndefined();
  });
  it('keeps the OpenPrintTag TD when there is one (never averaged or replaced)', () => {
    expect(merged[1]).toMatchObject({ td: 3, tdSource: 'openprinttag' });
  });
  it('leaves an entry with no matched swatch (ambiguous or none) without TD', () => {
    expect(merged[2].td).toBeUndefined();
    expect(merged[2].tdSource).toBeUndefined();
  });
  it('labels 100 as at least 100, also for an own entry', () => {
    expect(merged[3]).toMatchObject({ td: 100, tdAtLeast: true });
    expect(merged[4]).toMatchObject({
      brand: 'Zeta',
      name: 'PLA Teal',
      hex: '#008080',
      td: 100,
      tdAtLeast: true,
      tdSource: 'filamentcolors',
    });
    // see-through where the row says so, the kind by its colour
    expect(merged[4].seeThrough).toBeUndefined();
    expect(merged[5]).toMatchObject({
      name: 'PLA Transparent',
      seeThrough: 'clear',
    });
    expect(tdText(100, true)).toBe('TD at least 100');
    expect(tdText(4.2)).toBe('TD 4.2');
    expect(tdSourceLabel('filamentcolors')).toBe(
      'filamentcolors.xyz (community)',
    );
  });
});

describe('tools/build_filamentcolors.py (synthetic reply)', () => {
  const sw = (
    id: number,
    brand: string,
    type: string,
    colour: string,
    td: number | null,
    hex = 'AABBCC',
  ) => ({
    id,
    td,
    hex_color: hex,
    color_name: colour,
    manufacturer: { name: brand },
    filament_type: { name: type },
    closest_pantone_1: { code: 'X' },
    notes: 'secret',
  });
  const raw = {
    retrieved: '2026-01-01',
    pages: [
      {
        results: [
          sw(1, 'ACME', 'PLA', 'Red', 2.5),
          sw(2, 'Acme', 'PLA', 'Blue', 1),
          sw(3, 'Acme', 'PLA', 'Green', 6),
          sw(4, 'Acme', 'PLA', 'Teal', 100),
          sw(5, 'Acme', 'PLA', 'Palette Pink', 1),
          sw(6, 'Acme', 'PLA', 'NoTd', null),
          sw(7, 'Acme', 'PLA', 'Ice Clear', 90),
          sw(8, 'Acme', 'PLA', 'Clear Sky Blue', 4),
        ],
      },
    ],
  };
  const opt = {
    brands: ['Acme'],
    materials: ['PLA'],
    entries: [
      [0, 0, 'PLA Red', 'ff0000', null, null, 0],
      [0, 0, 'PLA Blue', '0000ff', null, null, 0],
      [0, 0, 'Blue PLA', '0000ff', null, null, 0],
      [0, 0, 'PLA Green', '00ff00', 3, null, 0],
    ],
  };
  const dir = mkdtempSync(join(tmpdir(), 'fcbuild-'));
  writeFileSync(join(dir, 'raw.json'), JSON.stringify(raw));
  writeFileSync(join(dir, 'opt.json'), JSON.stringify(opt));
  const run = () => {
    const out = join(dir, 'out.json');
    const log = execFileSync(
      'python3',
      [
        '-I',
        script,
        'build',
        join(dir, 'raw.json'),
        '--opt',
        join(dir, 'opt.json'),
        '--out',
        out,
      ],
      { encoding: 'utf8' },
    );
    return { log, out: readFileSync(out, 'utf8') };
  };
  const { log, out } = run();
  const o = JSON.parse(out) as FilamentColorsFile;

  it('attaches on an exact match only, keeps the TD of an entry that has one, and drops the ambiguous swatch', () => {
    expect(o.attach).toEqual([['Acme', 'PLA', 'PLA Red', 2.5, 0, 1]]);
    expect(o.entries.map((r) => [r[2], r[7]])).toEqual([
      ['PLA Clear Sky Blue', 0],
      ['PLA Ice Clear', 1],
      ['PLA Teal', 0],
    ]);
    expect(o.entries[2][4]).toBe(100);
    expect(o.entries[2][5]).toBe(1);
    expect(log).toMatch(
      /attached to an OpenPrintTag entry without TD: 1; own entries: 3; left out as ambiguous: 1; matched to an entry that has its own TD: 1/,
    );
    expect(log).toMatch(/ratio/);
  });
  it('is deterministic and keeps no notes or codes', () => {
    expect(run().out).toBe(out);
    expect(out).not.toMatch(/secret|pantone|closest|Palette/i);
  });
});
