// Storage of the one calibration store: the records under one localStorage key, the kept tables in IndexedDB (or
// localStorage without it). Every change is made to what is stored now, so tabs never write over each other. Stored
// data that cannot be read is never overwritten. The legacy keys are only read. When the migration cannot be saved
// the store lives in memory for the session and nothing of it is written.
import {
  KEYS,
  hasIdb,
  idbGet,
  idbKeys,
  idbWrite,
  ls,
  keepDamaged,
  lsMem,
  reportStorageFailure,
  setCalibrationsSetAside,
} from '../state/storage';
import { parseUserState, emptyUserState } from '../userState/schema';
import type { LegacyTexts } from '../userState/migrate';
import { readLegacyTexts } from '../userState/store';
import { addFits, emptyStore, stable, type CalibrationStore } from './records';
import { hash53 } from './card';
import {
  migrateToRecords,
  tableId,
  type RecordsMigration,
} from './recordsMigrate';

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const listOf = <T>(x: unknown, ok: (i: Record<string, unknown>) => boolean) =>
  (Array.isArray(x) ? x.filter((i) => isObj(i) && ok(i)) : []) as T[];

export interface StoreRead {
  store: CalibrationStore;
  /**
   * False when the stored text is none this version can read (damaged, or a newer version's): nothing is written over
   * it. A single record that cannot be read is kept aside, verbatim, and blocks nothing.
   */
  whole: boolean;
}

/** The items the reader of the setup file accepts, and the others. */
function sorted<T>(
  items: unknown,
  name: 'calibrations' | 'retired',
): { ok: T[]; bad: unknown[] } {
  const out = { ok: [] as T[], bad: [] as unknown[] };
  for (const item of Array.isArray(items) ? items : []) {
    const { state, problems } = parseUserState({
      ...emptyUserState(''),
      [name]: [item],
    });
    if (state?.[name]?.length && !problems.length)
      out.ok.push(state[name][0] as T);
    else out.bad.push(item);
  }
  return out;
}

/** Read a stored text; never throws. */
export function parseStore(text: string | null): StoreRead {
  if (text === null) return { store: emptyStore(), whole: true };
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    return { store: emptyStore(), whole: false };
  }
  if (!isObj(j) || j.version !== 1 || !Array.isArray(j.records))
    return { store: emptyStore(), whole: false };
  const records = sorted<CalibrationStore['records'][number]>(
    j.records,
    'calibrations',
  );
  const retired = sorted<CalibrationStore['retired'][number]>(
    j.retired,
    'retired',
  );
  const tables = listOf<CalibrationStore['tables'][number]>(
    j.tables,
    (t) => typeof t.id === 'string' && Array.isArray(t.order),
  );
  const aside = [
    ...(Array.isArray(j.aside) ? (j.aside as unknown[]) : []),
    ...records.bad,
    ...retired.bad,
  ];
  // what a newer build added stays through every rewrite
  const {
    version: _v,
    records: _r,
    retired: _t,
    aliases: _a,
    tables: _b,
    taken: _k,
    aside: _s,
    ...unknown
  } = j;
  return {
    store: {
      ...unknown,
      version: 1,
      records: records.ok,
      retired: retired.ok,
      aliases: isObj(j.aliases) ? (j.aliases as Record<string, string[]>) : {},
      tables,
      ...(isObj(j.taken) ? { taken: j.taken as Record<string, string> } : {}),
      ...(aside.length ? { aside } : {}),
    },
    whole: true,
  };
}

let parsed: { text: string | null; read: StoreRead } | undefined;
export function readStore(): StoreRead {
  const text = lsMem()?.getItem(KEYS.calibrations) ?? null;
  if (!parsed || parsed.text !== text)
    parsed = { text, read: parseStore(text) };
  return parsed.read;
}

/**
 * Changes the browser did not take: `own` is the store as this tab has it, `base` what was stored when it was made.
 * What `own` added and removed is laid on whatever is stored now, so what another tab stores meanwhile counts too.
 */
let session: { base: CalibrationStore; own: CalibrationStore } | null = null;
const sessionTables = new Map<string, string>();
export const storeUnsaved = (): boolean => session !== null;
export function dropSessionStore(): void {
  session = null;
  sessionTables.clear();
}

