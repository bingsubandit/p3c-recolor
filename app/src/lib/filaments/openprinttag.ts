// Typed loader and search for the bundled OpenPrintTag snapshot (assets/openprinttag.json, built by
// tools/build_openprinttag.py; see docs/openprinttag.md). Data: MIT, Copyright 2025 PRUSA RESEARCH A.S.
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
  /** transmission distance in mm, when the database has it */
  td?: number;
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

export function expand(snap: Snapshot): OpenPrintTagEntry[] {
  return snap.entries.map(([b, m, name, hex, td, density, multi]) => ({
    brand: snap.brands[b],
    material: m >= 0 ? snap.materials[m] : undefined,
    name,
    hex: hex ? `#${hex}` : undefined,
    multiColor: multi === 1,
    td: td ?? undefined,
    density: density ?? undefined,
  }));
}

const snapshot = raw as unknown as Snapshot;
export const OPENPRINTTAG_META: OpenPrintTagMeta = snapshot.meta;
let cache: OpenPrintTagEntry[] | undefined;
export function loadOpenPrintTag(): readonly OpenPrintTagEntry[] {
  return (cache ??= expand(snapshot));
}

const words = (s: string): string[] =>
  s
    .toLowerCase()
    .split(/[^a-z0-9+]+/)
    .filter(Boolean);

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
    const nameW = words(`${e.name} ${e.material ?? ''}`);
    const brandW = words(e.brand);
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
  };
}
