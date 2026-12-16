// Migration of the old one-fit-per-filament library to fits that belong to one filament set each.
//
// Rule (no guessing): an old library fit is assigned to every set whose stored calibration table was made with
// it, i.e. the table's own optics for that filament slot are the fit's optics, number for number (both were
// written from the same fitted model, so a copy is bit-identical after the JSON round trip). A table that was
// made without a fit, an uncalibrated estimate or a table from another family never matches. A reset deletes the set's
// stored table, so a set that was reset (the old reset mask) matches nothing and never gets back the fit it ignored. What no set owns goes to `lib.quarantine`:
// kept, announced, and attached to a set or discarded only by the user. Running it again does nothing (the old
// entries are gone after the first run, and `lib.perSet` says so); if old top-level entries reappear (an old tab
// wrote them) it runs again and never overwrites a held entry.
import type { FilamentSet } from '../filaments';
import type { Calibration } from './store';
import {
  type Family,
  type FitQuarantine,
  type Library,
  type LibraryEntry,
  type SharedTerms,
  type SharedTermsV2,
  filamentId,
  fitsForWrite,
  fitsOf,
  inFamily,
  lookupOptics,
  putOptics,
  sharedOf,
  sharedV1,
  sharedV2,
  sharedV2Of,
  setSharedV1,
  setSharedV2,
} from './library';

export interface MigrationSet {
  set: FilamentSet;
  /** the set's stored calibration table, or null when it has none */
  stored: Calibration | null;
}

const same3 = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);
const sameOptics = (
  a: { mut: readonly number[]; alb: readonly number[] },
  b: { mut: readonly number[]; alb: readonly number[] },
) => same3(a.mut, b.mut) && same3(a.alb, b.alb);

const FAMILIES: Family[] = ['v1', 'v2'];

export interface MigrationReport {
  /** per set id, the number of fit records it received */
  assigned: Record<string, number>;
  /** records moved to the quarantine */
  quarantined: number;
}

/** Move the old shared entries of `lib` into per-set fits and the quarantine. Returns null when there was nothing to move. */
export function migrateToPerSet(
  lib: Library,
  sets: readonly MigrationSet[],
): MigrationReport | null {
  const hasShared = !!(lib.shared || lib.sharedByFamily);
  if (!Object.keys(lib.entries).length && !hasShared) return null;
  const legacy: Library = {
    version: 2,
    entries: lib.entries,
    ...(lib.shared ? { shared: lib.shared } : {}),
    ...(lib.sharedByFamily ? { sharedByFamily: lib.sharedByFamily } : {}),
  };
  const consumed = new Set<string>();
  const assigned: Record<string, number> = {};
  for (const { set, stored: c } of sets) {
    if (!c || c.meta.uncalibrated) continue;
    if (c.model.filaments.length !== set.filaments.length) continue;
    for (const fam of FAMILIES) {
      const tableOptics =
        fam === 'v2'
          ? c.modelV2?.filaments
          : c.modelV2
            ? undefined
            : c.model.filaments;
      if (!tableOptics) continue;
      let got = 0;
      set.filaments.forEach((f, i) => {
        const r = lookupOptics(f, legacy, fam);
        if (!r || !sameOptics(r.optics, tableOptics[i])) return;
        const sub = fitsForWrite(lib, set.id);
        putOptics(sub, f, {
          optics: r.optics,
          ...(r.base ? { base: r.base } : {}),
          fittedAt: r.fittedAt,
          source: r.source,
          ...(r.printer ? { printer: r.printer } : {}),
          family: fam,
          ...(r.g !== undefined ? { g: r.g } : {}),
          setId: set.id,
          ...(c.meta.identity ? { identity: c.meta.identity } : {}),
        });
        consumed.add(`${r.id}|${fam}`);
        got++;
      });
      if (!got) continue;
      const sub = fitsForWrite(lib, set.id);
      assigned[set.id] = (assigned[set.id] ?? 0) + got;
      // the shared terms of the fit: the old library's when they are the table's, else the table's own
      if (fam === 'v1') {
        const old = sharedV1(legacy);
        const m = c.model;
        const own =
          old &&
          old.rback === m.rback &&
          old.ri === m.ri &&
          old.layer === m.layer &&
          old.depth === m.depth;
        if (!sharedV1(sub))
          setSharedV1(
            sub,
            own ? old : sharedOf(m, c.meta.fittedAt, c.roofWeight),
          );
      } else if (c.modelV2 && !sharedV2(sub)) {
        const m = c.modelV2;
        const old = sharedV2(legacy);
        const own =
          old &&
          old.ri === m.ri &&
          old.layer === m.layer &&
          old.depth === m.depth &&
          JSON.stringify(old.interior) === JSON.stringify(m.interior);
        setSharedV2(
          sub,
          own ? old : sharedV2Of(m, c.meta.fittedAt, [], c.roofWeight, 'v3'),
        );
      }
    }
  }
  // what no set's table was made with: kept, with the shared terms it was fitted with
  const q: FitQuarantine = lib.quarantine ?? { entries: {} };
  let moved = 0;
  for (const [k, e] of Object.entries(lib.entries))
    for (const fam of FAMILIES) {
      const r = inFamily(e, fam);
      if (!r || consumed.has(`${k}|${fam}`)) continue;
      const { other: _o, ...rec } = r;
      const held = { ...rec, family: fam };
      // a re-run (an old tab wrote top-level entries again) never overwrites a held entry: an identical one is
      // already there, a different one is kept beside it under a numbered key
      let key = `${k}|${fam}`;
      let dup = false;
      for (let n = 2; q.entries[key]; n++) {
        if (JSON.stringify(q.entries[key]) === JSON.stringify(held)) {
          dup = true;
          break;
        }
        key = `${k}|${fam}#${n}`;
      }
      if (dup) continue;
      q.entries[key] = held;
      moved++;
    }
  if (moved) {
    if (lib.shared && !q.shared) q.shared = lib.shared;
    if (lib.sharedByFamily && !q.sharedByFamily)
      q.sharedByFamily = lib.sharedByFamily;
    lib.quarantine = q;
  }
  lib.entries = {};
  delete lib.shared;
  delete lib.sharedByFamily;
  lib.perSet = true;
  return { assigned, quarantined: moved };
}

