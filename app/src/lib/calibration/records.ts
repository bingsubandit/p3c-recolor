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
  /** forgotten by the user from the filament's own menu */
  forgot?: true;
}
/** A baked table that came with a calibration; its text is stored apart (recordStore.ts). */
export interface KeptTable {
  id: string;
  /** filament keys in the table's head order */
  order: string[];
  /** hash of the order and the optics it was baked from */
  of?: string;
}
export interface CalibrationStore {
  version: 1;
  records: CalibrationRecord[];
  retired: Retired[];
  /** filament key -> earlier keys of the same spool (a rename kept as "same spool") */
  aliases: Record<string, string[]>;
  tables: KeptTable[];
  /** stored key of earlier versions -> hash of the text already taken in ('!' first: its table is still to store) */
  taken?: Record<string, string>;
  /** what could not be read, verbatim: it blocks nothing */
  aside?: unknown[];
  /** record or swatch reading id -> the stages it was last recalculated, or left as it is, under */
  tried?: Record<string, string>;
  /** recalculations begun, by record or swatch reading: the stage versions and how often */
  attempts?: Record<string, { at: string; n: number }>;
  /** recalculated records the user took back with Undo */
  undone?: string[];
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
  /** `Retired.held` and `Retired.forgot` of a retired fit */
  held?: boolean;
  forgot?: boolean;
  /** known from a baked table only: it counts only where the filament has no other fit in use */
  tableOnly?: boolean;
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
  JSON.stringify([
    family,
    f.key,
    f.mut,
    f.alb,
    f.g ?? null,
    ...(f.asReference ? ['reference'] : []),
  ]);

const time = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : -Infinity;
};

/**
 * Add fits to a store. A fit the store has already is left as it is (retired or not). Among copies of one fit an
 * active one comes before a retired one, then the oldest (a copy is not a newer calibration), one with its own terms
 * first, else the caller's order; it is retired only if every copy is.
 */
export function addFits(
  store: CalibrationStore,
  fits: readonly Fit[],
): CalibrationStore {
  // a reference belongs to its record: two records that held a filament at one estimate each keep theirs
  const signature = (
    meta: Pick<FitMeta, 'family' | 'fittedAt' | 'printerModel'>,
    f: FilamentOptics,
  ): string =>
    fitSignature(meta.family, f) +
    (f.asReference ? stable([meta.fittedAt, meta.printerModel]) : '');
  // the same values without the mark are a copy of the reference (the stored table has them), not a fit
  const have = new Set(
    store.records.flatMap((r) =>
      r.filaments.flatMap((f) =>
        f.asReference
          ? [
              signature(r, f),
              fitSignature(r.family, { ...f, asReference: undefined }),
            ]
          : [signature(r, f)],
      ),
    ),
  );
  const copies = new Map<string, Fit[]>();
  for (const f of fits) {
    const s = signature(f.meta, f.optics);
    if (have.has(s)) continue;
    const c = copies.get(s);
    if (c) c.push(f);
    else copies.set(s, [f]);
  }
  const chosen = [...copies.values()].map((c) => {
    const [first] = [...c].sort(
      (a, b) =>
        Number(a.retired) - Number(b.retired) ||
        time(a.meta.fittedAt) - time(b.meta.fittedAt) ||
        Number(!!b.own) - Number(!!a.own),
    );
    return {
      ...first,
      retired: c.every((x) => x.retired),
      held: c.some((x) => x.held),
      forgot: c.some((x) => x.forgot),
      tableOnly: c.every((x) => x.tableOnly),
    };
  });
  const slot = (family: string, key: string) => `${family}|${key}`;
  const inUse = new Set([
    ...store.records.flatMap((r) =>
      r.filaments
        .filter((f) => !f.asReference && !isRetired(store, r.id, f.key))
        .map((f) => slot(r.family, f.key)),
    ),
    ...chosen
      .filter((f) => !f.retired && !f.tableOnly && !f.optics.asReference)
      .map((f) => slot(f.meta.family, f.optics.key)),
  ]);
  const groups = new Map<string, Fit[]>();
  for (const fit of chosen) {
    if (fit.tableOnly && inUse.has(slot(fit.meta.family, fit.optics.key)))
      fit.retired = true;
    // a record holds a filament once: it is retired by record and key
    let n = 0;
    let g: string;
    do g = stable([fit.group ?? null, fit.meta, n++]);
    while (groups.get(g)?.some((x) => x.optics.key === fit.optics.key));
    groups.set(g, [...(groups.get(g) ?? []), fit]);
  }
  const records = [...store.records];
  const retired = [...store.retired];
  for (const g of groups.values()) {
    const { meta } = g[0];
    const filaments = g.map((f) => f.optics);
    const id = recordId(meta, filaments);
    records.push({ id, ...meta, filaments });
    for (const f of g)
      if (f.retired)
        retired.push({
          record: id,
          key: f.optics.key,
          at: meta.fittedAt,
          ...(f.held ? { held: true as const } : {}),
          ...(f.forgot ? { forgot: true as const } : {}),
        });
  }
  return { ...store, records, retired };
}

