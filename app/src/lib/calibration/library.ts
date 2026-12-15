// Filament library: fitted optics stored per filament identity, so a calibration is reused wherever the
// filament appears (another set, a swapped-out neighbour). The light model's optics are per filament
// (mut, albedo per channel) plus shared terms (surface reflection, depth, layer); both live here.
import { KEYS, lsMem } from '../state/storage';
import { BUILTIN_SET, type SetFilament } from '../filaments';
import { BUILTIN_PUBLISHED, LEGACY_BUILTIN } from '../publishedFilaments';
import type { RGB } from '../color';
import { P3C_ID } from '../printers';
import type { Model } from '../lightmodel/model';
import type {
  BlackModel,
  BlackParams,
  InteriorModel,
  ModelV2,
} from '../lightmodel/v2/types';

export const LIBRARY_KEY = KEYS.library;

export type OpticsSource = 'calibration' | 'migrated' | 'builtin' | 'import';
/**
 * Optics family (plan 2.6). v1 = legacy kernel with the mirror rback; v2 = reciprocal kernel with
 * physical interior. Optics of different families are never combined in one model.
 */
export type Family = 'v1' | 'v2';

/** The fitted part of an entry; an entry keeps the other family's record here instead of overwriting it. */
export interface FamilyRecord {
  family?: Family;
  optics: { mut: RGB; alb: RGB };
  /** Henyey-Greenstein asymmetry (v2 only) */
  g?: number;
  base?: RGB;
  fittedAt: string;
  source: OpticsSource;
  /** printer the fit was made on (its catalogue model id); absent = P3C (every older entry) */
  printer?: string;
}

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
  /** printer the fit was made on (catalogue model id); absent = P3C, the only printer before this field existed */
  printer?: string;
  /** family of the fields above; absent = 'v1' (every entry written before v2) */
  family?: Family;
  /** v2 only: Henyey-Greenstein asymmetry */
  g?: number;
  /** the record of the other family, kept when a fit in one family replaced the primary of the other */
  other?: FamilyRecord;
  /** the filament set this fit belongs to (set at write time; absent on a fit made before fits were per set) */
  setId?: string;
  /** material identity of that set when the fit was made (sets.ts setIdentity): the calibration that produced it */
  identity?: string;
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
/** Shared terms of a v2 fit (kept apart from the v1 ones: different optics, different meaning). */
export interface SharedTermsV2 {
  ri: number;
  interior: InteriorModel;
  blackModel: BlackModel;
  black?: BlackParams;
  layer: number;
  depth: number;
  fittedAt: string;
  /** the calibration plate the fit read: the v3 plate, or the banded nub plate (calibration/bandedV2.ts) */
  plate: 'v3' | 'banded';
  photos: { raw: boolean }[];
  roofWeight?: number;
  /** mm per head visit; absent (older records) loads as DEFAULT_DEPOSIT */
  deposit?: number | number[];
}
/**
 * Fits that no set owns: the old one-per-filament library entries that no set's stored calibration was made
 * with (see perSet.ts). Kept until the user attaches them to a set or discards them.
 */
export interface FitQuarantine {
  /** one record each (a single family), keyed `<library key>|<family>` */
  entries: Record<string, LibraryEntry>;
  /** the shared terms the old library held, handed over with an attached fit that brings none of its own */
  shared?: SharedTerms;
  sharedByFamily?: { v1?: SharedTerms; v2?: SharedTermsV2 };
}
export interface Library {
  /** 1 = written before families; loadLibrary upgrades to 2 in memory (nothing is deleted) */
  version: 1 | 2;
  /**
   * Per filament set, that set's own fits and shared terms (a Library of its own, keyed by set id). Fits are
   * never shared between sets: a set's status, optics and export read only `sets[its id]`.
   */
  sets?: Record<string, Library>;
  /** fits of the old shared library that no set owns, with the user to decide (perSet.ts) */
  quarantine?: FitQuarantine;
  /** the old shared entries (one per filament). Emptied by the per-set migration, which then sets `perSet`. */
  entries: Record<string, LibraryEntry>;
  /** v1 shared terms, as always (kept in step with sharedByFamily.v1) */
  shared?: SharedTerms;
  sharedByFamily?: { v1?: SharedTerms; v2?: SharedTermsV2 };
  /** set once the old shared entries were assigned to sets (or quarantined): the migration never runs again */
  perSet?: true;
}

