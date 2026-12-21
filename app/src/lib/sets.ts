// Active printer profile + filament set: state, persistence (localStorage), JSON export/import, and
// activation (swaps the optimizer table / calibration slot and the exporter's printer). The built-in
// CMYKW set and the P3C profile are always available and are not stored.
import * as Cal from './calibration/store';
import {
  calibrationOf,
  entryPrinter,
  filamentId,
  fitsForWrite,
  fitsOf,
  loadLibrary,
  lookupOptics,
  putOptics,
  saveLibrary,
  setSharedV1,
  setSharedV2,
  sharedOf,
  sharedV1,
  sharedV2,
  sharedV2Of,
  type Family,
  type Library,
  type LibraryEntry,
} from './calibration/library';
import * as PerSet from './calibration/perSet';
import type { Model } from './lightmodel/model';
import type { ModelV2 } from './lightmodel/v2/types';
import { DEFAULT_DEPOSIT } from './lightmodel/v2/model';
import type { RGB } from './color';
import { calPhotonsOverride } from './debug';
import { NOMINAL_PROCESS_HEX } from './publishedFilaments';
import { ESTIMATE_SPEC, genericShared } from './genericOptics';
import type { Table } from './optimizer';
import {
  BUILTIN_SET,
  DEFAULT_SET_ID,
  buildSetTable,
  modelFromSet,
  normalizeSet,
  quickTable,
  recipePlanFor,
  tableMeta,
  validateSet,
  type BuildTableOptions,
  type BuiltTable,
  type FilamentSet,
  type SetFilament,
} from './filaments';
import {
  MAX_MIX_COMPONENTS,
  colourSlotCount,
  legacyHeadsProfile,
  MAX_PHYSICAL_SLOTS,
  P3C_PROFILE,
  p3cHeadsProfile,
  type SlotRole,
  printerKey,
  setActiveFilamentSet,
  setActivePrinter,
  type PrinterProfile,
} from './printers';
import { findPrinterModel } from './printers/catalogue';
import {
  MAX_PHYSICAL_FILAMENTS,
  maxFilaments,
  physicalSlotsFor,
  profileForModel,
} from './printers/slots';
import { KEYS, lsReadJSON, lsWriteJSON } from './state/storage';

export const SETUP_KEY = KEYS.setup;
export const SET_CAL_PREFIX = KEYS.calibrationSetPrefix;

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

/**
 * The one reader of the fits for a set: per filament the stored optics of THAT set's own fits, or undefined
 * (uncalibrated: the estimate from hex and TD). A fit made in another set is never read here. Every status,
 * optics, family and export path goes through here.
 */
function setCalibrationOf(
  set: FilamentSet,
  lib: Library,
  family: Family,
): (LibraryEntry | undefined)[] {
  return calibrationOf(set.filaments, fitsOf(lib, set.id), family);
}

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
  allPrinters().find((p) => p.id === state.printerId) ??
  legacyHeadsProfile(state.printerId) ??
  P3C_PROFILE;
export const activeSet = (): FilamentSet =>
  allSets().find((s) => s.id === state.setId) ?? BUILTIN_SET;
const calKey = (s: FilamentSet) =>
  s.builtin ? Cal.STORAGE_KEY : SET_CAL_PREFIX + s.id;

/** Problems that block exporting with the active printer + set (empty = fine). */
export function setupProblems(): string[] {
  const p = activePrinter();
  const fixed = !!p.fixedSlots;
  const out = validateSet(activeSet(), fixed ? undefined : p.physicalSlots);
  if (fixed && activeSet().filaments.length > colourSlotCount(p))
    out.push(
      `This printer has ${colourSlotCount(p)} colour slots of ${p.physicalSlots}; the set has ${activeSet().filaments.length} filaments. Turn on "Use for colours" for another slot or add heads in the printer setup.`,
    );
  // a catalogue model has a most filaments it can use (an uploaded template sets its own slot count)
  const m =
    !p.template && !p.fixedSlots && p.modelId
      ? findPrinterModel(p.modelId)
      : undefined;
  const n = activeSet().filaments.length;
  if (m && n > maxFilaments(m))
    out.push(
      `The ${m.name} takes up to ${maxFilaments(m)} filaments, this set has ${n}. Remove some or choose another printer.`,
    );
  if (n > MAX_PHYSICAL_FILAMENTS)
    out.push(
      `Bambu Studio takes at most ${MAX_PHYSICAL_FILAMENTS} filaments in one project, this set has ${n}. Remove some.`,
    );
  return out;
}

