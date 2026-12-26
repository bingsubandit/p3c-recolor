// The one calibration store (project/research/per-filament-calibration.md, section 2): a list of calibration
// records, pure. A calibration belongs to a filament: per filament and printer the newest record that is not
// retired counts, in every set. Records are never edited; forgetting adds to `retired`, undo removes from it.
import { matchFilament, type MatchState } from '../userState/match';
import type { CalibrationRecord, FilamentOptics } from '../userState/schema';
import { hash53 } from './card';

export interface Retired {
  record: string;
  /** the one filament of the record that is out of matching */
  key: string;
  at: string;
  /** not forgotten but set aside (its set was unknown, or it may be an estimate): offered for use */
  held?: true;
}
/** A baked table that came with a calibration; its text is stored apart (recordStore.ts). */
export interface KeptTable {
  id: string;
  /** filament keys in the table's head order */
  order: string[];
}
export interface CalibrationStore {
  version: 1;
  records: CalibrationRecord[];
  retired: Retired[];
  /** filament key -> earlier keys of the same spool (a rename kept as "same spool") */
  aliases: Record<string, string[]>;
  tables: KeptTable[];
}
export const emptyStore = (): CalibrationStore => ({
  version: 1,
  records: [],
  retired: [],
  aliases: {},
  tables: [],
});

/** What a record says beyond its filaments. */
export type FitMeta = Omit<
  CalibrationRecord,
  'id' | 'filaments' | 'legacyTable' | 'readings' | 'held' | 'setId'
>;
/** One filament's fit on its way into the store. */
export interface Fit {
  meta: FitMeta;
  optics: FilamentOptics;
  retired: boolean;
  /** `Retired.held` of a retired fit */
  held?: boolean;
  /** fits of one source record stay together */
  group?: string;
  /** its terms were kept on the fit itself, so they are its own for certain */
  own?: boolean;
}

/** JSON with object keys sorted, so that equal content has equal text. */
export const stable = (x: unknown): string =>
  JSON.stringify(x, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : v,
  );

/** What makes two fits of a filament the same one, wherever and whenever a copy was made. */
export const fitSignature = (family: string, f: FilamentOptics): string =>
  JSON.stringify([family, f.key, f.mut, f.alb, f.g ?? null]);

const time = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : -Infinity;
};

/**
 * Add fits to a store. A fit the store has already is left as it is (retired or not). Among copies of one fit the
 * oldest is the calibration (a copy is not a newer one), an active copy before a retired one, one with its own terms
 * first, else the caller's order; it is retired only if every copy is.
 */
export function addFits(
  store: CalibrationStore,
  fits: readonly Fit[],
): CalibrationStore {
  const have = new Set(
    store.records.flatMap((r) =>
      r.filaments.map((f) => fitSignature(r.family, f)),
    ),
  );
  const copies = new Map<string, Fit[]>();
  for (const f of fits) {
    const s = fitSignature(f.meta.family, f.optics);
    if (have.has(s)) continue;
    const c = copies.get(s);
    if (c) c.push(f);
    else copies.set(s, [f]);
  }
  const groups = new Map<string, Fit[]>();
  for (const c of copies.values()) {
    const [first] = [...c].sort(
      (a, b) =>
        time(a.meta.fittedAt) - time(b.meta.fittedAt) ||
        Number(a.retired) - Number(b.retired) ||
        Number(!!b.own) - Number(!!a.own),
    );
    const fit = {
      ...first,
      retired: c.every((x) => x.retired),
      held: c.some((x) => x.held),
    };
    const g = stable([fit.group ?? null, fit.meta]);
    groups.set(g, [...(groups.get(g) ?? []), fit]);
  }
  const records = [...store.records];
  const retired = [...store.retired];
  for (const g of groups.values()) {
    const { meta } = g[0];
    const filaments = g.map((f) => f.optics);
    const id = hash53(
      stable([meta, [...filaments].map((f) => stable(f)).sort()]),
    );
    records.push({ id, ...meta, filaments });
    for (const f of g)
      if (f.retired)
        retired.push({
          record: id,
          key: f.optics.key,
          at: meta.fittedAt,
          ...(f.held ? { held: true as const } : {}),
        });
  }
  return { ...store, records, retired };
}