/** A set's own fits, read-only: an empty library when it has none (nothing is created). */
export const fitsOf = (lib: Library, setId: string): Library =>
  lib.sets?.[setId] ?? { version: 2, entries: {} };
/** A set's own fits for writing (created on first use); the returned object lives inside `lib`. */
export function fitsForWrite(lib: Library, setId: string): Library {
  lib.sets ??= {};
  return (lib.sets[setId] ??= { version: 2, entries: {} });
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

export function loadLibrary(): Library {
  try {
    const j = JSON.parse(
      lsMem()?.getItem(LIBRARY_KEY) ?? 'null',
    ) as Library | null;
    if (
      j &&
      (j.version === 1 || j.version === 2) &&
      j.entries &&
      typeof j.entries === 'object'
    )
      return upgradeLibrary(j);
  } catch {
    /* corrupt: start empty */
  }
  return { version: 2, entries: {} };
}

/**
 * Bring a stored library to version 2: the v1 shared terms are mirrored into `sharedByFamily.v1`.
 * Nothing is removed (`shared` and every entry field stay as they were), so a downgrade still reads it.
 */
export function upgradeLibrary(j: Library): Library {
  const by = { ...j.sharedByFamily };
  if (!by.v1 && j.shared) by.v1 = j.shared;
  return {
    ...j,
    version: 2,
    ...(by.v1 || by.v2 ? { sharedByFamily: by } : {}),
  };
}

/** Printer a stored entry was fitted on: its own id, or the P3C for an entry from before the field. */
export const entryPrinter = (e: LibraryEntry): string => e.printer ?? P3C_ID;

export const sharedV1 = (lib: Library): SharedTerms | undefined =>
  lib.sharedByFamily?.v1 ?? lib.shared;
export const sharedV2 = (lib: Library): SharedTermsV2 | undefined =>
  lib.sharedByFamily?.v2;
export function saveLibrary(l: Library): void {
  try {
    lsMem()?.setItem(LIBRARY_KEY, JSON.stringify(l));
  } catch {
    /* storage unavailable or full: the optics still apply for this session */
  }
}
export const clearLibrary = (): void => {
  try {
    lsMem()?.removeItem(LIBRARY_KEY);
  } catch {
    /* ignore */
  }
};

let legacyCache: Map<string, string> | null = null;

/** The entry as the given family's record (a copy with that family's fields), or undefined. */
export function inFamily(
  e: LibraryEntry,
  family: Family,
): LibraryEntry | undefined {
  if ((e.family ?? 'v1') === family) return e;
  const o = e.other;
  if (!o || (o.family ?? 'v1') !== family) return undefined;
  const { other: _drop, g: _g, printer: _p, ...head } = e;
  return { ...head, ...o, family };
}

/**
 * Stored optics of a filament in one family (default 'v1', so existing callers never see v2 optics):
 * the user's library only, or undefined (no fit: nothing owner-fitted is ever returned).
 */
export function lookupOptics(
  f: SetFilament,
  lib: Library = loadLibrary(),
  family: Family = 'v1',
): LibraryEntry | undefined {
  const id = filamentId(f);
  const e = lib.entries[id];
  if (e && sameColor(e, f)) {
    const r = inFamily(e, family);
    if (r) return r;
  }
  // the shipped filaments, and the keys they had earlier, only ever carry v1 optics
  if (family === 'v2') return undefined;
  // optics stored under the key the shipped filament had before its published hex/TD: still its own
  if (!e && !f.id) {
    const old = (legacyCache ??= legacyBuiltinKeys()).get(id);
    const l = old ? lib.entries[old] : undefined;
    const lv = l && inFamily(l, 'v1');
    if (lv) return lv;
  }
  // no stored fit: the caller estimates from the published hex and TD (genericOptics.ts)
  return undefined;
}

/** Remove a filament's stored fit (and the record under the key the shipped filament had earlier); true when there was one. */
export function forgetOptics(f: SetFilament, lib: Library): boolean {
  const id = filamentId(f);
  const old = f.id ? undefined : (legacyCache ??= legacyBuiltinKeys()).get(id);
  let any = false;
  for (const k of [id, old])
    if (k && lib.entries[k]) {
      delete lib.entries[k];
      any = true;
    }
  return any;
}

export interface Putting {
  optics: { mut: RGB; alb: RGB };
  base?: RGB;
  fittedAt: string;
  source: OpticsSource;
  /** printer the fit was made on (catalogue model id); default: not recorded (= P3C) */
  printer?: string;
  /** family of the fit (default 'v1') */
  family?: Family;
  /** v2: Henyey-Greenstein asymmetry */
  g?: number;
  /** the set the fit was made in, and that set's material identity */
  setId?: string;
  identity?: string;
}
/**
 * Store optics for a filament. A fit replaces the entry's record of the same family; the record of the
 * other family is kept beside it (`other`), never deleted.
 */
export function putOptics(
  lib: Library,
  f: SetFilament,
  p: Putting,
): LibraryEntry {
  const id = filamentId(f);
  const fam: Family = p.family ?? 'v1';
  const prev = lib.entries[id];
  const keep = prev && sameColor(prev, f) ? prev : undefined;
  // the record of the other family that survives this write
  let other: FamilyRecord | undefined;
  if (keep) {
    if ((keep.family ?? 'v1') !== fam) {
      const {
        id: _i,
        brand: _b,
        name: _n,
        hex: _h,
        td: _t,
        other: _o,
        setId: _s,
        identity: _y,
        ...rec
      } = keep;
      other = { ...rec, family: keep.family ?? 'v1' };
    } else other = keep.other;
  }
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
    ...(p.printer ? { printer: p.printer } : {}),
    ...(fam === 'v2' ? { family: 'v2' as const } : {}),
    ...(fam === 'v2' && p.g !== undefined ? { g: p.g } : {}),
    ...(other ? { other } : {}),
    ...(p.setId ? { setId: p.setId } : {}),
    ...(p.identity ? { identity: p.identity } : {}),
  };
  lib.entries[id] = e;
  return e;
}

