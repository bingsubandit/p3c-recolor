// Active calibration: the fitted light model plus the baked recipe table built from it. Applied to the
// optimizer at runtime, persisted (localStorage, IndexedDB when large) and exportable as JSON.
import {
  KEYS,
  hasIdb,
  forgetUnsavedTable,
  idbOp,
  idbWrite,
  ls,
  lsMem,
  reportStorageFailure,
  reportUnsavedTable,
} from '../state/storage';
import {
  BUILTIN_SET,
  measuredBases,
  modelFromSet,
  setRoles,
} from '../filaments';
import { getActiveFilamentSet } from '../printers';
import { ESTIMATE_SEED } from '../genericOptics';
import {
  cloneModel,
  modelFromJson,
  type Model,
  type ModelJson,
} from '../lightmodel/model';
import type { ModelV2 } from '../lightmodel/v2/types';
import {
  modelV2FromJson,
  modelV2ToJson,
  v2ToV1View,
  type ModelV2Json,
} from '../lightmodel/v2/model';
import {
  table as activeTable,
  resetTable,
  setRoofWeight,
  setTable,
  validateTable,
  type Roles,
  type Table,
} from '../optimizer';

export const STORAGE_KEY: string = KEYS.calibration;
/** Above this many characters the payload goes to IndexedDB instead of localStorage. */
export const LOCALSTORAGE_LIMIT = 4_000_000;

let genericDefault: Model | null = null;
/**
 * The last resort of `currentModel`: the generic, TD-aware estimate of the built-in CMYKW set (genericOptics.ts,
 * the budget and seed of the pre-baked table). Computed on first use. Never the owner's fit (0B-B/0B-C).
 */
export const genericDefaultModel = (): Model =>
  (genericDefault ??= modelFromSet(BUILTIN_SET, { seed: ESTIMATE_SEED }));

export interface CalibrationMeta {
  fittedAt: string;
  /** median dE00 before/after on the calibration observations */
  before?: number;
  after?: number;
  nObservations?: number;
  /** the table was baked from default optics (hex/TD), not from measurements */
  uncalibrated?: boolean;
  /** some filaments of the set still have default (hex/TD) optics; see calibration/library.ts */
  partial?: boolean;
  /** roof fit: median dE00 of the cone observations if roofs print like walls / raw 45 deg / fitted */
  roof?: { n: number; wall: number; raw: number; fitted: number };
  /** recipes whose 90-degree value was re-baked at the refined target (refine.ts); `key` identifies the optics */
  refined?: { key: string; recipes: string[] };
  /** identity of the filament set the calibration was made for (sets.ts setIdentity); absent on older files */
  identity?: string;
  /** printer the calibration was fitted on (printers.ts printerKey); absent = P3C */
  printer?: string;
  /** a partial calibration: the filament keys (userState/identity.ts) whose optics this fit measured; the others are estimates */
  calibratedKeys?: string[];
  /** where the numbers come from, in words (e.g. an imported historical fit) */
  provenance?: string;
  /** estimates only: key of the inputs (filament colours, TD, optics, process, generic spec) the estimate was computed from (sets.ts estimateKey) */
  estimateKey?: string;
  /** a table loaded from a file that no calibration was recorded from (sets.ts keeps it) */
  loaded?: boolean;
  /** the set's fits were made with different shared terms: which fits and terms this table holds (sets.ts) */
  sharedTerms?: string;
  /** versions of the fit method and of the light model that made the table (stages.ts); absent = 1 */
  fit?: number;
  model?: number;
}
export interface Calibration {
  /**
   * The v1 model. For a v2 calibration this is only a legacy view (v2ToV1View) that keeps consumers
   * that have not moved to ModelV2 running; the optics of record are in `modelV2`.
   */
  model: Model;
  /** present for a calibration fitted with plate v3 (family 'v2') */
  modelV2?: ModelV2;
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
    ...(m.dark ? { dark: [...m.dark] } : {}),
    ...(m.white ? { white: [...m.white] } : {}),
  };
}

