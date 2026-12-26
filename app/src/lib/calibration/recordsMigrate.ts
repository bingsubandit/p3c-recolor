// The migration into the one calibration store, pure: from the stored texts to the fits and the kept tables. It
// only reads the texts it is given; a part that cannot be read is skipped with its reason, never guessed.
import { upgradeSetup, usedOldSet, withDefault } from '../defaultSets';
import { LEGACY_SET_ID, type FilamentSet } from '../filaments';
import { genericShared } from '../genericOptics';
import { P3C_ID } from '../printers';
import { KEYS } from '../state/storage';
import { filamentKey, identityOfLegacy } from '../userState/identity';
import { setOf, slotRecord, type LegacyTexts } from '../userState/migrate';
import type {
  CalibrationRecord,
  CalibrationSource,
  Problem,
} from '../userState/schema';
import { hash53 } from './card';
import {
  fitKey,
  inFamily,
  lookupOptics,
  sharedV1,
  sharedV2,
  upgradeLibrary,
  type Family,
  type Library,
  type LibraryEntry,
} from './library';
import * as PerSet from './perSet';
import { readingsOfText, type ReadingsBlock } from './readings';
import type { Fit, KeptTable } from './records';
import { parseCalibration, type Calibration } from './store';

export interface RecordsMigration {
  fits: Fit[];
  tables: KeptTable[];
  /** kept table id -> the stored calibration it is, verbatim */
  tableTexts: Record<string, string>;
  skipped: Problem[];
  /** fits that cannot be read, verbatim */
  aside: unknown[];
  /** kept table id -> the key of the stored text it is from */
  from: Record<string, string>;
  /** stored keys that gave something -> hash of their text */
  hashes: Record<string, string>;
}

export const ASSUMED =
  'the shared terms of this fit were not stored and are assumed';
/** Content id of a kept table: its filaments, the optics it was baked from and the table itself. */
export const tableId = (
  order: readonly string[],
  optics: readonly { mut: number[]; alb: number[] }[],
  table: unknown,
): string =>
  hash53(JSON.stringify([order, optics.map((f) => [f.mut, f.alb]), table]));
const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const epoch = new Date(0).toISOString();
const rgb = (x: unknown): boolean =>
  Array.isArray(x) && x.length === 3 && x.every(Number.isFinite);
const sameOptics = (
  a: { mut: number[]; alb: number[] },
  b: { mut: number[]; alb: number[] },
) => JSON.stringify([a.mut, a.alb]) === JSON.stringify([b.mut, b.alb]);
const sourceOf = (s: string): CalibrationSource =>
  s === 'import' || s === 'calibration' ? s : 'migrated';

/** The terms the fit's readings say it started from (a fit never changes them), over the label it carries. */
export function termsFromReadings(
  blocks: readonly ReadingsBlock[],
  fit: Pick<Fit, 'meta' | 'optics'>,
): Record<string, unknown> | undefined {
  if (fit.meta.family !== 'v1') return undefined;
  const b = blocks.find(
    (x) =>
      x.fittedAt === fit.meta.fittedAt &&
      x.printer === fit.meta.printerModel &&
      x.fitted.some(
        (f) => f.key === fit.optics.key && sameOptics(f, fit.optics),
      ),
  );
  if (!b) return undefined;
  const { rback, ri, layer, depth } = b.start;
  return { ...fit.meta.shared, rback, ri, layer, depth };
}