/** Record v1 shared terms (both the legacy field and the per-family slot). */
export function setSharedV1(lib: Library, t: SharedTerms): void {
  lib.shared = t;
  lib.sharedByFamily = { ...lib.sharedByFamily, v1: t };
  lib.version = 2;
}
export function setSharedV2(lib: Library, t: SharedTermsV2): void {
  lib.sharedByFamily = { ...lib.sharedByFamily, v2: t };
  lib.version = 2;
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

/** Shared terms of a ModelV2 fit. */
export const sharedV2Of = (
  m: ModelV2,
  fittedAt: string,
  photos: { raw: boolean }[] = [],
  roofWeight?: number,
  plate: SharedTermsV2['plate'] = 'v3',
): SharedTermsV2 => ({
  ri: m.ri,
  interior: { ...m.interior },
  blackModel: m.blackModel,
  ...(m.black ? { black: { ...m.black } } : {}),
  layer: m.layer,
  depth: m.depth,
  fittedAt,
  plate,
  photos: photos.map((x) => ({ raw: x.raw })),
  ...(m.deposit !== undefined
    ? { deposit: Array.isArray(m.deposit) ? [...m.deposit] : m.deposit }
    : {}),
  ...(roofWeight ? { roofWeight } : {}),
});

/** Per filament of a set: its stored optics (or undefined = uncalibrated, hex + TD defaults). */
export const calibrationOf = (
  filaments: SetFilament[],
  lib: Library = loadLibrary(),
  family: Family = 'v1',
): (LibraryEntry | undefined)[] =>
  filaments.map((f) => lookupOptics(f, lib, family));
