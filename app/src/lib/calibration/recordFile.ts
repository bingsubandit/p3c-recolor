// The one calibration store in the setup file (same format): its records with their tables and readings, and back.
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
import { ASSUMED, tableId, termsFromReadings } from './slotFits';

const same = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Give each block to the one record of its fit: same fit time and printer, holding optics the block recorded.
 * Returns the blocks of fits that no record holds any more.
 */
function attachReadings(
  records: CalibrationRecord[],
  blocks: ReadingsBlock[],
): ReadingsBlock[] {
  return blocks.filter((b) => {
    // a recalculation keeps the date: the record with all of the block's optics before one that shares some
    const fits = (c: CalibrationRecord, part: 'every' | 'some') =>
      !c.readings &&
      c.family === b.fit.family &&
      c.fittedAt === b.fittedAt &&
      c.printerModel === b.printer &&
      b.fitted[part]((f) =>
        c.filaments.some(
          (o) => o.key === f.key && same(o.mut, f.mut) && same(o.alb, f.alb),
        ),
      );
    const r =
      records.find((c) => b.fitted.length && fits(c, 'every')) ??
      records.find((c) => fits(c, 'some'));
    if (r) r.readings = b;
    return !r;
  });
}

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

/** The fits of a file, each retired as the file has it. */
function fileFits(file: FileCalibrations): Fit[] {
  const retired = new Map(
    (file.retired ?? []).map((r) => [`${r.record}|${r.key}`, r]),
  );
  const blocks = [
    ...file.calibrations.flatMap((r) => r.readings ?? []),
    ...(file.supersededReadings ?? []),
  ];
  return file.calibrations.flatMap((r): Fit[] => {
    const { id, filaments, readings: _r, held, ...meta } = r;
    return filaments
      .filter((f) => !f.key.startsWith('?slot|'))
      .map((optics) => {
        const off = retired.get(`${id}|${optics.key}`);
        const fit: Fit = {
          meta,
          optics,
          retired: !!held || !!off,
          held: !!off?.held,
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
  return compared(store, fileFits(file))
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
): { store: CalibrationStore; tableTexts: Record<string, string> } {
  const fits = fileFits(file);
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
  for (const t of (file.tables ?? []).map((x) => keptOf(x.order, x.text))) {
    if (!t || tables.some((x) => x.id === t[0].id)) continue;
    tables.push(t[0]);
    tableTexts[t[0].id] = t[1];
  }
  return { store: { ...next, tables }, tableTexts };
}
