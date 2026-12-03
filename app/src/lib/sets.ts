// Active printer profile + filament set: state, persistence (localStorage), JSON export/import, and
// activation (swaps the optimizer table / calibration slot and the exporter's printer). The built-in
// CMYKW set and the P3C profile are always available and are not stored.
import * as Cal from './calibration/store';
import {
  calibrationOf,
  filamentId,
  loadLibrary,
  putOptics,
  saveLibrary,
  sharedOf,
  type Library,
} from './calibration/library';
import type { Model } from './lightmodel/model';
import type { RGB } from './color';
import {
  BUILTIN_SET,
  DEFAULT_SET_ID,
  buildSetTable,
  modelFromSet,
  normalizeSet,
  quickTable,
  tableMeta,
  validateSet,
  type BuildTableOptions,
  type BuiltTable,
  type FilamentSet,
} from './filaments';
import {
  P3C_PROFILE,
  setActiveFilamentSet,
  setActivePrinter,
  type PrinterProfile,
} from './printers';

export const SETUP_KEY = 'p3c-recolor.setup.v1';
export const SET_CAL_PREFIX = 'p3c-recolor.calibration.v1.set.';

interface State {
  printers: PrinterProfile[];
  sets: FilamentSet[];
  printerId: string;
  setId: string;
}
let state: State = {
  printers: [],
  sets: [],
  printerId: P3C_PROFILE.id,
  setId: DEFAULT_SET_ID,
};
let version = 0;
const listeners = new Set<() => void>();
export const getSetupVersion = (): number => version;
export const subscribeSetup = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const notify = () => {
  version++;
  for (const l of listeners) l();
};

export const allPrinters = (): PrinterProfile[] => [
  P3C_PROFILE,
  ...state.printers,
];
export const allSets = (): FilamentSet[] => [BUILTIN_SET, ...state.sets];
export const activePrinter = (): PrinterProfile =>
  allPrinters().find((p) => p.id === state.printerId) ?? P3C_PROFILE;
export const activeSet = (): FilamentSet =>
  allSets().find((s) => s.id === state.setId) ?? BUILTIN_SET;
const calKey = (s: FilamentSet) =>
  s.builtin ? Cal.STORAGE_KEY : SET_CAL_PREFIX + s.id;

/** Problems that block exporting with the active printer + set (empty = fine). */
export const setupProblems = (): string[] =>
  validateSet(activeSet(), activePrinter().physicalSlots);