/** Number of quarantined fit records. */
export const quarantineCount = (lib: Library): number =>
  Object.keys(lib.quarantine?.entries ?? {}).length;

/**
 * Attach the quarantined fits that belong to a filament of `set` (same filament identity) to that set; the
 * others stay in quarantine. Never overwrites: a filament that already has a record of its own in that set and
 * family keeps it, its quarantined entry stays held (nothing is lost) and its name goes to `report.kept`.
 * Returns how many were attached.
 */
export function attachQuarantine(
  lib: Library,
  set: FilamentSet,
  identity?: string,
  report?: { kept: string[] },
): number {
  const q = lib.quarantine;
  if (!q) return 0;
  let n = 0;
  for (const [k, e] of Object.entries(q.entries)) {
    const fam: Family = e.family ?? 'v1';
    const one = { version: 2 as const, entries: { [e.id]: e } };
    const f = set.filaments.find((x) => lookupOptics(x, one, fam));
    if (!f) continue;
    if (lookupOptics(f, fitsOf(lib, set.id), fam)) {
      if (report && !report.kept.includes(f.name)) report.kept.push(f.name);
      continue;
    }
    const r = lookupOptics(f, one, fam) as LibraryEntry;
    const sub = fitsForWrite(lib, set.id);
    putOptics(sub, f, {
      optics: r.optics,
      ...(r.base ? { base: r.base } : {}),
      fittedAt: r.fittedAt,
      source: r.source,
      ...(r.printer ? { printer: r.printer } : {}),
      family: fam,
      ...(r.g !== undefined ? { g: r.g } : {}),
      setId: set.id,
      ...(identity ? { identity } : {}),
    });
    if (fam === 'v1' && !sharedV1(sub)) {
      const t: SharedTerms | undefined = q.sharedByFamily?.v1 ?? q.shared;
      if (t) setSharedV1(sub, t);
    }
    if (fam === 'v2' && !sharedV2(sub)) {
      const t: SharedTermsV2 | undefined = q.sharedByFamily?.v2;
      if (t) setSharedV2(sub, t);
    }
    delete q.entries[k];
    n++;
  }
  if (!Object.keys(q.entries).length) delete lib.quarantine;
  return n;
}

export function discardQuarantine(lib: Library): void {
  delete lib.quarantine;
}

/**
 * Another set's fit of the same filament identity: the prior mean and starting point of a set that has no fit of its
 * own for that filament (sets.ts composeInputs). It does not make that set calibrated and is never written to its fits.
 * When several other sets have one, the most recently fitted wins (a record with no parsable date is oldest; ties go to
 * the first set in the library).
 */
export function otherSetFit(
  lib: Library,
  setId: string,
  f: FilamentSet['filaments'][number],
  family: Family = 'v1',
): { setId: string; entry: LibraryEntry } | undefined {
  let best: { setId: string; entry: LibraryEntry; at: number } | undefined;
  for (const id of Object.keys(lib.sets ?? {})) {
    if (id === setId) continue;
    const fits = fitsOf(lib, id);
    // a filament that was never fitted here has no id yet; a fit elsewhere stamped it (recordFit: the id is the
    // identity key the filament had), so look for that too
    const e =
      lookupOptics(f, fits, family) ??
      (f.id
        ? undefined
        : lookupOptics({ ...f, id: filamentId(f) }, fits, family));
    if (!e) continue;
    const at = Date.parse(e.fittedAt);
    const t = Number.isFinite(at) ? at : -Infinity;
    if (!best || t > best.at) best = { setId: id, entry: e, at: t };
  }
  return best && { setId: best.setId, entry: best.entry };
}

/**
 * A set forked or copied from another starts with that set's fits of the filaments it still has (same
 * identity): they are copied into the new set's own fits, stamped with its id, source and dates kept. The origin is
 * not touched, and from here on the two never read each other. Returns how many records were copied.
 */
export function forkFits(
  lib: Library,
  from: FilamentSet,
  to: FilamentSet,
  identity?: string,
): number {
  const src = fitsOf(lib, from.id);
  let n = 0;
  for (const fam of FAMILIES)
    for (const f of to.filaments) {
      const r = lookupOptics(f, src, fam);
      if (!r) continue;
      putOptics(fitsForWrite(lib, to.id), f, {
        optics: r.optics,
        ...(r.base ? { base: r.base } : {}),
        fittedAt: r.fittedAt,
        source: r.source,
        ...(r.printer ? { printer: r.printer } : {}),
        family: fam,
        ...(r.g !== undefined ? { g: r.g } : {}),
        setId: to.id,
        ...(identity ? { identity } : {}),
      });
      n++;
    }
  if (n) {
    const dst = fitsForWrite(lib, to.id);
    if (src.shared && !dst.shared) setSharedV1(dst, src.shared);
    const v2 = sharedV2(src);
    if (v2 && !sharedV2(dst)) setSharedV2(dst, v2);
  }
  return n;
}
