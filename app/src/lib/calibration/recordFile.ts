// The one calibration store in the setup file (same format): its records with their tables and readings, and back.
import { genericShared } from '../genericOptics';
import { attachReadings } from '../userState/migrate';
import type {
  CalibrationRecord,
  FilamentOptics,
  UserState,
} from '../userState/schema';
import type { ReadingsBlock } from './readings';
import {
  addAlias,
  addFits,
  emptyStore,
  fitSignature,
  isRetired,
  lookupFit,
  retire,
  use,
  type CalibrationStore,
  type Fit,
  type KeptTable,
} from './records';
import { ASSUMED, tableId, termsFromReadings } from './recordsMigrate';

type FileCalibrations = Pick<
  UserState,
  'calibrations' | 'retired' | 'aliases' | 'supersededReadings' | 'tables'
>;

/** The store as the setup file holds it: the tables verbatim, so that what was in use comes back as it was. */
export function toFileCalibrations(
  store: CalibrationStore,
  tableTexts: Record<string, string>,
  readings: ReadingsBlock[] = [],
): FileCalibrations {
  const calibrations = store.records.map(
    (r): CalibrationRecord => ({
      ...r,
      ...(r.filaments.every((f) => isRetired(store, r.id, f.key))
        ? { held: true as const }
        : {}),
    }),
  );
  const superseded = attachReadings(calibrations, readings);
  const tables = store.tables.flatMap(({ id, order }) =>
    tableTexts[id] ? [{ order, text: tableTexts[id] }] : [],
  );
  return {
    calibrations,
    ...(store.retired.length ? { retired: store.retired } : {}),
    ...(Object.keys(store.aliases).length ? { aliases: store.aliases } : {}),
    ...(superseded.length ? { supersededReadings: superseded } : {}),
    ...(tables.length ? { tables } : {}),
  };
}

/** The table a record of an earlier file carries, as a stored calibration (calibration/store.ts). */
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

/** A table of the file under its id; undefined when its text does not read. */
function keptOf(
  order: string[],
  text: string,
): [KeptTable, string] | undefined {
  try {
    const { model, table } = JSON.parse(text) as {
      model: { mut: number[][]; albedo: number[][] };
      table: unknown;
    };
    const optics = model.mut.map((mut, i) => ({ mut, alb: model.albedo[i] }));
    return [
      {
        id: tableId(order, optics, table),
        order,
        of: tableId(order, optics, null),
      },
      text,
    ];
  } catch {
    return undefined;
  }
}

/** Whether a fit is only the filament's hex/TD estimate under those shared terms. */
export type IsEstimate = (
  shared: CalibrationRecord['shared'],
  optics: FilamentOptics,
) => boolean;

/** The fits of a file, each retired as the file has it. */
function fileFits(
  store: CalibrationStore,
  file: FileCalibrations,
  isEstimate?: IsEstimate,
): Fit[] {
  const retired = new Map(
    (file.retired ?? []).map((r) => [`${r.record}|${r.key}`, r]),
  );
  // a file of before the one store gives a set's terms to its newest group of fits only; the others share them
  const termsOf = (r: CalibrationRecord) =>
    file.calibrations
      .filter((o) => o.shared && o.family === r.family && o.setId === r.setId)
      .sort((a, b) => b.fittedAt.localeCompare(a.fittedAt))[0]?.shared;
  const blocks = [
    ...file.calibrations.flatMap((r) => r.readings ?? []),
    ...(file.supersededReadings ?? []),
  ];
  const sig = (family: string, f: FilamentOptics) => fitSignature(family, f);
  // An earlier file lists the estimated filaments of a partial table as calibrated. A filament of such a record
  // counts where the file or this browser says so elsewhere: a whole calibration, or a card it was fitted to.
  const partial = (r: CalibrationRecord) => !!r.setId && !!r.summary?.partial;
  const shown = new Set([
    ...[
      ...file.calibrations.filter((r) => !partial(r)),
      // not what this browser took out of use: a file loaded before left its estimates there
      ...store.records.map((r) => ({
        ...r,
        filaments: r.filaments.filter((f) => !isRetired(store, r.id, f.key)),
      })),
    ].flatMap((r) => r.filaments.map((f) => sig(r.family, f))),
    ...blocks.flatMap((b) =>
      b.fitted.map((f) => sig(b.fit.family, f as FilamentOptics)),
    ),
  ]);
  return file.calibrations.flatMap((r): Fit[] => {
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
      .map((optics) => {
        const off = retired.get(`${id}|${optics.key}`);
        const unsure = partial(r) && !shown.has(sig(r.family, optics));
        const fit: Fit = {
          meta,
          optics,
          retired: !!held || !!off || unsure,
          // a file without its own list is an earlier one, whose held records are offered for use
          held:
            (unsure || !!off?.held || (!!held && !file.retired)) &&
            !isEstimate?.(meta.shared, optics),
          forgot: !!off?.forgot,
          group: id,
        };
        const terms = termsFromReadings(blocks, fit);
        if (!terms) return fit;
        const { provenance, ...rest } = meta;
        return {
          ...fit,
          meta: {
            ...(provenance === ASSUMED ? rest : meta),
            shared: terms,
          },
        };
      });
  });
}