export interface CalibrationFile {
  app: 'p3c-recolor';
  kind: 'calibration';
  /** 1: v1 model; 2: the model JSON carries `family` (v2 models) */
  version: 1 | 2;
  meta: CalibrationMeta;
  model: ModelJson | ModelV2Json;
  table: Table;
  roofWeight?: number;
}

export function toFile(c: Calibration): CalibrationFile {
  return {
    app: 'p3c-recolor',
    kind: 'calibration',
    version: c.modelV2 ? 2 : 1,
    meta: c.meta,
    model: c.modelV2 ? modelV2ToJson(c.modelV2) : modelToJson(c.model),
    table: c.table,
    ...(c.roofWeight ? { roofWeight: c.roofWeight } : {}),
  };
}

/** Parse + validate calibration JSON text; throws a readable error on bad input. */
export function parseCalibration(
  text: string,
  expectedFilaments?: number,
): Calibration {
  let j: Partial<CalibrationFile>;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('Not valid JSON');
  }
  if (!j || j.kind !== 'calibration' || !j.model || !j.table)
    throw new Error('Not a calibration file');
  if (typeof j.version === 'number' && j.version > 2)
    throw new Error(
      `Calibration file version ${j.version} is newer than this app understands`,
    );
  const m = j.model;
  const isV2 = (m as { family?: unknown }).family === 'v2';
  if (
    !Array.isArray(m.mut) ||
    !Array.isArray(m.albedo) ||
    m.mut.length < 1 ||
    m.mut.length !== m.albedo.length
  )
    throw new Error('Calibration model has no filaments');
  if (expectedFilaments !== undefined && m.mut.length !== expectedFilaments)
    throw new Error(
      `Calibration is for ${m.mut.length} filaments, the active filament set has ${expectedFilaments}`,
    );
  validateTable(j.table);
  const v2 = isV2 ? modelV2FromJson(m as ModelV2Json) : undefined;
  return {
    model: v2 ? v2ToV1View(v2) : modelFromJson(m as ModelJson),
    ...(v2 ? { modelV2: v2 } : {}),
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

/** Optics for the active set while it has no stored calibration (custom sets: default optics from hex/TD). */
let fallbackModel: (() => Model) | null = null;
let fallbackBases: (() => Model['measuredBase']) | null = null;
let fallbackTable: Table | null = null;
/** The model fits start from: the calibrated one if present, else the set's default, else the generic estimate. */
export const currentModel = (): Model =>
  cloneModel(current?.model ?? fallbackModel?.() ?? genericDefaultModel());
export const currentCalibration = (): Calibration | null => current;
/**
 * `currentModel().measuredBase` without building the estimate, which takes long enough to stall a render: the reading
 * of a photo needs nothing else of the model.
 */
export const currentMeasuredBase = (): Model['measuredBase'] =>
  current
    ? current.model.measuredBase
    : fallbackBases
      ? fallbackBases()
      : fallbackModel
        ? fallbackModel().measuredBase
        : measuredBases(BUILTIN_SET.filaments);
/** The active calibration's v2 model, when it was fitted with plate v3. */
export const currentModelV2 = (): ModelV2 | null => current?.modelV2 ?? null;
/** The recipe table in effect (the optimizer's live table when there is no calibration). */
export const currentTable = (): Table => current?.table ?? activeTable;
export const hasCalibrationFile = (): boolean => current !== null;

/**
 * Calibration context: which storage slot is active and a counter that changes whenever the context is
 * replaced (switching slot, resetting). Asynchronous work captures it before starting and passes it back
 * to `applyCalibration`, so a late result can never land in a configuration that did not start it.
 */
export interface CalContext {
  key: string;
  epoch: number;
}
let epoch = 0;
const contextListeners = new Set<() => void>();
const bumpContext = () => {
  epoch++;
  for (const l of contextListeners) l();
};
export const captureContext = (): CalContext => ({ key: activeKey, epoch });
export const contextIsCurrent = (c: CalContext): boolean =>
  c.key === activeKey && c.epoch === epoch;
/** Called whenever the context is replaced (in-flight work can be cancelled). */
export const subscribeContext = (fn: () => void): (() => void) => {
  contextListeners.add(fn);
  return () => contextListeners.delete(fn);
};

/** Storage slot of the active filament set's calibration (the set the app shipped with before keeps the original key). */
let activeKey = STORAGE_KEY;
export const getActiveKey = (): string => activeKey;

/**
 * Switch to another filament set's calibration slot: restores what is stored under `key`, else leaves
 * the set without a calibration using `fallback` (table + optics) when given, else the shipped defaults.
 */
export async function switchCalibration(
  key: string,
  fallback?: {
    table: Table;
    model: () => Model;
    /** the model's `measuredBase`, where it is cheaper than the model */
    bases?: () => Model['measuredBase'];
  } | null,
  /** whether a stored calibration belongs to the set being switched to; one that does not is kept, not applied */
  accept?: (c: Calibration) => boolean,
): Promise<void> {
  activeKey = key;
  unmatched = null;
  fallbackModel = fallback?.model ?? null;
  fallbackBases = fallback?.bases ?? null;
  fallbackTable = fallback?.table ?? null;
  bumpContext();
  const mine = epoch;
  const restored = await restoreCalibration(key, accept);
  if (restored || mine !== epoch) return; // a newer switch owns the state now
  current = null;
  if (fallbackTable) setTable(fallbackTable);
  else resetTable();
  setRoofWeight(0);
  notify();
}

/** A stored calibration of the active slot that does not match the active set (kept, not applied), if any. */
let unmatched: { key: string; fittedAt: string } | null = null;
export const getUnmatched = (): { key: string; fittedAt: string } | null =>
  unmatched;
export const clearUnmatched = (): void => {
  if (!unmatched) return;
  unmatched = null;
  notify();
};

/** Remove the stored calibration of a slot (when its filament set is deleted). */
export async function dropCalibration(key: string): Promise<void> {
  await clearPersisted(key);
}

/**
 * A table from an older file has no roles. They come from the active filament set (its own colours decide
 * which filament is the opaque black and the white), else from the roles stored with the model; with neither,
 * the table is left as it is and the optimizer refuses it (it never assumes CMYKW).
 */
function withRoles(c: Calibration): Calibration {
  if (c.table.roles) return c;
  const set = getActiveFilamentSet();
  let roles: Roles | undefined;
  if (set && set.filaments.length === c.table.filaments?.length)
    roles = setRoles(set);
  else if (c.model.dark || c.model.white)
    roles = {
      dark: (c.model.dark ?? []).map((i) => i + 1),
      ...(c.model.white?.length ? { white: c.model.white[0] + 1 } : {}),
    };
  return roles ? { ...c, table: { ...c.table, roles } } : c;
}

/**
 * Make a calibration active (optimizer table swapped) and optionally persist it. With `guard` (from
 * `captureContext` before the work started) the write happens only while that context is still the
 * active one; returns false (nothing written, nothing persisted) otherwise.
 */
export async function applyCalibration(
  c: Calibration,
  persist = true,
  guard?: CalContext,
): Promise<boolean> {
  if (guard && !contextIsCurrent(guard)) return false;
  const key = activeKey;
  c = withRoles(c);
  current = c;
  setTable(c.table);
  setRoofWeight(c.roofWeight ?? 0);
  notify();
  if (persist) await savePersisted(c, key);
  return true;
}

export async function resetCalibration(): Promise<void> {
  bumpContext();
  const key = activeKey;
  current = null;
  if (fallbackTable) setTable(fallbackTable);
  else resetTable();
  setRoofWeight(0);
  notify();
  await clearPersisted(key);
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
    model: currentModel(),
    table: currentTable(),
    meta: { fittedAt: new Date().toISOString() },
  };
  await applyCalibration({
    ...base,
    roofWeight: weight,
    meta: roof ? { ...base.meta, roof } : base.meta,
  });
}

