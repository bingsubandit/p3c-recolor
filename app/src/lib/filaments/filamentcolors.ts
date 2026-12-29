// TD values published by filamentcolors.xyz (public/filamentcolors.json, built by tools/build_filamentcolors.py; see
// docs/filamentcolors.md). Creative Commons Attribution 4.0, filamentcolors.xyz, Joe Kaufeld. The picker fetches
// the file when it opens and merges it into the OpenPrintTag list; precedence per filament is the user's own
// value, then OpenPrintTag's TD, then this one. Sources are never averaged.
import { type OpenPrintTagEntry } from './openprinttag';
import { seeThroughKind } from './seeKind';

export interface FilamentColorsMeta {
  source: string;
  licence: string;
  licenceUrl: string;
  author: string;
  retrieved: string;
  changes: string;
}
/** [brand, material, name, td, atLeast, swatch]: a TD for the OpenPrintTag entry of that brand, material and name */
type AttachRow = [string, string, string, number, number, number];
/**
 * [brand, material, name, hex, td, atLeast, swatch, seeThrough]: a swatch with no OpenPrintTag counterpart;
 * seeThrough 1: its name says transparent, translucent or clear (the source has no tags).
 */
type OwnRow = [number, number, string, string, number, number, number, number];
export interface FilamentColorsFile {
  meta: FilamentColorsMeta;
  brands: string[];
  materials: string[];
  attach: AttachRow[];
  entries: OwnRow[];
}

export function filamentColorsUrl(): string {
  const base = (globalThis as { location?: { href: string } }).location?.href;
  return new URL(
    `${import.meta.env.BASE_URL}filamentcolors.json`,
    base ?? 'http://localhost/',
  ).href;
}

const isNum = (x: unknown): x is number =>
  typeof x === 'number' && Number.isFinite(x);

/** Rejects anything that is not the file shape or has a TD outside (0, 100]. */
function check(f: FilamentColorsFile): FilamentColorsFile {
  const ok =
    Array.isArray(f?.entries) &&
    Array.isArray(f.attach) &&
    Array.isArray(f.brands) &&
    Array.isArray(f.materials) &&
    typeof f.meta?.licence === 'string' &&
    f.attach.every((r) => isNum(r[3]) && r[3] > 0 && r[3] <= 100) &&
    f.entries.every(
      (r) =>
        isNum(r[4]) &&
        r[4] > 0 &&
        r[4] <= 100 &&
        typeof f.brands[r[0]] === 'string' &&
        typeof r[2] === 'string' &&
        /^[0-9a-f]{6}$/.test(r[3]),
    );
  if (!ok) throw new Error('filamentcolors: not the expected file');
  return f;
}

let promise: Promise<FilamentColorsFile> | undefined;

/** Fetches the file once (same origin). A failed fetch is not cached, so the next call retries. */
export function loadFilamentColors(opts: {
  fetch?: typeof fetch;
  url?: string;
} = {}): Promise<FilamentColorsFile> {
  if (promise) return promise;
  const p = (async () => {
    const res = await (opts.fetch ?? fetch)(opts.url ?? filamentColorsUrl());
    if (!res.ok) throw new Error(`filamentcolors: HTTP ${res.status}`);
    return check((await res.json()) as FilamentColorsFile);
  })();
  promise = p;
  p.catch(() => {
    if (promise === p) promise = undefined;
  });
  return p;
}

export function resetFilamentColors(): void {
  promise = undefined;
}

const key = (brand: string, material: string | undefined, name: string) =>
  `${brand}\u0000${material ?? ''}\u0000${name}`;

/**
 * The OpenPrintTag list with filamentcolors' TDs added: an entry without a TD gets the one the build matched to it
 * (an entry that has its own TD is left alone), and swatches with no counterpart are appended as entries of
 * their own. Entries are copied, never changed in place.
 */
export function mergeFilamentColors(
  entries: readonly OpenPrintTagEntry[],
  fc: FilamentColorsFile,
): OpenPrintTagEntry[] {
  const attach = new Map(
    fc.attach.map((r) => [key(r[0], r[1], r[2]), r] as const),
  );
  const out = entries.map((e) => {
    const r =
      e.td === undefined
        ? attach.get(key(e.brand, e.material, e.name))
        : undefined;
    return r
      ? {
          ...e,
          td: r[3],
          tdSource: 'filamentcolors' as const,
          ...(r[4] ? { tdAtLeast: true } : {}),
        }
      : e;
  });
  for (const [b, m, name, hex, td, atLeast, , see] of fc.entries)
    out.push({
      brand: fc.brands[b],
      material: m >= 0 ? fc.materials[m] : undefined,
      name,
      hex: `#${hex}`,
      multiColor: false,
      ...(see ? { seeThrough: seeThroughKind(`#${hex}`) } : {}),
      td,
      tdSource: 'filamentcolors',
      ...(atLeast ? { tdAtLeast: true } : {}),
    });
  return out;
}

/** Short plain text for where a TD came from. */
export function tdSourceLabel(
  source: 'openprinttag' | 'filamentcolors' | undefined,
): string | undefined {
  return source === 'filamentcolors'
    ? 'filamentcolors.xyz (community)'
    : source === 'openprinttag'
      ? 'OpenPrintTag'
      : undefined;
}

/** "TD 4.2", or "TD at least 100" for the top of filamentcolors' scale. */
export function tdText(td: number, atLeast?: boolean): string {
  return atLeast ? `TD at least ${td}` : `TD ${td}`;
}
