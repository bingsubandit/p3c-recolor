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
  lsMem,
} from '../state/storage';
import { parseUserState, emptyUserState } from '../userState/schema';
import type { LegacyTexts } from '../userState/migrate';
import { readLegacyTexts } from '../userState/store';
import {
  addFits,
  emptyStore,
  mergeStores,
  type CalibrationStore,
  type KeptTable,
} from './records';
import { migrateToRecords, tableId } from './recordsMigrate';

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const listOf = <T>(x: unknown, ok: (i: Record<string, unknown>) => boolean) =>
  (Array.isArray(x) ? x.filter((i) => isObj(i) && ok(i)) : []) as T[];

export interface StoreRead {
  store: CalibrationStore;
  /**
   * False when something is stored that this version cannot read whole (damaged, or a newer version's): the store
   * holds what could be read, and nothing is written over the stored text.
   */
  whole: boolean;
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
  const { state, problems } = parseUserState({
    ...emptyUserState(''),
    calibrations: j.records,
  });
  const retired = listOf<CalibrationStore['retired'][number]>(
    j.retired,
    (r) => typeof r.record === 'string' && typeof r.key === 'string',
  );
  const tables = listOf<CalibrationStore['tables'][number]>(
    j.tables,
    (t) => typeof t.id === 'string' && Array.isArray(t.order),
  );
  return {
    store: {
      version: 1,
      records: state?.calibrations ?? [],
      retired,
      aliases: isObj(j.aliases) ? (j.aliases as Record<string, string[]>) : {},
      tables,
    },
    whole:
      !problems.length &&
      retired.length === (Array.isArray(j.retired) ? j.retired.length : 0),
  };
}

let parsed: { text: string | null; read: StoreRead } | undefined;
export function readStore(): StoreRead {
  const text = lsMem()?.getItem(KEYS.calibrations) ?? null;
  if (!parsed || parsed.text !== text)
    parsed = { text, read: parseStore(text) };
  return parsed.read;
}

/** The store of a session whose migration could not be saved, with the kept tables made in it. */
let session: CalibrationStore | null = null;
const sessionTables = new Map<string, string>();
export const storeUnsaved = (): boolean => session !== null;
export function dropSessionStore(): void {
  session = null;
  sessionTables.clear();
}

/** The store in use. */
export const calibrations = (): CalibrationStore =>
  session ?? readStore().store;

/**
 * Change the stored store. False when the change could not be stored: what is stored is not readable (it is left as
 * it is), or storage is full or blocked (the change then holds for this session and the app says so).
 */
export function updateStore(
  change: (s: CalibrationStore) => CalibrationStore,
): boolean {
  const { store, whole } = readStore();
  if (!whole) return false;
  return (
    lsMem()?.setItem(KEYS.calibrations, JSON.stringify(change(store))) ?? false
  );
}

/** Change the store in use. */
export function changeCalibrations(
  change: (s: CalibrationStore) => CalibrationStore,
): void {
  if (!session && readStore().whole) updateStore(change);
  else session = change(calibrations());
}

const tableKey = (id: string) => KEYS.calibrationTablePrefix + id;
export async function readTable(id: string): Promise<string | null> {
  const held = sessionTables.get(id) ?? lsMem()?.getItem(tableKey(id));
  if (held) return held;
  return hasIdb()
    ? ((await idbGet<string>('kv', tableKey(id)).catch(() => undefined)) ?? null)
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
): Promise<boolean> {
  const j = JSON.parse(text) as {
    model: { mut: number[][]; albedo: number[][] };
    table: unknown;
  };
  const id = tableId(
    order,
    j.model.mut.map((mut, i) => ({ mut, alb: j.model.albedo[i] })),
    j.table,
  );
  const unsaved = storeUnsaved();
  if (unsaved) sessionTables.set(id, text);
  else if (!(await writeTable(id, text))) return false;
  // the latest goes last: of two tables of the same optics it is the one used
  changeCalibrations((s) => ({
    ...s,
    tables: [...s.tables.filter((t) => t.id !== id), { id, order: [...order] }],
  }));
  return !unsaved;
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

/** The store as the legacy keys add to it, without writing anything (for reports and exports). */
export function withLegacy(texts: LegacyTexts): {
  store: CalibrationStore;
  tableTexts: Record<string, string>;
} {
  const m = migrateToRecords(texts);
  const next = addFits(calibrations(), m.fits);
  const known = new Set(next.tables.map((t) => t.id));
  return {
    store: {
      ...next,
      tables: [...next.tables, ...m.tables.filter((t) => !known.has(t.id))],
    },
    tableTexts: m.tableTexts,
  };
}

export interface Migrated {
  /** what to use: the stored store when `saved`, else one for this session */
  store: CalibrationStore;
  /** written, read back and equal; false: the old keys stay in use and the next start tries again */
  saved: boolean;
}

/**
 * Bring what the legacy keys hold into the store, on top of what it holds already (so it may run at every start,
 * and picks up what an old tab wrote since). The tables are written before the records that need them.
 */
export async function migrateStored(): Promise<Migrated> {
  const m = migrateToRecords(await storedTexts());
  const merged = () => {
    const { store, whole } = readStore();
    const next = addFits(
      session ? mergeStores(store, session) : store,
      m.fits,
    );
    const known = new Set(next.tables.map((t) => t.id));
    const added = m.tables.filter((t: KeptTable) => !known.has(t.id));
    return {
      store: { ...next, tables: [...next.tables, ...added] },
      stored: store,
      whole,
    };
  };
  const unsaved = (): Migrated => {
    for (const { id } of m.tables) sessionTables.set(id, m.tableTexts[id]);
    session = merged().store;
    return { store: session, saved: false };
  };
  for (const { id } of m.tables)
    if (!(await writeTable(id, m.tableTexts[id]))) return unsaved();
  for (const [id, text] of sessionTables)
    if (!(await writeTable(id, text))) return unsaved();
  // no wait from here to the write, so what another tab stored meanwhile is built upon
  const { store, stored, whole } = merged();
  if (!whole) return unsaved();
  if (JSON.stringify(store) !== JSON.stringify(stored)) {
    const text = JSON.stringify(store);
    try {
      // not through the session's memory copy: what is read back has to be what the browser keeps
      const s = ls();
      s?.setItem(KEYS.calibrations, text);
      if (s?.getItem(KEYS.calibrations) !== text) return unsaved();
    } catch {
      return unsaved();
    }
    // a copy in memory from an earlier refused write would hide what is stored
    lsMem()?.setItem(KEYS.calibrations, text);
  }
  dropSessionStore();
  return { store, saved: true };
}
