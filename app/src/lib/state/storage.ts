// The only module that touches localStorage / IndexedDB. Everything persisted goes through these
// helpers, which never throw (storage can be missing, blocked, full or corrupt: callers degrade to
// "nothing stored" and the app keeps working for the session). See docs/state.md.

/** Every persisted key, who owns it, and where it lives. Add new keys here and nowhere else. */
export const KEYS = {
  /** small versioned JSON: view prefs + the current project's state (state/session.ts) */
  session: 'p3c-recolor.session',
  /** by-eye colour corrections (corrections.ts, global) */
  corrections: 'p3c-recolor.corrections.v1',
  /** corrections per filament set, keyed by material identities (corrections.ts); v1 above is quarantined on load */
  correctionsBySet: 'p3c-recolor.corrections.v2',
  /** v1 corrections whose filament set is unknown, on hold until attached or discarded */
  correctionsQuarantine: 'p3c-recolor.corrections.quarantine',
  /** printer profiles + filament sets + active ids (sets.ts, global) */
  setup: 'p3c-recolor.setup.v1',
  /** calibration of the built-in set; per-set ones use `calibrationSetPrefix + set id` (store.ts, global) */
  calibration: 'p3c-recolor.calibration.v1',
  calibrationSetPrefix: 'p3c-recolor.calibration.v1.set.',
  /** per-filament optics library (calibration/library.ts, global) */
  library: 'p3c-recolor.filament-library.v1',
} as const;

export const IDB_NAME = 'p3c-recolor';
/** IndexedDB object stores. `kv` holds big calibration JSON (text); `blobs` the loaded model's files. */
export type Store = 'kv' | 'blobs';
const STORES: Store[] = ['kv', 'blobs'];
const IDB_VERSION = 2;

export function ls(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export const hasIdb = (): boolean => typeof indexedDB !== 'undefined';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      for (const s of STORES)
        if (!req.result.objectStoreNames.contains(s))
          req.result.createObjectStore(s);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** One IndexedDB request on `store` (rejects when IndexedDB fails; callers decide whether that matters). */
export async function idbOp<T>(
  store: Store,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(store, mode).objectStore(store));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function idbGet<T>(store: Store, key: string): Promise<T | null> {
  if (!hasIdb()) return null;
  try {
    return ((await idbOp(store, 'readonly', (s) => s.get(key))) ??
      null) as T | null;
  } catch {
    return null;
  }
}
export async function idbPut(
  store: Store,
  key: string,
  value: unknown,
): Promise<boolean> {
  if (!hasIdb()) return false;
  try {
    await idbOp(store, 'readwrite', (s) => s.put(value, key));
    return true;
  } catch {
    return false;
  }
}
export async function idbDelete(store: Store, key: string): Promise<void> {
  if (!hasIdb()) return;
  try {
    await idbOp(store, 'readwrite', (s) => s.delete(key));
  } catch {
    /* nothing to delete or storage unavailable */
  }
}

/** Parsed JSON from localStorage, or null when absent / unreadable / not JSON. */
export function lsReadJSON(key: string): unknown {
  try {
    const t = ls()?.getItem(key);
    return t ? (JSON.parse(t) as unknown) : null;
  } catch {
    return null;
  }
}
/** Write JSON to localStorage; false when it could not be stored. */
export function lsWriteJSON(key: string, value: unknown): boolean {
  try {
    const s = ls();
    if (!s) return false;
    s.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export function lsRemove(key: string): void {
  try {
    ls()?.removeItem(key);
  } catch {
    /* ignore */
  }
}
