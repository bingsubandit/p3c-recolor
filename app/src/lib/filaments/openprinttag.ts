// Typed loader and search for the bundled OpenPrintTag snapshot (assets/openprinttag.json, built by
// tools/build_openprinttag.py; see docs/openprinttag.md) and the full list the picker fetches from
// public/openprinttag-full.json. Data: MIT, Copyright 2025 PRUSA RESEARCH A.S.
import { hexToLab } from '../color';
import raw from '../../assets/openprinttag.json';

export interface OpenPrintTagMeta {
  source: string;
  commit: string;
  licence: string;
  copyright: string;
  /** FFF entries in the full database at `commit` (the snapshot keeps a subset) */
  sourceTotalFff: number;
}

export interface OpenPrintTagEntry {
  brand: string;
  /** material type as the database gives it ('PLA', 'PETG', ...); undefined when not stated */
  material?: string;
  /** product name as published, usually with the material prefix and the colour ('PLA Basic Jade White') */
  name: string;
  /** primary colour '#rrggbb' (lower case); undefined when the entry has no colour */
  hex?: string;
  /** more than one colour (silk dual colour, rainbow...): `hex` is only the first colour */
  multiColor: boolean;
  /** see-through: `transparent` without a colour is 'clear'; coloured or `translucent` is 'tinted' */
  seeThrough?: 'clear' | 'tinted';
  /** transmission distance in mm, when the database has it */
  td?: number;
  /** which database the `td` is from (absent when there is none) */
  tdSource?: 'openprinttag' | 'filamentcolors';
  /** `td` is the top of the 0-100 scale of filamentcolors.xyz: at least this, not a measurement */
  tdAtLeast?: boolean;
  /** g/cm3 */
  density?: number;
}

/** What the existing filament shape (SetFilament in lib/filaments.ts) can take from an entry. */
export interface FilamentDraft {
  brand: string;
  material?: string;
  name: string;
  hex?: string;
  td?: number;
  tdSource?: 'openprinttag' | 'filamentcolors';
  tdAtLeast?: boolean;
  seeThrough?: 'clear' | 'tinted';
}

type Row = [
  number,
  number,
  string,
  string,
  number | null,
  number | null,
  number,
];
interface Snapshot {
  meta: OpenPrintTagMeta;
  brands: string[];
  materials: string[];
  entries: Row[];
}

/**
 * A `transparent` filament that has a colour is tinted, not clear. Coloured: CIELAB chroma over 20 or lightness
 * under 80. In the database's transparent entries the colourless and "natural" ones have chroma up to 14 and
 * lightness from 87; the dyed ones chroma from 38, the grey and smoke ones lightness up to 67.
 */
function isColoured(hex: string | null): boolean {
  if (!hex) return false;
  const [l, a, b] = hexToLab(`#${hex}`);
  return Math.hypot(a, b) > 20 || l < 80;
}

export function expand(snap: Snapshot): OpenPrintTagEntry[] {
  return snap.entries.map(([b, m, name, hex, td, density, flags]) => ({
    brand: snap.brands[b],
    material: m >= 0 ? snap.materials[m] : undefined,
    name,
    hex: hex ? `#${hex}` : undefined,
    multiColor: (flags & 1) === 1,
    ...(flags >> 1
      ? {
          seeThrough:
            flags >> 1 === 1 && !isColoured(hex)
              ? ('clear' as const)
              : ('tinted' as const),
        }
      : {}),
    td: td ?? undefined,
    ...(td != null ? { tdSource: 'openprinttag' as const } : {}),
    density: density ?? undefined,
  }));
}

const snapshot = raw as unknown as Snapshot;
export const OPENPRINTTAG_META: OpenPrintTagMeta = snapshot.meta;
let cache: OpenPrintTagEntry[] | undefined;
export function loadOpenPrintTag(): readonly OpenPrintTagEntry[] {
  return (cache ??= expand(snapshot));
}

/** Where the full list is served: beside index.html, whatever base path the site is hosted under. */
export function fullListUrl(): string {
  const base = (globalThis as { location?: { href: string } }).location?.href;
  return new URL(
    `${import.meta.env.BASE_URL}openprinttag-full.json`,
    base ?? 'http://localhost/',
  ).href;
}

let fullPromise: Promise<readonly OpenPrintTagEntry[]> | undefined;