const recordId = (
  meta: FitMeta,
  filaments: readonly FilamentOptics[],
): string => hash53(stable([meta, filaments.map((f) => stable(f)).sort()]));

/**
 * The one way a calibration comes into use by the user's action (just made, loaded from a file, chosen from the
 * earlier ones): it counts for the filament `key` again, and newer ones on its printer are retired.
 */
export function use(
  store: CalibrationStore,
  record: string,
  key: string,
): CalibrationStore {
  const r = store.records.find((x) => x.id === record);
  if (!r) return store;
  const keys = keysOf(store, key);
  const at = new Date().toISOString();
  const retired = store.retired.filter(
    (x) => !(x.record === record && keys.includes(x.key)),
  );
  for (const o of store.records)
    if (
      o.id !== record &&
      o.family === r.family &&
      o.printerModel === r.printerModel &&
      time(o.fittedAt) >= time(r.fittedAt)
    )
      for (const f of o.filaments)
        if (
          keys.includes(f.key) &&
          !f.asReference &&
          !isRetired(store, o.id, f.key)
        )
          retired.push({ record: o.id, key: f.key, at });
  return { ...store, retired };
}

/**
 * A calibration the user has just made or loaded, put in use. New records go first, so that of two with one fit time
 * the one added last counts.
 */
export function recordNew(
  store: CalibrationStore,
  meta: FitMeta,
  filaments: FilamentOptics[],
): CalibrationStore {
  const unique = [...new Map(filaments.map((f) => [f.key, f])).values()];
  if (!unique.length) return store;
  const id = recordId(meta, unique);
  const next = store.records.some((r) => r.id === id)
    ? store
    : {
        ...store,
        records: [{ id, ...meta, filaments: unique }, ...store.records],
      };
  // a reference is not a calibration of its filament: it takes no other one out of use
  return unique
    .filter((f) => !f.asReference)
    .reduce((s, f) => use(s, id, f.key), next);
}