// ---- persistence ----------------------------------------------------------------------------------

async function savePersisted(c: Calibration, key = activeKey): Promise<void> {
  await storeSlotText(key, JSON.stringify(toFile(c)));
}
/** Store a calibration file's text in a slot without activating it (a kept table); the slot is read again on activation. */
export async function storeSlotText(key: string, text: string): Promise<void> {
  try {
    const store = lsMem();
    const local = ls();
    if (local && text.length <= LOCALSTORAGE_LIMIT) {
      try {
        local.setItem(key, text);
        // drops an in-memory copy from an earlier refusal
        store?.setItem(key, text);
        forgetUnsavedTable(key);
        if (hasIdb())
          await idbOp('kv', 'readwrite', (s) => s.delete(key)).catch(() => {});
        return;
      } catch {
        /* full: IndexedDB has its own, larger quota */
      }
    }
    // the older localStorage copy is read first, so it goes, but only once the new one is stored
    if (hasIdb() && (await idbWrite('kv', key, text))) {
      forgetUnsavedTable(key);
      store?.removeItem(key);
    } else if (store)
      reportUnsavedTable(
        key,
        text,
        !isEstimate(text),
        key !== STORAGE_KEY && !isV2(text),
      );
    else reportStorageFailure(key, text);
  } catch {
    reportStorageFailure(key, text);
  }
}
/** A plate-v3 table: the rebuild on load bakes v1 optics, so it does not bring this one back. */
const isV2 = (text: string): boolean => {
  try {
    return (JSON.parse(text) as Partial<CalibrationFile>).version === 2;
  } catch {
    return false;
  }
};
/** Whether a stored table is an estimate, which is baked from the stored inputs again when it is missing. */
export function isEstimate(text: string): boolean {
  try {
    const { meta } = JSON.parse(text) as { meta?: CalibrationMeta };
    return !!meta?.uncalibrated || meta?.estimateKey !== undefined;
  } catch {
    return false;
  }
}
async function clearPersisted(key = activeKey): Promise<void> {
  forgetUnsavedTable(key);
  try {
    lsMem()?.removeItem(key);
    if (hasIdb()) await idbOp('kv', 'readwrite', (s) => s.delete(key));
  } catch {
    /* ignore */
  }
}

