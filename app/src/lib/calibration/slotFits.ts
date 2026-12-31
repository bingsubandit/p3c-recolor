// The fits and the kept table of a set's stored calibration (its slot), pure: from the stored texts. It only reads
// the texts it is given; a part that cannot be read is skipped with its reason, never guessed.
import { SETUP_VERSION, withDefault } from '../defaultSets';
import { LEGACY_SET_ID, type SetFilament } from '../filaments';
import { P3C_ID } from '../printers';
import { KEYS } from '../state/storage';
import type { RGB } from '../color';
import { filamentKey, identityOfLegacy } from '../userState/identity';
import { setOf } from '../userState/sets';
import {
  calibrationId,
  type CalibrationRecord,
  type FilamentOptics,
  type Problem,
} from '../userState/schema';
import { hash53 } from './card';
import type { ReadingsBlock } from './readings';
import { readingsOfText } from './readings';
import type { Fit, KeptTable } from './records';

/** Stored texts by storage key (localStorage or the IndexedDB `kv` copy); a key with nothing stored is absent. */
export type StoredTexts = Record<string, string | undefined>;

/** A skipped part that is no loss: it can be computed again. */
export const ESTIMATE_SKIPPED = 'an automatic estimate, not a calibration';

export interface SlotFits {
  fits: Fit[];
  tables: KeptTable[];
  /** kept table id -> the stored calibration it is, verbatim */
  tableTexts: Record<string, string>;
  skipped: Problem[];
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
const rgbOf = (x: unknown): RGB | undefined =>
  Array.isArray(x) && x.length === 3 && x.every(Number.isFinite)
    ? ([x[0], x[1], x[2]] as RGB)
    : undefined;
const sameOptics = (
  a: { mut: number[]; alb: number[] },
  b: { mut: number[]; alb: number[] },
) => JSON.stringify([a.mut, a.alb]) === JSON.stringify([b.mut, b.alb]);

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


type Skip = (where: string, reason: string) => void;

/** A stored calibration slot (the CalibrationFile of store.ts) as one record, or null with a skip reason. */
export function slotRecord(
  key: string,
  j: unknown,
  addFilament: (f: SetFilament) => string,
  skip: Skip,
): { record: CalibrationRecord; table: unknown } | null {
  if (j === undefined) return null;
  const where = key;
  if (
    !isObj(j) ||
    j.kind !== 'calibration' ||
    !isObj(j.model) ||
    !isObj(j.table)
  ) {
    skip(where, 'not a calibration');
    return null;
  }
  const m = j.model;
  const mut = Array.isArray(m.mut) ? m.mut.map(rgbOf) : [];
  const alb = Array.isArray(m.albedo) ? m.albedo.map(rgbOf) : [];
  if (
    !mut.length ||
    mut.length !== alb.length ||
    mut.some((x) => !x) ||
    alb.some((x) => !x)
  ) {
    skip(where, 'the model has no readable filaments');
    return null;
  }
  const meta = isObj(j.meta) ? j.meta : {};
  // a table of converted fits holds no measurement of its own: the library has the fits it was baked from
  if (
    meta.uncalibrated === true ||
    j.table.uncalibrated === true ||
    typeof meta.sharedTerms === 'string'
  ) {
    skip(where, ESTIMATE_SKIPPED);
    return null;
  }
  // which filament each slot of the table was made for: the recorded identity, never the position
  let keys: string[] | undefined;
  if (typeof meta.identity === 'string') {
    try {
      const tuples = JSON.parse(meta.identity) as unknown;
      if (
        Array.isArray(tuples) &&
        tuples.length === mut.length &&
        tuples.every((t) => Array.isArray(t) && typeof t[1] === 'string')
      )
        keys = tuples.map((t: unknown[]) =>
          addFilament({
            slot: 0,
            ...(typeof t[0] === 'string' ? { brand: t[0] } : {}),
            name: t[1] as string,
            hex: typeof t[2] === 'string' ? t[2] : '',
            ...(typeof t[4] === 'string' ? { material: t[4] } : {}),
          }),
        );
    } catch {
      /* names no filament */
    }
  }
  if (!keys) {
    skip(where, 'does not say which filaments it is for');
    return null;
  }
  const v2 = m.family === 'v2';
  const gs = Array.isArray(m.g) ? m.g : [];
  const base = Array.isArray(m.measuredBase) ? m.measuredBase.map(rgbOf) : [];
  const filaments: FilamentOptics[] = keys.map((k, i) => ({
    key: k,
    mut: mut[i]!,
    alb: alb[i]!,
    ...(base[i] ? { base: base[i] } : {}),
    ...(v2 && typeof gs[i] === 'number' ? { g: gs[i] as number } : {}),
  }));
  const {
    mut: _m,
    albedo: _a,
    g: _g,
    measuredBase: _b,
    family: _f,
    note: _n,
    ...shared
  } = m;
  const printerModel =
    typeof meta.printer === 'string' && meta.printer ? meta.printer : P3C_ID;
  const family = v2 ? 'v2' : 'v1';
  const fittedAt =
    typeof meta.fittedAt === 'string'
      ? meta.fittedAt
      : new Date(0).toISOString();
  const record: CalibrationRecord = {
    id: calibrationId(printerModel, family, filaments),
    fittedAt,
    printerModel,
    family,
    shared,
    filaments,
    source: meta.provenance ? 'import' : 'calibration',
    ...(typeof meta.provenance === 'string'
      ? { provenance: meta.provenance }
      : {}),
    summary: {
      ...(typeof meta.before === 'number' ? { before: meta.before } : {}),
      ...(typeof meta.after === 'number' ? { after: meta.after } : {}),
      ...(typeof meta.nObservations === 'number'
        ? { nObservations: meta.nObservations }
        : {}),
      ...(meta.partial === true ? { partial: true } : {}),
    },
    ...(typeof j.roofWeight === 'number' ? { roofWeight: j.roofWeight } : {}),
  };
  return { record, table: j.table };
}

interface Slot {
  /** storage key of its text */
  key: string;
  text: string;
  meta: Record<string, unknown>;
  record: CalibrationRecord;
  table: unknown;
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
 * The fits and tables of the stored calibrations of the sets the setup holds (slots of other sets are not read).
 * `taken` is what was taken in before (`CalibrationStore.taken`): an unchanged text gives nothing again.
 */
export function slotFits(
  texts: StoredTexts,
  taken: Record<string, string> = {},
): SlotFits {
  const skipped: Problem[] = [];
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
  const setup =
    isObj(stored) && stored.v === SETUP_VERSION
      ? (stored as { sets?: unknown })
      : null;
  const sets = withDefault(
    (Array.isArray(setup?.sets) ? setup.sets : []).flatMap(
      (s) => setOf(s) ?? [],
    ),
  );

  const slots: Slot[] = [];
  for (const set of sets) {
    const key = slotKeyOf(set.id);
    const j = read(key);
    if (j === undefined) continue;
    const parsed = slotRecord(
      key,
      j,
      (f) => filamentKey(identityOfLegacy(f)),
      (where, reason) => skipped.push({ where, reason }),
    );
    if (!parsed) continue;
    parsed.record.fittedAt ||= epoch;
    const meta = (j as { meta?: unknown }).meta;
    slots.push({
      key,
      text: texts[key]!,
      meta: isObj(meta) ? meta : {},
      ...parsed,
    });
  }

  const fits: Fit[] = [];
  const from: string[] = [];
  for (const slot of slots)
    for (const f of tableFits(slot)) {
      fits.push({
        ...f,
        tableOnly: true,
      });
      from.push(slot.key);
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
  for (const { key, text, meta, record, table } of slots) {
    // a table the app baked from the fits is baked again, not kept
    if (meta.estimateKey !== undefined || taken[key] === hashOf(key)) continue;
    hashes[key] = hashOf(key);
    const order = record.filaments.map((f) => f.key);
    const id = tableId(order, record.filaments, table);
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
    from: tableFrom,
    hashes,
  };
}

/** The storage key of a set's calibration (the set of the particular spools keeps its own). */
export const slotKeyOf = (setId: string): string =>
  setId === LEGACY_SET_ID
    ? KEYS.calibration
    : KEYS.calibrationSetPrefix + setId;
