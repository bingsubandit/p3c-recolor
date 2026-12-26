// Storage of the one calibration store: the records under one localStorage key, the kept tables in IndexedDB. Every
// change is made to what is stored now, so tabs never write over each other. Stored data that cannot be read is
// never overwritten. The legacy keys are only read.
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
import { addFits, emptyStore, type CalibrationStore } from './records';
import { migrateToRecords } from './recordsMigrate';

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

export const readStore = (): StoreRead =>
  parseStore(lsMem()?.getItem(KEYS.calibrations) ?? null);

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

/** Tell `fn` when another tab changed the store. Returns the function that stops it. */
export function followStore(fn: (s: CalibrationStore) => void): () => void {
  const on = (e: StorageEvent) => {
    if (e.key === KEYS.calibrations || e.key === null) fn(readStore().store);
  };
  addEventListener('storage', on);
  return () => removeEventListener('storage', on);
}

const tableKey = (id: string) => KEYS.calibrationTablePrefix + id;
export const readTable = (id: string): Promise<string | null> =>
  idbGet<string>('kv', tableKey(id));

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
    const next = addFits(store, m.fits);
    const known = new Set(next.tables.map((t) => t.id));
    const added = m.tables.filter((t) => !known.has(t.id));
    return { store: { ...next, tables: [...next.tables, ...added] }, whole };
  };
  for (const { id } of m.tables) {
    const text = m.tableTexts[id];
    if (
      !hasIdb() ||
      !(await idbWrite('kv', tableKey(id), text)) ||
      (await readTable(id)) !== text
    )
      return { store: merged().store, saved: false };
  }
  // no wait from here to the write, so what another tab stored meanwhile is built upon
  const { store, whole } = merged();
  if (!whole) return { store, saved: false };
  if (!store.records.length) return { store, saved: true };
  const text = JSON.stringify(store);
  try {
    // not through the session's memory copy: what is read back has to be what the browser keeps
    const s = ls();
    s?.setItem(KEYS.calibrations, text);
    return { store, saved: s?.getItem(KEYS.calibrations) === text };
  } catch {
    return { store, saved: false };
  }
}