/** The text of a slot as the browser keeps it: not one it refused and that is only held for the session. */
export async function storedText(key = activeKey): Promise<string | null> {
  try {
    const t = ls()?.getItem(key) ?? null;
    if (t !== null || !hasIdb()) return t;
    return (
      ((await idbOp('kv', 'readonly', (s) => s.get(key))) as
        string | undefined) ?? null
    );
  } catch {
    return null;
  }
}

/** Read a stored calibration slot without activating it (null when empty or unreadable). */
export async function loadStored(key = activeKey): Promise<Calibration | null> {
  try {
    let text = lsMem()?.getItem(key) ?? null;
    if (!text && hasIdb())
      text = ((await idbOp('kv', 'readonly', (s) => s.get(key))) ?? null) as
        string | null;
    return text ? parseCalibration(text) : null;
  } catch {
    return null;
  }
}

/** Restore a persisted calibration (call once at startup). Returns whether one was applied. */
export async function restoreCalibration(
  key = activeKey,
  accept?: (c: Calibration) => boolean,
): Promise<boolean> {
  const ctx = captureContext();
  const c = await loadStored(key);
  if (!c) return false;
  // the slot was switched or reset while reading: this stored value is for a context that is gone
  if (key !== activeKey || ctx.epoch !== epoch) return false;
  if (accept && !accept(c)) {
    // made for other filaments: never applied silently. Kept in storage; an estimate is not worth a notice.
    unmatched = c.meta.uncalibrated ? null : { key, fittedAt: c.meta.fittedAt };
    return false;
  }
  await applyCalibration(c, false);
  return true;
}