/** `now` with what `own` added to and removed from `base`. */
function rebase(
  base: CalibrationStore,
  own: CalibrationStore,
  now: CalibrationStore,
): CalibrationStore {
  const change = <T>(
    id: (x: T) => string,
    b: readonly T[],
    o: readonly T[],
    n: readonly T[],
  ) => {
    const before = new Set(b.map(id));
    const mine = new Set(o.map(id));
    const added = o.filter((x) => !before.has(id(x)));
    const fresh = new Set(added.map(id));
    return {
      added,
      rest: n.filter((x) => {
        const k = id(x);
        return !fresh.has(k) && (mine.has(k) || !before.has(k));
      }),
    };
  };
  const records = change((r) => r.id, base.records, own.records, now.records);
  const retired = change(stable, base.retired, own.retired, now.retired);
  const tables = change((t) => t.id, base.tables, own.tables, now.tables);
  const taken = { ...now.taken, ...own.taken };
  const aside = [
    ...new Map(
      [...(now.aside ?? []), ...(own.aside ?? [])].map((x) => [stable(x), x]),
    ).values(),
  ];
  return {
    ...own,
    ...now,
    version: 1,
    // new records go first (records.ts recordNew), new tables last (keepTable)
    records: [...records.added, ...records.rest],
    retired: [...retired.rest, ...retired.added],
    aliases: { ...now.aliases, ...own.aliases },
    tables: [...tables.rest, ...tables.added],
    ...(Object.keys(taken).length ? { taken } : {}),
    ...(aside.length ? { aside } : {}),
  };
}

/** The store in use. */
export function calibrations(): CalibrationStore {
  const { store } = readStore();
  return session ? rebase(session.base, session.own, store) : store;
}

/** A store a newer version wrote is not damaged: it stays where it is. */
const isNewer = (text: string): boolean => {
  try {
    return (JSON.parse(text) as { version?: number } | null)!.version! > 1;
  } catch {
    return false;
  }
};

/** Move a damaged store text out of the way, once a copy of it is stored. */
function setAsideDamaged(): void {
  const s = ls();
  try {
    const text = s?.getItem(KEYS.calibrations) ?? null;
    if (text === null || parseStore(text).whole || isNewer(text)) return;
    if (!keepDamaged(KEYS.calibrations, text)) return;
    s!.removeItem(KEYS.calibrations);
    setCalibrationsSetAside(true);
  } catch {
    /* blocked: the text stays, and the session is held in memory */
  }
}

/** Write the store and read it back: not through a memory copy, it has to be what the browser keeps. */
function write(next: CalibrationStore): boolean {
  if (!readStore().whole) return false;
  try {
    const s = ls();
    const text = JSON.stringify(next);
    s?.setItem(KEYS.calibrations, text);
    return s?.getItem(KEYS.calibrations) === text;
  } catch {
    return false;
  }
}

/** Hold `own` for this session and have the app say that it is not saved. */
function hold(own: CalibrationStore): void {
  session = { base: readStore().store, own };
  reportStorageFailure();
}

/** Change the stored store now; false when the browser or what is stored does not allow it. */
export const updateStore = (
  change: (s: CalibrationStore) => CalibrationStore,
): boolean => write(change(readStore().store));

/**
 * Change the store. A change the browser does not take (full, blocked, a newer version's store) is held for this
 * session, the app says so, and every later change tries to save all of it again.
 */
export function changeCalibrations(
  change: (s: CalibrationStore) => CalibrationStore,
): void {
  setAsideDamaged();
  const next = change(calibrations());
  if (write(next)) session = null;
  else hold(next);
}

const tableKey = (id: string) => KEYS.calibrationTablePrefix + id;
export async function readTable(id: string): Promise<string | null> {
  const held = sessionTables.get(id) ?? lsMem()?.getItem(tableKey(id));
  if (held) return held;
  return hasIdb()
    ? ((await idbGet<string>('kv', tableKey(id)).catch(() => undefined)) ??
        null)
    : null;
}

/** Store a table's text and read it back; false unless the browser keeps exactly that. */
async function writeTable(id: string, text: string): Promise<boolean> {
  if ((await readTable(id)) === text && !sessionTables.has(id)) return true;
  if (
    hasIdb() &&
    (await idbWrite('kv', tableKey(id), text)) &&
    (await readTable(id)) === text
  )
    return true;
  try {
    const s = ls();
    s?.setItem(tableKey(id), text);
    return s?.getItem(tableKey(id)) === text;
  } catch {
    return false;
  }
}

/**
 * Keep the text of a stored calibration (calibration/store.ts) as the table of its filaments and optics. False when
 * the browser did not take it.
 */