/** Everything of both stores, `a`'s records and order first. */
export function mergeStores(
  a: CalibrationStore,
  b: CalibrationStore,
): CalibrationStore {
  const have = new Set(a.records.map((r) => r.id));
  const retired = new Set(a.retired.map((r) => `${r.record}|${r.key}`));
  const tables = new Set(a.tables.map((t) => t.id));
  const aside = [
    ...new Map(
      [...(a.aside ?? []), ...(b.aside ?? [])].map((x) => [stable(x), x]),
    ).values(),
  ];
  const taken = { ...a.taken, ...b.taken };
  return {
    ...b,
    ...a,
    version: 1,
    ...(Object.keys(taken).length ? { taken } : {}),
    ...(aside.length ? { aside } : {}),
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
/**
 * The calibration in use for a filament: the newest not retired, this printer first, its earlier keys included.
 * References are no calibration of their filament (`lookupSetFits`).
 */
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
          (f) =>
            keys.includes(f.key) &&
            !f.asReference &&
            !isRetired(store, record.id, f.key),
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

/** Two estimates of one filament are one value up to rounding between engines (measured: below 1e-13). */
const sameValues = (a: FilamentOptics, b: FilamentOptics): boolean =>
  [...a.mut, ...a.alb].every((x, i) => {
    const y = [...b.mut, ...b.alb][i];
    return Math.abs(x - y) <= 1e-9 * Math.max(Math.abs(x), Math.abs(y));
  });

/**
 * The calibrations in use for a set's filaments (`keys`, per slot): `lookupFit` for each, except that a record whose
 * filaments the set takes brings its references along, so its fit keeps the black and white it was made against. They
 * count before any other calibration of those filaments. Where two such records held one filament at different values,
 * the newer one counts (this printer first, equal times by id) and the set takes nothing from the other.
 */
export function lookupSetFits(
  store: CalibrationStore,
  keys: readonly string[],
  printerModel: string,
  family: 'v1' | 'v2' = 'v1',
): FitInUse[] {
  const left = new Set<string>();
  for (;;) {
    const from = {
      ...store,
      records: store.records.filter((r) => !left.has(r.id)),
    };
    const picks = keys.map((k) => lookupFit(from, k, printerModel, family));
    const here = (r: CalibrationRecord) =>
      Number(r.printerModel === printerModel);
    const giving = [
      ...new Set(picks.flatMap((p) => (p.record ? [p.record] : []))),
    ].sort(
      (a, b) =>
        here(b) - here(a) ||
        time(b.fittedAt) - time(a.fittedAt) ||
        a.id.localeCompare(b.id),
    );
    const refs = new Map<
      number,
      { record: CalibrationRecord; optics: FilamentOptics }
    >();
    const clash = giving.find((record) => {
      const own = keys.flatMap((k, i) => {
        const optics = record.filaments.find(
          (f) => f.asReference && keysOf(store, k).includes(f.key),
        );
        return optics ? [{ i, optics }] : [];
      });
      if (
        own.some(
          ({ i, optics }) =>
            refs.has(i) && !sameValues(refs.get(i)!.optics, optics),
        )
      )
        return true;
      for (const { i, optics } of own)
        if (!refs.has(i)) refs.set(i, { record, optics });
      return false;
    });
    if (clash) {
      left.add(clash.id);
      continue;
    }
    return picks.map((p, i) => {
      const r = refs.get(i);
      if (!r) return p;
      return {
        state:
          r.record.printerModel === printerModel ? 'calibrated' : 'elsewhere',
        record: r.record,
        optics: r.optics,
      };
    });
  }
}

/** Forget a filament's calibrations (all of them, so no older one comes back). `entries` is what undo takes. */
export function forget(
  store: CalibrationStore,
  key: string,
  at: string,
): { store: CalibrationStore; entries: Retired[] } {
  const keys = keysOf(store, key);
  const entries: Retired[] = store.records.flatMap((r) =>
    r.filaments
      .filter((f) => keys.includes(f.key) && !isRetired(store, r.id, f.key))
      .map((f) => ({ record: r.id, key: f.key, at, forgot: true })),
  );
  return {
    store: { ...store, retired: [...store.retired, ...entries] },
    entries,
  };
}
/** Take one filament of one record out of matching. */
export function retire(
  store: CalibrationStore,
  record: string,
  key: string,
  /** as `Retired.forgot` */
  forgot = false,
): CalibrationStore {
  const r = store.records.find((x) => x.id === record);
  const keys = keysOf(store, key);
  const at = new Date().toISOString();
  return {
    ...store,
    retired: [
      ...store.retired,
      ...(r?.filaments ?? [])
        .filter((f) => keys.includes(f.key) && !isRetired(store, record, f.key))
        .map((f) => ({
          record,
          key: f.key,
          at,
          ...(forgot ? { forgot: true as const } : {}),
        })),
    ],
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

/**
 * `meta` and `filaments` take the place of record `old`, under its date, so that a later calibration still counts
 * before it: the new record is retired wherever the old one was, and the old one is retired everywhere. `entries`
 * are those added to the old record, which `takeBack` removes again.
 */
export function replaceRecord(
  store: CalibrationStore,
  old: string,
  meta: FitMeta,
  filaments: FilamentOptics[],
): { store: CalibrationStore; id: string; entries: Retired[] } {
  const full = { ...meta, replaces: old };
  const id = recordId(full, filaments);
  if (store.records.some((r) => r.id === id)) return { store, id, entries: [] };
  const record = store.records.find((r) => r.id === old);
  const at = new Date().toISOString();
  const entries: Retired[] = (record?.filaments ?? [])
    .filter((f) => !isRetired(store, old, f.key))
    .map((f) => ({ record: old, key: f.key, at }));
  const carried = store.retired
    .filter((r) => r.record === old)
    .map((r) => ({ ...r, record: id }));
  return {
    id,
    entries,
    store: {
      ...store,
      records: [{ id, ...full, filaments }, ...store.records],
      retired: [...store.retired, ...carried, ...entries],
    },
  };
}

/** Undo `replaceRecord`: the old record counts as before, and the new one not at all. */
export function takeBack(
  store: CalibrationStore,
  id: string,
  entries: readonly Retired[],
): CalibrationStore {
  const record = store.records.find((r) => r.id === id);
  if (!record) return store;
  // what was forgotten since stays forgotten
  const forgotten = new Set(
    store.retired.filter((r) => r.record === id && r.forgot).map((r) => r.key),
  );
  const next = unretire(
    store,
    entries.filter((e) => !forgotten.has(e.key)),
  );
  return {
    ...record.filaments.reduce((s, f) => retire(s, id, f.key), next),
    undone: [...(store.undone ?? []), id],
  };
}

/** Whether a record is not to be offered again: a recalculation that was taken back. */
export const hiddenRecord = (store: CalibrationStore, id: string): boolean =>
  !!store.undone?.includes(id);