/**
 * A calibration the user has just made or loaded: it is used even where an earlier copy of the same fit was forgotten.
 * New records go first, so that of two with one fit time the one added last counts.
 */
export function recordNew(
  store: CalibrationStore,
  meta: FitMeta,
  filaments: FilamentOptics[],
): CalibrationStore {
  const unique = [...new Map(filaments.map((f) => [f.key, f])).values()];
  if (!unique.length) return store;
  const id = hash53(stable([meta, unique.map((f) => stable(f)).sort()]));
  return store.records.some((r) => r.id === id)
    ? { ...store, retired: store.retired.filter((r) => r.record !== id) }
    : {
        ...store,
        records: [{ id, ...meta, filaments: unique }, ...store.records],
      };
}

/** Everything of both stores, `a`'s records and order first. */
export function mergeStores(
  a: CalibrationStore,
  b: CalibrationStore,
): CalibrationStore {
  const have = new Set(a.records.map((r) => r.id));
  const retired = new Set(a.retired.map((r) => `${r.record}|${r.key}`));
  const tables = new Set(a.tables.map((t) => t.id));
  return {
    version: 1,
    records: [...a.records, ...b.records.filter((r) => !have.has(r.id))],
    retired: [
      ...a.retired,
      ...b.retired.filter((r) => !retired.has(`${r.record}|${r.key}`)),
    ],
    aliases: { ...a.aliases, ...b.aliases },
    tables: [...a.tables, ...b.tables.filter((t) => !tables.has(t.id))],
  };
}

const keysOf = (store: CalibrationStore, key: string): string[] => [
  key,
  ...(store.aliases[key] ?? []),
];
export const isRetired = (
  store: CalibrationStore,
  record: string,
  key: string,
): boolean => store.retired.some((r) => r.record === record && r.key === key);

export interface FitInUse {
  state: MatchState;
  record?: CalibrationRecord;
  optics?: FilamentOptics;
}
/** The calibration in use for a filament: the newest not retired, this printer first, its earlier keys included. */
export function lookupFit(
  store: CalibrationStore,
  key: string,
  printerModel: string,
  family: 'v1' | 'v2' = 'v1',
): FitInUse {
  const keys = keysOf(store, key);
  const candidates = store.records
    .filter((r) => r.family === family)
    .flatMap((record) =>
      record.filaments
        .filter(
          (f) => keys.includes(f.key) && !isRetired(store, record.id, f.key),
        )
        .map((optics) => ({
          record,
          optics,
          fittedAt: record.fittedAt,
          printerModel: record.printerModel,
        })),
    );
  const m = matchFilament(candidates, printerModel);
  return {
    state: m.state,
    ...(m.pick ? { record: m.pick.record, optics: m.pick.optics } : {}),
  };
}

/** Forget a filament's calibrations (all of them, so no older one comes back). `entries` is what undo takes. */
export function forget(
  store: CalibrationStore,
  key: string,
  at: string,
): { store: CalibrationStore; entries: Retired[] } {
  const keys = keysOf(store, key);
  const entries = store.records.flatMap((r) =>
    r.filaments
      .filter((f) => keys.includes(f.key) && !isRetired(store, r.id, f.key))
      .map((f) => ({ record: r.id, key: f.key, at })),
  );
  return {
    store: { ...store, retired: [...store.retired, ...entries] },
    entries,
  };
}
/** Take retired entries back: what `forget` returned, or those of one record to use it again. */
export function unretire(
  store: CalibrationStore,
  entries: readonly Retired[],
): CalibrationStore {
  const gone = new Set(entries.map(stable));
  return {
    ...store,
    retired: store.retired.filter((r) => !gone.has(stable(r))),
  };
}

/** `to` is the same spool as `from`: what calibrated `from` calibrates it. */
export function addAlias(
  store: CalibrationStore,
  to: string,
  from: string,
): CalibrationStore {
  const all = new Set([
    ...(store.aliases[to] ?? []),
    from,
    ...(store.aliases[from] ?? []),
  ]);
  all.delete(to);
  return { ...store, aliases: { ...store.aliases, [to]: [...all] } };
}