/** A filament whose calibration in use a file would replace (or forget). */
export interface Replaced {
  key: string;
  family: 'v1' | 'v2';
  printerModel: string;
  /** fit time of the one here and of the file's (absent: forgotten there) */
  mine: string;
  file?: string;
}
export const replacedId = (r: Replaced): string =>
  `${r.key}|${r.printerModel}|${r.family}`;

/** Per filament, printer and family of the file: the fit in use here and the one in use there. */
function compared(store: CalibrationStore, fits: readonly Fit[]) {
  const theirs = addFits(emptyStore(), fits);
  const out = new Map<
    string,
    Replaced & {
      here?: FilamentOptics;
      there?: FilamentOptics;
      forgotten: boolean;
    }
  >();
  for (const r of theirs.records)
    for (const f of r.filaments) {
      const at = {
        key: f.key,
        family: r.family,
        printerModel: r.printerModel,
      };
      const id = replacedId({ ...at, mine: '' });
      if (out.has(id)) continue;
      const on = (s: CalibrationStore) => {
        const m = lookupFit(s, f.key, r.printerModel, r.family);
        return m.state === 'calibrated' ? m : undefined;
      };
      const here = on(store);
      const there = on(theirs);
      out.set(id, {
        ...at,
        mine: here?.record!.fittedAt ?? '',
        ...(there ? { file: there.record!.fittedAt } : {}),
        here: here?.optics,
        there: there?.optics,
        forgotten:
          !there &&
          !!here &&
          theirs.records.some((o) =>
            o.filaments.some(
              (x) =>
                fitSignature(o.family, x) ===
                fitSignature(r.family, here.optics!),
            ),
          ),
      });
    }
  return [...out.values()];
}
const differs = (c: ReturnType<typeof compared>[number]): boolean =>
  c.forgotten ||
  (!!c.here &&
    !!c.there &&
    fitSignature(c.family, c.here) !== fitSignature(c.family, c.there));

export function fileReplaces(
  store: CalibrationStore,
  file: FileCalibrations,
): Replaced[] {
  return compared(store, fileFits(store, file))
    .filter(differs)
    .map(({ here: _h, there: _t, forgotten: _f, ...r }) => r);
}

/**
 * Add a file's calibrations to a store, with the file's own active and retired state. Where that would replace a
 * calibration in use here, `replace` says whose counts; the other one is kept, retired. Readings are added by the
 * caller (readings.ts `addReadings`).
 */
export function mergeFileCalibrations(
  store: CalibrationStore,
  file: FileCalibrations,
  /** true, or for which of them (`replacedId`) */
  replace: boolean | ((id: string) => boolean) = false,
  /** such a fit is not offered for use */
  isEstimate?: IsEstimate,
): { store: CalibrationStore; tableTexts: Record<string, string> } {
  const fits = fileFits(store, file, isEstimate);
  let next = addFits(store, fits);
  for (const [to, from] of Object.entries(file.aliases ?? {}))
    for (const f of from) next = addAlias(next, to, f);
  for (const c of compared(store, fits)) {
    const theirsWins =
      typeof replace === 'function' ? replace(replacedId(c)) : replace;
    const theirs = differs(c) ? theirsWins : !c.here && !!c.there;
    const win = theirs ? c.there : c.here;
    if (differs(c) && theirsWins && c.forgotten) {
      const forgot = fits.some((f) => f.forgot && f.optics.key === c.key);
      for (const r of next.records)
        if (r.family === c.family && r.printerModel === c.printerModel)
          next = retire(next, r.id, c.key, forgot);
      continue;
    }
    if (!win || (!differs(c) && !theirs)) continue;
    const r = next.records.find(
      (x) =>
        x.printerModel === c.printerModel &&
        x.filaments.some(
          (f) => fitSignature(x.family, f) === fitSignature(c.family, win),
        ),
    );
    if (r) next = use(next, r.id, c.key);
  }
  const tables = [...next.tables];
  const tableTexts: Record<string, string> = {};
  for (const t of [
    ...(file.tables ?? []).map((x) => keptOf(x.order, x.text)),
    ...file.calibrations.map(tableText),
  ]) {
    if (!t || tables.some((x) => x.id === t[0].id)) continue;
    tables.push(t[0]);
    tableTexts[t[0].id] = t[1];
  }
  return { store: { ...next, tables }, tableTexts };
}
