// The only module that touches localStorage / IndexedDB. Everything persisted goes through these
// helpers, which never throw (storage can be missing, blocked, full or corrupt: callers degrade to
// "nothing stored" and the app keeps working for the session). See docs/state.md.

/** Every persisted key, who owns it, and where it lives. Add new keys here and nowhere else. */
export const KEYS = {
  /** small versioned JSON: view prefs + the current project's state (state/session.ts) */
  session: 'p3c-recolor.session',
  /** corrections of older versions: never read; copied aside at the start */
  corrections: 'p3c-recolor.corrections.v1',
  /** by-eye colour corrections per filament set, keyed by material identities (corrections.ts, global) */
  correctionsBySet: 'p3c-recolor.corrections.v2',
  /** corrections an older version held aside: never read; copied aside at the start */
  correctionsQuarantine: 'p3c-recolor.corrections.quarantine',
  /** printer profiles + filament sets + active ids (sets.ts, global) */
  setup: 'p3c-recolor.setup.v1',
  /** calibration of the set the app shipped with before (LEGACY_SET_ID); per-set ones use `calibrationSetPrefix + set id` (store.ts, global) */
  calibration: 'p3c-recolor.calibration.v1',
  calibrationSetPrefix: 'p3c-recolor.calibration.v1.set.',
  /** the one calibration store (calibration/recordStore.ts, global) */
  calibrations: 'p3c-recolor.calibrations.v1',
  /** the tables that came with stored calibrations, `+ table id` (recordStore.ts; IndexedDB `kv`) */
  calibrationTablePrefix: 'p3c-recolor.calibration-table.v1.',
  /** computed tables and converted fits, a cache keyed by their inputs (calibration/cache.ts; IndexedDB `kv`) */
  cachePrefix: 'p3c-recolor.cache.v1.',
  /** per-filament optics library of earlier versions: its fits are only detected (userState/olderStorage.ts) */
  library: 'p3c-recolor.filament-library.v1',
  /** plans of the calibration cards that were exported, newest first (calibration/cardPlanStore.ts, global) */
  printedCards: 'p3c-recolor.printed-cards.v1',
  /** the swatches that were exported, newest first (calibration/cardPlanStore.ts, global) */
  printedSwatches: 'p3c-recolor.printed-swatches.v1',
  /** readings the calibrations were fitted to (calibration/readings.ts, global; IndexedDB `kv` only) */
  readings: 'p3c-recolor.calibration-readings.v1',
  /** the pictures of the card from calibration photos, `+ fit time|readings id|photo` (calibration/photos.ts; IndexedDB `kv`) */
  photoPrefix: 'p3c-recolor.calibration-photo.v1.',
  /** what each correction read from swatch photos was read from (calibration/swatchPhotos.ts, IndexedDB `kv`) */
  swatchReadings: 'p3c-recolor.swatch-readings.v1',
  /** computed colours of sloped faces, per set slot, a cache keyed by model content (slopeStore.ts; IndexedDB `kv`) */
  slopeColumnsPrefix: 'p3c-recolor.slope-columns.v1.',
  /** viewer lighting choice (viewerLightPrefs.ts, device preference) */
  viewerLight: 'p3c.viewerLight',
  /** the unified user state: filaments, printers, loadouts, calibrations (userState/, global) */
  userState: 'p3c-recolor.user-state.v1',
  /** when the setup file was last saved and what it held (userState/fileStatus.ts, device-local) */
  savedFile: 'p3c-recolor.setup-file.v1',
  /** written once this browser has been through defaultSets.ts: what it stores afterwards is the user's own */
  defaults: 'p3c-recolor.default-sets',
  /** written once the browser has been asked to keep this site's storage (device-local) */
  persistAsked: 'p3c-recolor.persist-asked',
} as const;

/**
 * Ask the browser, once, not to delete what is stored here when it runs short of space: calibrations cannot be
 * made again without a print and photos. A browser may ask the user, or say no; nothing depends on the answer.
 */
export function askToKeepStorage(): void {
  try {
    const storage = navigator.storage;
    if (!storage?.persist || ls()?.getItem(KEYS.persistAsked)) return;
    ls()?.setItem(KEYS.persistAsked, '1');
    void storage.persist().catch(() => {});
  } catch {
    /* no storage to ask about */
  }
}

export const IDB_NAME = 'p3c-recolor';
/** IndexedDB object stores. `kv` holds big calibration JSON (text); `blobs` the loaded model's files. */
export type Store = 'kv' | 'blobs';
const STORES: Store[] = ['kv', 'blobs'];
const IDB_VERSION = 2;