/** The fits of one library container, with the filament keys today's matching would give them to. */
function libraryFits(
  lib: Library,
  sets: readonly FilamentSet[],
  retired: boolean,
  where: string,
  skipped: Problem[],
  aside: unknown[],
  held = false,
): Fit[] {
  return Object.entries(lib.entries ?? {}).flatMap(([at, entry]) => {
    if (!isObj(entry) || typeof entry.name !== 'string') {
      skipped.push({ where: `${where} ${at}`, reason: 'not a fit' });
      return [];
    }
    // held entries are keyed by more than the filament: match them under their own id
    const key = retired && typeof entry.id === 'string' ? entry.id : at;
    const one: Library = { version: 2, entries: { [key]: entry } };
    return (['v1', 'v2'] as Family[]).flatMap((family) => {
      const e = inFamily(entry, family);
      if (!e) return [];
      const { mut, alb } = e.optics ?? {};
      if (!rgb(mut) || !rgb(alb) || typeof e.fittedAt !== 'string') {
        skipped.push({ where: `${where} ${at}`, reason: 'bad optics' });
        aside.push({ where: `${where} ${at}`, entry: e });
        return [];
      }
      const keys = new Set(
        sets.flatMap((s) =>
          s.filaments
            .filter((f) => lookupOptics(f, one, family))
            .map((f) => fitKey(f)),
        ),
      );
      if (!keys.size) keys.add(filamentKey(identityOfLegacy(e)));
      return [...keys].map((k) => ({
        ...fitOf(
          lib,
          e.fittedAt ? e : { ...e, fittedAt: epoch },
          family,
          k,
          retired,
        ),
        ...(held ? { held } : {}),
      }));
    });
  });
}

function fitOf(
  lib: Library,
  e: LibraryEntry,
  family: Family,
  key: string,
  retired: boolean,
): Fit {
  let shared: Record<string, unknown> | undefined;
  let assumed = false;
  if (family === 'v1') {
    const set = sharedV1(lib);
    const t = e.shared ?? set;
    assumed = !t;
    const { rback, ri, layer, depth } = t ?? genericShared();
    shared = {
      rback,
      ri,
      layer,
      depth,
      fittedAt: e.fittedAt,
      ...(set?.roofWeight ? { roofWeight: set.roofWeight } : {}),
    };
  } else {
    const s = sharedV2(lib);
    if (s) shared = { ...s };
  }
  return {
    meta: {
      fittedAt: e.fittedAt,
      printerModel: e.printer || P3C_ID,
      family,
      ...(shared ? { shared } : {}),
      source: sourceOf(e.source),
      ...(assumed ? { provenance: ASSUMED } : {}),
    },
    optics: {
      key,
      mut: e.optics.mut,
      alb: e.optics.alb,
      ...(e.base ? { base: e.base } : {}),
      ...(typeof e.g === 'number' ? { g: e.g } : {}),
    },
    retired,
    ...(family === 'v1' && e.shared ? { own: true } : {}),
  };
}

interface Slot {
  /** storage key of its text */
  key: string;
  setId: string;
  text: string;
  meta: Record<string, unknown>;
  record: CalibrationRecord;
}

/**
 * The fits of a stored calibration that the library may not hold. A fit counts where the app would take it from the
 * table today (a complete v1 calibration); of a partial one only the filaments it names, and like a v2 table's those
 * are kept retired.
 */
function tableFits({ meta, record }: Slot): Fit[] {
  const named = meta.partial
    ? new Set(
        Array.isArray(meta.calibratedKeys)
          ? (meta.calibratedKeys as string[])
          : [],
      )
    : undefined;
  // a table the app baked from the fits (again) holds nothing the fits do not
  if (meta.estimateKey !== undefined) return [];
  const s = record.shared ?? {};
  const shared =
    record.family === 'v1'
      ? {
          rback: s.rback,
          ri: s.ri,
          layer: s.layer,
          depth: s.depth,
          fittedAt: record.fittedAt,
          ...(record.roofWeight ? { roofWeight: record.roofWeight } : {}),
        }
      : { ...s, fittedAt: record.fittedAt };
  return record.filaments
    .filter((f) => !named || named.has(f.key))
    .map((optics) => ({
      meta: {
        fittedAt: record.fittedAt,
        printerModel: record.printerModel,
        family: record.family,
        shared,
        source: record.source,
        ...(record.provenance ? { provenance: record.provenance } : {}),
        ...(record.summary && Object.keys(record.summary).length
          ? { summary: record.summary }
          : {}),
        ...(record.roofWeight ? { roofWeight: record.roofWeight } : {}),
      },
      optics,
      retired: !!named || record.family === 'v2',
    }));
}