export async function keepTable(
  order: readonly string[],
  text: string,
  /** the stored key `text` is in, when the store has its fits: the migration need not read it again */
  from?: string,
): Promise<boolean> {
  // a session the browser refused tries again first, the tables included
  if (session) await migrateStored();
  const j = JSON.parse(text) as {
    model: { mut: number[][]; albedo: number[][] };
    table: unknown;
  };
  const optics = j.model.mut.map((mut, i) => ({
    mut,
    alb: j.model.albedo[i],
  }));
  const id = tableId(order, optics, j.table);
  const unsaved = storeUnsaved();
  if (unsaved) sessionTables.set(id, text);
  else if (!(await writeTable(id, text))) return false;
  // the latest goes last: of two tables of the same optics it is the one used
  changeCalibrations((s) => ({
    ...s,
    tables: [
      ...s.tables.filter((t) => t.id !== id),
      { id, order: [...order], of: tableId(order, optics, null) },
    ],
    ...(from ? { taken: { ...s.taken, [from]: hash53(text) } } : {}),
  }));
  return !unsaved && !storeUnsaved();
}

/** Every legacy text, also a calibration slot in IndexedDB whose set nothing names any more. */
async function storedTexts(): Promise<LegacyTexts> {
  const texts = await readLegacyTexts();
  for (const k of await idbKeys('kv'))
    if (k.startsWith(KEYS.calibrationSetPrefix) && texts[k] === undefined) {
      const t = await idbGet<string>('kv', k);
      if (typeof t === 'string') texts[k] = t;
    }
  return texts;
}

/**
 * `into` with what a migration found. A table of a text that was taken in before is only added where the store has
 * none of its filaments and optics: the app writes such texts itself, with the same fits.
 */
function merged(
  into: CalibrationStore,
  m: RecordsMigration,
  failed: ReadonlySet<string> = new Set(),
): CalibrationStore {
  const next = addFits(into, m.fits);
  const ids = new Set(next.tables.map((t) => t.id));
  const made = new Set(next.tables.map((t) => t.of));
  const tables = m.tables.filter(
    (t) =>
      !ids.has(t.id) &&
      !failed.has(t.id) &&
      !(into.taken?.[m.from[t.id]] && made.has(t.of)),
  );
  const taken = { ...into.taken, ...m.hashes };
  for (const id of failed) taken[m.from[id]] = `!${m.hashes[m.from[id]]}`;
  const aside = [
    ...new Map(
      [...(into.aside ?? []), ...m.aside].map((x) => [stable(x), x]),
    ).values(),
  ];
  return {
    ...next,
    tables: [...next.tables, ...tables],
    ...(Object.keys(taken).length ? { taken } : {}),
    ...(aside.length ? { aside } : {}),
  };
}

/** The store as the legacy keys add to it, without writing anything (for reports and exports). */
export function withLegacy(texts: LegacyTexts): {
  store: CalibrationStore;
  tableTexts: Record<string, string>;
} {
  const m = migrateToRecords(texts, calibrations().taken);
  return { store: merged(calibrations(), m), tableTexts: m.tableTexts };
}

export interface Migrated {
  /** what to use: the stored store when `saved`, else one for this session */
  store: CalibrationStore;
  /** written, read back and equal; false: the old keys stay in use and the next start tries again */
  saved: boolean;
}

/**
 * Bring what the legacy keys hold into the store, on top of what it holds already (so it may run at every start,
 * and picks up what an old tab wrote since). The tables are written before the records that list them; a table the
 * browser does not take is left out and tried again at the next start.
 */
export async function migrateStored(): Promise<Migrated> {
  setAsideDamaged();
  const texts = await storedTexts();
  const m = migrateToRecords(texts, calibrations().taken);
  const unsaved = (): Migrated => {
    for (const { id } of m.tables) sessionTables.set(id, m.tableTexts[id]);
    hold(merged(calibrations(), m));
    return { store: calibrations(), saved: false };
  };
  const failed = new Set<string>();
  if (!readStore().whole) return unsaved();
  for (const { id } of m.tables)
    if (!(await writeTable(id, m.tableTexts[id]))) failed.add(id);
  for (const [id, text] of sessionTables)
    if (!(await writeTable(id, text))) return unsaved();
  // no wait from here to the write, so what another tab stored meanwhile is built upon
  const { store: stored, whole } = readStore();
  if (!whole) return unsaved();
  const store = merged(calibrations(), m, failed);
  if (JSON.stringify(store) !== JSON.stringify(stored) && !write(store))
    return unsaved();
  dropSessionStore();
  return { store, saved: true };
}