let counter = 0;
export const newId = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}${(counter++).toString(36)}`;

// ---- persistence ----------------------------------------------------------------------------------

function persist(): void {
  try {
    localStorage.setItem(
      SETUP_KEY,
      JSON.stringify({
        printers: state.printers,
        sets: state.sets,
        printerId: state.printerId,
        setId: state.setId,
      }),
    );
  } catch {
    /* storage unavailable or full: the setup still applies for this session */
  }
}

export interface SetupFile {
  app: 'p3c-recolor';
  kind: 'setup';
  version: 1;
  printers: PrinterProfile[];
  sets: FilamentSet[];
}

export const exportSetup = (): string =>
  JSON.stringify(
    {
      app: 'p3c-recolor',
      kind: 'setup',
      version: 1,
      printers: state.printers,
      sets: state.sets,
    } satisfies SetupFile,
    null,
    1,
  );

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null;

function cleanSet(x: unknown): FilamentSet {
  if (!isObj(x) || !Array.isArray(x.filaments) || typeof x.name !== 'string')
    throw new Error('Not a filament set');
  const s: FilamentSet = {
    id: typeof x.id === 'string' && x.id ? x.id : newId('set'),
    name: x.name,
    filaments: x.filaments.map((f) => {
      if (!isObj(f) || typeof f.hex !== 'string' || typeof f.name !== 'string')
        throw new Error('Bad filament entry');
      return {
        slot: 0,
        name: f.name,
        hex: f.hex,
        ...(typeof f.id === 'string' ? { id: f.id } : {}),
        ...(typeof f.brand === 'string' ? { brand: f.brand } : {}),
        ...(typeof f.abbr === 'string' ? { abbr: f.abbr } : {}),
        ...(typeof f.td === 'number' ? { td: f.td } : {}),
        ...(typeof f.opaqueDark === 'boolean'
          ? { opaqueDark: f.opaqueDark }
          : {}),
        ...(isObj(f.optics)
          ? {
              optics: f.optics as unknown as {
                mut: [number, number, number];
                alb: [number, number, number];
              },
            }
          : {}),
      };
    }),
  };
  return normalizeSet(s);
}
function cleanPrinter(x: unknown): PrinterProfile {
  if (
    !isObj(x) ||
    typeof x.name !== 'string' ||
    typeof x.physicalSlots !== 'number'
  )
    throw new Error('Not a printer profile');
  const t = x.template as PrinterProfile['template'];
  if (x.template !== undefined && !(isObj(t) && isObj(t.settings)))
    throw new Error('Bad printer template');
  return {
    id: typeof x.id === 'string' && x.id ? x.id : newId('printer'),
    name: x.name,
    physicalSlots: Math.max(1, Math.floor(x.physicalSlots)),
    maxMixComponents:
      typeof x.maxMixComponents === 'number'
        ? Math.max(1, Math.min(3, Math.floor(x.maxMixComponents)))
        : 3,
    ...(t ? { template: t } : {}),
    ...(isObj(x.info)
      ? { info: x.info as unknown as PrinterProfile['info'] }
      : {}),
  };
}

/** Merge profiles and sets from a setup JSON (existing ids are replaced). Throws on bad input. */
export function importSetup(text: string): { printers: number; sets: number } {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('Not valid JSON');
  }
  if (!isObj(j) || j.kind !== 'setup') throw new Error('Not a setup file');
  const ps = (Array.isArray(j.printers) ? j.printers : []).map(cleanPrinter);
  const ss = (Array.isArray(j.sets) ? j.sets : []).map(cleanSet);
  state = {
    ...state,
    printers: [
      ...state.printers.filter((p) => !ps.some((q) => q.id === p.id)),
      ...ps.filter((p) => p.id !== P3C_PROFILE.id),
    ],
    sets: [
      ...state.sets.filter((s) => !ss.some((q) => q.id === s.id)),
      ...ss.filter((s) => s.id !== DEFAULT_SET_ID),
    ],
  };
  persist();
  notify();
  return { printers: ps.length, sets: ss.length };
}

// ---- activation -----------------------------------------------------------------------------------

let queue: Promise<void> = Promise.resolve();
/** Activations run one after another and always apply the latest state (rapid edits cannot interleave). */
function applyActive(): Promise<void> {
  queue = queue.then(doApply, doApply);
  return queue;
}

async function doApply(): Promise<void> {
  const p = activePrinter();
  const s = activeSet();
  setActivePrinter(p);
  setActiveFilamentSet(s);
  if (s.builtin) await Cal.switchCalibration(Cal.STORAGE_KEY, null);
  else {
    // the set's optics when it has no stored calibration: stored per-filament optics where the library
    // has them, hex/TD defaults for the rest (computed once, on first use)
    let cached: Model | null = null;
    await Cal.switchCalibration(calKey(s), {
      table: quickTable(s, p.maxMixComponents),
      model: () => (cached ??= composeModel(s)),
    });
  }
  notify();
}

/** Restore the persisted setup and activate it (call once at startup; replaces Cal.restoreCalibration). */
export async function restoreSetup(): Promise<void> {
  try {
    const raw = localStorage.getItem(SETUP_KEY);
    if (raw) {
      const j = JSON.parse(raw) as Partial<State>;
      state = {
        printers: (j.printers ?? []).map(cleanPrinter),
        sets: (j.sets ?? []).map(cleanSet),
        printerId: j.printerId ?? P3C_PROFILE.id,
        setId: j.setId ?? DEFAULT_SET_ID,
      };
    }
  } catch {
    /* ignore a corrupt setup: fall back to the defaults */
  }
  await migrateLegacyCalibrations();
  await applyActive();
}

export async function selectSet(id: string): Promise<void> {
  if (!allSets().some((s) => s.id === id)) return;
  state = { ...state, setId: id };
  persist();
  await applyActive();
}
export async function selectPrinter(id: string): Promise<void> {
  if (!allPrinters().some((p) => p.id === id)) return;
  state = { ...state, printerId: id };
  persist();
  await applyActive();
}

/** What a change to a filament list does to a stored calibration: any optics-relevant edit invalidates it. */
const opticsSignature = (s: FilamentSet): string =>
  JSON.stringify(
    s.filaments.map((f) => [f.hex.toLowerCase(), f.td, f.opaqueDark, f.optics]),
  );

/** Add or update a custom set (and select it when `select`). The built-in set cannot be edited. */
export async function saveSet(set: FilamentSet, select = true): Promise<void> {
  if (set.id === DEFAULT_SET_ID || set.builtin)
    throw new Error('The built-in set cannot be edited; make a copy');
  const next = normalizeSet({ ...set, builtin: undefined });
  const prev = state.sets.find((s) => s.id === next.id);
  state = {
    ...state,
    sets: prev
      ? state.sets.map((s) => (s.id === next.id ? next : s))
      : [...state.sets, next],
    setId: select ? next.id : state.setId,
  };
  persist();
  const opticsChanged =
    !prev || opticsSignature(prev) !== opticsSignature(next);
  if (opticsChanged) {
    // keep what the old calibration measured for the filaments that did not change: it is recorded in
    // the library (and found again by identity), then the stored table is dropped and re-baked from
    // the composed optics (unchanged filaments + shared terms kept, changed/new ones default)
    if (prev) await adoptStoredCalibration(prev);
    await Cal.dropCalibration(SET_CAL_PREFIX + next.id);
  }
  if (state.setId === next.id) {
    await applyActive();
    if (opticsChanged && calibrationStatus(next).some((f) => f.calibrated))
      scheduleRebake(next.id);
    return;
  }
  notify();
}

let rebakeTimer: ReturnType<typeof setTimeout> | undefined;
/** Re-bake the active set's table shortly after the last edit (browser only; tests call rebuildActiveTable). */
function scheduleRebake(setId: string): void {
  clearTimeout(rebakeTimer);
  if (typeof Worker === 'undefined') return;
  rebakeTimer = setTimeout(() => {
    if (state.setId === setId)
      void rebuildActiveTable().catch(() => {
        /* the instant estimate stays; the user can rebuild from the setup panel */
      });
  }, 1500);
}

/** Copy a set (built-in or preset) as a new editable custom set and select it. */
export async function copySet(
  src: FilamentSet,
  name?: string,
): Promise<FilamentSet> {
  const copy = normalizeSet({
    ...src,
    id: newId('set'),
    builtin: undefined,
    name: name ?? (src.builtin ? `${src.name} (copy)` : src.name),
    filaments: src.filaments.map((f) => ({ ...f })),
  });
  await saveSet(copy, true);
  return copy;
}

export async function deleteSet(id: string): Promise<void> {
  if (id === DEFAULT_SET_ID) return;
  state = {
    ...state,
    sets: state.sets.filter((s) => s.id !== id),
    setId: state.setId === id ? DEFAULT_SET_ID : state.setId,
  };
  persist();
  await Cal.dropCalibration(SET_CAL_PREFIX + id);
  await applyActive();
}

export async function addPrinter(
  p: PrinterProfile,
  select = true,
): Promise<void> {
  state = {
    ...state,
    printers: [...state.printers.filter((x) => x.id !== p.id), p],
    printerId: select ? p.id : state.printerId,
  };
  persist();
  await applyActive();
}
export async function deletePrinter(id: string): Promise<void> {
  if (id === P3C_PROFILE.id) return;
  state = {
    ...state,
    printers: state.printers.filter((p) => p.id !== id),
    printerId: state.printerId === id ? P3C_PROFILE.id : state.printerId,
  };
  persist();
  await applyActive();
}

/**
 * Bake the active custom set's recipe table from default optics (hex + TD) in the worker pool and make
 * it the set's table. Returns the build summary. The built-in set keeps its fitted table.
 */
export async function rebuildActiveTable(
  opts: BuildTableOptions = {},
): Promise<BuiltTable> {
  const s = activeSet();
  if (s.builtin) throw new Error('The built-in set already has a fitted table');
  const p = activePrinter();
  const [filled, modelOptions, flags] = composeInputs(s);
  const any = flags.some(Boolean);
  const built = await buildSetTable(filled, {
    maxComponents: p.maxMixComponents,
    modelOptions,
    uncalibrated: !any,
    ...opts,
  });
  const lib = loadLibrary();
  await Cal.applyCalibration({
    model: built.model,
    table: built.table,
    meta: {
      fittedAt: new Date().toISOString(),
      ...(any ? {} : { uncalibrated: true }),
      ...(any && !flags.every(Boolean) ? { partial: true } : {}),
    },
    roofWeight: lib.shared?.roofWeight,
  });
  return built;
}

// ---- per-filament calibration ---------------------------------------------------------------------

export interface FilamentStatus {
  slot: number;
  name: string;
  calibrated: boolean;
  /** ISO date of the fit ('built-in' for the shipped CMYKW optics) */
  fittedAt?: string;
  source?: string;
}

/** Which filaments of a set (default: the active one) have stored optics. */
export function calibrationStatus(
  set: FilamentSet = activeSet(),
): FilamentStatus[] {
  return calibrationOf(set.filaments).map((e, i) => ({
    slot: i + 1,
    name: set.filaments[i].name,
    calibrated: !!e,
    ...(e ? { fittedAt: e.fittedAt, source: e.source } : {}),
  }));
}

/**
 * Inputs for a set's model: the set with stored optics filled in, the shared terms and measured bases
 * to use, and which filaments were calibrated.
 */
function composeInputs(
  set: FilamentSet,
): [
  FilamentSet,
  Pick<BuildTableOptions, 'modelOptions'>['modelOptions'] & object,
  boolean[],
] {
  const lib = loadLibrary();
  const entries = calibrationOf(set.filaments, lib);
  const filled: FilamentSet = {
    ...set,
    filaments: set.filaments.map((f, i) => {
      const e = entries[i];
      return e ? { ...f, optics: e.optics } : f;
    }),
  };
  const bases = entries.map((e) => e?.base);
  const sh = lib.shared;
  return [
    filled,
    {
      bases,
      ...(sh
        ? {
            shared: {
              rback: sh.rback,
              ri: sh.ri,
              layer: sh.layer,
              depth: sh.depth,
            },
          }
        : {}),
    },
    entries.map(Boolean),
  ];
}

/** The light model of a set from the library (stored optics where known, hex/TD defaults elsewhere). */
export function composeModel(set: FilamentSet): Model {
  const [filled, opts] = composeInputs(set);
  return modelFromSet(filled, opts);
}

/**
 * Record fitted optics of the active set in the library. `free` lists the 0-based filaments that the
 * fit actually moved (default: every filament in the model); shared terms are always recorded. Filaments
 * of a custom set get a stable id so a later rename keeps their optics.
 */
export async function recordFit(
  model: Model,
  free?: number[],
  roofWeight?: number,
): Promise<void> {
  const s = activeSet();
  const lib = loadLibrary();
  const now = new Date().toISOString();
  const idx = free ?? s.filaments.map((_, i) => i);
  let stamped = false;
  const filaments = s.filaments.map((f, i) => {
    if (!idx.includes(i) || !model.filaments[i]) return f;
    let g = f;
    if (!s.builtin && !f.id) {
      g = { ...f, id: filamentId(f).replace(/^id:/, '') };
      stamped = true;
    }
    putOptics(lib, g, {
      optics: model.filaments[i],
      base: model.measuredBase?.[i] as RGB | undefined,
      fittedAt: now,
      source: 'calibration',
    });
    return g;
  });
  lib.shared = sharedOf(model, now, roofWeight ?? lib.shared?.roofWeight);
  saveLibrary(lib);
  if (stamped) {
    state = {
      ...state,
      sets: state.sets.map((x) => (x.id === s.id ? { ...x, filaments } : x)),
    };
    persist();
  }
  notify();
}

/** Update the roof weight kept with the shared terms. */
export function recordRoofWeight(w: number): void {
  const lib = loadLibrary();
  if (lib.shared) {
    lib.shared.roofWeight = w || undefined;
    saveLibrary(lib);
  }
}

/** Record a set's stored (fitted, complete) calibration into the library; never overwrites an entry. */
async function adoptStoredCalibration(
  set: FilamentSet,
  key = set.builtin ? Cal.STORAGE_KEY : SET_CAL_PREFIX + set.id,
  source: 'migrated' = 'migrated',
): Promise<void> {
  const c = await Cal.loadStored(key);
  if (!c || c.meta.uncalibrated || c.meta.partial) return;
  if (c.model.filaments.length !== set.filaments.length) return;
  const lib: Library = loadLibrary();
  let changed = false;
  set.filaments.forEach((f, i) => {
    if (lib.entries[filamentId(f)]) return;
    putOptics(lib, f, {
      optics: c.model.filaments[i],
      base: c.model.measuredBase?.[i] as RGB | undefined,
      fittedAt: c.meta.fittedAt,
      source,
    });
    changed = true;
  });
  if (!lib.shared) {
    lib.shared = sharedOf(c.model, c.meta.fittedAt, c.roofWeight);
    changed = true;
  }
  if (changed) saveLibrary(lib);
}

/**
 * Carry calibrations stored in the old per-set slots (the built-in CMYKW key and each custom set's key)
 * into the filament library. The old slots stay where they are, so nothing is lost.
 */
export async function migrateLegacyCalibrations(): Promise<void> {
  for (const set of [BUILTIN_SET, ...state.sets])
    await adoptStoredCalibration(set);
}

/** Whether the active set is using only the instant linear-mix estimate (no baked table yet). */
export const isQuickTable = (): boolean =>
  !activeSet().builtin && Cal.currentCalibration() === null;

/** Test hook: back to the built-in setup without touching storage. */
export async function resetSetupForTests(): Promise<void> {
  state = {
    printers: [],
    sets: [],
    printerId: P3C_PROFILE.id,
    setId: DEFAULT_SET_ID,
  };
  await applyActive();
}
export { tableMeta };