/** Real localStorage (writes may throw), or null when it is missing or blocked. */
export function ls(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** True when reading `localStorage` itself throws (cookies blocked), as opposed to it being absent. */
export function lsBlocked(): boolean {
  try {
    void localStorage;
    return false;
  } catch {
    return true;
  }
}

// When a write fails (blocked, full, private mode) the value is kept in memory for this session, so everything that
// reads it back (the stored fits, a calibration of another set, the setup) still works until the tab closes,
// and the app can say plainly that nothing is saved. Writes that succeed again clear the memory copy.
const memory = new Map<string, string>();
/** what localStorage held under a key when the write was refused: once that changes, another tab has written since */
const behind = new Map<string, string | null>();
function remember(key: string, text: string): void {
  memory.set(key, text);
  try {
    behind.set(key, ls()?.getItem(key) ?? null);
  } catch {
    behind.set(key, null);
  }
}
let failed = false;
let failVersion = 0;
const failListeners = new Set<() => void>();

/** True once any write could not be stored (the session carries on from memory). */
export const storageFailed = (): boolean => failed;
export const subscribeStorageFailure = (fn: () => void): (() => void) => {
  failListeners.add(fn);
  return () => failListeners.delete(fn);
};
/** Record that a write could not be stored, optionally keeping the text in memory under `key`. */
export function reportStorageFailure(key?: string, text?: string): void {
  if (key !== undefined && text !== undefined) remember(key, text);
  if (failed) return;
  failed = true;
  failVersion++;
  for (const l of failListeners) l();
}

// Calibration tables that could not be stored, by slot key, with whether a reload works the same table out again from
// the stored fits (sets.ts). Narrower than `failed`, which also covers everything else.
const unsavedTables = new Map<string, boolean>();
let unsavedReadings = false;
const announce = () => {
  for (const l of failListeners) l();
};
/**
 * Keep a refused table in memory. `tell` is false for an estimate, which the next load works out again anyway.
 */
export function reportUnsavedTable(
  key: string,
  text: string,
  tell: boolean,
  rebuilt: boolean,
): void {
  remember(key, text);
  if (tell) unsavedTables.set(key, rebuilt);
  else unsavedTables.delete(key);
  announce();
}
/** The slot was stored or removed after all. */
export function forgetUnsavedTable(key: string): void {
  if (unsavedTables.delete(key)) announce();
}
/** Whether calibration readings are held in memory only (calibration/readings.ts). */
export function setReadingsUnsaved(unsaved: boolean): void {
  if (unsaved === unsavedReadings) return;
  unsavedReadings = unsaved;
  announce();
}
/**
 * What the user has to be told: `all` nothing can be stored; `builtin-table` a calibration table is not stored and a
 * reload may not get it back; `set-table` it is not stored, but a reload works it out again from the stored fits;
 * `readings` only the readings behind a calibration are not stored.
 */
export const storageNotice = ():
  'all' | 'builtin-table' | 'set-table' | 'readings' | 'set-aside' | null => {
  if (failed) return 'all';
  if (unsavedTables.size)
    return [...unsavedTables.values()].every(Boolean)
      ? 'set-table'
      : 'builtin-table';
  if (unsavedReadings) return 'readings';
  return setAside ? 'set-aside' : null;
};

let setAside = false;
/** A damaged calibration store was moved aside: its calibrations are not the ones in use. */
export function setCalibrationsSetAside(on: boolean): void {
  if (on === setAside) return;
  setAside = on;
  announce();
}

/**
 * localStorage with an in-memory fallback for failed writes (same getItem/setItem/removeItem; setItem never throws).
 * Null only when localStorage itself is missing.
 */
export interface LocalStore {
  getItem(key: string): string | null;
  /** false when the value could only be kept in memory */
  setItem(key: string, value: string): boolean;
  removeItem(key: string): void;
}
export function lsMem(): LocalStore | null {
  const s = ls();
  // blocked storage (the access itself throws): nothing can be stored, so everything lives in memory and is reported
  if (!s && !lsBlocked()) return null;
  return {
    getItem(key) {
      const held = memory.get(key);
      if (held !== undefined && s && s.getItem(key) !== behind.get(key))
        memory.delete(key);
      if (originals.has(key)) return memory.get(key) ?? null;
      return memory.get(key) ?? s?.getItem(key) ?? null;
    },
    setItem(key, value) {
      try {
        if (!s || originals.has(key)) throw new Error('not to be stored');
        s.setItem(key, value);
        memory.delete(key);
        return true;
      } catch {
        reportStorageFailure(key, value);
        return false;
      }
    },
    removeItem(key) {
      memory.delete(key);
      try {
        if (!originals.has(key)) s?.removeItem(key);
      } catch {
        /* blocked */
      }
    },
  };
}

/** Keys whose stored text is left as it is: it reads as absent, and writes of them stay in memory. */
const originals = new Set<string>();
export const keepOriginal = (key: string): void => void originals.add(key);
export const releaseOriginals = (): void => originals.clear();

/** Keep a copy of a stored text that cannot be read, beside its key. False when the browser did not take it. */
export function keepDamaged(key: string, text: string): boolean {
  const copy = `${key}.damaged.${text.length}-${[...text].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 0)}`;
  try {
    ls()?.setItem(copy, text);
    return ls()?.getItem(copy) === text;
  } catch {
    return false;
  }
}

export const hasIdb = (): boolean => {
  try {
    return typeof indexedDB !== 'undefined';
  } catch {
    return false; // blocked: reading the global throws
  }
};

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

let keeping = 0;
/** While `job` runs, a write that does not fit fails: nothing stored is given up for it (work in the background). */
export async function keepingStored<T>(job: () => Promise<T>): Promise<T> {
  keeping++;
  try {
    return await job();
  } finally {
    keeping--;
  }
}
export const mayGiveUp = (): boolean => !keeping;

/** Whether a value of this many bytes can be stored now, without anything being given up for it. */
export async function roomFor(bytes: number): Promise<boolean> {
  const key = `${KEYS.cachePrefix}room`;
  const probe = 'x'.repeat(4096);
  try {
    ls()?.setItem(key, probe);
    ls()?.removeItem(key);
  } catch {
    return false;
  }
  if (!hasIdb()) return true;
  const fits = await idbWrite('kv', key, new Uint8Array(bytes));
  if (fits) await idbDelete('kv', key);
  return fits;
}

/**
 * Put one value and wait for the transaction: a full quota aborts it, possibly after the request has succeeded.
 * False when it was not stored; unlike `idbPut` this is not reported as a storage failure. The cache never takes
 * room from stored data: where a write of anything else fails, the cache is dropped and the write tried again. Nor
 * do the pictures of calibration photos: where a `kv` write still fails, they are given up one by one.
 */
export async function idbWrite(
  store: Store,
  key: string,
  value: unknown,
): Promise<boolean> {
  if (await putOne(store, key, value)) return true;
  if (key.startsWith(KEYS.cachePrefix)) return false;
  const keys = await idbKeys('kv');
  const cached = keys.filter((k) => k.startsWith(KEYS.cachePrefix));
  if (cached.length) {
    for (const k of cached) await idbDelete('kv', k);
    if (await putOne(store, key, value)) return true;
  }
  // then the pictures of calibration photos, for readings, calibrations and their copies only
  if (!mayGiveUp() || store !== 'kv' || key.startsWith(KEYS.slopeColumnsPrefix))
    return false;
  const pictures = keys.filter((k) => k.startsWith(KEYS.photoPrefix)).sort();
  let victims: string[];
  try {
    victims = pictureOrder(
      pictures,
      key.startsWith(KEYS.photoPrefix) ? key : undefined,
    );
  } catch {
    victims = key.startsWith(KEYS.photoPrefix) ? [] : pictures;
  }
  for (const k of victims) {
    await idbDelete('kv', k);
    if (await putOne(store, key, value)) return true;
  }
  return false;
}

/**
 * Which pictures make room for a write, in the order they go. `picture`: the key of the picture being written, which
 * never pushes out one of a calibration in use. Set by calibration/pictureOrder.ts.
 */
let pictureOrder = (keys: string[], picture?: string): string[] =>
  picture ? [] : keys;
export function setPictureOrder(order: typeof pictureOrder): void {
  pictureOrder = order;
}

async function putOne(
  store: Store,
  key: string,
  value: unknown,
): Promise<boolean> {
  try {
    const db = await openDb();
    try {
      return await new Promise<boolean>((resolve) => {
        const tx = db.transaction(store, 'readwrite');
        tx.oncomplete = () => resolve(true);
        tx.onabort = () => resolve(false);
        tx.objectStore(store).put(value, key);
      });
    } finally {
      db.close();
    }
  } catch {
    return false;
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
  if (await idbWrite(store, key, value)) return true;
  reportStorageFailure();
  return false;
}
/** Every key of `store`; empty when it cannot be read. */
export async function idbKeys(store: Store): Promise<string[]> {
  if (!hasIdb()) return [];
  try {
    const keys = await idbOp(store, 'readonly', (s) => s.getAllKeys());
    return keys.filter((k): k is string => typeof k === 'string');
  } catch {
    return [];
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
    const t = lsMem()?.getItem(key);
    return t ? (JSON.parse(t) as unknown) : null;
  } catch {
    return null;
  }
}
/** Write JSON to localStorage; false when it could not be stored. */
export function lsWriteJSON(key: string, value: unknown): boolean {
  try {
    const s = lsMem();
    if (!s) return false;
    return s.setItem(key, JSON.stringify(value));
  } catch {
    return false;
  }
}
export function lsRemove(key: string): void {
  try {
    lsMem()?.removeItem(key);
  } catch {
    /* ignore */
  }
}