let counter = 0;
export const newId = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}${(counter++).toString(36)}`;

// ---- persistence ----------------------------------------------------------------------------------

function persist(): void {
  // storage unavailable or full: the setup still applies for this session
  lsWriteJSON(SETUP_KEY, {
    printers: state.printers,
    sets: state.sets,
    printerId: state.printerId,
    setId: state.setId,
  });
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
        ...(typeof f.material === 'string' && f.material
          ? { material: f.material }
          : {}),
        ...(isObj(f.transparency) &&
        (f.transparency.kind === 'clear' || f.transparency.kind === 'tinted')
          ? {
              transparency: {
                kind: f.transparency.kind,
                ...(typeof f.transparency.attenuationMm === 'number' &&
                f.transparency.attenuationMm > 0
                  ? { attenuationMm: f.transparency.attenuationMm }
                  : {}),
              },
            }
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
  const legacy = isObj(x) ? legacyHeadsProfile(String(x.id)) : undefined;
  if (legacy) return legacy;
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
        ? Math.max(
            1,
            Math.min(MAX_MIX_COMPONENTS, Math.floor(x.maxMixComponents)),
          )
        : MAX_MIX_COMPONENTS,
    ...(typeof x.modelId === 'string' ? { modelId: x.modelId } : {}),
    ...(Array.isArray(x.slotRoles)
      ? {
          slotRoles: x.slotRoles.map((r) =>
            r === 'other' ? 'other' : 'colour',
          ) as SlotRole[],
        }
      : {}),
    ...(x.fixedSlots === true ? { fixedSlots: true } : {}),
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
  if (s.builtin)
    await Cal.switchCalibration(Cal.STORAGE_KEY, null, (c) =>
      identityMatches(c, s),
    );
  else {
    // the set's optics when it has no stored calibration: stored per-filament optics where the library
    // has them, hex/TD defaults for the rest (computed once, on first use)
    let cached: Model | null = null;
    await Cal.switchCalibration(calKey(s), {
      table: seedTables.get(s.id) ?? quickTable(s, p.maxMixComponents),
      model: () => (cached ??= composeModel(s)),
    });
  }
  cancelObsolete();
  notify();
  // every set starts from the TD-aware generic estimate: start it (or keep the compatible one) now
  ensureEstimate();
}

function cleanResetMasks(x: unknown): Record<string, string[]> | undefined {
  if (!isObj(x)) return undefined;
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(x))
    if (Array.isArray(v) && v.length)
      out[k] = v.filter((i): i is string => typeof i === 'string');
  return Object.keys(out).length ? out : undefined;
}

/** Restore the persisted setup and activate it (call once at startup; replaces Cal.restoreCalibration). */
export async function restoreSetup(): Promise<void> {
  let oldMasks: Record<string, string[]> | undefined;
  try {
    const j = lsReadJSON(SETUP_KEY) as
      | (Partial<State> & { /** the old per-set reset masks (before fits were per set) */
          resetMasks?: unknown;
        })
      | null;
    if (j) {
      oldMasks = cleanResetMasks(j.resetMasks);
      state = {
        printers: (j.printers ?? []).map(cleanPrinter),
        sets: (j.sets ?? []).map(cleanSet),
        printerId: j.printerId ?? P3C_PROFILE.id,
        setId: j.setId ?? DEFAULT_SET_ID,
      };
    }
    const lp = legacyHeadsProfile(state.printerId);
    if (lp)
      state = {
        ...state,
        printers: [...state.printers.filter((p) => p.id !== lp.id), lp],
        printerId: lp.id,
      };
  } catch {
    /* ignore a malformed setup: fall back to the defaults */
  }
  await migrateLegacyCalibrations();
  if (oldMasks) persist(); // the per-set fits replaced the reset masks: they are no longer stored
  await applyActive();
}

export async function selectSet(id: string): Promise<void> {
  if (!allSets().some((s) => s.id === id)) return;
  if (id !== state.setId) cancelRebake();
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

/**
 * Choose a catalogue model. The profile keeps the set's filament count (the P3C with 5 or fewer filaments
 * is the unchanged built-in profile). Choosing a model never edits the set.
 */
export async function selectModel(
  modelId: string,
  count = activeSet().filaments.length,
): Promise<void> {
  const m = findPrinterModel(modelId);
  if (!m) return;
  const prof = profileForModel(m, count, P3C_PROFILE);
  if (prof === P3C_PROFILE) return selectPrinter(P3C_PROFILE.id);
  await addPrinter(prof, true);
}

/**
 * Edit the active set: the built-in (calibrated) set is locked, so the first edit forks a custom copy
 * (named after it) that becomes the active set. Returns the saved set.
 */
export async function editActiveSet(
  edit: (filaments: SetFilament[]) => SetFilament[],
): Promise<FilamentSet> {
  const cur = activeSet();
  const base: FilamentSet = cur.builtin
    ? {
        ...cur,
        id: newId('set'),
        builtin: undefined,
        name: 'My filaments (from CMYKW)',
      }
    : cur;
  const next = {
    ...base,
    filaments: edit(base.filaments.map((f) => ({ ...f }))),
  };
  await saveSet(next, true, cur.builtin ? cur : undefined);
  return activeSet();
}

/**
 * Set the number of filaments: the new ones are placeholders for the picker, the last ones are dropped.
 * The printer profile follows (physical slots = the shipped count or the filament count, whichever is more),
 * except for an uploaded template, whose slot count is the user's own setting.
 */
export async function setFilamentCount(n: number): Promise<void> {
  const k = Math.max(1, Math.floor(n));
  await editActiveSet((fs) =>
    k <= fs.length
      ? fs.slice(0, k)
      : [
          ...fs,
          ...Array.from({ length: k - fs.length }, (_, i) => ({
            slot: fs.length + i + 1,
            name: `Filament ${fs.length + i + 1}`,
            hex: '#808080',
          })),
        ],
  );
  await followFilamentCount();
}

/**
 * Choose the P3C with `n` print heads and the given slot roles (default: every slot used for colour). 5 heads with all colour slots is the built-in P3C profile.
 */
export async function setP3cHeads(
  n: number,
  opts: { roles?: SlotRole[] } = {},
): Promise<void> {
  const prof = p3cHeadsProfile(Math.min(MAX_PHYSICAL_SLOTS, n), opts);
  if (prof.physicalSlots === 5 && !prof.slotRoles)
    return selectPrinter(P3C_PROFILE.id);
  await addPrinter(prof, true);
}

/** Keep a catalogue-model profile's physical slots in step with the active set's filament count. */
export async function followFilamentCount(): Promise<void> {
  const p = activePrinter();
  if (p.template || p.fixedSlots) return;
  const m = findPrinterModel(p.modelId ?? P3C_PROFILE.id);
  if (!m) return;
  const n = activeSet().filaments.length;
  if (physicalSlotsFor(m, n) === p.physicalSlots) return;
  await selectModel(m.id, n);
}

/** What a change to a filament list does to a stored calibration: any optics-relevant edit invalidates it. */
const opticsSignature = (s: FilamentSet): string =>
  JSON.stringify(s.filaments.map((f) => [f.hex.toLowerCase(), f.td, f.optics]));

/** Indexes (0-based) of the filaments whose optics-relevant data differ; null when the lists cannot be compared slot by slot. */
function changedSlots(prev: FilamentSet, next: FilamentSet): number[] | null {
  if (prev.filaments.length !== next.filaments.length) return null;
  if (recipePlanFor(prev).count !== recipePlanFor(next).count) return null;
  return next.filaments.flatMap((f, i) =>
    JSON.stringify([f.hex.toLowerCase(), f.td, f.optics]) ===
    JSON.stringify([
      prev.filaments[i].hex.toLowerCase(),
      prev.filaments[i].td,
      prev.filaments[i].optics,
    ])
      ? []
      : [i],
  );
}

const recipeKey = (r: { c: number[]; r: number[] }): string =>
  r.c.join(',') + '|' + r.r.map((x) => Math.round(x * 1e4)).join(',');

/**
 * The table to show while the changed slots are re-baked: the old entries of every recipe that does not
 * contain a changed slot (their predictions do not depend on it), the linear estimate for the others.
 */
export function seedTable(
  set: FilamentSet,
  old: Table,
  changed: readonly number[],
  maxComponents = MAX_MIX_COMPONENTS,
): Table {
  const quick = quickTable(set, maxComponents);
  const keep = new Map(
    old.recipes
      .filter((r) => !r.c.some((c) => changed.includes(c - 1)))
      .map((r) => [recipeKey(r), r]),
  );
  return {
    ...quick,
    version: `${old.version.trim()} (slot${changed.length > 1 ? 's' : ''} ${changed.map((x) => x + 1).join(', ')} estimated until re-baked)`,
    ...(old.uncalibrated ? {} : { uncalibrated: undefined }),
    recipes: quick.recipes.map((r) => keep.get(recipeKey(r)) ?? r),
  };
}

/** Tables shown for a set while its changed slots re-bake (see seedTable). */
const seedTables = new Map<string, Table>();
/** Slots (0-based) changed since the last complete bake of each set's table. */
const dirtySlots = new Map<string, Set<number>>();

/** Add or update a custom set (and select it when `select`). The built-in set cannot be edited. */
export async function saveSet(
  set: FilamentSet,
  select = true,
  /** the set this one was forked from (the active built-in set): its table is the starting point */
  from?: FilamentSet,
): Promise<void> {
  if (set.id === DEFAULT_SET_ID || set.builtin)
    throw new Error('The built-in set cannot be edited; make a copy');
  const next = normalizeSet({ ...set, builtin: undefined });
  const prev = state.sets.find((s) => s.id === next.id);
  // a baked table in effect for this very set: its unaffected recipes stay valid after the edit
  const oldTable =
    (prev && activeSet().id === next.id && Cal.currentCalibration()) ||
    (!prev && from && activeSet().id === from.id)
      ? Cal.currentTable()
      : null;
  state = {
    ...state,
    sets: prev
      ? state.sets.map((s) => (s.id === next.id ? next : s))
      : [...state.sets, next],
    setId: select ? next.id : state.setId,
  };
  persist();
  if (!prev && from) {
    // a fork or copy starts with its origin's fits of the filaments it kept; the origin stays as it is
    const lib = loadLibrary();
    if (PerSet.forkFits(lib, from, next, setIdentity(next))) saveLibrary(lib);
  }
  const opticsChanged =
    !prev || opticsSignature(prev) !== opticsSignature(next);
  if (opticsChanged) {
    // keep what the old calibration measured for the filaments that did not change: it is recorded in
    // the library (and found again by identity), then the stored table is dropped and re-baked from
    // the composed optics (unchanged filaments + shared terms kept, changed/new ones default)
    if (prev) await adoptStoredCalibration(prev);
    await Cal.dropCalibration(SET_CAL_PREFIX + next.id);
    const ref = prev ?? from;
    const changed = ref ? changedSlots(ref, next) : null;
    const dirty = dirtySlots.get(next.id) ?? new Set<number>();
    if (oldTable && changed && changed.length) {
      changed.forEach((i) => dirty.add(i));
      dirtySlots.set(next.id, dirty);
      seedTables.set(
        next.id,
        seedTable(next, oldTable, [...dirty], activePrinter().maxMixComponents),
      );
    } else {
      seedTables.delete(next.id);
      dirtySlots.delete(next.id);
    }
  }
  // applyActive starts the estimate of the active set (ensureEstimate) after every edit that changed its optics
  if (state.setId === next.id) {
    await applyActive();
    return;
  }
  notify();
}

// ---- automatic estimate and background re-bake (0B-C) ------------------------------------------------
//
// Every set starts from the generic, TD-aware estimate (hex + TD through modelFromSet with the generic shared
// terms of genericOptics.ts), made automatically; no calibration print is ever needed. Until the estimate
// has finished the table shows the instant linear mix (quickTable) and the preview is labelled provisional
// (trust.ts). The built-in CMYKW set ships the same estimate pre-baked (assets/generic_table.json). The
// estimate is stored with the key of the inputs it was computed from (meta.estimateKey) and reused after a
// reload while that key is unchanged; otherwise it restarts. Every write goes through the 0B-A tickets
// (rebuildActiveTable: openTicket, ticketValid, applyCalibration's context guard).

export interface RebakeProgress {
  stage: string;
  frac: number;
}
/** What the preview rests on: `finished` estimate (or a calibration), `provisional` quick preview while it is computed, `simplified` after a failure. */
export type EstimateState = 'finished' | 'provisional' | 'simplified';

let rebakeProgress: RebakeProgress | null = null;
let rebakeDone = 0;
let rebakeAbort: AbortController | undefined;
const rebakeListeners = new Set<() => void>();
const setRebake = (p: RebakeProgress | null, done = false) => {
  rebakeProgress = p;
  if (done) rebakeDone++;
  rebakeListeners.forEach((l) => l());
};
export const subscribeRebake = (fn: () => void): (() => void) => {
  rebakeListeners.add(fn);
  return () => rebakeListeners.delete(fn);
};
/** The running background re-bake (null when idle); a new object on every change. */
export const getRebake = (): RebakeProgress | null => rebakeProgress;
/** Counts completed background re-bakes: when it changes the colours should be solved again. */
export const getRebakeDone = (): number => rebakeDone;
export const cancelRebake = (): void => {
  clearTimeout(rebakeTimer);
  rebakeTimer = undefined;
  rebakeAbort?.abort();
};

/** Inputs of a set's estimate: colours, TD, transparency, stored optics, the process's mix limit and the generic spec. */
export function estimateKey(
  filled: FilamentSet,
  p: PrinterProfile = activePrinter(),
): string {
  return JSON.stringify({
    spec: ESTIMATE_SPEC,
    shared: genericShared(),
    mix: p.maxMixComponents,
    f: filled.filaments.map((f) => [
      f.hex.toLowerCase(),
      f.td ?? null,
      f.material ?? null,
      f.transparency ?? null,
      f.optics ?? null,
    ]),
  });
}

/** Whether the active set has what it needs: a calibration, a compatible stored estimate, or (built-in) the pre-baked one. */
function estimateFinished(s: FilamentSet, p: PrinterProfile): boolean {
  if (s.builtin) return true;
  const c = Cal.currentCalibration();
  if (!c) return false;
  if (!c.meta.uncalibrated && !c.meta.partial) return true; // the user's own calibration
  return c.meta.estimateKey === estimateKey(composeInputs(s)[0], p);
}

/** A failed estimate, for the configuration (digest) it was started in. */
let estimateFailure: { setId: string; digest: string; message: string } | null =
  null;
/** The estimate in progress: configuration it belongs to and its completion. */
let estimateRun: { setId: string; digest: string; done: Promise<void> } | null =
  null;
/** Start estimates by themselves (browser: where workers exist). Tests switch it with configureEstimate. */
let autoEstimate = typeof Worker !== 'undefined';
let estimateOptions: BuildTableOptions = {};
let estimateDelayMs = 1500;
/** Test hook: switch the automatic start, set its debounce and the build options (photons, workers, ...) the estimate uses. */
export function configureEstimate(c: {
  auto?: boolean;
  delayMs?: number;
  options?: BuildTableOptions;
}): void {
  if (c.auto !== undefined) autoEstimate = c.auto;
  if (c.delayMs !== undefined) estimateDelayMs = c.delayMs;
  if (c.options) estimateOptions = c.options;
}

/** `finished`, `provisional` (quick preview, estimate pending or running) or `simplified` (the estimate failed). */
export function getEstimateState(): EstimateState {
  const s = activeSet();
  const f = estimateFailure;
  if (f && f.setId === s.id && f.digest === configDigest()) return 'simplified';
  return estimateFinished(s, activePrinter()) ? 'finished' : 'provisional';
}
/** The message of the failed estimate of the active configuration, if any. */
export const getEstimateFailure = (): string | null =>
  getEstimateState() === 'simplified'
    ? (estimateFailure?.message ?? null)
    : null;
/** Subscribe to everything that changes the estimate state (setup, calibration slot, progress). */
export function subscribeEstimate(fn: () => void): () => void {
  const offs = [subscribeSetup(fn), Cal.subscribe(fn), subscribeRebake(fn)];
  return () => offs.forEach((o) => o());
}

/** Start the automatic estimate of the active set unless it is finished, running for this configuration, or failed for it. */
export function ensureEstimate(delayMs = estimateDelayMs): void {
  const s = activeSet();
  if (!autoEstimate || estimateFinished(s, activePrinter())) return;
  const digest = configDigest();
  if (estimateRun?.digest === digest && estimateRun.setId === s.id) return;
  if (estimateFailure?.digest === digest && estimateFailure.setId === s.id)
    return;
  scheduleRebake(s.id, delayMs);
}

/**
 * Finish the estimate the active configuration needs (export calls this): joins the estimate that is running
 * (from `ensureEstimate`), or starts one now, and waits for the whole table. Resolves with the state afterwards:
 * `finished`, or `simplified` when the estimate failed (the quick preview stays and the caller must say so).
 * Aborting `signal` stops the waiting (the estimate itself carries on) and rejects with an AbortError.
 */
export async function finishEstimate(
  signal?: AbortSignal,
): Promise<EstimateState> {
  const aborted = () => new DOMException('Export cancelled', 'AbortError');
  const until = (p: Promise<void> | undefined) =>
    !p || !signal
      ? p
      : new Promise<void>((res, rej) => {
          signal.addEventListener('abort', () => rej(aborted()), {
            once: true,
          });
          p.then(res, rej);
        });
  for (let i = 0; i < 4; i++) {
    if (signal?.aborted) throw aborted();
    await queue.catch(() => undefined);
    const s = activeSet();
    if (estimateFinished(s, activePrinter())) return 'finished';
    const digest = configDigest();
    if (estimateFailure?.digest === digest && estimateFailure.setId === s.id)
      return 'simplified';
    if (!(estimateRun?.digest === digest && estimateRun.setId === s.id)) {
      clearTimeout(rebakeTimer);
      rebakeTimer = undefined;
      void runRebake(s.id);
    }
    await until(estimateRun?.done);
  }
  return getEstimateState();
}

let rebakeTimer: ReturnType<typeof setTimeout> | undefined;
/** Re-bake the active set's table shortly after the last edit (the debounce keeps typing from restarting it). */
function scheduleRebake(setId: string, delayMs = estimateDelayMs): void {
  clearTimeout(rebakeTimer);
  rebakeAbort?.abort();
  if (!autoEstimate) return;
  rebakeTimer = setTimeout(() => {
    rebakeTimer = undefined;
    if (state.setId === setId) void runRebake(setId);
  }, delayMs);
  rebakeListeners.forEach((l) => l());
}

function runRebake(setId: string): Promise<void> {
  const ticket = captureTicket();
  const done = doRebake(setId, ticket);
  const run = { setId, digest: ticket.digest, done };
  estimateRun = run;
  void done.finally(() => {
    if (estimateRun === run) {
      estimateRun = null;
      rebakeListeners.forEach((l) => l());
    }
  });
  return done;
}

async function doRebake(setId: string, ticket: RequestTicket): Promise<void> {
  const ac = new AbortController();
  rebakeAbort = ac;
  const dirty = dirtySlots.get(setId);
  const seed = seedTables.get(setId);
  const OPTICS = 0.15;
  setRebake({ stage: 'Preparing optics', frac: 0 });
  try {
    const low = calPhotonsOverride(); // ?calphotons=N: a quick, noisy estimate for end-to-end runs
    // end-to-end hook: hold the full estimate until the test releases it (an export waits for it)
    if (typeof window !== 'undefined' && window.__p3cHoldEstimate)
      await window.__p3cHoldEstimate;
    await rebuildActiveTable({
      ...(low ? { photons: low } : {}),
      ...estimateOptions,
      signal: ac.signal,
      ...(dirty?.size && seed ? { onlySlots: [...dirty], base: seed } : {}),
      onOptics: (d, t) =>
        setRebake({ stage: 'Preparing optics', frac: (OPTICS * d) / t }),
      onProgress: (d, t) =>
        setRebake({ stage: 'Baking', frac: OPTICS + ((1 - OPTICS) * d) / t }),
    });
    if (ac.signal.aborted || state.setId !== setId) return;
    seedTables.delete(setId);
    dirtySlots.delete(setId);
    estimateFailure = null;
    setRebake(null, true);
  } catch (e) {
    // cancelled or superseded: not a failure. A real failure is disclosed against the configuration it
    // started in (only while that is still the active one); the quick preview stays, labelled simplified
    const er = e as Error;
    if (
      !(e instanceof StaleResultError) &&
      er.name !== 'AbortError' &&
      !ac.signal.aborted &&
      ticketValid(ticket)
    )
      estimateFailure = {
        setId,
        digest: ticket.digest,
        message: er.message || 'the estimate failed',
      };
  } finally {
    if (rebakeAbort === ac) {
      rebakeAbort = undefined;
      if (rebakeProgress) setRebake(null);
    } else rebakeListeners.forEach((l) => l());
  }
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
  await saveSet(copy, true, src);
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
  dropFits(id);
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
 * it the set's table. Returns the build summary. The built-in set ships its generic table pre-baked
 * (assets/generic_table.json); edit a copy to bake another.
 */
export async function rebuildActiveTable(
  opts: BuildTableOptions = {},
): Promise<BuiltTable> {
  // let pending activations settle, so the context captured below is the one the user sees
  await queue.catch(() => undefined);
  const s = activeSet();
  if (s.builtin)
    throw new Error(
      'The built-in set ships a pre-baked generic table; edit a copy to bake another',
    );
  const p = activePrinter();
  const ac = new AbortController();
  const ticket = openTicket(ac);
  const outer = opts.signal;
  const onOuter = () => ac.abort();
  if (outer?.aborted) ac.abort();
  else outer?.addEventListener('abort', onOuter, { once: true });
  try {
    const [filled, modelOptions, flags] = composeInputs(s);
    const any = flags.some(Boolean);
    const built = await buildSetTable(filled, {
      maxComponents: p.maxMixComponents,
      modelOptions,
      uncalibrated: !any,
      ...opts,
      signal: ac.signal,
    });
    // validate everything immediately before the write; a late result is dropped even if the abort failed
    if (!ticketValid(ticket)) throw new StaleResultError();
    const lib = loadLibrary();
    const applied = await Cal.applyCalibration(
      {
        model: built.model,
        table: built.table,
        meta: {
          fittedAt: new Date().toISOString(),
          identity: setIdentity(s),
          estimateKey: estimateKey(filled, p),
          ...(any ? {} : { uncalibrated: true }),
          ...(any && !flags.every(Boolean) ? { partial: true } : {}),
        },
        roofWeight: sharedV1(fitsOf(lib, s.id))?.roofWeight,
      },
      true,
      ticket.cal,
    );
    if (!applied) throw new StaleResultError();
    return built;
  } catch (e) {
    // a request that is no longer current reports as stale whatever way it failed: its own error
    // (or abort) must not be shown against the configuration that replaced it
    if (!ticketValid(ticket)) throw new StaleResultError();
    throw e;
  } finally {
    outer?.removeEventListener('abort', onOuter);
    inflight.delete(ticket);
  }
}

/** Thrown by a rebuild whose configuration changed meanwhile; its result (or error) was discarded. */
export class StaleResultError extends Error {
  constructor() {
    super('The filament set or printer changed meanwhile; result discarded');
    this.name = 'StaleResultError';
  }
}

/** Identity of the built-in set as it was before the FOGRA39 cyan, magenta and yellow: files made then still match it. */
function legacyBuiltinIdentity(): string {
  return setIdentity({
    ...BUILTIN_SET,
    filaments: BUILTIN_SET.filaments.map((f, i) => ({
      ...f,
      hex: i < 3 ? NOMINAL_PROCESS_HEX[i] : f.hex,
    })),
  });
}

/**
 * Material identities of a set in slot order (brand, name, hex, TD, material; not the library id, which is stamped on first fit). Two sets with
 * the same number of filaments are different configurations unless these match.
 */
export function setIdentity(s: FilamentSet = activeSet()): string {
  return JSON.stringify(
    s.filaments.map((f) => [
      f.brand ?? null,
      f.name,
      f.hex.toLowerCase(),
      f.td ?? null,
      f.material ?? null,
    ]),
  );
}

/** Whether a calibration was made for the material identities of a set (the legacy identity of the built-in set counts). */
function identityMatches(c: Cal.Calibration, set: FilamentSet): boolean {
  const id = c.meta.identity;
  if (!id) return false;
  return (
    id === setIdentity(set) || (!!set.builtin && id === legacyBuiltinIdentity())
  );
}

/**
 * Whether a calibration may be applied to the active set. A file made for another set (or without a
 * recorded identity) is refused even when the filament count matches: a slot-by-slot mapping of
 * identities is not implemented, so a mismatch is never guessed from position.
 */
export function calibrationCompatibility(
  c: Cal.Calibration,
): { ok: true } | { ok: false; reason: string } {
  const n = activeSet().filaments.length;
  if (c.model.filaments.length !== n)
    return {
      ok: false,
      reason: `Calibration is for ${c.model.filaments.length} filaments, the active filament set has ${n}`,
    };
  if (!c.meta.identity)
    return {
      ok: false,
      reason:
        'The file does not say which filaments it was made for, so it cannot be matched to this set',
    };
  if (!identityMatches(c, activeSet()))
    return {
      ok: false,
      reason:
        'The calibration was made for different filaments than the active set (matching them one by one is not supported yet)',
    };
  return { ok: true };
}

/** A request's origin: set id, configuration digest, storage key and a unique generation. */
export interface RequestTicket {
  setId: string;
  digest: string;
  key: string;
  gen: number;
  cal: Cal.CalContext;
  ac?: AbortController;
}
let requestGen = 0;
let latestRebuildGen = 0;
const inflight = new Set<RequestTicket>();

/**
 * Digest of everything that decides what a baked table or fit means: material identities and recipe
 * inputs of the set (hex, TD, transparency, stored optics) and the printer/process settings.
 */
export function configDigest(
  s: FilamentSet = activeSet(),
  p: PrinterProfile = activePrinter(),
): string {
  const text = JSON.stringify({
    set: {
      id: s.id,
      builtin: !!s.builtin,
      f: s.filaments.map((f) => [
        f.slot,
        f.id ?? null,
        f.brand ?? null,
        f.name,
        f.hex,
        f.td ?? null,
        f.material ?? null,
        f.transparency ?? null,
        f.optics ?? null,
      ]),
    },
    printer: {
      id: p.id,
      slots: p.physicalSlots,
      mix: p.maxMixComponents,
      roles: p.slotRoles ?? null,
      fixed: !!p.fixedSlots,
      model: p.modelId ?? null,
      info: p.info ?? null,
    },
  });
  let h = 0x811c9dc5; // FNV-1a
  for (let i = 0; i < text.length; i++)
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `${text.length.toString(36)}-${h.toString(36)}`;
}

/** Capture the origin of an asynchronous request (set id, digest, storage key, calibration context, generation). */
export function captureTicket(): RequestTicket {
  return {
    setId: activeSet().id,
    digest: configDigest(),
    key: Cal.getActiveKey(),
    gen: ++requestGen,
    cal: Cal.captureContext(),
  };
}
/** True while the configuration a ticket was taken in is still the active one (and no newer rebuild started). */
export function ticketValid(t: RequestTicket): boolean {
  return (
    state.setId === t.setId &&
    activeSet().id === t.setId &&
    configDigest() === t.digest &&
    Cal.getActiveKey() === t.key &&
    Cal.contextIsCurrent(t.cal) &&
    (t.ac === undefined || t.gen === latestRebuildGen)
  );
}
function openTicket(ac: AbortController): RequestTicket {
  const t = { ...captureTicket(), ac };
  latestRebuildGen = t.gen;
  // a newer rebuild supersedes the older ones
  for (const o of inflight) o.ac?.abort();
  inflight.add(t);
  return t;
}
/** Cancel in-flight rebuilds whose configuration is gone (their late results are discarded regardless). */
const cancelObsolete = () => {
  for (const t of inflight) if (!ticketValid(t)) t.ac?.abort();
};
Cal.subscribeContext(cancelObsolete);

// ---- per-filament calibration ---------------------------------------------------------------------

export interface FilamentStatus {
  slot: number;
  name: string;
  calibrated: boolean;
  /** ISO date of the fit ('built-in' for the shipped CMYKW optics) */
  fittedAt?: string;
  source?: string;
  /** family of the stored optics that the set's model uses for this filament (the set's family) */
  family?: Family;
  /** printer the stored optics were fitted on (catalogue model id; the P3C for the shipped and older ones) */
  printer?: string;
  /** why the filament's stored optics are not used, e.g. a v1 filament in a set that has v2 ones */
  note?: string;
  /** not calibrated here, but another set has a calibration of this filament, which the estimate starts from: that set's name */
  priorFrom?: string;
}

/** Shown for a v1 filament in a set that has v2 ones: the set falls back to v1 until it is recalibrated. */
export const RECALIBRATE_V3 = 'recalibrate with plate v3';

export interface SetFamily {
  family: Family;
  /** calibrated filaments (any family) without a v2 record; non-empty when a v2 filament is held back */
  blockedBy: number[];
  /** a v2 record exists for at least one filament */
  anyV2: boolean;
}

/**
 * The model family of a set (plan 2.6): v2 only when every calibrated filament has a v2 record (and at
 * least one exists); otherwise v1. Uncalibrated filaments do not count: they come from the hex + TD prior.
 */
export function setFamily(
  set: FilamentSet = activeSet(),
  lib: Library = loadLibrary(),
): SetFamily {
  const e1 = setCalibrationOf(set, lib, 'v1');
  const e2 = setCalibrationOf(set, lib, 'v2');
  const blockedBy: number[] = [];
  let anyV2 = false;
  set.filaments.forEach((_, i) => {
    if (e2[i]) anyV2 = true;
    else if (e1[i]) blockedBy.push(i);
  });
  return {
    family: anyV2 && blockedBy.length === 0 ? 'v2' : 'v1',
    blockedBy,
    anyV2,
  };
}

/** Which filaments of a set (default: the active one) have stored optics, in the family the set uses. */
export function calibrationStatus(
  set: FilamentSet = activeSet(),
): FilamentStatus[] {
  const lib = loadLibrary();
  const fam = setFamily(set, lib);
  const entries = setCalibrationOf(set, lib, fam.family);
  return set.filaments.map((f, i) => {
    const e = entries[i];
    const held = fam.anyV2 && fam.blockedBy.includes(i);
    const o = e ? undefined : PerSet.otherSetFit(lib, set.id, f, fam.family);
    const from = o && allSets().find((x) => x.id === o.setId)?.name;
    return {
      slot: i + 1,
      name: f.name,
      calibrated: !!e,
      ...(from ? { priorFrom: from } : {}),
      ...(e
        ? { fittedAt: e.fittedAt, source: e.source, printer: entryPrinter(e) }
        : {}),
      family: fam.family,
      ...(held ? { note: RECALIBRATE_V3 } : {}),
    };
  });
}

/**
 * Whether "new filaments only" can run with plate v3 for `free` (0-based filaments being calibrated): the
 * filaments kept fixed that have optics must have v2 records, since v1 and v2 optics are never mixed.
 */
export function newOnlyV3Check(
  free: number[],
  set: FilamentSet = activeSet(),
  lib: Library = loadLibrary(),
): { ok: true } | { ok: false; reason: string } {
  const e1 = setCalibrationOf(set, lib, 'v1');
  const e2 = setCalibrationOf(set, lib, 'v2');
  const bad = set.filaments
    .map((f, i) => (!free.includes(i) && !e2[i] && e1[i] ? f.name : null))
    .filter((x): x is string => x !== null);
  return bad.length === 0
    ? { ok: true }
    : {
        ok: false,
        reason: `${bad.join(', ')} ${bad.length > 1 ? 'have' : 'has'} only plate v1 optics, which cannot be combined with a v3 fit; calibrate the full v3 plate instead`,
      };
}

/**
 * Inputs for a set's model: the set with stored optics (of one family) filled in, the shared terms and
 * measured bases to use, and which filaments were calibrated.
 */
function composeInputs(
  set: FilamentSet,
  family: Family = 'v1',
): [
  FilamentSet,
  Pick<BuildTableOptions, 'modelOptions'>['modelOptions'] & object,
  boolean[],
  (LibraryEntry | undefined)[],
] {
  const lib = loadLibrary();
  const entries = setCalibrationOf(set, lib, family);
  const filled: FilamentSet = {
    ...set,
    filaments: set.filaments.map((f, i) => {
      const e = entries[i];
      return e ? { ...f, optics: e.optics } : f;
    }),
  };
  const bases = entries.map((e) => e?.base);
  // a filament with no fit of its own but a fit of the same filament in another set starts from that fit (the prior
  // mean and the fit's starting point in place of the hex/TD estimate). It is NOT a calibration of this set: `entries`
  // and the flags stay empty for it. ASSUMPTION: the fit takes no prior width of its own (it is unpenalised, see
  // cardCoverage.ts "Rule"), so there is no new width; the coverage rule keeps its sigma_p (ln 2) around this mean,
  // the same width as around the hex/TD estimate.
  let priorFrom: string | undefined;
  set.filaments.forEach((f, i) => {
    if (entries[i]) return;
    const o = PerSet.otherSetFit(lib, set.id, f, family);
    if (!o) return;
    filled.filaments[i] = { ...filled.filaments[i], optics: o.entry.optics };
    bases[i] = o.entry.base;
    priorFrom ??= o.setId;
  });
  let shared:
    { rback?: number; ri: number; layer: number; depth: number } | undefined;
  // the user's shared terms belong to the filaments they were fitted with: a set with no stored fit of its
  // own gets the generic defaults, whatever other sets were calibrated (0B-B); only the optics of a prior from
  // another set bring the shared terms they were fitted with
  const own = fitsOf(lib, set.id);
  if (!entries.some(Boolean)) {
    const src = priorFrom ? fitsOf(lib, priorFrom) : undefined;
    const sh = src && (family === 'v1' ? sharedV1(src) : sharedV2(src));
    if (sh)
      shared = {
        ...('rback' in sh
          ? { rback: sh.rback }
          : sh.interior.kind === 'mirror'
            ? { rback: sh.interior.rback }
            : {}),
        ri: sh.ri,
        layer: sh.layer,
        depth: sh.depth,
      };
  } else if (family === 'v1') {
    const sh = sharedV1(own);
    if (sh)
      shared = { rback: sh.rback, ri: sh.ri, layer: sh.layer, depth: sh.depth };
  } else {
    // only used to invert the prior of uncalibrated filaments; a cavity interior has no rback
    const sh = sharedV2(own);
    if (sh)
      shared = {
        ...(sh.interior.kind === 'mirror' ? { rback: sh.interior.rback } : {}),
        ri: sh.ri,
        layer: sh.layer,
        depth: sh.depth,
      };
  }
  return [
    filled,
    { bases, ...(shared ? { shared: shared as never } : {}) },
    entries.map(Boolean),
    entries,
  ];
}

/**
 * The v1 light model of a set from the library (v1 optics where known, hex/TD defaults elsewhere). "v1" is the model
 * family (use composeModelFor to get the family the set calls for), not the kernel: the estimated filaments are inverted
 * on the engine at BAKE_TARGET_DE00 and ESTIMATE_SEED, exactly as `buildSetTable` inverts them, so the current model
 * and the table of a partly calibrated set agree (stage 2 S1).
 */
export function composeModel(set: FilamentSet): Model {
  const [filled, opts] = composeInputs(set, 'v1');
  return modelFromSet(filled, opts);
}

/** The v2 model of a set whose calibrated filaments all have v2 records (see setFamily). */
export function composeModelV2(set: FilamentSet): ModelV2 {
  const [filled, opts, , entries] = composeInputs(set, 'v2');
  const m1 = modelFromSet(filled, opts);
  const sh = sharedV2(fitsOf(loadLibrary(), set.id));
  const hasG = entries.some((e) => e?.g !== undefined);
  const physical = sh?.blackModel === 'physical' && !!sh.black;
  return {
    family: 'v2',
    filaments: m1.filaments.map((f, i) => ({
      mut: [...f.mut] as RGB,
      alb: [...f.alb] as RGB,
      ...(hasG ? { g: entries[i]?.g ?? 0 } : {}),
    })),
    ri: m1.ri,
    interior: sh ? { ...sh.interior } : { kind: 'mirror', rback: m1.rback },
    layer: m1.layer,
    depth: m1.depth,
    blackModel: physical ? 'physical' : 'patch',
    deposit: sh?.deposit ?? DEFAULT_DEPOSIT,
    ...(physical && sh?.black ? { black: { ...sh.black } } : {}),
    ...(m1.measuredBase ? { measuredBase: m1.measuredBase } : {}),
    ...(m1.dark ? { dark: m1.dark } : {}),
    ...(m1.white ? { white: m1.white } : {}),
  };
}

/** The model a set calls for: ModelV2 when every calibrated filament has v2 optics, else the v1 model. */
export function composeModelFor(set: FilamentSet): Model | ModelV2 {
  return setFamily(set).family === 'v2'
    ? composeModelV2(set)
    : composeModel(set);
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
  /** origin of the fit (captureTicket before it started): a fit for another configuration is refused */
  ticket?: RequestTicket,
  /** an imported calibration file records its own date, printer and source (default: now, the active printer, 'calibration') */
  origin?: { fittedAt?: string; printer?: string; source?: 'import' },
): Promise<void> {
  if (ticket && !ticketValid(ticket)) throw new StaleResultError();
  const s = activeSet();
  const lib = loadLibrary();
  const own = fitsForWrite(lib, s.id);
  const identity = setIdentity(s);
  const now = origin?.fittedAt ?? new Date().toISOString();
  const idx = free ?? s.filaments.map((_, i) => i);
  let stamped = false;
  const filaments = s.filaments.map((f, i) => {
    if (!idx.includes(i) || !model.filaments[i]) return f;
    let g = f;
    if (!s.builtin && !f.id) {
      g = { ...f, id: filamentId(f).replace(/^id:/, '') };
      stamped = true;
    }
    putOptics(own, g, {
      optics: model.filaments[i],
      base: model.measuredBase?.[i] as RGB | undefined,
      fittedAt: now,
      source: origin?.source ?? 'calibration',
      printer: origin?.printer ?? printerKey(activePrinter()),
      setId: s.id,
      identity,
    });
    return g;
  });
  setSharedV1(
    own,
    sharedOf(model, now, roofWeight ?? sharedV1(own)?.roofWeight),
  );
  saveLibrary(lib);
  if (stamped) {
    state = {
      ...state,
      sets: state.sets.map((x) => (x.id === s.id ? { ...x, filaments } : x)),
    };
  }
  if (stamped) persist();
  notify();
}

/**
 * Record a plate-v3 fit of the active set in the library as family 'v2' (v1 records stay beside them).
 * `free` lists the 0-based filaments the fit moved (default: all). `extra.photos` says which photos were
 * RAW; `extra.roofWeight` is kept with the v2 shared terms.
 */
export async function recordFitV2(
  result: { model: ModelV2 },
  free?: number[],
  extra: {
    photos?: { raw: boolean }[];
    roofWeight?: number;
    plate?: 'v3' | 'banded';
  } = {},
  ticket?: RequestTicket,
): Promise<void> {
  if (ticket && !ticketValid(ticket)) throw new StaleResultError();
  const model = result.model;
  const s = activeSet();
  const lib = loadLibrary();
  const own = fitsForWrite(lib, s.id);
  const identity = setIdentity(s);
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
    const fo = model.filaments[i];
    putOptics(own, g, {
      optics: fo,
      base: model.measuredBase?.[i],
      fittedAt: now,
      source: 'calibration',
      printer: printerKey(activePrinter()),
      family: 'v2',
      ...(fo.g !== undefined ? { g: fo.g } : {}),
      setId: s.id,
      identity,
    });
    return g;
  });
  setSharedV2(
    own,
    sharedV2Of(
      model,
      now,
      extra.photos,
      extra.roofWeight ?? sharedV2(own)?.roofWeight,
      extra.plate,
    ),
  );
  saveLibrary(lib);
  if (stamped) {
    state = {
      ...state,
      sets: state.sets.map((x) => (x.id === s.id ? { ...x, filaments } : x)),
    };
  }
  if (stamped) persist();
  notify();
}

/** Remove one set's own fits (and their shared terms) from the library; true when there were any. */
function dropFits(setId: string): boolean {
  const lib = loadLibrary();
  if (!lib.sets?.[setId]) return false;
  delete lib.sets[setId];
  if (!Object.keys(lib.sets).length) delete lib.sets;
  saveLibrary(lib);
  return true;
}

/**
 * Reset the active set to its automatic estimate: its stored table and model go, and so do its own fits. Fits
 * belong to one set each, so no other set's calibration, status or optics is touched, and a later fit made in
 * another set never reaches this one.
 */
export async function resetActiveCalibration(): Promise<void> {
  dropFits(activeSet().id);
  await Cal.resetCalibration();
  await applyActive();
}

/** Record a set's stored (fitted, complete) calibration as that set's own fits; never overwrites an entry. */
async function adoptStoredCalibration(
  set: FilamentSet,
  key = set.builtin ? Cal.STORAGE_KEY : SET_CAL_PREFIX + set.id,
  source: 'migrated' = 'migrated',
): Promise<void> {
  const c = await Cal.loadStored(key);
  // the built-in set's slot is the old shared key: a calibration made for other filaments is not its fit
  if (c && set.builtin && !identityMatches(c, set)) return;
  // a v2 slot carries only a legacy view of its model: never record that as v1 optics
  if (!c || c.modelV2 || c.meta.uncalibrated || c.meta.partial) return;
  if (c.model.filaments.length !== set.filaments.length) return;
  const lib: Library = loadLibrary();
  const own = fitsForWrite(lib, set.id);
  let changed = false;
  set.filaments.forEach((f, i) => {
    if (lookupOptics(f, own, 'v1')) return;
    putOptics(own, f, {
      optics: c.model.filaments[i],
      base: c.model.measuredBase?.[i] as RGB | undefined,
      fittedAt: c.meta.fittedAt,
      source,
      setId: set.id,
      ...(c.meta.identity ? { identity: c.meta.identity } : {}),
    });
    changed = true;
  });
  if (!sharedV1(own)) {
    setSharedV1(own, sharedOf(c.model, c.meta.fittedAt, c.roofWeight));
    changed = true;
  }
  if (changed) saveLibrary(lib);
}

/**
 * Fits are per set. First the old shared library entries go to the sets whose stored calibration was made with
 * them (calibration/perSet.ts; what no set owns is quarantined), then each set's stored calibration fills
 * the fits it lacks. The stored slots stay where they are, so nothing is lost. Safe to run again.
 */
export async function migrateLegacyCalibrations(): Promise<void> {
  const lib = loadLibrary();
  if (Object.keys(lib.entries).length || lib.shared || lib.sharedByFamily) {
    const all = [BUILTIN_SET, ...state.sets];
    const inputs: PerSet.MigrationSet[] = [];
    for (const set of all)
      inputs.push({
        set,
        stored: await Cal.loadStored(calKey(set)),
      });
    if (PerSet.migrateToPerSet(lib, inputs)) saveLibrary(lib);
  }
  for (const set of [BUILTIN_SET, ...state.sets])
    await adoptStoredCalibration(set);
}

/**
 * A stored calibration of the active set's slot that was not applied because it was made for other filaments:
 * its date, for the notice in the calibration dialog. It stays stored.
 */
export const unmatchedCalibration = (): { fittedAt: string } | null => {
  const u = Cal.getUnmatched();
  return u && u.key === Cal.getActiveKey() ? { fittedAt: u.fittedAt } : null;
};

/**
 * Use the unmatched stored calibration anyway: it is stamped with the active set's identity and persisted, its
 * optics are recorded as the set's fits (so the status count reads them) and it is applied (so the predictions
 * read the same). Returns false when there is none.
 */
export async function useUnmatchedCalibration(): Promise<boolean> {
  const u = unmatchedCalibration();
  if (!u) return false;
  const c = await Cal.loadStored(Cal.getActiveKey());
  if (!c) return false;
  const ticket = captureTicket();
  const stamped: Cal.Calibration = {
    ...c,
    meta: { ...c.meta, identity: setIdentity() },
  };
  if (!c.modelV2 && !c.meta.uncalibrated && !c.meta.partial)
    await recordFit(c.model, undefined, c.roofWeight, ticket, {
      fittedAt: c.meta.fittedAt,
      printer: c.meta.printer,
      source: 'import',
    });
  if (!(await Cal.applyCalibration(stamped, true, ticket.cal)))
    throw new StaleResultError();
  Cal.clearUnmatched();
  notify();
  return true;
}

/** Old-library fits that no set owns and that wait for the user (see `attachQuarantinedFits`). */
export const quarantinedFitCount = (): number =>
  PerSet.quarantineCount(loadLibrary());
/**
 * Give the quarantined fits that match a filament of the active set to it. A filament that already has its own fit
 * in the set keeps it (`kept` names them; their held fits stay in quarantine). When something was attached the
 * set's stored table is recorded and dropped and the table is composed and re-baked from the fits, so status,
 * table, composeModel and export agree.
 */
export async function attachQuarantinedFits(): Promise<{
  attached: number;
  kept: string[];
}> {
  const lib = loadLibrary();
  const set = activeSet();
  const report = { kept: [] as string[] };
  const attached = PerSet.attachQuarantine(lib, set, setIdentity(set), report);
  if (!attached) return { attached, kept: report.kept };
  saveLibrary(lib);
  if (!set.builtin) {
    // the stored table was made with the old fits: keep what it measured for filaments without a record
    // (never overwriting), drop it, and let the table be composed from the fits again
    await adoptStoredCalibration(set);
    await Cal.dropCalibration(calKey(set));
    seedTables.delete(set.id);
    dirtySlots.delete(set.id);
  }
  await applyActive();
  return { attached, kept: report.kept };
}
export function discardQuarantinedFits(): void {
  const lib = loadLibrary();
  PerSet.discardQuarantine(lib);
  saveLibrary(lib);
  notify();
}
/**
 * Another set's fit of a filament of a set (default the active one): the set's estimate starts from it (composeInputs); it
 * does not make this set calibrated.
 */
export const priorFromOtherSet = (
  f: SetFilament,
  forSet: FilamentSet = activeSet(),
  family: Family = 'v1',
): { setName: string; entry: LibraryEntry } | undefined => {
  const r = PerSet.otherSetFit(loadLibrary(), forSet.id, f, family);
  const name = r && allSets().find((x) => x.id === r.setId)?.name;
  return r && name ? { setName: name, entry: r.entry } : undefined;
};

/** Whether the active set is using only the instant linear-mix estimate (no baked table yet). */
export const isQuickTable = (): boolean =>
  !activeSet().builtin && Cal.currentCalibration() === null;

/** Test hook: back to the built-in setup without touching storage. */
export async function resetSetupForTests(): Promise<void> {
  cancelRebake();
  estimateFailure = null;
  estimateRun = null;
  state = {
    printers: [],
    sets: [],
    printerId: P3C_PROFILE.id,
    setId: DEFAULT_SET_ID,
  };
  await applyActive();
}
export { tableMeta };

declare global {
  interface Window {
    /** test hook: a promise the full estimate waits for before it starts baking */
    __p3cHoldEstimate?: Promise<void>;
  }
}
