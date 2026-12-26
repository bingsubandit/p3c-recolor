// The one calibration store in the setup file (same format): its records with their tables and readings, and back.
import { genericShared } from '../genericOptics';
import { attachReadings } from '../userState/migrate';
import type { CalibrationRecord, UserState } from '../userState/schema';
import type { ReadingsBlock } from './readings';
import {
  addAlias,
  addFits,
  isRetired,
  type CalibrationStore,
  type Fit,
  type KeptTable,
} from './records';
import { ASSUMED, tableId } from './recordsMigrate';

type FileCalibrations = Pick<
  UserState,
  'calibrations' | 'retired' | 'aliases' | 'supersededReadings'
>;

const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The record's own table: a kept one of exactly its filaments and optics. */
function ownTable(
  r: CalibrationRecord,
  tables: readonly KeptTable[],
  texts: Record<string, string>,
): CalibrationRecord['legacyTable'] {
  for (const { id, order } of tables) {
    if (!texts[id] || !r.filaments.every((f) => order.includes(f.key)))
      continue;
    const j = JSON.parse(texts[id]) as {
      model: { mut: unknown[]; albedo: unknown[]; family?: string };
      table: unknown;
    };
    if (
      (j.model.family === 'v2') === (r.family === 'v2') &&
      order.every((key, i) =>
        r.filaments.some(
          (f) =>
            f.key === key &&
            eq(f.mut, j.model.mut[i]) &&
            eq(f.alb, j.model.albedo[i]),
        ),
      )
    )
      return { order, table: j.table };
  }
  return undefined;
}

export function toFileCalibrations(
  store: CalibrationStore,
  tableTexts: Record<string, string>,
  readings: ReadingsBlock[] = [],
): FileCalibrations {
  const calibrations = store.records.map((r): CalibrationRecord => {
    const table = ownTable(r, store.tables, tableTexts);
    return {
      ...r,
      ...(r.filaments.every((f) => isRetired(store, r.id, f.key))
        ? { held: true as const }
        : {}),
      ...(table ? { legacyTable: table } : {}),
    };
  });
  const superseded = attachReadings(calibrations, readings);
  return {
    calibrations,
    ...(store.retired.length ? { retired: store.retired } : {}),
    ...(Object.keys(store.aliases).length ? { aliases: store.aliases } : {}),
    ...(superseded.length ? { supersededReadings: superseded } : {}),
  };
}

/** A record's table as a stored calibration (calibration/store.ts). */
function tableText(r: CalibrationRecord): [KeptTable, string] | undefined {
  const t = r.legacyTable;
  if (!t) return undefined;
  const optics = t.order.map((k) => r.filaments.find((f) => f.key === k));
  if (!optics.every((f) => !!f)) return undefined;
  const { fittedAt: _at, roofWeight: _w, ...shared } = r.shared ?? {};
  const v2 = r.family === 'v2';
  const text = JSON.stringify({
    app: 'p3c-recolor',
    kind: 'calibration',
    version: v2 ? 2 : 1,
    meta: {
      fittedAt: r.fittedAt,
      printer: r.printerModel,
      ...r.summary,
      ...(r.provenance ? { provenance: r.provenance } : {}),
    },
    model: {
      ...shared,
      mut: optics.map((f) => f.mut),
      albedo: optics.map((f) => f.alb),
      ...(optics.every((f) => f.base)
        ? { measuredBase: optics.map((f) => f.base) }
        : {}),
      ...(v2 ? { family: 'v2', g: optics.map((f) => f.g ?? 0) } : {}),
    },
    table: t.table,
    ...(r.roofWeight ? { roofWeight: r.roofWeight } : {}),
  });
  return [{ id: tableId(t.order, optics, t.table), order: t.order }, text];
}

/**
 * Add a file's calibrations to a store: nothing that is there changes, and a fit is retired only when the file says
 * so and the store did not have it. Readings are added by the caller (readings.ts `addReadings`).
 */
export function mergeFileCalibrations(
  store: CalibrationStore,
  file: FileCalibrations,
): { store: CalibrationStore; tableTexts: Record<string, string> } {
  const retired = new Set(
    (file.retired ?? []).map((r) => `${r.record}|${r.key}`),
  );
  // a file of before the one store gives a set's terms to its newest group of fits only; the others share them
  const termsOf = (r: CalibrationRecord) =>
    file.calibrations
      .filter((o) => o.shared && o.family === r.family && o.setId === r.setId)
      .sort((a, b) => b.fittedAt.localeCompare(a.fittedAt))[0]?.shared;
  const fits = file.calibrations.flatMap((r): Fit[] => {
    const {
      id,
      filaments,
      legacyTable: _t,
      readings: _r,
      held,
      setId: _s,
      ...meta
    } = r;
    if (!meta.shared && meta.family === 'v1') {
      const near = termsOf(r);
      meta.shared = {
        ...(near ?? genericShared()),
        fittedAt: meta.fittedAt,
      };
      if (!near) meta.provenance = ASSUMED;
    }
    return filaments
      .filter((f) => !f.key.startsWith('?slot|'))
      .map((optics) => ({
        meta,
        optics,
        retired: !!held || retired.has(`${id}|${optics.key}`),
        group: id,
      }));
  });
  let next = addFits(store, fits);
  for (const [to, from] of Object.entries(file.aliases ?? {}))
    for (const f of from) next = addAlias(next, to, f);
  const tables = [...next.tables];
  const tableTexts: Record<string, string> = {};
  for (const r of file.calibrations) {
    const t = tableText(r);
    if (!t || tables.some((x) => x.id === t[0].id)) continue;
    tables.push(t[0]);
    tableTexts[t[0].id] = t[1];
  }
  return { store: { ...next, tables }, tableTexts };
}
