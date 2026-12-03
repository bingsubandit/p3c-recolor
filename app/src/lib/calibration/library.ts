// Filament library: fitted optics stored per filament identity, so a calibration is reused wherever the
// filament appears (another set, a swapped-out neighbour). The light model's optics are per filament
// (mut, albedo per channel) plus shared terms (surface reflection, depth, layer); both live here.
import { builtinModel, BUILTIN_SET, type SetFilament } from '../filaments';
import { BUILTIN_PUBLISHED, LEGACY_BUILTIN } from '../publishedFilaments';
import type { RGB } from '../color';
import type { Model } from '../lightmodel/model';

export const LIBRARY_KEY = 'p3c-recolor.filament-library.v1';

export type OpticsSource = 'calibration' | 'migrated' | 'builtin' | 'import';

export interface LibraryEntry {
  /** library key (see filamentId) */
  id: string;
  brand?: string;
  name: string;
  hex: string;
  td?: number;
  optics: { mut: RGB; alb: RGB };
  /** measured solo colour (white-normalised linear), the default albedo inversion target */
  base?: RGB;
  /** ISO date of the fit (the shipped model: 'built-in') */
  fittedAt: string;
  source: OpticsSource;
}
export interface SharedTerms {
  rback: number;
  ri: number;
  layer: number;
  depth: number;
  fittedAt: string;
  /** roof weight of the last calibration that had one */
  roofWeight?: number;
}
export interface Library {
  version: 1;
  entries: Record<string, LibraryEntry>;
  shared?: SharedTerms;
}

const norm = (s: string | undefined) => (s ?? '').trim().toLowerCase();

/** Identity of a filament: its explicit id, else brand + name + hex + TD. */
export function filamentId(f: SetFilament): string {
  if (f.id) return `id:${f.id}`;
  return `${norm(f.brand)}|${norm(f.name)}|${norm(f.hex)}|${f.td ?? ''}`;
}

/**
 * Keys the shipped filaments had before their published hex/TD were set (Black #000000, White without TD):
 * entries stored under them still belong to the built-in filament. Keyed by the current key.
 */
function legacyBuiltinKeys(): Map<string, string> {
  const out = new Map<string, string>();
  BUILTIN_SET.filaments.forEach((f, i) => {
    const old = {
      ...f,
      hex: LEGACY_BUILTIN[i].hex ?? BUILTIN_PUBLISHED[i].hex ?? f.hex,
      td: LEGACY_BUILTIN[i].td,
    };
    const k = filamentId(f);
    const ok = filamentId(old);
    if (k !== ok) out.set(k, ok);
  });
  return out;
}

const sameColor = (e: LibraryEntry, f: SetFilament) =>
  norm(e.hex) === norm(f.hex) && (e.td ?? null) === (f.td ?? null);

function ls(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadLibrary(): Library {
  try {
    const j = JSON.parse(
      ls()?.getItem(LIBRARY_KEY) ?? 'null',
    ) as Library | null;
    if (j && j.version === 1 && j.entries && typeof j.entries === 'object')
      return j;
  } catch {
    /* corrupt: start empty */
  }
  return { version: 1, entries: {} };
}
export function saveLibrary(l: Library): void {
  try {
    ls()?.setItem(LIBRARY_KEY, JSON.stringify(l));
  } catch {
    /* storage unavailable or full: the optics still apply for this session */
  }
}
export const clearLibrary = (): void => {
  try {
    ls()?.removeItem(LIBRARY_KEY);
  } catch {
    /* ignore */
  }
};

/** The shipped CMYKW optics, as library entries (the built-in set is always calibrated). */
function builtinEntries(): Record<string, LibraryEntry> {
  const m = builtinModel();
  const out: Record<string, LibraryEntry> = {};
  BUILTIN_SET.filaments.forEach((f, i) => {
    const id = filamentId(f);
    out[id] = {
      id,
      brand: f.brand,
      name: f.name,
      hex: f.hex,
      optics: {
        mut: [...m.filaments[i].mut],
        alb: [...m.filaments[i].alb],
      },
      base: m.measuredBase?.[i] ? ([...m.measuredBase[i]] as RGB) : undefined,
      fittedAt: 'built-in',
      source: 'builtin',
    };
  });
  return out;
}
let builtinCache: Record<string, LibraryEntry> | null = null;
let legacyCache: Map<string, string> | null = null;

/** Stored optics of a filament (library first, then the shipped CMYKW ones), or undefined. */
export function lookupOptics(
  f: SetFilament,
  lib: Library = loadLibrary(),
): LibraryEntry | undefined {
  const id = filamentId(f);
  const e = lib.entries[id];
  if (e && sameColor(e, f)) return e;
  // optics stored under the key the shipped filament had before its published hex/TD: still its own
  if (!e && !f.id) {
    const old = (legacyCache ??= legacyBuiltinKeys()).get(id);
    const l = old ? lib.entries[old] : undefined;
    if (l) return l;
  }
  // an id-less filament may match a shipped one by name + colour
  builtinCache ??= builtinEntries();
  const b =
    builtinCache[
      `${norm(f.brand)}|${norm(f.name)}|${norm(f.hex)}|${f.td ?? ''}`
    ];
  return b && !f.id ? b : undefined;
}

export interface Putting {
  optics: { mut: RGB; alb: RGB };
  base?: RGB;
  fittedAt: string;
  source: OpticsSource;
}
/** Store optics for a filament (replaces any entry for the same identity). Returns the library. */
export function putOptics(
  lib: Library,
  f: SetFilament,
  p: Putting,
): LibraryEntry {
  const id = filamentId(f);
  const e: LibraryEntry = {
    id,
    ...(f.brand ? { brand: f.brand } : {}),
    name: f.name,
    hex: f.hex,
    ...(f.td !== undefined ? { td: f.td } : {}),
    optics: { mut: [...p.optics.mut], alb: [...p.optics.alb] },
    ...(p.base ? { base: [...p.base] as RGB } : {}),
    fittedAt: p.fittedAt,
    source: p.source,
  };
  lib.entries[id] = e;
  return e;
}

export const sharedOf = (
  m: Model,
  fittedAt: string,
  roofWeight?: number,
): SharedTerms => ({
  rback: m.rback,
  ri: m.ri,
  layer: m.layer,
  depth: m.depth,
  fittedAt,
  ...(roofWeight ? { roofWeight } : {}),
});

/** Per filament of a set: its stored optics (or undefined = uncalibrated, hex + TD defaults). */
export const calibrationOf = (
  filaments: SetFilament[],
  lib: Library = loadLibrary(),
): (LibraryEntry | undefined)[] => filaments.map((f) => lookupOptics(f, lib));