/**
 * Fetches the full list once (same origin, no third party) and keeps it in memory. A failed fetch is not
 * cached, so the next call retries. Rejects when the response is not the expected file.
 */
export function loadFullOpenPrintTag(opts: {
  fetch?: typeof fetch;
  url?: string;
} = {}): Promise<readonly OpenPrintTagEntry[]> {
  if (fullPromise) return fullPromise;
  const p = (async () => {
    const res = await (opts.fetch ?? fetch)(opts.url ?? fullListUrl());
    if (!res.ok) throw new Error(`full list: HTTP ${res.status}`);
    const snap = (await res.json()) as Snapshot;
    if (
      !Array.isArray(snap?.entries) ||
      !Array.isArray(snap.brands) ||
      !Array.isArray(snap.materials) ||
      snap.meta?.commit !== OPENPRINTTAG_META.commit
    )
      throw new Error('full list: not the expected file');
    return expand(snap);
  })();
  fullPromise = p;
  p.catch(() => {
    if (fullPromise === p) fullPromise = undefined;
  });
  return p;
}

/** Forget the in-memory full list (tests). */
export function resetFullOpenPrintTag(): void {
  fullPromise = undefined;
}

const words = (s: string): string[] =>
  s
    .toLowerCase()
    .split(/[^a-z0-9+]+/)
    .filter(Boolean);

// Word lists are split once per entry: with the full list (16k entries) re-splitting on every keystroke
// dominates the query time.
const wordCache = new WeakMap<
  OpenPrintTagEntry,
  { nameW: string[]; brandW: string[] }
>();
function wordsOf(e: OpenPrintTagEntry) {
  let w = wordCache.get(e);
  if (!w) {
    w = {
      nameW: words(`${e.name} ${e.material ?? ''}`),
      brandW: words(e.brand),
    };
    wordCache.set(e, w);
  }
  return w;
}

/**
 * Case-insensitive search over brand, name and material words. Every query word must match (as a word
 * prefix, or as a substring for words of 3+ letters). Ranked: exact words, then prefixes, then
 * substrings; matches in the name beat matches in the brand; entries with a TD, then shorter names,
 * come first among equals. An empty query returns all entries (optionally filtered), by brand and name.
 */
export function searchFilaments(
  query: string,
  opts: {
    material?: string;
    limit?: number;
    entries?: readonly OpenPrintTagEntry[];
  } = {},
): OpenPrintTagEntry[] {
  const q = words(query);
  const mat = opts.material?.toLowerCase();
  const scored: { e: OpenPrintTagEntry; s: number }[] = [];
  for (const e of opts.entries ?? loadOpenPrintTag()) {
    if (mat && e.material?.toLowerCase() !== mat) continue;
    const { nameW, brandW } = wordsOf(e);
    let score = 0;
    let ok = true;
    for (const w of q) {
      let best = 0;
      for (const [list, weight] of [
        [nameW, 1],
        [brandW, 0.6],
      ] as const) {
        for (const t of list) {
          const v =
            t === w
              ? 3
              : t.startsWith(w)
                ? 2
                : w.length >= 3 && t.includes(w)
                  ? 1
                  : 0;
          if (v) best = Math.max(best, v * weight);
        }
      }
      if (!best) {
        ok = false;
        break;
      }
      score += best;
    }
    if (!ok) continue;
    score += (e.td !== undefined ? 0.2 : 0) - e.name.length / 1000;
    scored.push({ e, s: score });
  }
  scored.sort(
    (a, b) =>
      b.s - a.s ||
      a.e.brand.localeCompare(b.e.brand) ||
      a.e.name.localeCompare(b.e.name),
  );
  const out = scored.map((x) => x.e);
  return opts.limit === undefined ? out : out.slice(0, opts.limit);
}

/** Brand, name, hex and TD for a new filament slot. Absent fields stay undefined, never guessed. */
export function toFilamentDraft(entry: OpenPrintTagEntry): FilamentDraft {
  return {
    brand: entry.brand,
    material: entry.material,
    name: entry.name,
    hex: entry.hex,
    td: entry.td,
    ...(entry.tdSource ? { tdSource: entry.tdSource } : {}),
    ...(entry.tdAtLeast ? { tdAtLeast: true } : {}),
    ...(entry.seeThrough ? { seeThrough: entry.seeThrough } : {}),
  };
}
