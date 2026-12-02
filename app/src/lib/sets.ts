// Active printer profile + filament set: state, persistence (localStorage), JSON export/import, and
// activation (swaps the optimizer table / calibration slot and the exporter's printer). The built-in
// CMYKW set and the P3C profile are always available and are not stored.
import * as Cal from './calibration/store';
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
  else
    await Cal.switchCalibration(calKey(s), {
      table: quickTable(s, p.maxMixComponents),
      model: () => modelFromSet(s),
    });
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
  if (opticsChanged) await Cal.dropCalibration(SET_CAL_PREFIX + next.id);
  if (state.setId === next.id) {
    await applyActive();
    return;
  }
  notify();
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
  const built = await buildSetTable(s, {
    maxComponents: p.maxMixComponents,
    ...opts,
  });
  await Cal.applyCalibration({
    model: built.model,
    table: built.table,
    meta: { fittedAt: new Date().toISOString(), uncalibrated: true },
  });
  return built;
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