/**
 * Read every stored calibration. The fits come in today's order of preference: the active set's first. `taken` is what
 * was taken in before (`CalibrationStore.taken`): an unchanged text gives nothing again, so that a table naming no
 * filaments is never matched by position to a set edited since. Without it this is the first migration.
 */
export function migrateToRecords(
  texts: LegacyTexts,
  taken: Record<string, string> = {},
): RecordsMigration {
  const skipped: Problem[] = [];
  const aside: unknown[] = [];
  const read = (key: string): unknown => {
    const t = texts[key];
    if (t === undefined) return undefined;
    try {
      return JSON.parse(t) as unknown;
    } catch {
      skipped.push({ where: key, reason: 'not valid JSON' });
      return undefined;
    }
  };

  const stored = read(KEYS.setup);
  const setup = isObj(stored ?? {})
    ? (upgradeSetup(
        (stored ?? null) as Record<string, unknown> | null,
        usedOldSet(texts),
      ) as { sets?: unknown; setId?: unknown } | null)
    : null;
  const sets = withDefault(
    (Array.isArray(setup?.sets) ? setup.sets : []).flatMap(
      (s) => setOf(s) ?? [],
    ),
  );

  // ---- the stored calibrations, one slot per set
  const slots: Slot[] = [];
  for (const k of Object.keys(texts).sort()) {
    const setId =
      k === KEYS.calibration
        ? LEGACY_SET_ID
        : k.startsWith(KEYS.calibrationSetPrefix)
          ? k.slice(KEYS.calibrationSetPrefix.length)
          : undefined;
    const j = setId === undefined ? undefined : read(k);
    if (setId === undefined || j === undefined) continue;
    const record = slotRecord(
      k,
      j,
      setId,
      (f) => filamentKey(identityOfLegacy(f)),
      (where, reason) => skipped.push({ where, reason }),
    );
    if (!record) continue;
    // a table that does not say what it was made for belongs to the filaments of its set
    const set = sets.find((s) => s.id === setId);
    if (
      record.held &&
      setId !== LEGACY_SET_ID &&
      set?.filaments.length === record.filaments.length
    )
      record.filaments = record.filaments.map((f, i) => ({
        ...f,
        key: fitKey(set.filaments[i]),
      }));
    record.fittedAt ||= epoch;
    const meta = (j as { meta?: unknown }).meta;
    slots.push({
      key: k,
      setId,
      text: texts[k]!,
      meta: isObj(meta) ? meta : {},
      record,
    });
  }

  // ---- the library; entries from before fits were per set are placed as the app places them today
  const libRaw = read(KEYS.library);
  let lib: Library | undefined;
  if (isObj(libRaw) && isObj(libRaw.entries))
    lib = upgradeLibrary(libRaw as unknown as Library);
  else if (libRaw !== undefined)
    skipped.push({ where: KEYS.library, reason: 'not a filament library' });
  const fits: Fit[] = [];
  if (lib) {
    if (Object.keys(lib.entries).length || lib.shared || lib.sharedByFamily)
      PerSet.migrateToPerSet(
        lib,
        sets.map((set) => {
          const slot = slots.find((s) => s.setId === set.id);
          return { set, stored: slot ? calibrationOf(slot) : null };
        }),
      );
    const active = String(setup?.setId);
    const ids = Object.keys(lib.sets ?? {}).sort(
      (a, b) => Number(b === active) - Number(a === active),
    );
    for (const id of ids)
      fits.push(
        ...libraryFits(
          lib.sets![id],
          sets,
          false,
          `library ${id}`,
          skipped,
          aside,
        ),
      );
    // fits no set owns (quarantine) and fits a Reset took out (history) are kept, out of matching
    for (const [name, held] of [
      ['quarantine', lib.quarantine],
      ['history', lib.history],
    ] as const)
      if (held && isObj(held.entries))
        fits.push(
          ...libraryFits(
            {
              version: 2,
              entries: held.entries,
              sharedByFamily:
                held.sharedByFamily ??
                (held.shared ? { v1: held.shared } : undefined),
            },
            sets,
            true,
            name,
            skipped,
            aside,
            name === 'quarantine',
          ),
        );
  }

  // ---- what only a table holds
  const inLibrary = new Set(
    fits.map((f) =>
      JSON.stringify([f.meta.family, f.optics.mut, f.optics.alb]),
    ),
  );
  const fitted = new Set(fits.map((f) => f.optics.key));
  const from = fits.map(() => KEYS.library as string);
  const listed = new Set(sets.map((s) => s.id));
  for (const slot of slots) {
    const found = tableFits(slot)
      .filter(
        (f) =>
          !inLibrary.has(
            JSON.stringify([f.meta.family, f.optics.mut, f.optics.alb]),
          ),
      )
      .map((f) => ({
        ...f,
        tableOnly: true,
        // of a set that no longer exists, or naming no filament: kept, out of use
        retired:
          f.retired ||
          !listed.has(slot.setId) ||
          f.optics.key.startsWith('?slot|'),
      }));
    fits.push(...found, ...renamed(slot));
    while (from.length < fits.length) from.push(slot.key);
  }

  /**
   * Before the first migration only: a filament renamed in the last session of the earlier version has no fit under
   * its new name yet; that version would give it the one of its slot at its next start.
   */
  function renamed(slot: Slot): Fit[] {
    if (Object.keys(taken).length) return [];
    const set = sets.find((s) => s.id === slot.setId);
    const { meta, record } = slot;
    if (
      !set ||
      slot.setId === LEGACY_SET_ID ||
      set.filaments.length !== record.filaments.length ||
      record.family !== 'v1' ||
      record.held ||
      meta.partial ||
      meta.sharedTerms !== undefined
    )
      return [];
    return tableFits(slot).flatMap((f, i) => {
      const key = fitKey(set.filaments[i]);
      return f.optics.key === key || fitted.has(key)
        ? []
        : [{ ...f, optics: { ...f.optics, key } }];
    });
  }

  const blocks = readingsOfText(texts[KEYS.readings]);
  for (const f of fits) {
    const shared = termsFromReadings(blocks, f);
    if (!shared) continue;
    f.meta = { ...f.meta, shared };
    if (f.meta.provenance === ASSUMED) delete f.meta.provenance;
  }

  const hashes: Record<string, string> = {};
  const hashOf = (key: string) => hash53(texts[key] ?? '');
  const fresh = fits.filter((_, i) => {
    const key = from[i];
    hashes[key] = hashOf(key);
    return taken[key]?.replace('!', '') !== hashes[key];
  });
  const tables = new Map<string, KeptTable>();
  const tableTexts: Record<string, string> = {};
  const tableFrom: Record<string, string> = {};
  for (const { key, text, meta, record } of slots) {
    // a table the app baked from the fits is baked again, not kept
    if (meta.estimateKey !== undefined || taken[key] === hashOf(key)) continue;
    hashes[key] = hashOf(key);
    const order = record.filaments.map((f) => f.key);
    const id = tableId(order, record.filaments, record.legacyTable!.table);
    tables.set(id, {
      id,
      order,
      of: tableId(order, record.filaments, null),
    });
    tableTexts[id] ??= text;
    tableFrom[id] ??= key;
  }
  return {
    fits: fresh,
    tables: [...tables.values()],
    tableTexts,
    skipped,
    aside,
    from: tableFrom,
    hashes,
  };
}

/** A slot as far as the per-set placing reads it: its optics, terms and meta. */
function calibrationOf({ text }: Slot): Calibration | null {
  try {
    return parseCalibration(text);
  } catch {
    return null;
  }
}
