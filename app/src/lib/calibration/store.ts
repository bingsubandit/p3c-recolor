// Active calibration: the fitted light model plus the baked recipe table built from it. Applied to the
// optimizer at runtime, persisted (localStorage, IndexedDB when large) and exportable as JSON.
import modelJson from '../../assets/model_cone.json';
import {
  cloneModel,
  modelFromJson,
  type Model,
  type ModelJson,
} from '../lightmodel/model';
import {
  defaultTable,
  resetTable,
  setRoofWeight,
  setTable,
  validateTable,
  type Table,
} from '../optimizer';

export const STORAGE_KEY = 'p3c-recolor.calibration.v1';
/** Above this many characters the payload goes to IndexedDB instead of localStorage. */
export const LOCALSTORAGE_LIMIT = 4_000_000;

export const defaultModel: Model = modelFromJson(modelJson as ModelJson);

export interface CalibrationMeta {
  fittedAt: string;
  /** median dE00 before/after on the calibration observations */
  before?: number;
  after?: number;
  nObservations?: number;
  /** roof fit: median dE00 of the cone observations if roofs print like walls / raw 45 deg / fitted */
  roof?: { n: number; wall: number; raw: number; fitted: number };
}
export interface Calibration {
  model: Model;
  table: Table;
  meta: CalibrationMeta;
  /** roof weight in [0,1] (optimizer.ts); absent means 0 */
  roofWeight?: number;
}

export function modelToJson(m: Model): ModelJson {
  return {
    mut: m.filaments.map((f) => [...f.mut]),
    albedo: m.filaments.map((f) => [...f.alb]),
    rback: m.rback,
    ri: m.ri,
    layer: m.layer,
    depth: m.depth,
    measuredBase: m.measuredBase?.map((b) => [...b]),
  };
}

export interface CalibrationFile {
  app: 'p3c-recolor';
  kind: 'calibration';
  version: 1;
  meta: CalibrationMeta;
  model: ModelJson;
  table: Table;
  roofWeight?: number;
}

export function toFile(c: Calibration): CalibrationFile {
  return {
    app: 'p3c-recolor',
    kind: 'calibration',
    version: 1,
    meta: c.meta,
    model: modelToJson(c.model),
    table: c.table,
    ...(c.roofWeight ? { roofWeight: c.roofWeight } : {}),
  };
}

/** Parse + validate calibration JSON text; throws a readable error on bad input. */
export function parseCalibration(text: string): Calibration {
  let j: Partial<CalibrationFile>;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('Not valid JSON');
  }
  if (!j || j.kind !== 'calibration' || !j.model || !j.table)
    throw new Error('Not a calibration file');
  const m = j.model;
  if (
    !Array.isArray(m.mut) ||
    !Array.isArray(m.albedo) ||
    m.mut.length !== 5 ||
    m.albedo.length !== 5
  )
    throw new Error('Calibration model must have 5 filaments');
  validateTable(j.table);
  return {
    model: modelFromJson(m),
    table: j.table,
    meta: j.meta ?? { fittedAt: new Date(0).toISOString() },
    roofWeight:
      typeof j.roofWeight === 'number' && Number.isFinite(j.roofWeight)
        ? Math.min(1, Math.max(0, j.roofWeight))
        : 0,
  };
}

// ---- runtime state --------------------------------------------------------------------------------

let current: Calibration | null = null;
const listeners = new Set<() => void>();
let version = 0;
export const getVersion = (): number => version;
export const subscribe = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const notify = () => {
  version++;
  for (const l of listeners) l();
};

/** The model fits start from: the calibrated one if present, else the shipped default. */
export const currentModel = (): Model =>
  cloneModel(current?.model ?? defaultModel);
export const currentCalibration = (): Calibration | null => current;
export const currentTable = (): Table => current?.table ?? defaultTable;

/** Make a calibration active (optimizer table swapped) and optionally persist it. */
export async function applyCalibration(
  c: Calibration,
  persist = true,
): Promise<void> {
  current = c;
  setTable(c.table);
  setRoofWeight(c.roofWeight ?? 0);
  notify();
  if (persist) await savePersisted(c);
}

export async function resetCalibration(): Promise<void> {
  current = null;
  resetTable();
  setRoofWeight(0);
  notify();
  await clearPersisted();
}

/**
 * Change only the roof weight of the active calibration (a calibration with the default model and
 * table is created when there is none) and persist it.
 */
export async function updateRoofWeight(
  weight: number,
  roof?: CalibrationMeta['roof'],
): Promise<void> {
  const base: Calibration = current ?? {
    model: cloneModel(defaultModel),
    table: defaultTable,
    meta: { fittedAt: new Date().toISOString() },
  };
  await applyCalibration({
    ...base,
    roofWeight: weight,
    meta: roof ? { ...base.meta, roof } : base.meta,
  });
}

// ---- persistence ----------------------------------------------------------------------------------

const IDB_NAME = 'p3c-recolor';
const IDB_STORE = 'kv';

function lsGet(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbOp<T>(
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await idb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(IDB_STORE, mode).objectStore(IDB_STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}
const hasIdb = () => typeof indexedDB !== 'undefined';

async function savePersisted(c: Calibration): Promise<void> {
  const text = JSON.stringify(toFile(c));
  try {
    const ls = lsGet();
    if (ls && text.length <= LOCALSTORAGE_LIMIT) {
      ls.setItem(STORAGE_KEY, text);
      if (hasIdb()) await idbOp('readwrite', (s) => s.delete(STORAGE_KEY));
    } else if (hasIdb()) {
      ls?.removeItem(STORAGE_KEY);
      await idbOp('readwrite', (s) => s.put(text, STORAGE_KEY));
    }
  } catch {
    /* storage unavailable or full: the calibration still applies for this session */
  }
}
async function clearPersisted(): Promise<void> {
  try {
    lsGet()?.removeItem(STORAGE_KEY);
    if (hasIdb()) await idbOp('readwrite', (s) => s.delete(STORAGE_KEY));
  } catch {
    /* ignore */
  }
}

/** Restore a persisted calibration (call once at startup). Returns whether one was applied. */
export async function restoreCalibration(): Promise<boolean> {
  try {
    let text = lsGet()?.getItem(STORAGE_KEY) ?? null;
    if (!text && hasIdb())
      text = ((await idbOp('readonly', (s) => s.get(STORAGE_KEY))) ?? null) as
        string | null;
    if (!text) return false;
    await applyCalibration(parseCalibration(text), false);
    return true;
  } catch {
    return false;
  }
}
