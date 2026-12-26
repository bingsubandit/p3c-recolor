// Filament library: fitted optics stored per filament identity, so a calibration is reused wherever the
// filament appears (another set, a swapped-out neighbour). The light model's optics are per filament
// (mut, albedo per channel) plus shared terms (surface reflection, depth, layer); both live here.
import { KEYS, lsMem } from '../state/storage';
import { BUILTIN_SET, type SetFilament } from '../filaments';
import { BUILTIN_PUBLISHED, LEGACY_BUILTIN } from '../publishedFilaments';
import type { RGB } from '../color';
import { P3C_ID } from '../printers';
import { filamentKey, identityOfLegacy } from '../userState/identity';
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
  /** library key: the filament key of the user state (`fitKey`); entries older than that carry `filamentId` forms */
  id: string;
  brand?: string;
  name: string;
  /** material of the filament it was fitted for; absent on an older entry, which then matches any material */
  material?: string;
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
  /** the v1 terms of this fit where they differ from the ones its set holds now; absent = the set's */
  shared?: ShapeTerms;
}
/** The shared terms a fit's optics depend on. */
export type ShapeTerms = Pick<SharedTerms, 'rback' | 'ri' | 'layer' | 'depth'>;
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
  /**
   * Fits that a Reset took out of matching, kept so that nothing is deleted silently (same shape as the quarantine, keyed
   * `<library key>|<family>|<fitted at>`). Never read by matching.
   */
  history?: FitQuarantine;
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

/**
 * Key a fit is stored under: brand, line, colour and material of the filament (userState/identity.ts). Hex and TD are
 * attributes, so correcting a published hex never orphans a fit.
 */
export const fitKey = (f: SetFilament): string =>
  filamentKey(identityOfLegacy(f));

/** Identity of a filament as the card plans and older libraries keep it: its explicit id, else brand + name + hex + TD. */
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
 * The keys under which a filament's fit may be stored, newest form first: its filament key, then the forms older
 * libraries used (explicit id, brand + name + hex + TD, and the key a shipped filament had before its published hex).
 */
function storedKeys(f: SetFilament): string[] {
  const id = filamentId(f);
  const old = f.id ? undefined : (legacyCache ??= legacyBuiltinKeys()).get(id);
  return [
    ...new Set(
      [fitKey(f), f.id ? `id:${f.id}` : undefined, id, old].filter(
        (k): k is string => !!k,
      ),
    ),
  ];
}

/** The key of the entry holding a filament's fit, if any: an exact key first, else an older entry of the same brand and name. */
function findKey(f: SetFilament, lib: Library): string | undefined {
  for (const k of storedKeys(f)) if (lib.entries[k]) return k;
  // an entry made before fits were keyed by identity names no material and carries a hex that may since have been
  // corrected: it belongs to the filament of the same brand and name
  const brand = norm(f.brand);
  const name = norm(f.name);
  return Object.keys(lib.entries).find((k) => {
    const e = lib.entries[k];
    return !e.material && norm(e.brand) === brand && norm(e.name) === name;
  });
}

/**
 * Stored optics of a filament in one family (default 'v1', so existing callers never see v2 optics):
 * the user's library only, or undefined (no fit: the caller estimates from the published hex and TD).
 */
export function lookupOptics(
  f: SetFilament,
  lib: Library = loadLibrary(),
  family: Family = 'v1',
): LibraryEntry | undefined {
  const k = findKey(f, lib);
  const e = k ? lib.entries[k] : undefined;
  return e && inFamily(e, family);
}

/** Remove a filament's stored fit under every key it may have; true when there was one. */
export function forgetOptics(f: SetFilament, lib: Library): boolean {
  let any = false;
  const k = findKey(f, lib);
  for (const key of new Set([...storedKeys(f), ...(k ? [k] : [])]))
    if (lib.entries[key]) {
      delete lib.entries[key];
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
  const id = fitKey(f);
  const fam: Family = p.family ?? 'v1';
  const prevKey = findKey(f, lib);
  const keep = prevKey ? lib.entries[prevKey] : undefined;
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
        material: _m,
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
    material: identityOfLegacy(f).material,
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
  // the entry moves to the filament key; the key it was found under (an older form) goes
  for (const k of storedKeys(f)) delete lib.entries[k];
  if (prevKey) delete lib.entries[prevKey];
  lib.entries[id] = e;
  return e;
}

/** Record v1 shared terms (both the legacy field and the per-family slot). */
export function setSharedV1(lib: Library, t: SharedTerms): void {
  lib.shared = t;
  lib.sharedByFamily = { ...lib.sharedByFamily, v1: t };
  lib.version = 2;
}
const shapeOf = (t: ShapeTerms): ShapeTerms => ({
  rback: t.rback,
  ri: t.ri,
  layer: t.layer,
  depth: t.depth,
});
const sameShape = (a: ShapeTerms, b: ShapeTerms): boolean =>
  a.rback === b.rback &&
  a.ri === b.ri &&
  a.layer === b.layer &&
  a.depth === b.depth;

/**
 * Record the v1 terms of a new fit without relabelling the set's other fits: when the terms change, the entries the
 * new fit did not write (`fitted`) keep the old ones on themselves.
 */
export function replaceSharedV1(
  lib: Library,
  t: SharedTerms,
  fitted: ReadonlySet<LibraryEntry>,
): void {
  const old = sharedV1(lib);
  if (old && !sameShape(old, t))
    for (const e of Object.values(lib.entries))
      if (!fitted.has(e)) e.shared ??= shapeOf(old);
  setSharedV1(lib, t);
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
