// Active printer profile + filament set: state, persistence (localStorage), JSON export/import, and
// activation (swaps the optimizer table / calibration slot and the exporter's printer). The list of sets is never
// empty (defaultSets.ts); the P3C profile is always available and is not stored.
import * as Cal from './calibration/store';
import {
  fitKey,
  sharedOf,
  sharedV2Of,
  type Family,
  type OpticsSource,
  type SharedTermsV2,
} from './calibration/library';
import { cacheGet, cachePut } from './calibration/cache';
import { STAGES, stamps, versionOf } from './calibration/stages';
import {
  addAlias,
  forget,
  hiddenRecord,
  replaceRecord,
  takeBack,
  lookupFit,
  lookupSetFits,
  recordNew,
  retire,
  unretire,
  use,
  type CalibrationStore,
  type FitMeta,
  type Retired,
} from './calibration/records';
import {
  calibrations,
  changeCalibrations,
  dropSessionStore,
  keepTable,
  migrateStored,
  readTable,
  storeUnsaved,
} from './calibration/recordStore';
import {
  chooseTerms,
  convertsInWorker,
  missingConversions,
  prepareConversions,
  type TermsFit,
} from './calibration/sharedTerms';
import { holdRefine } from './calibration/refine';
import { sameTerms, type Terms } from './calibration/sharedTermsConvert';
import {
  addReadings,
  readingsOfText,
  readingsText,
  completeReadings,
  type ReadingsDraft,
} from './calibration/readings';
import { savePictures } from './calibration/photos';
import './calibration/pictureOrder';
import type { CalibrationRecord, FilamentOptics } from './userState/schema';
import {
  LEGACY_MATERIAL,
  filamentKey,
  identityOfLegacy,
} from './userState/identity';
import type { Model } from './lightmodel/model';
import type { ModelV2 } from './lightmodel/v2/types';
import { DEFAULT_DEPOSIT } from './lightmodel/v2/model';
import type { RGB } from './color';
import {
  genericSet,
  isUntouchedDefault,
  legacySet,
  SETUP_VERSION,
  upgradeSetup,
  usedOldSet,
  withDefault,
} from './defaultSets';
import { createEstimateScheduler } from './estimateScheduler';
import { defaultWorkerCount } from './workers';
import { ESTIMATE_SEED, ESTIMATE_SPEC, genericShared } from './genericOptics';
import { loadLegacyShipped, shippedOf } from './shippedTables';
import { seeThroughKind } from './filaments/seeKind';
import { materialOf, materialTypes } from './materials';
import {
  setPrintProcess,
  setReservedSlots,
  type Table,
  defaultTable,
} from './optimizer';
import {
  BUILTIN_SET,
  DEFAULT_SET_ID,
  GENERIC_SET,
  LEGACY_SET_ID,
  APP_TRANSPARENT_INIT,
  SEE_THROUGH_ESTIMATE,
  buildSetTable,
  hasSeeThroughEstimate,
  clearOnlyByHand,
  mixFilaments,
  modelFromSet,
  normalizeSet,
  parseTdSource,
  photonsForTime,
  quickTable,
  measuredBases,
  recipePlanFor,
  setRoles,
  tableMeta,
  validateSet,
  type BuildTableOptions,
  type BuiltTable,
  type FilamentSet,
  type SetFilament,
} from './filaments';
import {
  MAX_MIX_COMPONENTS,
  isRetiredPrinterId,
  P3C_ID,
  P3C_PROFILE,
  printerKey,
  setActiveFilamentSet,
  processSettings,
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
import {
  KEYS,
  hasIdb,
  idbDelete,
  idbGet,
  idbKeys,
  keepDamaged,
  ls,
  lsMem,
  lsReadJSON,
  lsRemove,
  lsWriteJSON,
} from './state/storage';
import { applySetup } from './setupMerge';
import { deepEqual } from './undo/equal';
import { atPageLoadIfOnlyTab } from './state/tabs';

export const SETUP_KEY = KEYS.setup;
export const SET_CAL_PREFIX = KEYS.calibrationSetPrefix;

export interface SetupState {
  printers: PrinterProfile[];
  sets: FilamentSet[];
  printerId: string;
  setId: string;
}
const emptySetup = (): SetupState => ({
  printers: [],
  sets: [genericSet()],
  printerId: P3C_PROFILE.id,
  setId: DEFAULT_SET_ID,
});
let state: SetupState = emptySetup();

/** A filament's fit in use (calibration/records.ts). */
interface FitEntry {
  optics: { mut: RGB; alb: RGB };
  base?: RGB;
  g?: number;
  fittedAt: string;
  source: OpticsSource;
  printer: string;
  reference?: true;
}
interface FitMatch {
  entry: FitEntry;
  record: CalibrationRecord;
}

const entryOf = (r: CalibrationRecord, f: FilamentOptics): FitEntry => ({
  optics: { mut: f.mut, alb: f.alb },
  ...(f.base ? { base: f.base } : {}),
  ...(f.g !== undefined ? { g: f.g } : {}),
  fittedAt: r.fittedAt,
  source: r.source,
  printer: r.printerModel,
  ...(f.asReference ? { reference: true as const } : {}),
});

/**
 * The one matcher of fits to a set's filaments (userState/match.ts). A fit belongs to a filament, wherever it was made:
 * per filament the newest fit on the active printer's model, else the newest on any printer, else none (the estimate
 * from hex and TD). Every status, optics, family and export path goes through here.
 */
function matchSetFits(
  set: FilamentSet,
  family: Family,
  store: CalibrationStore = calibrations(),
): (FitMatch | undefined)[] {
  return lookupSetFits(
    store,
    set.filaments.map(fitKey),
    printerKey(activePrinter()),
    family,
  ).map((m) =>
    m.record && m.optics
      ? { entry: entryOf(m.record, m.optics), record: m.record }
      : undefined,
  );
}
function setCalibrationOf(
  set: FilamentSet,
  family: Family,
  store?: CalibrationStore,
): (FitEntry | undefined)[] {
  return matchSetFits(set, family, store).map((m) => m?.entry);
}

let version = 0;
const listeners = new Set<() => void>();
export const getSetupVersion = (): number => version;
export const subscribeSetup = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const notify = () => {
  // the undo history takes the new setup in only once the table of it is in effect: a render in between
  // would pair the new filament set with the old table
  flushSetupChanges();
  version++;
  for (const l of listeners) l();
};

export const allPrinters = (): PrinterProfile[] => [
  P3C_PROFILE,
  ...state.printers,
];
export const allSets = (): FilamentSet[] => state.sets;
export const activePrinter = (): PrinterProfile =>
  allPrinters().find((p) => p.id === state.printerId) ?? P3C_PROFILE;
const setOf = (s: SetupState): FilamentSet =>
  s.sets.find((x) => x.id === s.setId) ?? s.sets[0];
export const activeSet = (): FilamentSet => setOf(state);
/** Identity of the filament in each slot of the set that is active in `s`. */
export const slotKeys = (s: SetupState): string[] => setKeys(setOf(s));
/** The filaments of a state's active set, as one comparable string. */
export const setFilaments = (s: SetupState): string =>
  JSON.stringify(setOf(s).filaments);
/** Storage slot of a set's calibration: the set the app shipped with before keeps the one it had. */
const calKey = (s: FilamentSet) =>
  s.id === LEGACY_SET_ID ? Cal.STORAGE_KEY : SET_CAL_PREFIX + s.id;

/** The factory set whose pre-baked table holds a set's colours: the same filaments, whatever the set is called. */
const factoryOf = (s: FilamentSet): FilamentSet | undefined =>
  sameFilaments(s, GENERIC_SET)
    ? GENERIC_SET
    : sameFilaments(s, BUILTIN_SET)
      ? BUILTIN_SET
      : undefined;
/**
 * The old built-in set as it came (`builtin`: the object itself, which sims and tools pass). Its table is fixed, as
 * it always was: never baked from a partial fit, so that a browser that has it sees what it saw.
 */
const isOldSet = (s: FilamentSet): boolean =>
  (s.id === LEGACY_SET_ID || !!s.builtin) &&
  sameFilaments(s, BUILTIN_SET) &&
  !lacksForgotten(s);
/**
 * Whether the user forgot the calibration of one of the set's filaments and none counts for it now. Such a set is no
 * longer as it came: it mixes what is left with an estimate, like any other.
 */
function lacksForgotten(s: FilamentSet): boolean {
  const { retired, aliases } = calibrations();
  const forgot = new Set(retired.filter((r) => r.forgot).map((r) => r.key));
  if (!forgot.size) return false;
  const status = calibrationStatus(s);
  return setKeys(s).some(
    (k, i) =>
      !status[i].calibrated &&
      [k, ...(aliases[k] ?? [])].some((x) => forgot.has(x)),
  );
}
/**
 * Whether a set's table is the pre-baked one: until its filaments are calibrated, and always for the old built-in set
 * (its own calibration's table takes its place).
 */
export function usesShippedTable(s: FilamentSet = activeSet()): boolean {
  const f = factoryOf(s);
  if (!f) return false;
  return isOldSet(s) || calibrationStatus(s).every((x) => !x.calibrated);
}

/** Problems that block exporting with the active printer + set (empty = fine). */
export function setupProblems(): string[] {
  const p = activePrinter();
  const out = validateSet(activeSet());
  // a catalogue model has a most filaments it can use (an uploaded template sets its own slot count)
  const m = !p.template && p.modelId ? findPrinterModel(p.modelId) : undefined;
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

/** The setup as this tab last read or wrote it: what has changed since is this tab's own change. */
let known = state;

/**
 * The setup with the active printer's slot count matched to the active set. The count is derived, never chosen:
 * a catalogue model has the heads it ships with or one per filament if that is more, an uploaded project its own
 * filaments or one per filament of the set. A stored count is ignored.
 */
function fitPrinter(s: SetupState): SetupState {
  const set = setOf(s);
  const p = s.printers.find((x) => x.id === s.printerId) ?? P3C_PROFILE;
  const n = set.filaments.length;
  const m = p.template
    ? undefined
    : findPrinterModel(p.modelId ?? P3C_PROFILE.id);
  let next = p;
  if (m && (p.id === P3C_PROFILE.id || p.id === `model-${m.id}`))
    next = profileForModel(m, n, P3C_PROFILE);
  else if (m) next = { ...p, physicalSlots: physicalSlotsFor(m, n) };
  else if (p.template) {
    const own = p.template.settings.filament_colour;
    next = {
      ...p,
      physicalSlots: Math.max(n, Array.isArray(own) ? own.length : 1),
    };
  }
  if (next.id === p.id && next.physicalSlots === p.physicalSlots) return s;
  return {
    ...s,
    printers:
      next === P3C_PROFILE
        ? s.printers
        : [...s.printers.filter((x) => x.id !== next.id), next],
    printerId: next.id,
  };
}

/** A setup as stored, its items cleaned. Throws when an item does not read. */
function readSetup(j: Partial<SetupState>): SetupState {
  const printerId = j.printerId ?? P3C_PROFILE.id;
  return fitPrinter({
    printers: cleanPrinters(j.printers ?? []),
    sets: withDefault((j.sets ?? []).map(cleanSet)),
    printerId: isRetiredPrinterId(printerId) ? P3C_PROFILE.id : printerId,
    setId: j.setId ?? DEFAULT_SET_ID,
  });
}

const cleanPrinters = (xs: unknown[]): PrinterProfile[] =>
  xs.filter((x) => !(isObj(x) && isRetiredPrinterId(x.id))).map(cleanPrinter);

/** The stored setup; null when there is none or it does not read. */
function storedSetup(): SetupState | null {
  const j = lsReadJSON(SETUP_KEY) as Partial<SetupState> | null;
  if (!j) return null;
  try {
    return readSetup(
      upgradeSetup(j, usedOldSet(storedTexts())) as Partial<SetupState>,
    );
  } catch {
    return null;
  }
}

/** The records `usedOldSet` reads, as far as localStorage (or memory) holds them. */
const storedTexts = (): Record<string, string | undefined> =>
  Object.fromEntries(
    Object.values(KEYS).flatMap((k) => {
      const t = lsMem()?.getItem(k);
      return t ? [[k, t]] : [];
    }),
  );

/** The setup as it is stored: marked as listing its sets itself. */
const writeSetup = (s: SetupState): void => {
  lsWriteJSON(SETUP_KEY, { ...s, v: SETUP_VERSION });
};

type Rebase = (s: SetupState) => SetupState;
let rebaseListener: ((rebase: Rebase) => void) | null = null;
/** Told when another tab's change is taken in, with the function that applies it to a setup held elsewhere (undo). */
export const setSetupRebaseListener = (
  fn: ((rebase: Rebase) => void) | null,
) => {
  rebaseListener = fn;
};

/**
 * Take in what other tabs stored since `known`: items that read the same keep their object, the active choice stays
 * this tab's. Returns `known` when nothing changed.
 */
function takeIn(stored: SetupState): SetupState {
  const was = known;
  const adopt = <T extends { id: string }>(
    mine: T[],
    theirs: T[],
    clean: (x: unknown) => T,
  ): T[] => {
    const out = theirs.map((x) => {
      const m = mine.find((y) => y.id === x.id);
      return m && deepEqual(clean(JSON.parse(JSON.stringify(m))), x) ? m : x;
    });
    return out.length === mine.length && out.every((x, i) => x === mine[i])
      ? mine
      : out;
  };
  const lists: SetupState = {
    ...was,
    printers: adopt(was.printers, stored.printers, cleanPrinter),
    sets: adopt(was.sets, stored.sets, cleanSet),
  };
  if (lists.printers === was.printers && lists.sets === was.sets) return was;
  // applied to itself: only the choice of a deleted item falls back
  const next = applySetup(was, lists, was, true);
  known = next;
  const rebase: Rebase = (s) => applySetup(was, next, s, false);
  pending = pending.map((c) => ({ ...c, state: rebase(c.state) }));
  rebaseListener?.(rebase);
  return next;
}

/** Write this tab's change into the newest stored setup. */
function persist(): void {
  state = fitPrinter(state);
  const mine = state;
  const before = known;
  const stored = storedSetup();
  const base = stored ? takeIn(stored) : before;
  if (base !== before) state = applySetup(before, mine, base, true);
  // the stored active choice is the last one made in any tab
  const choice = (k: 'printerId' | 'setId') =>
    mine[k] === before[k] && stored ? stored[k] : state[k];
  // storage unavailable or full: the setup still applies for this session
  writeSetup({
    printers: state.printers,
    sets: state.sets,
    printerId: choice('printerId'),
    setId: choice('setId'),
  });
  known = state;
  emitSetup();
}

/** Another tab stored `value` under `key` (null key: it cleared everything; null value: removed): show the current state. */
export async function syncFromOtherTab(
  key: string | null,
  value: string | null = null,
): Promise<void> {
  // an old tab writes the library, a current one the store: either changes what the active set may show
  if (key === null || key === KEYS.calibrations || key === KEYS.library)
    await takeInFits();
  if (key === null || key === SETUP_KEY) {
    const stored = storedSetup();
    if (!stored) return;
    const was = known;
    const printer = activePrinter();
    const set = activeSet();
    const next = takeIn(stored);
    if (next === was) return;
    state = fitPrinter(next);
    if (activePrinter() === printer && activeSet() === set) return notify();
    cancelRebake();
    seedTables.delete(set.id);
    dirtySlots.delete(set.id);
    await applyActive();
  } else if (key === calKey(activeSet())) {
    // Another tab's estimate is left alone: tabs on different printers would bake over each other's for ever.
    if (value === null || !Cal.isEstimate(value)) await applyActive();
  }
}

/** The fits in use for the active set, as one comparable string. */
const fitsInUse = (): string =>
  JSON.stringify(
    (['v1', 'v2'] as const).map((family) =>
      matchSetFits(activeSet(), family).map((m) => m?.entry),
    ),
  );
/** `fitsInUse` when the active set's table was last made active. */
let appliedFits = '';

async function takeInFits(): Promise<void> {
  await migrateStored();
  if (fitsInUse() === appliedFits) return notify();
  await holdingRefine(() => {
    cancelRebake();
    seedTables.delete(activeSet().id);
    dirtySlots.delete(activeSet().id);
    return applyActive();
  });
}

/** Stop any table being computed: the records it would write to are about to be replaced. */
export function stopBakes(): void {
  cancelRebake();
}

/**
 * Take in records that were replaced as a whole (the setup cleared or put back), with their active printer and set,
 * and make that set's table again.
 */
export async function reloadStoredSetup(): Promise<void> {
  cancelRebake();
  seedTables.clear();
  dirtySlots.clear();
  // the records were replaced as a whole, so what only this session held goes with them
  dropSessionStore();
  await migrateStored();
  const stored = storedSetup();
  const next = takeIn(stored ?? emptySetup());
  state = fitPrinter({
    ...next,
    printerId: stored?.printerId ?? P3C_PROFILE.id,
    setId: stored?.setId ?? DEFAULT_SET_ID,
  });
  known = state;
  await applyActive();
}

// ---- undo hook ----------------------------------------------------------------------------------------
//
// The setup (printers, filament sets, the active choice) is one immutable value that is replaced, never edited:
// the undo history keeps it as part of its document. Every user-facing change runs inside `setupStep`, which names
// it; the observer is told about each write of the setup, with the label of the step it belongs to.

export interface SetupChange {
  state: SetupState;
  /** the user's action; null for a write that is not one (the stored setup read at startup) */
  label: string | null;
  /** the first write of this action: later writes of the same action belong to the same step */
  first: boolean;
}
let observer: ((c: SetupChange) => void) | null = null;
export const setSetupObserver = (fn: ((c: SetupChange) => void) | null) => {
  observer = fn;
};
let action: { label: string; emitted: boolean } | null = null;
let muted = false;
/** Writes waiting for the table of their setup to be active: the observer hears of them at the next `notify`. */
let pending: SetupChange[] = [];
function emitSetup(): void {
  if (muted) return;
  if (!action) {
    pending.push({ state, label: null, first: false });
    return;
  }
  const first = !action.emitted;
  action.emitted = true;
  pending.push({ state, label: action.label, first });
}
function flushSetupChanges(): void {
  const list = pending;
  pending = [];
  if (observer) for (const c of list) observer(c);
}
/** Run one user action; the changes it makes to the setup are one undo step named `label` (the outer name wins). */
export async function setupStep<T>(
  label: string,
  fn: () => Promise<T>,
): Promise<T> {
  const own = !action;
  action ??= { label, emitted: false };
  try {
    return await fn();
  } finally {
    if (own) action = null;
  }
}
function setupStepSync<T>(label: string, fn: () => T): T {
  const own = !action;
  action ??= { label, emitted: false };
  try {
    return fn();
  } finally {
    if (own) action = null;
  }
}

export const getSetupState = (): SetupState => state;
/** Activations still waiting or running: the table in effect is not that of the setup yet. */
let applying = 0;
export const isApplyingSetup = (): boolean => applying > 0;

/**
 * Put back a setup the undo history holds (undo or redo). Not a new step and not a user action: what differs
 * between `from`, the setup of the state being left, and `next` is applied to the setup as it is now, and the table
 * of its set is made active, as for any change of the active set.
 */
export async function restoreSetupState(
  next: SetupState,
  from: SetupState = state,
): Promise<void> {
  const to = applySetup(from, next, state, true);
  if (to === state) return;
  // an estimate being computed belongs to the setup that is being left, whichever of its parts changed
  cancelRebake();
  state = to;
  muted = true;
  try {
    persist();
  } finally {
    muted = false;
  }
  await applyActive();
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
      // the default set as it came is every browser's own
      sets: state.sets.filter((s) => !isUntouchedDefault(s)),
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
        ...(typeof f.td === 'number' && parseTdSource(f.tdSource)
          ? { tdSource: parseTdSource(f.tdSource) }
          : {}),
        ...(typeof f.td === 'number' && f.tdAtLeast === true
          ? { tdAtLeast: true }
          : {}),
        ...(typeof f.material === 'string' && f.material
          ? { material: f.material }
          : {}),
        ...(isObj(f.transparency) &&
        (f.transparency.kind === 'clear' || f.transparency.kind === 'tinted')
          ? {
              transparency: {
                // earlier releases stored 'tinted' for colourless filaments the database tags 'translucent'
                kind:
                  f.transparency.kind === 'tinted' &&
                  !f.transparency.attenuationMm
                    ? seeThroughKind(f.hex)
                    : f.transparency.kind,
                ...(typeof f.transparency.attenuationMm === 'number' &&
                f.transparency.attenuationMm > 0
                  ? { attenuationMm: f.transparency.attenuationMm }
                  : {}),
              },
            }
          : {}),
        ...(f.calibrationOnly === true ? { calibrationOnly: true } : {}),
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
        ? Math.max(
            1,
            Math.min(MAX_MIX_COMPONENTS, Math.floor(x.maxMixComponents)),
          )
        : MAX_MIX_COMPONENTS,
    ...(typeof x.modelId === 'string' ? { modelId: x.modelId } : {}),
    ...(t ? { template: t } : {}),
    ...(isObj(x.info)
      ? { info: x.info as unknown as PrinterProfile['info'] }
      : {}),
  };
}

function readSetupFile(text: string): {
  printers: PrinterProfile[];
  sets: FilamentSet[];
} {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('Not valid JSON');
  }
  if (!isObj(j) || j.kind !== 'setup') throw new Error('Not a setup file');
  return {
    printers: cleanPrinters(Array.isArray(j.printers) ? j.printers : []),
    sets: (Array.isArray(j.sets) ? j.sets : []).map(cleanSet),
  };
}

/** Names of the printers and sets in a setup file that exist here with other content (importing would replace them). */
export function setupImportConflicts(text: string): string[] {
  const { printers, sets } = readSetupFile(text);
  // as the file would hold them: no key order, no undefined values
  const same = (a: unknown, b: unknown) =>
    deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
  // the TD labels are display only: a set that differs in nothing else is not a conflict
  const unlabelled = (s: FilamentSet): FilamentSet => ({
    ...s,
    filaments: s.filaments.map(
      ({ tdSource: _label, tdAtLeast: _atLeast, ...f }) => f,
    ),
  });
  return [
    ...printers
      .filter((p) => {
        const mine = state.printers.find((q) => q.id === p.id);
        return mine && !same(mine, p);
      })
      .map((p) => p.name),
    ...sets
      .filter((s) => {
        const mine = state.sets.find((q) => q.id === s.id);
        return (
          mine &&
          !isUntouchedDefault(mine) &&
          !isUntouchedDefault(s) &&
          !same(unlabelled(mine), unlabelled(s))
        );
      })
      .map((s) => s.name),
  ];
}

/**
 * Merge profiles and sets from a setup JSON. An id that exists here is replaced, or kept with `keepExisting` (ask first
 * with `setupImportConflicts`). Throws on bad input.
 */
export const importSetup = (
  text: string,
  opts: { keepExisting?: boolean } = {},
): { printers: number; sets: number } =>
  setupStepSync('Load setup file', () => importSetupInner(text, opts));
function importSetupInner(
  text: string,
  opts: { keepExisting?: boolean } = {},
): { printers: number; sets: number } {
  const { printers: ps, sets: ss } = readSetupFile(text);
  const keep = !!opts.keepExisting;
  const fresh = <T extends { id: string }>(xs: T[], mine: T[]) =>
    keep ? xs.filter((x) => !mine.some((m) => m.id === x.id)) : xs;
  const addP = fresh(ps, state.printers);
  const addS = fresh(
    ss.filter((s) => !isUntouchedDefault(s)),
    state.sets.filter((s) => !isUntouchedDefault(s)),
  );
  state = {
    ...state,
    printers: [
      ...state.printers.filter((p) => !addP.some((q) => q.id === p.id)),
      ...addP.filter((p) => p.id !== P3C_PROFILE.id),
    ],
    sets: [
      ...state.sets.filter((s) => !addS.some((q) => q.id === s.id)),
      ...addS,
    ],
  };
  persist();
  notify();
  return { printers: addP.length, sets: addS.length };
}

// ---- activation -----------------------------------------------------------------------------------

let queue: Promise<void> = Promise.resolve();
/** Resolves when the activations asked for so far have run, so the active setup's table is in effect. */
export const setupSettled = (): Promise<unknown> =>
  queue.catch(() => undefined);
/** Activations run one after another and always apply the latest state (rapid edits cannot interleave). */
function applyActive(): Promise<void> {
  applying++;
  queue = queue.then(doApply, doApply);
  return queue;
}

/** No background refinement writes its table back into a slot that is being removed or replaced meanwhile. */
async function holdingRefine<T>(work: () => Promise<T>): Promise<T> {
  const release = holdRefine();
  try {
    return await work();
  } finally {
    release();
  }
}

async function doApply(): Promise<void> {
  try {
    await activate();
  } finally {
    // before the notification below: a listener must see the table of the setup as in effect
    applying--;
  }
  cancelObsolete();
  notify();
  // every set starts from the TD-aware generic estimate: start it (or keep the compatible one) now
  ensureEstimate();
}

/**
 * Whether a table's black and white roles can be those of the set (a hex edit keeps a filament's key, not its role).
 * Two are right: a bake takes them from the set with its fits filled in (composeInputs; a measured black may be
 * see-through or opaque whatever its TD says), and a calibration run keeps the roles of the table it replaces
 * (lightmodel/bake.ts), judged before its fit, as do tables stored by earlier versions.
 */
function rolesFit(
  { roles }: Cal.Calibration['table'],
  set: FilamentSet,
): boolean {
  return (
    !roles ||
    [composeInputs(set)[0], set].some((s) => {
      const want = setRoles(s);
      return (
        String(roles.dark) === String(want.dark) && roles.white === want.white
      );
    })
  );
}

/**
 * Whether a stored table holds the fits the set uses now (of its calibrated filaments). A filament in several slots has
 * one calibration, so one of its slots matching is enough (a calibration fits each slot on its own).
 */
function holds(c: Cal.Calibration, set: FilamentSet): boolean {
  const { family } = setFamily(set);
  const [filled, opts, flags] = composeInputs(set, family);
  if (!flags.some(Boolean)) return true;
  if (!tableCurrent(c) && fitsCurrent(set)) return false;
  const m = family === 'v2' ? c.modelV2 : c.model;
  if (c.meta.uncalibrated || !m) return false;
  if (!rolesFit(c.table, set)) return false;
  const same = (a: readonly number[], b: readonly number[] | undefined) =>
    a.every((v, i) => v === b?.[i]);
  // converted fits are only right under the terms they were converted to
  const t = mixedOf(set) && opts.shared;
  if (t && (c.model.rback !== t.rback || c.model.ri !== t.ri)) return false;
  const keys = setKeys(set);
  // a slot the table holds as measured has a calibration in use: not so after a rename
  const calibrated = (i: number) =>
    keys.some((x, j) => x === keys[i] && flags[j]);
  if (!derived(c) && !calibratedSlots(c).every(calibrated)) return false;
  const fits = (i: number) =>
    same(filled.filaments[i].optics!.mut, m.filaments[i]?.mut) &&
    same(filled.filaments[i].optics!.alb, m.filaments[i]?.alb);
  return keys.every(
    (k, i) => !flags[i] || keys.some((x, j) => x === k && fits(j)),
  );
}

/** Whether a table was baked by today's light model. */
const tableCurrent = (c: Cal.Calibration): boolean =>
  versionOf(c.meta.model) === STAGES.model;
/**
 * Whether the fits a set uses were made under today's light model. Until one that was not is recalculated, its
 * table stays in use: the optics give wrong colours in another model, so a new bake of them would be no better.
 */
const fitsCurrent = (set: FilamentSet): boolean =>
  matchSetFits(set, setFamily(set).family).every(
    (m) => !m || versionOf(m.record.model) === STAGES.model,
  );

/** A table the app baked from the stored inputs, which it can bake again. */
const derived = (c: Cal.Calibration): boolean =>
  !!c.meta.uncalibrated ||
  c.meta.estimateKey !== undefined ||
  c.meta.sharedTerms !== undefined;

/** The slots (0-based) a stored table says are calibrated. */
function calibratedSlots(c: Cal.Calibration): number[] {
  if (c.meta.uncalibrated) return [];
  const keys = identityKeys(c.meta.identity);
  return c.model.filaments
    .map((_, i) => i)
    .filter(
      (i) =>
        !c.meta.partial || c.meta.calibratedKeys?.includes(keys?.[i] ?? ''),
    );
}

/** Whether the store has every fit a stored table was made of: only then is replacing it no loss. */
function storeHas(c: Cal.Calibration): boolean {
  const have = new Set(
    calibrations().records.flatMap((r) =>
      r.filaments.map((f) => JSON.stringify([f.mut, f.alb])),
    ),
  );
  const m = c.modelV2 ?? c.model;
  return calibratedSlots(c).every((i) =>
    have.has(JSON.stringify([m.filaments[i]?.mut, m.filaments[i]?.alb])),
  );
}

/**
 * Whether a partial table's estimated filaments are the estimates the set composes now. The calibrated ones are for
 * `holds`: a filament in two slots was fitted in each and the store keeps one of the two.
 */
function sameEstimates(c: Cal.Calibration, set: FilamentSet): boolean {
  const now = composeModel(set).filaments;
  const fitted = composeInputs(set)[2];
  return now.every(
    (f, i) =>
      fitted[i] ||
      JSON.stringify([f.mut, f.alb]) ===
        JSON.stringify([c.model.filaments[i]?.mut, c.model.filaments[i]?.alb]),
  );
}

/** The newest kept table of exactly these filaments that holds the fits in use. */
async function keptTable(set: FilamentSet): Promise<string | undefined> {
  const order = JSON.stringify(setKeys(set));
  const whole = composeInputs(set, setFamily(set).family)[2].every(Boolean);
  // printers differ in how many filaments one mix may have, and so in the recipes of a table
  const recipes = recipePlanFor(set, activePrinter().maxMixComponents).count;
  for (const t of [...calibrations().tables].reverse()) {
    if (JSON.stringify(t.order) !== order) continue;
    const text = await readTable(t.id);
    if (!text) continue;
    try {
      const c = Cal.parseCalibration(text);
      if (
        !c.meta.uncalibrated &&
        c.table.recipes.length === recipes &&
        // a table with other optics for a filament that has no calibration holds a forgotten one
        (whole ? !c.meta.partial : sameEstimates(c, set)) &&
        (set.id !== LEGACY_SET_ID || identityMatches(c, set)) &&
        holds(c, set)
      )
        return text;
    } catch {
      /* a damaged table is no table: it is baked */
    }
  }
  return undefined;
}

// told once per calibration, however many sets' colours it changes
let coloursChanged = 0;
let toldUpTo = '';
/** Counts the times stored colours were replaced by those of a newer calibration. */
export const getColoursChanged = (): number => coloursChanged;
const newestFit = (set: FilamentSet): string =>
  calibrationStatus(set)
    .map((s) => s.fittedAt ?? '')
    .sort()
    .at(-1) ?? '';
function tellColoursChanged(set: FilamentSet): void {
  const at = newestFit(set);
  if (at <= toldUpTo) return;
  toldUpTo = at;
  coloursChanged++;
}

/**
 * Before a set is shown: a stored table that does not hold the fits in use is replaced by the kept table of these
 * filaments and fits, or removed so that it is baked. A table whose fits the store lacks is left alone.
 */
async function readyTable(set: FilamentSet): Promise<void> {
  const mixed = mixedOf(set);
  if (mixed) await prepareConversions(mixed.fits);
  // a session that could not save the store replaces no stored table
  if (!calibrations().records.length || storeUnsaved()) return;
  const key = calKey(set);
  const stored = await Cal.loadStored(key);
  // the old spools' slot was the shared one: a table made for other filaments stays
  if (stored && set.id === LEGACY_SET_ID && !identityMatches(stored, set))
    return;
  const flags = composeInputs(set, setFamily(set).family)[2];
  const any = flags.some(Boolean);
  // a table loaded from a file that no calibration came with: nothing here can make it again
  if (stored?.meta.loaded && !any && identityMatches(stored, set)) return;
  if (stored && (any ? holds(stored, set) : !calibratedSlots(stored).length))
    return;
  const kept = any ? await keptTable(set) : undefined;
  if (!kept) {
    if (!stored || (!derived(stored) && !storeHas(stored))) return;
    // an estimate, also a partial one, is replaced by the estimate run, and shows until then
    if (any && (stored.meta.uncalibrated || stored.meta.partial))
      return tellColoursChanged(set);
  }
  if (
    stored &&
    !derived(stored) &&
    !(await keepTable(
      identityKeys(stored.meta.identity) ?? setKeys(set),
      JSON.stringify(Cal.toFile(stored)),
    ))
  )
    return;
  await holdingRefine(async () => {
    if (kept) await Cal.storeSlotText(key, kept);
    else await Cal.dropCalibration(key);
  });
  if (stored && any) tellColoursChanged(set);
}

async function activate(): Promise<void> {
  await readyTable(activeSet());
  appliedFits = fitsInUse();
  const p = activePrinter();
  const s = activeSet();
  setActivePrinter(p);
  // the recipes allowed depend on the layer height and sub-layer mode of the printer's template; no notification:
  // the activation notifies once its table is in effect
  const proc = processSettings(p);
  setPrintProcess(proc.layerHeight, proc.mixedSublayer, false);
  setReservedSlots(
    s.filaments.filter((f) => f.calibrationOnly).map((f) => f.slot),
    clearOnlyByHand(s),
  );
  setActiveFilamentSet(s);
  // the old spools' slot was the shared one: a calibration in it made for other filaments is not this set's
  const accept =
    s.id === LEGACY_SET_ID
      ? (c: Cal.Calibration) => identityMatches(c, s)
      : undefined;
  const shipped = usesShippedTable(s) ? await shippedTableOf(s) : undefined;
  if (shipped) {
    seedTables.delete(s.id);
    dirtySlots.delete(s.id);
    let model: Model | null = null;
    const factory = factoryOf(s)!;
    await Cal.switchCalibration(
      calKey(s),
      {
        table: shipped,
        model: () => (model ??= modelFromSet(factory, { seed: ESTIMATE_SEED })),
        bases: () => measuredBases(factory.filaments),
      },
      accept,
    );
  } else {
    // the set's optics when it has no stored calibration: stored per-filament optics where the library
    // has them, hex/TD defaults for the rest (computed once, on first use)
    let cached: Model | null = null;
    await Cal.switchCalibration(
      calKey(s),
      {
        table: seedTables.get(s.id) ?? quickTable(s, p.maxMixComponents),
        model: () => (cached ??= composeModel(s)),
        bases: () => composeBases(s),
      },
      accept,
    );
  }
}

/** The pre-baked table of a set that uses one; undefined when its files cannot be read. */
async function shippedTableOf(s: FilamentSet): Promise<Table | undefined> {
  return factoryOf(s) === GENERIC_SET
    ? defaultTable
    : (await loadLegacyShipped())?.table;
}

function cleanResetMasks(x: unknown): Record<string, string[]> | undefined {
  if (!isObj(x)) return undefined;
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(x))
    if (Array.isArray(v) && v.length)
      out[k] = v.filter((i): i is string => typeof i === 'string');
  return Object.keys(out).length ? out : undefined;
}

/**
 * The set ids the stored setup and the stored user state name; null (keep everything) when the setup is absent or
 * either of them does not read.
 */
function storedSetIds(): Set<string> | null {
  const setup = lsReadJSON(SETUP_KEY) as { sets?: unknown } | null;
  if (!setup || !Array.isArray(setup.sets)) return null;
  const ids = new Set<string>();
  for (const x of setup.sets) {
    const id = (x as { id?: unknown } | null)?.id;
    if (typeof id !== 'string') return null;
    ids.add(id);
  }
  const text = lsMem()?.getItem(KEYS.userState);
  if (!text) return ids;
  const user = JSON.parse(text) as {
    loadouts?: { id?: unknown }[];
    calibrations?: { setId?: unknown }[];
  } | null;
  for (const id of [
    ...(user?.loadouts ?? []).map((l) => l.id),
    ...(user?.calibrations ?? []).map((c) => c.setId),
  ])
    if (typeof id === 'string') ids.add(id);
  return ids;
}

/** An estimate, never a calibration and never a partial one: it can be baked again. */
function onlyAnEstimate(text: string | null): boolean {
  if (!text) return false;
  try {
    const { meta } = JSON.parse(text) as { meta?: Cal.CalibrationMeta };
    return !!meta?.uncalibrated && !meta.partial;
  } catch {
    return false;
  }
}

const isOrphanSlot = (key: string, ids: Set<string>): boolean =>
  key.startsWith(SET_CAL_PREFIX) && !ids.has(key.slice(SET_CAL_PREFIX.length));

/**
 * Remove the stored estimate tables of deleted sets (a deletion keeps its table so that undoing it computes nothing,
 * which no later session can undo). Only per-set slots that hold an estimate and whose set id neither the stored
 * setup nor the stored user state names are removed; a tab that still holds such a set and undoes its deletion
 * re-bakes the estimate. Does nothing when the setup is absent or unreadable or storage throws.
 */
export function pruneOrphanTables(): void {
  try {
    const ids = storedSetIds();
    const store = ls();
    if (!ids || !store) return;
    const orphans: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (key && isOrphanSlot(key, ids)) orphans.push(key);
    }
    for (const key of orphans)
      if (onlyAnEstimate(store.getItem(key))) lsRemove(key);
  } catch {
    /* storage unavailable: leave everything as it is */
  }
}

/** The same rule for the tables stored in IndexedDB; run it through `atPageLoadIfOnlyTab`. */
export async function pruneOrphanIdbTables(): Promise<void> {
  try {
    for (const key of await idbKeys('kv')) {
      // the computed slope colours of a deleted set are a cache: they go without a further check
      if (key.startsWith(KEYS.slopeColumnsPrefix)) {
        const slot = key.slice(KEYS.slopeColumnsPrefix.length);
        const ids = storedSetIds();
        if (ids && isOrphanSlot(slot, ids)) await idbDelete('kv', key);
        continue;
      }
      if (!key.startsWith(SET_CAL_PREFIX)) continue;
      const text = await idbGet<string>('kv', key);
      // read the references after the last wait, so a set made meanwhile counts
      const ids = storedSetIds();
      if (ids && isOrphanSlot(key, ids) && onlyAnEstimate(text))
        await idbDelete('kv', key);
    }
  } catch {
    /* storage unavailable: leave everything as it is */
  }
}

/** `usedOldSet` over everything stored, also the calibration that only IndexedDB holds. */
async function usedBefore(): Promise<boolean> {
  const texts = storedTexts();
  if (!texts[KEYS.calibration] && hasIdb()) {
    const t = await idbGet<string>('kv', KEYS.calibration).catch(
      () => undefined,
    );
    if (typeof t === 'string') texts[KEYS.calibration] = t;
  }
  return usedOldSet(texts);
}

/** Restore the persisted setup and activate it (call once at startup; replaces Cal.restoreCalibration). */
/** A stored setup that cannot be read as one is copied aside before the app writes its own over it. */
function keepDamagedSetup(): void {
  const text = lsMem()?.getItem(SETUP_KEY);
  if (!text) return;
  try {
    const j = JSON.parse(text) as Record<string, unknown>;
    const lists = ['sets', 'printers'];
    if (lists.every((k) => j[k] === undefined || Array.isArray(j[k]))) return;
  } catch {
    /* not JSON */
  }
  keepDamaged(SETUP_KEY, text);
}

export async function restoreSetup(): Promise<void> {
  keepDamagedSetup();
  pruneOrphanTables();
  void atPageLoadIfOnlyTab(pruneOrphanIdbTables);
  let oldMasks: Record<string, string[]> | undefined;
  try {
    const j = lsReadJSON(SETUP_KEY) as
      | (Partial<SetupState> & { /** the old per-set reset masks (before fits were per set) */
          resetMasks?: unknown;
        })
      | null;
    const stored = j as { v?: unknown } | null;
    const upgraded = upgradeSetup(
      j,
      stored?.v === SETUP_VERSION ? false : await usedBefore(),
    ) as Partial<SetupState> | null;
    if (j) oldMasks = cleanResetMasks(j.resetMasks);
    if (upgraded) state = readSetup(upgraded);
    // the sets an older version had built in are stored from now on
    if (upgraded && stored?.v !== SETUP_VERSION) writeSetup(state);
  } catch {
    /* ignore a malformed setup: fall back to the defaults */
  }
  lsWriteJSON(KEYS.defaults, SETUP_VERSION);
  known = state;
  const { saved } = await migrateStored();
  if (oldMasks && saved) persist(); // the fits replaced the reset masks: they are no longer stored
  await applyActive();
}

async function selectSetInner(id: string): Promise<void> {
  if (!allSets().some((s) => s.id === id)) return;
  if (id !== state.setId) cancelRebake();
  state = { ...state, setId: id };
  persist();
  await applyActive();
}
async function selectPrinterInner(id: string): Promise<void> {
  if (!allPrinters().some((p) => p.id === id)) return;
  state = { ...state, printerId: id };
  persist();
  await applyActive();
}

/**
 * Choose a catalogue model. The profile keeps the set's filament count (the P3C with 5 or fewer filaments
 * is the unchanged built-in profile). Choosing a model never edits the set.
 */
async function selectModelInner(modelId: string): Promise<void> {
  const m = findPrinterModel(modelId);
  if (!m) return;
  const prof = profileForModel(m, activeSet().filaments.length, P3C_PROFILE);
  if (prof === P3C_PROFILE) return selectPrinter(P3C_PROFILE.id);
  await addPrinter(prof, true);
}

/** Whether two sets hold the same filaments: same identities in the same slot order, and nothing else that changes a colour. */
const sameFilaments = (a: FilamentSet, b: FilamentSet): boolean =>
  setIdentity(a) === setIdentity(b) &&
  opticsSignature(a) === opticsSignature(b) &&
  JSON.stringify(a.filaments.map((f) => f.transparency ?? null)) ===
    JSON.stringify(b.filaments.map((f) => f.transparency ?? null)) &&
  JSON.stringify(a.filaments.map((f) => !!f.calibrationOnly)) ===
    JSON.stringify(b.filaments.map((f) => !!f.calibrationOnly));

/**
 * Edit the active set. An edit whose result equals another saved set selects that set and makes nothing, and leaves
 * the edited set as it was; an edit that changes nothing does nothing.
 * Returns the set that is active afterwards.
 */
async function editActiveSetInner(
  edit: (filaments: SetFilament[]) => SetFilament[],
): Promise<FilamentSet> {
  const cur = activeSet();
  const edited = normalizeSet({
    ...cur,
    filaments: edit(cur.filaments.map((f) => ({ ...f }))),
  });
  if (sameFilaments(cur, edited)) return cur;
  const same = allSets().find(
    (s) => s.id !== cur.id && sameFilaments(s, edited),
  );
  if (same) {
    await selectSetInner(same.id);
    return activeSet();
  }
  const lost = droppedCalibration(cur, edited);
  // the user's own edit needs no word that colours changed
  if (lost) toldUpTo = newestFit(cur);
  await saveSet(edited, true);
  if (lost && !calibrationStatus()[lost.slot].calibrated) {
    lastLost = { ...lost, n: (lastLost?.n ?? 0) + 1 };
    notify();
  }
  return activeSet();
}

/** What makes a filament the one a calibration belongs to (userState/identity.ts), as far as an edit can change it. */
const IDENTITY_FIELDS = ['name', 'brand', 'material'] as const;
export interface LostCalibration {
  slot: number;
  /** the filament's name after the edit */
  name: string;
  /** what the edit changed, with the value before it ('' for none) */
  changed: { field: (typeof IDENTITY_FIELDS)[number]; was: string }[];
}

/** The first calibrated filament an edit gives another identity without changing its colour. */
function droppedCalibration(
  cur: FilamentSet,
  next: FilamentSet,
): LostCalibration | undefined {
  if (cur.filaments.length !== next.filaments.length) return;
  const status = calibrationStatus(cur);
  const slot = cur.filaments.findIndex((f, i) => {
    const g = next.filaments[i];
    return (
      status[i].calibrated &&
      !status[i].reference &&
      f.hex === g.hex &&
      fitKey(f) !== fitKey(g)
    );
  });
  if (slot < 0) return;
  const f = cur.filaments[slot];
  const g = next.filaments[slot];
  return {
    slot,
    name: g.name,
    // no material means PLA (userState/identity.ts)
    changed: IDENTITY_FIELDS.map((field) => {
      const or = field === 'material' ? LEGACY_MATERIAL : '';
      return { field, was: f[field] || or, is: g[field] || or };
    })
      .filter((x) => x.was !== x.is)
      .map(({ field, was }) => ({ field, was })),
  };
}
let lastLost: (LostCalibration & { n: number }) | undefined;
/** The last edit that left a calibrated filament without its calibration. */
export const getLostCalibration = (): typeof lastLost => lastLost;

/** `name`, or with the next number after it that no set has: two sets made by the app can be told apart. */
function freeName(name: string): string {
  const taken = new Set(allSets().map((s) => s.name));
  let free = name;
  for (let n = 2; taken.has(free); n++) free = `${name} ${n}`;
  return free;
}

/** Give a saved set a new name. */
async function renameSetInner(id: string, name: string): Promise<void> {
  const next = name.trim();
  if (!next) return;
  const cur = state.sets.find((s) => s.id === id);
  if (!cur || cur.name === next) return;
  state = {
    ...state,
    sets: state.sets.map((s) => (s.id === id ? { ...s, name: next } : s)),
  };
  persist();
  if (state.setId === id) setActiveFilamentSet(activeSet());
  notify();
}

/** Keep the filament of `slot` for calibration only, or give it back to the mixes. One undo step like any edit. */
async function setCalibrationOnlyInner(
  slot: number,
  on: boolean,
): Promise<void> {
  const set = activeSet();
  if (on && mixFilaments(set).every((f) => f.slot === slot))
    throw new Error('At least one filament has to be used in mixes.');
  await editActiveSet((fs) =>
    fs.map((f) => {
      if (f.slot !== slot) return f;
      const { calibrationOnly: _was, ...rest } = f;
      return on ? { ...rest, calibrationOnly: true } : rest;
    }),
  );
}

/**
 * Set the number of filaments: the new ones are placeholders for the picker, the last ones are dropped.
 * The printer's slot count follows (`fitPrinter`).
 */
async function setFilamentCountInner(n: number): Promise<void> {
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

const tableRowKey = (r: { c: number[]; r: number[] }): string =>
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
      .map((r) => [tableRowKey(r), r]),
  );
  return {
    ...quick,
    version: `${old.version.trim()} (slot${changed.length > 1 ? 's' : ''} ${changed.map((x) => x + 1).join(', ')} estimated until re-baked)`,
    ...(old.uncalibrated ? {} : { uncalibrated: undefined }),
    recipes: quick.recipes.map((r) => keep.get(tableRowKey(r)) ?? r),
  };
}

/** Tables shown for a set while its changed slots re-bake (see seedTable). */
const seedTables = new Map<string, Table>();
/** Slots (0-based) changed since the last complete bake of each set's table. */
const dirtySlots = new Map<string, Set<number>>();

/** Add or update a set (and select it when `select`). */
async function saveSetInner(
  set: FilamentSet,
  select = true,
  /** the set this one is a copy of: its table is the starting point */
  from?: FilamentSet,
): Promise<void> {
  if (set.builtin)
    throw new Error('The built-in set cannot be edited; make a copy');
  const next = normalizeSet({ ...set, builtin: undefined });
  const prev = state.sets.find((s) => s.id === next.id);
  // a baked table in effect for this very set: its unaffected recipes stay valid after the edit
  // a stored table of another see-through estimate gives no recipes to keep
  const staleSee =
    !!prev &&
    hasSeeThroughEstimate(prev.filaments) &&
    Cal.currentCalibration()?.meta.estimateKey?.includes(
      `"see":"${SEE_THROUGH_ESTIMATE}"`,
    ) === false;
  const oldTable = staleSee
    ? null
    : (prev &&
        activeSet().id === next.id &&
        (Cal.currentCalibration() || shippedOf(Cal.currentTable()))) ||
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
  const opticsChanged =
    !prev || opticsSignature(prev) !== opticsSignature(next);
  // the stored table is removed below
  const release = opticsChanged ? holdRefine() : undefined;
  try {
    if (opticsChanged) {
      // fits belong to their filaments, so the stored table is dropped and re-baked from the composed optics
      // (unchanged filaments + shared terms kept, changed/new ones default)
      await Cal.dropCalibration(calKey(next));
      const ref = prev ?? from;
      const changed = ref ? changedSlots(ref, next) : null;
      const dirty = dirtySlots.get(next.id) ?? new Set<number>();
      if (oldTable && changed && changed.length) {
        changed.forEach((i) => dirty.add(i));
        dirtySlots.set(next.id, dirty);
        seedTables.set(
          next.id,
          seedTable(
            next,
            oldTable,
            [...dirty],
            activePrinter().maxMixComponents,
          ),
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
  } finally {
    release?.();
  }
}

// ---- automatic estimate and background re-bake (estimateScheduler.ts) --------------------------------

/** Inputs of a set's estimate: colours, TD, transparency, stored optics, the process's mix limit and the generic spec. */
export function estimateKey(
  filled: FilamentSet,
  p: PrinterProfile = activePrinter(),
  model: number = STAGES.model,
): string {
  return JSON.stringify({
    // left out at version 1: the keys stored before versions existed still match
    ...(model > 1 ? { model } : {}),
    spec: ESTIMATE_SPEC,
    // only where it changes the estimate, so that other stored keys still match; a partial fit of an older light model
    // is matched as stored and kept
    ...(model >= STAGES.model && hasSeeThroughEstimate(filled.filaments)
      ? { see: SEE_THROUGH_ESTIMATE }
      : {}),
    shared: genericShared(),
    mix: p.maxMixComponents,
    f: filled.filaments.map((f) => [
      f.hex.toLowerCase(),
      f.td ?? null,
      f.material ?? null,
      f.transparency ?? null,
      f.optics ?? null,
    ]),
    // a mixed-type set's estimate from before every filament could be mixed lacks mixes: bake it again
    ...(materialTypes(filled.filaments).length > 1 ? { allMixed: true } : {}),
  });
}

/**
 * A table of a mixed-type set baked before every filament could be mixed (Dec 24): it has no recipe across the
 * types. The fits are kept in the library, so baking it again brings the mixes without a new photo.
 */
function lacksCrossMixes(
  s: FilamentSet,
  table: Cal.Calibration['table'],
  p: PrinterProfile,
): boolean {
  if (materialTypes(s.filaments).length < 2 || p.maxMixComponents < 2)
    return false;
  return !table.recipes.some(
    (r) => new Set(r.c.map((i) => materialOf(s.filaments[i] ?? {}))).size > 1,
  );
}

/** Whether the table in effect is a factory set's pre-baked one, so nothing is computed for it. */
const onShippedTable = (): boolean =>
  usesShippedTable() &&
  (Cal.currentCalibration() === null
    ? shippedOf(Cal.currentTable()) !== undefined
    : false);

/** Whether the active set has what it needs: a calibration, a compatible stored estimate, or a pre-baked one. */
function estimateFinished(s: FilamentSet, p: PrinterProfile): boolean {
  const mixed = mixedOf(s);
  // nothing here may compute a conversion: it runs during a render
  if (mixed && conversionsPending(mixed)) return false;
  if (isOldSet(s) || onShippedTable())
    return tableHoldsFits() || !rebuildable();
  const c = Cal.currentCalibration();
  if (!c) return false;
  // the user's own calibration, unless an older table than their latest fit came back and can be baked again
  if (!c.meta.uncalibrated && !c.meta.partial)
    return (
      setFamily(s).family === 'v2' ||
      (tableHoldsFits() && !lacksCrossMixes(s, c.table, p))
    );
  // a partial calibration of an older light model is kept until it is recalculated (`fitsCurrent`)
  const model = fitsCurrent(s) ? STAGES.model : versionOf(c.meta.model);
  return c.meta.estimateKey === estimateKey(composeInputs(s)[0], p, model);
}

const estimates = createEstimateScheduler({
  setId: () => activeSet().id,
  digest: () => configDigest(),
  finished: () => estimateFinished(activeSet(), activePrinter()),
  settled: setupSettled,
  open: (setId) => {
    const ticket = captureTicket();
    const dirty = dirtySlots.get(setId);
    const seed = seedTables.get(setId);
    return {
      digest: ticket.digest,
      bake: (options) =>
        rebuildActiveTable({
          ...options,
          ...(dirty?.size && seed ? { onlySlots: [...dirty], base: seed } : {}),
        }),
      done: () => {
        seedTables.delete(setId);
        dirtySlots.delete(setId);
      },
      current: (e) => !(e instanceof StaleResultError) && ticketValid(ticket),
    };
  },
});
export const {
  subscribeRebake,
  getRebake,
  getRebakeDone,
  cancelRebake,
  stopRebake,
  retryEstimate,
  configureEstimate,
  getEstimateState,
  getEstimateFailure,
  ensureEstimate,
  finishEstimate,
} = estimates;
export type { EstimateState, RebakeProgress } from './estimateScheduler';

/** Subscribe to everything that changes the estimate state (setup, calibration slot, progress). */
export function subscribeEstimate(fn: () => void): () => void {
  const offs = [subscribeSetup(fn), Cal.subscribe(fn), subscribeRebake(fn)];
  return () => offs.forEach((o) => o());
}

/** Copy a set or preset as a new set and select it. */
async function copySetInner(
  src: FilamentSet,
  name?: string,
): Promise<FilamentSet> {
  const copy = normalizeSet({
    ...src,
    id: newId('set'),
    builtin: undefined,
    name: freeName(name ?? (src.builtin ? `${src.name} (copy)` : src.name)),
    filaments: src.filaments.map((f) => ({ ...f })),
  });
  await saveSet(copy, true, src);
  return copy;
}

async function deleteSetInner(id: string): Promise<void> {
  if (!state.sets.some((s) => s.id === id)) return;
  const rest = state.sets.filter((s) => s.id !== id);
  // a new one, not the deleted one back: it has no calibration or stored table
  const sets = rest.length ? rest : [genericSet(newId('set'))];
  state = {
    ...state,
    sets,
    setId:
      state.setId !== id
        ? state.setId
        : (sets.find((s) => s.id === DEFAULT_SET_ID) ?? sets[0]).id,
  };
  persist();
  // the fits stay: they belong to their filaments, which another set may hold now or later. The set's own
  // stored table stays too, so that undoing the deletion brings the set back without computing anything.
  await applyActive();
}

async function addPrinterInner(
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
async function deletePrinterInner(id: string): Promise<void> {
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
 * it the set's table. Returns the build summary. A factory set as it came has its table pre-baked
 * (assets/generic_table.json, public/legacy/table.json).
 */
export async function rebuildActiveTable(
  opts: BuildTableOptions = {},
): Promise<BuiltTable> {
  // let pending activations settle, so the context captured below is the one the user sees
  await queue.catch(() => undefined);
  const mixed = mixedOf(activeSet());
  if (mixed) await prepareConversions(mixed.fits);
  const s = activeSet();
  // a pre-baked table is what baking would give, except to bring back a calibration whose table was not saved
  if ((isOldSet(s) || onShippedTable()) && (tableHoldsFits() || !rebuildable()))
    throw new Error('This set has its pre-baked table already');
  const p = activePrinter();
  const ac = new AbortController();
  const ticket = openTicket(ac);
  const outer = opts.signal;
  const onOuter = () => ac.abort();
  if (outer?.aborted) ac.abort();
  else outer?.addEventListener('abort', onOuter, { once: true });
  try {
    const [filled, modelOptions, flags] = composeInputs(s);
    const inputs = JSON.stringify([filled, modelOptions, flags]);
    const sharedTerms = sharedTermsKey(s);
    const any = flags.some(Boolean);
    const of = tableInputs(filled, modelOptions, !any, p, opts);
    const cached = hasIdb() ? await cacheGet<BuiltTable>(`table|${of}`) : null;
    const built =
      cached ??
      (await buildSetTable(filled, {
        maxComponents: p.maxMixComponents,
        modelOptions,
        uncalibrated: !any,
        ...opts,
        signal: ac.signal,
      }));
    // validate everything immediately before the write; a late result is dropped even if the abort failed
    if (
      !ticketValid(ticket) ||
      JSON.stringify(composeInputs(s).slice(0, 3)) !== inputs
    )
      throw new StaleResultError();
    // a table with some slots taken over from another is not what these inputs give
    if (!cached && !opts.onlySlots) void cachePut(`table|${of}`, built);
    const applied = await Cal.applyCalibration(
      {
        model: built.model,
        table: built.table,
        meta: {
          fittedAt: new Date().toISOString(),
          identity: setIdentity(s),
          estimateKey: estimateKey(filled, p),
          ...stamps('model'),
          ...(any ? {} : { uncalibrated: true }),
          ...(any && !flags.every(Boolean) ? { partial: true } : {}),
          ...(sharedTerms ? { sharedTerms } : {}),
        },
        roofWeight: roofWeightOf(s),
      },
      !storeUnsaved(),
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

/** Everything a baked table depends on. The photons of its calibrated recipes can depend on the device. */
function tableInputs(
  set: FilamentSet,
  modelOptions: object,
  uncalibrated: boolean,
  p: PrinterProfile,
  opts: BuildTableOptions,
): string {
  const {
    workers,
    signal: _s,
    onProgress: _p,
    onOptics: _o,
    onlySlots: _only,
    base: _base,
    ...plan
  } = opts;
  const estimated = set.filaments.filter((f) => !f.optics).length;
  const photons =
    estimated && estimated < set.filaments.length
      ? photonsForTime(
          recipePlanFor(set, p.maxMixComponents).count,
          workers ?? defaultWorkerCount(),
        )
      : null;
  return JSON.stringify([
    set.filaments,
    modelOptions,
    uncalibrated,
    p.maxMixComponents,
    photons,
    plan,
    // a cached table of the same inputs under another see-through estimate is not this one
    ...(hasSeeThroughEstimate(set.filaments) ? [SEE_THROUGH_ESTIMATE] : []),
  ]);
}

/** Thrown by a rebuild whose configuration changed meanwhile; its result (or error) was discarded. */
export class StaleResultError extends Error {
  constructor() {
    super('The filament set or printer changed meanwhile; result discarded');
    this.name = 'StaleResultError';
  }
}

/**
 * Material identities of a set in slot order (brand, name, hex, TD, material). Written into a calibration's meta;
 * read back only through `identityKeys`, which ignores hex and TD.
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

/** Filament key of each slot of a recorded identity, in slot order; null when it is absent or unreadable. */
export function identityKeys(identity: string | undefined): string[] | null {
  if (!identity) return null;
  try {
    const tuples = JSON.parse(identity) as unknown;
    if (
      !Array.isArray(tuples) ||
      !tuples.every((t) => Array.isArray(t) && typeof t[1] === 'string')
    )
      return null;
    return tuples.map((t: unknown[]) =>
      filamentKey(
        identityOfLegacy({
          ...(typeof t[0] === 'string' ? { brand: t[0] } : {}),
          name: t[1] as string,
          ...(typeof t[4] === 'string' ? { material: t[4] } : {}),
        }),
      ),
    );
  } catch {
    return null;
  }
}

const setKeys = (s: FilamentSet): string[] =>
  s.filaments.map((f) => filamentKey(identityOfLegacy(f)));

/** Whether a calibration's table was made for the filaments of a set, slot by slot (hex and TD are not identity). */
function identityMatches(c: Cal.Calibration, set: FilamentSet): boolean {
  const have = identityKeys(c.meta.identity);
  const want = setKeys(set);
  return (
    !!have && have.length === want.length && have.every((k, i) => k === want[i])
  );
}

/** Which slots of a calibration file calibrate which slots of a set: the filaments match one by one by identity. */
export function matchCalibration(
  c: Cal.Calibration,
  set: FilamentSet = activeSet(),
):
  | { ok: true; pairs: { file: number; slot: number }[]; full: boolean }
  | { ok: false; reason: string } {
  const have = identityKeys(c.meta.identity);
  if (!have)
    return {
      ok: false,
      reason:
        'The file does not say which filaments it was made for, so it cannot be matched to this set',
    };
  if (have.length !== c.model.filaments.length)
    return {
      ok: false,
      reason: 'The file lists a different number of filaments than it holds',
    };
  const want = setKeys(set);
  const full = identityMatches(c, set);
  const pairs = want.flatMap((k, slot) => {
    // a filament in two slots: each its own where the order is the file's, else the last, which a calibration records
    const file = full ? slot : have.lastIndexOf(k);
    return file < 0 ? [] : [{ file, slot }];
  });
  if (!pairs.length)
    return {
      ok: false,
      reason: 'None of the filaments in the file is in the active filament set',
    };
  return { ok: true, pairs, full };
}

/** Whether a calibration may be used for the active set: at least one of its filaments is in it. */
export function calibrationCompatibility(
  c: Cal.Calibration,
): { ok: true } | { ok: false; reason: string } {
  const m = matchCalibration(c);
  return m.ok ? { ok: true } : m;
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
      model: p.modelId ?? null,
      info: p.info ?? null,
    },
  });
  return hashText(text);
}
function hashText(text: string): string {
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
  /** black or white held at its estimate beside the fitted filaments: not fitted itself */
  reference?: true;
  /** ISO date of the fit ('built-in' for the shipped CMYKW optics) */
  fittedAt?: string;
  source?: string;
  /** family of the stored optics that the set's model uses for this filament (the set's family) */
  family?: Family;
  /** printer the stored optics were fitted on (catalogue model id; the P3C for the shipped and older ones) */
  printer?: string;
  /** why the filament's stored optics are not used, e.g. a v1 filament in a set that has v2 ones */
  note?: string;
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
  store: CalibrationStore = calibrations(),
): SetFamily {
  const e1 = setCalibrationOf(set, 'v1', store);
  const e2 = setCalibrationOf(set, 'v2', store);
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
  const fam = setFamily(set);
  const entries = setCalibrationOf(set, fam.family);
  const unused = fam.family === 'v1' ? unconvertible(set) : undefined;
  return set.filaments.map((f, i) => {
    const e = unused?.has(i) ? undefined : entries[i];
    const held = fam.anyV2 && fam.blockedBy.includes(i);
    return {
      slot: i + 1,
      name: f.name,
      calibrated: !!e,
      ...(e
        ? {
            fittedAt: e.fittedAt,
            source: e.source,
            printer: e.printer,
            ...(e.reference ? { reference: true as const } : {}),
          }
        : {}),
      family: fam.family,
      ...(held ? { note: RECALIBRATE_V3 } : {}),
    };
  });
}

/**
 * Whether the table in effect holds the active set's fits. False when a fit is stored and its table is not: it was
 * refused by the browser and a reload brought back the default or an older one.
 */
export function tableHoldsFits(): boolean {
  const set = activeSet();
  const c = Cal.currentCalibration();
  if (!c) {
    // forgetting part of a calibration also removes the tables baked from it, on purpose
    const { records, retired } = calibrations();
    const reset = new Set(
      records
        .filter((r) => retired.some((x) => x.record === r.id))
        .map((r) => r.fittedAt),
    );
    return calibrationStatus().every(
      (s) =>
        !s.calibrated || s.fittedAt === 'built-in' || reset.has(s.fittedAt!),
    );
  }
  const mixed = mixedOf(set);
  // nothing here may compute a conversion: it runs during a render
  if (mixed && conversionsPending(mixed)) return true;
  return holds(c, set);
}

/**
 * Whether fits are stored that the colours in use lack and that can be brought in. A table of plate-v3 ('v2') fits
 * cannot be made here (the bake reads v1 optics), so where one is missing there is nothing to try again: the set is
 * shown as what its table is, uncalibrated (`shownStatus`).
 */
export const fitsNotInUse = (): boolean =>
  !tableHoldsFits() && setFamily().family !== 'v2';

/**
 * `calibrationStatus` for display: of the active set, only what the table in effect holds. On a pre-baked table that
 * is no fit at all, whatever is stored.
 */
export function shownStatus(set: FilamentSet = activeSet()): FilamentStatus[] {
  const status = calibrationStatus(set);
  if (set.id !== activeSet().id) return status;
  return tableHoldsFits() && !onShippedTable()
    ? status
    : status.map(({ slot, name, family }) => ({
        slot,
        name,
        family,
        calibrated: false,
      }));
}

/**
 * Whether baking from the stored fits gives the calibration's own table: every filament fitted, with v1 optics (a
 * partial fit bakes estimated filaments differently; the bake does not read v2 optics).
 */
const rebuildable = (): boolean =>
  setFamily().family === 'v1' && calibrationStatus().every((s) => s.calibrated);

/** Filament keys of the set's calibrated filaments (what a partial calibration file says it measured). */
export const calibratedKeys = (set: FilamentSet = activeSet()): string[] =>
  calibrationStatus(set).flatMap((st, i) =>
    st.calibrated && !st.reference
      ? [filamentKey(identityOfLegacy(set.filaments[i]))]
      : [],
  );

/**
 * Whether "new filaments only" can run with plate v3 for `free` (0-based filaments being calibrated): the
 * filaments kept fixed that have optics must have v2 records, since v1 and v2 optics are never mixed.
 */
export function newOnlyV3Check(
  free: number[],
  set: FilamentSet = activeSet(),
): { ok: true } | { ok: false; reason: string } {
  const e1 = setCalibrationOf(set, 'v1');
  const e2 = setCalibrationOf(set, 'v2');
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
 * The record whose v2 shared terms go with the matched fits: the one that supplies most of them, then the newest.
 * v1 fits are converted to one set of terms instead (calibration/sharedTerms.ts).
 */
function sharedSource(
  matches: readonly (FitMatch | undefined)[],
): CalibrationRecord | undefined {
  const votes = new Map<CalibrationRecord, { n: number; at: number }>();
  for (const m of matches) {
    if (!m) continue;
    const at = Date.parse(m.entry.fittedAt);
    votes.set(m.record, {
      n: (votes.get(m.record)?.n ?? 0) + 1,
      at: Number.isFinite(at) ? at : -Infinity,
    });
  }
  return [...votes.entries()].sort(
    ([, a], [, b]) => b.n - a.n || b.at - a.at,
  )[0]?.[0];
}

/** The v1 terms a matched fit was made under. */
function fitTerms(m: FitMatch): Terms {
  const s = m.record.shared as Partial<Terms> | undefined;
  const t =
    [s?.rback, s?.ri, s?.layer, s?.depth].every((x) => typeof x === 'number') &&
    (s as Terms);
  const { rback, ri, layer, depth } = t || genericShared();
  return { rback, ri, layer, depth };
}

/** The slope weight a computed table takes over from the calibration that gives the set most of its fits. */
function roofWeightOf(set: FilamentSet): number | undefined {
  const r = sharedSource(matchSetFits(set, 'v1'));
  return (r?.shared?.roofWeight as number | undefined) ?? r?.roofWeight;
}

/** A set's v1 fits with their terms; `slots` gives the filament of each. */
interface SetTerms {
  fits: TermsFit[];
  slots: number[];
}
function termsOfSet(
  set: FilamentSet,
  matches = matchSetFits(set, 'v1'),
): SetTerms {
  const out: SetTerms = { fits: [], slots: [] };
  matches.forEach((m, i) => {
    if (!m) return;
    const at = Date.parse(m.entry.fittedAt);
    out.slots.push(i);
    out.fits.push({
      optics: m.entry.optics,
      terms: fitTerms(m),
      // a calibration belongs to filaments, not to a set
      own: false,
      at: Number.isFinite(at) ? at : Number.NEGATIVE_INFINITY,
    });
  });
  return out;
}
const isMixed = ({ fits }: SetTerms): boolean =>
  fits.some((f) => !sameTerms(f.terms, fits[0].terms));

/** The set's fits when they were made under different shared terms and its model is v1; else undefined. */
function mixedOf(set: FilamentSet): SetTerms | undefined {
  const t = termsOfSet(set);
  return isMixed(t) && setFamily(set).family === 'v1' ? t : undefined;
}

/** Which fits and terms a table of a mixed set holds. */
const termsKey = (t: SetTerms): string => hashText(JSON.stringify(t));
export const sharedTermsKey = (
  set: FilamentSet = activeSet(),
): string | undefined => {
  const mixed = mixedOf(set);
  return mixed && termsKey(mixed);
};

const conversionsPending = (t: SetTerms): boolean =>
  convertsInWorker() && missingConversions(t.fits).length > 0;

const preparing = new Set<string>();
/**
 * The filaments (0-based) whose fit cannot be converted to the set's terms: they are estimates. While a worker is
 * still computing none is named; the listeners are told when it has finished.
 */
function unconvertible(set: FilamentSet): Set<number> {
  const t = termsOfSet(set);
  if (!isMixed(t)) return new Set();
  if (conversionsPending(t)) {
    const key = termsKey(t);
    if (!preparing.has(key)) {
      preparing.add(key);
      void prepareConversions(t.fits).then(() => {
        preparing.delete(key);
        notify();
      });
    }
    return new Set();
  }
  const { alb } = chooseTerms(t.fits);
  return new Set(t.slots.filter((_, k) => !alb[k]));
}

/**
 * Inputs for a set's model: the set with stored optics (of one family) filled in, the shared terms and
 * measured bases to use, and which filaments were calibrated.
 */
function composeInputs(
  set: FilamentSet,
  family: Family = 'v1',
  store?: CalibrationStore,
): [
  FilamentSet,
  Pick<BuildTableOptions, 'modelOptions'>['modelOptions'] & object,
  boolean[],
  (FitEntry | undefined)[],
] {
  const matches = matchSetFits(set, family, store);
  const entries = matches.map((m) => m?.entry);
  let shared:
    { rback?: number; ri: number; layer: number; depth: number } | undefined;
  if (family === 'v1') {
    const t = termsOfSet(set, matches);
    if (isMixed(t)) {
      const choice = chooseTerms(t.fits);
      shared = choice.terms;
      t.slots.forEach((i, k) => {
        const alb = choice.alb[k];
        const e = entries[i]!;
        entries[i] = alb
          ? { ...e, optics: { mut: e.optics.mut, alb } }
          : undefined;
      });
    } else shared = t.fits[0]?.terms;
  }
  const filled: FilamentSet = {
    ...set,
    filaments: set.filaments.map((f, i) => {
      const e = entries[i];
      return e ? { ...f, optics: e.optics } : f;
    }),
  };
  const bases = entries.map((e) => e?.base);
  if (family === 'v2') {
    // only used to invert the prior of uncalibrated filaments; a cavity interior has no rback
    const sh = sharedSource(matches)?.shared as SharedTermsV2 | undefined;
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
 * The v1 light model of a set from the stored calibrations (v1 optics where known, hex/TD defaults elsewhere). "v1" is the model
 * family (use composeModelFor to get the family the set calls for), not the kernel: the estimated filaments are inverted
 * on the engine at BAKE_TARGET_DE00 and ESTIMATE_SEED, exactly as `buildSetTable` inverts them, so the current model
 * and the table of a partly calibrated set agree (stage 2 S1).
 */
export function composeModel(set: FilamentSet): Model {
  const [filled, opts] = composeInputs(set, 'v1');
  return modelFromSet(filled, {
    ...opts,
    transparentInit: APP_TRANSPARENT_INIT,
  });
}

/** `composeModel(set).measuredBase`, without the inversion. */
export function composeBases(set: FilamentSet): RGB[] {
  const [filled, opts] = composeInputs(set, 'v1');
  return measuredBases(filled.filaments, opts.bases);
}

/** The v2 model of a set whose calibrated filaments all have v2 records (see setFamily). */
export function composeModelV2(set: FilamentSet): ModelV2 {
  const [filled, opts, , entries] = composeInputs(set, 'v2');
  const m1 = modelFromSet(filled, {
    ...opts,
    transparentInit: APP_TRANSPARENT_INIT,
  });
  const sh = sharedSource(matchSetFits(set, 'v2'))?.shared as
    SharedTermsV2 | undefined;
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

/** Keep a new calibration of the active set's filaments `idx` (0-based). */
function addRecord(
  meta: FitMeta,
  set: FilamentSet,
  idx: readonly number[],
  optics: (i: number) => Omit<FilamentOptics, 'key'> | undefined,
  /** 0-based filaments the fit held as references, kept in the record as such */
  references: readonly number[] = [],
): void {
  const filaments = set.filaments.flatMap((f, i) => {
    const reference = !idx.includes(i) && references.includes(i);
    const o = idx.includes(i) || reference ? optics(i) : undefined;
    return o
      ? [
          {
            key: fitKey(f),
            ...o,
            ...(reference ? { asReference: true as const } : {}),
          },
        ]
      : [];
  });
  changeCalibrations((s) => recordNew(s, meta, filaments));
}

/** What an imported calibration says about its own fit. */
export interface FitOrigin {
  fittedAt?: string;
  printer?: string;
  source?: 'import';
  stamps?: { fit?: number; model?: number };
}

/**
 * Record fitted optics of the active set as a calibration. `free` lists the 0-based filaments that the
 * fit actually moved (default: every filament in the model); shared terms are always recorded. A fit belongs to the
 * filament (its identity key), so it is found again in any set and after a swap out and back.
 */
export async function recordFit(
  model: Model,
  free?: number[],
  roofWeight?: number,
  /** origin of the fit (captureTicket before it started): a fit for another configuration is refused */
  ticket?: RequestTicket,
  /** an imported calibration file records its own date, printer and source (default: now, the active printer, 'calibration') */
  origin?: FitOrigin,
  /** what the model was fitted to, kept beside the fit */
  readings?: ReadingsDraft,
  /** the photos behind the readings, kept as pictures of the card */
  pictures?: {
    shots: Parameters<typeof savePictures>[1];
    plan: Parameters<typeof savePictures>[2];
  },
  /** 0-based filaments the fit held at their estimate as references */
  references: readonly number[] = [],
): Promise<void> {
  if (ticket && !ticketValid(ticket)) throw new StaleResultError();
  const s = activeSet();
  const now = origin?.fittedAt ?? new Date().toISOString();
  const idx = free ?? s.filaments.map((_, i) => i);
  const weight = roofWeight ?? roofWeightOf(s);
  addRecord(
    {
      fittedAt: now,
      printerModel: origin?.printer ?? printerKey(activePrinter()),
      family: 'v1',
      shared: { ...sharedOf(model, now, weight) },
      source: origin?.source ?? 'calibration',
      ...(origin?.stamps ?? stamps('fit', 'model')),
    },
    s,
    idx,
    (i) => {
      const f = model.filaments[i];
      const base = model.measuredBase?.[i] as RGB | undefined;
      return (
        f && {
          mut: [...f.mut] as RGB,
          alb: [...f.alb] as RGB,
          ...(base ? { base: [...base] as RGB } : {}),
        }
      );
    },
    references,
  );
  // not awaited: a reader waits for the write, and nothing else depends on it
  if (readings) {
    const { layerHeight, wallLoops, mixedSublayer, settings } = processSettings(
      activePrinter(),
    );
    const first = (v: unknown) =>
      String((Array.isArray(v) ? (v[0] as unknown) : v) ?? '');
    const block = completeReadings(readings, {
      fittedAt: now,
      printer: origin?.printer ?? printerKey(activePrinter()),
      process: {
        layerHeight,
        wallLoops,
        lineWidth: Number(first(settings.outer_wall_line_width)) || undefined,
        mixedSublayer,
        infill: first(settings.sparse_infill_density) || undefined,
      },
      filaments: s.filaments.map((f) => ({
        key: fitKey(f),
        hex: f.hex,
        ...(f.td !== undefined ? { td: f.td } : {}),
        ...(f.material !== undefined ? { material: f.material } : {}),
        ...(f.transparency ? { transparency: f.transparency } : {}),
      })),
      fitted: s.filaments.flatMap((f, i) =>
        idx.includes(i) && model.filaments[i]
          ? [{ key: fitKey(f), ...model.filaments[i] }]
          : [],
      ),
    });
    // the pictures after their block, and only if it was stored
    void addReadings([block]).then(async () => {
      if (!pictures?.shots.length) return;
      const stored = readingsOfText((await readingsText()) ?? undefined);
      if (stored.some((b) => b.id === block.id))
        await savePictures(block, pictures.shots, pictures.plan);
    });
  }
  const mixed = mixedOf(s);
  if (mixed) await prepareConversions(mixed.fits);
  notify();
}

/**
 * Record a plate-v3 fit of the active set as family 'v2' (v1 calibrations stay beside it).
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
  /** an imported calibration file records its own date, printer and source */
  origin?: FitOrigin,
): Promise<void> {
  if (ticket && !ticketValid(ticket)) throw new StaleResultError();
  const model = result.model;
  const s = activeSet();
  const now = origin?.fittedAt ?? new Date().toISOString();
  const weight =
    extra.roofWeight ??
    (sharedSource(matchSetFits(s, 'v2'))?.shared?.roofWeight as
      number | undefined);
  addRecord(
    {
      fittedAt: now,
      printerModel: origin?.printer ?? printerKey(activePrinter()),
      family: 'v2',
      shared: { ...sharedV2Of(model, now, extra.photos, weight, extra.plate) },
      source: origin?.source ?? 'calibration',
      ...(origin?.stamps ?? stamps('fit', 'model')),
    },
    s,
    free ?? s.filaments.map((_, i) => i),
    (i) => {
      const f = model.filaments[i];
      const base = model.measuredBase?.[i];
      return (
        f && {
          mut: [...f.mut] as RGB,
          alb: [...f.alb] as RGB,
          ...(base ? { base: [...base] as RGB } : {}),
          ...(f.g !== undefined ? { g: f.g } : {}),
        }
      );
    },
  );
  notify();
}

/** The key a filament's calibrations are stored under. */
export const filamentKeyOf = fitKey;

/** One stored calibration of a filament, as its spool menu lists it. */
export interface FilamentRecord {
  id: string;
  fittedAt: string;
  printer: string;
  /** the one this printer's colours come from */
  inUse: boolean;
}
/** The calibrations of a filament, newest first: the one in use and the earlier (also forgotten) ones. */
export function filamentHistory(f: SetFilament): FilamentRecord[] {
  const store = calibrations();
  const key = fitKey(f);
  const keys = [key, ...(store.aliases[key] ?? [])];
  const { family } = setFamily();
  const used = lookupFit(store, key, printerKey(activePrinter()), family)
    .record;
  const time = (r: CalibrationRecord) => Date.parse(r.fittedAt) || 0;
  return store.records
    .filter(
      (r) =>
        r.filaments.some((x) => keys.includes(x.key) && !x.asReference) &&
        !hiddenRecord(store, r.id),
    )
    .sort((a, b) => time(b) - time(a))
    .map((r) => ({
      id: r.id,
      fittedAt: r.fittedAt,
      printer: r.printerModel,
      inUse: r === used,
    }));
}

/** The names of the other saved sets that hold a filament of this key. */
export const setsSharing = (f: SetFilament): string[] =>
  allSets()
    .filter(
      (s) =>
        s.id !== activeSet().id &&
        s.filaments.some((x) => fitKey(x) === fitKey(f)),
    )
    .map((s) => s.name);

/**
 * Change which calibrations of one filament count. Every table baked from them is dropped, in every set that holds
 * the filament; the active set gets its kept table of the calibrations now in use back, or is baked.
 */
async function changeFits(
  keys: ReadonlySet<string>,
  change: (s: CalibrationStore) => CalibrationStore,
): Promise<void> {
  const set = activeSet();
  cancelRebake();
  changeCalibrations(change);
  // the user asked for this: it needs no word that colours changed
  toldUpTo = newestFit(set);
  await holdingRefine(async () => {
    for (const s of allSets())
      if (s.filaments.some((f) => keys.has(fitKey(f)))) {
        if (s.id === set.id) await Cal.resetCalibration();
        else await Cal.dropCalibration(calKey(s));
        seedTables.delete(s.id);
        dirtySlots.delete(s.id);
      }
    await applyActive();
  });
}

/** Forget the calibrations of these filaments (they are retired, never deleted); returns what `undoForget` takes back. */
export async function forgetCalibration(
  ...filaments: SetFilament[]
): Promise<Retired[]> {
  const keys = new Set(filaments.map(fitKey));
  const at = new Date().toISOString();
  let entries: Retired[] = [];
  await changeFits(keys, (store) => {
    entries = [];
    return [...keys].reduce((s, k) => {
      const done = forget(s, k, at);
      entries.push(...done.entries);
      return done.store;
    }, store);
  });
  return entries;
}
export const undoForget = (entries: readonly Retired[]): Promise<void> =>
  changeFits(new Set(entries.map((e) => e.key)), (s) => unretire(s, entries));

/** Use this calibration of the filament, also an older, forgotten or set-aside one, or one of another printer. */
export async function useCalibration(
  f: SetFilament,
  record: string,
): Promise<void> {
  const key = fitKey(f);
  const printer = printerKey(activePrinter());
  await changeFits(new Set([key]), (store) => {
    const family = store.records.find((r) => r.id === record)?.family;
    let next = use(store, record, key);
    // what is used on this printer before another printer's goes too, or the choice would not show
    for (;;) {
      const now = lookupFit(next, key, printer, family).record;
      if (!now || now.id === record) return next;
      next = retire(next, now.id, key);
    }
  });
}

/** Whether replacing the filament of `slot` (0-based) by `next` leaves a calibration behind that could go with it. */
export function losesCalibration(slot: number, next: SetFilament): boolean {
  const cur = activeSet();
  const filaments = cur.filaments.map((f, i) => (i === slot ? next : f));
  const lost = droppedCalibration(cur, { ...cur, filaments });
  return (
    !!lost &&
    lost.slot === slot &&
    !lookupFit(
      calibrations(),
      fitKey(next),
      printerKey(activePrinter()),
      setFamily().family,
    ).record
  );
}

/** The edit of `losesCalibration` as the same spool: its calibrations, and the colours in use, stay with it. */
export async function keepSpool(
  slot: number,
  next: SetFilament,
): Promise<void> {
  const cur = activeSet();
  const keys = setKeys(cur).map((k, i) => (i === slot ? fitKey(next) : k));
  const c = Cal.currentCalibration();
  const text =
    c && !derived(c) && holds(c, cur) ? await Cal.storedText() : null;
  changeCalibrations((s) =>
    addAlias(s, fitKey(next), fitKey(cur.filaments[slot])),
  );
  if (text) await keepTable(keys, text);
  await editActiveSet((fs) => fs.map((f, i) => (i === slot ? next : f)));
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
    await recordFit(c.model, undefined, c.roofWeight, ticket, originOf(c.meta));
  if (!(await Cal.applyCalibration(stamped, true, ticket.cal)))
    throw new StaleResultError();
  await keepActiveTable();
  Cal.clearUnmatched();
  notify();
  return true;
}

/**
 * Keep the table of the calibration in effect: a bake from the stored fits need not give it again (filaments held
 * fixed, another method). Not one the browser refused to store.
 */
export async function keepActiveTable(): Promise<void> {
  const set = activeSet();
  const c = Cal.currentCalibration();
  if (!c || derived(c) || !holds(c, set)) return;
  if (!calibrationStatus(set).some((s) => s.calibrated)) return;
  const text = await Cal.storedText();
  if (text) await keepTable(setKeys(set), text, calKey(set));
}

/** What an imported calibration did, for the message the user reads. */
export interface ImportReport {
  /** filaments of the active set the file's fits were recorded for */
  recorded: number;
  /** filaments of the active set that are in the file */
  matched: number;
  /** the file's table was applied as it is (the filaments are the set's, in its order) */
  tableApplied: boolean;
  /** a partial file that does not say which of its filaments were fitted: no fits were recorded from it */
  unknownFits: boolean;
}

const originOf = ({
  fittedAt,
  printer,
  fit,
  model,
}: Cal.CalibrationMeta): FitOrigin => ({
  fittedAt,
  printer: printer ?? P3C_ID,
  source: 'import',
  stamps: { ...(fit ? { fit } : {}), ...(model ? { model } : {}) },
});

/**
 * Use a calibration file for the active set, filament by filament: the fits of the filaments the file shares with the
 * set are recorded under the file's own date and printer (an absent printer is the P3C, not the active one), also for
 * a partial or a plate-v3 file. The file's table is applied as it is only when the set's filaments are the file's in
 * the same order; otherwise the set's table is baked again from the recorded fits.
 */
export const importCalibration = (c: Cal.Calibration): Promise<ImportReport> =>
  holdingRefine(() => importCalibrationInner(c));
async function importCalibrationInner(
  c: Cal.Calibration,
): Promise<ImportReport> {
  const m = matchCalibration(c);
  if (!m.ok) throw new Error(m.reason);
  const set = activeSet();
  if (isOldSet(set) && !m.full)
    throw new Error(
      'This set keeps its pre-baked table: make a copy of it, then load the file there',
    );
  const ticket = captureTicket();
  const keys = identityKeys(c.meta.identity)!;
  const slots = m.pairs.filter(
    (p) => !c.meta.partial || c.meta.calibratedKeys?.includes(keys[p.file]),
  );
  const origin = originOf(c.meta);
  const free = slots.map((p) => p.slot);
  // a table of converted fits (meta.sharedTerms) holds albedos that no card was read for: none is a measurement
  const measured = !c.meta.uncalibrated && c.meta.sharedTerms === undefined;
  if (free.length && measured) {
    if (c.modelV2) {
      const v = c.modelV2;
      const at = (slot: number) =>
        m.pairs.find((p) => p.slot === slot)?.file ?? 0;
      await recordFitV2(
        {
          model: {
            ...v,
            filaments: set.filaments.map((_, i) => v.filaments[at(i)]),
            ...(v.measuredBase
              ? {
                  measuredBase: set.filaments.map(
                    (_, i) => v.measuredBase![at(i)],
                  ),
                }
              : {}),
          },
        },
        free,
        { ...(c.roofWeight ? { roofWeight: c.roofWeight } : {}) },
        ticket,
        origin,
      );
    } else {
      const model = Cal.currentModel();
      const f = c.model;
      for (const p of slots) {
        model.filaments[p.slot] = f.filaments[p.file];
        if (f.measuredBase) {
          model.measuredBase ??= [];
          model.measuredBase[p.slot] = f.measuredBase[p.file];
        }
      }
      Object.assign(model, {
        rback: f.rback,
        ri: f.ri,
        layer: f.layer,
        depth: f.depth,
      });
      await recordFit(model, free, c.roofWeight, ticket, origin);
    }
  }
  const recorded = measured ? free.length : 0;
  const report: ImportReport = {
    recorded,
    matched: m.pairs.length,
    tableApplied: m.full,
    unknownFits: !!c.meta.partial && !c.meta.calibratedKeys,
  };
  // the user asked for this: it needs no word that colours changed
  toldUpTo = newestFit(set);
  // a table that does not hold the fits now in use (a partial file over more calibrations) is not shown
  if (report.tableApplied && !holds(c, set)) report.tableApplied = false;
  if (report.tableApplied) {
    if (!recorded) c = { ...c, meta: { ...c.meta, loaded: true } };
    if (!(await Cal.applyCalibration(c, true, ticket.cal)))
      throw new StaleResultError();
    await keepActiveTable();
  } else {
    // the file's table is for other filaments or fits: the set's own table is composed from the fits and baked again
    await Cal.dropCalibration(calKey(set));
    seedTables.delete(set.id);
    dirtySlots.delete(set.id);
    await applyActive();
  }
  return report;
}

/** Whether the active set is using only the instant linear-mix estimate (no baked table yet). */
export const isQuickTable = (): boolean =>
  Cal.currentCalibration() === null && !onShippedTable();

/** Test hook: back to a fresh setup without touching storage. */
export async function resetSetupForTests(opts: {
  old?: boolean;
} = {}): Promise<void> {
  estimates.reset();
  dropSessionStore();
  toldUpTo = '';
  coloursChanged = 0;
  lastLost = undefined;
  state = known = opts.old
    ? { ...emptySetup(), sets: [legacySet()], setId: LEGACY_SET_ID }
    : emptySetup();
  await applyActive();
}
export { tableMeta };

export const selectSet = (id: string): Promise<void> =>
  setupStep('Change filament set', () => selectSetInner(id));

export const selectPrinter = (id: string): Promise<void> =>
  setupStep('Change printer', () => selectPrinterInner(id));

export const selectModel = (modelId: string): Promise<void> =>
  setupStep('Change printer', () => selectModelInner(modelId));

export const editActiveSet = (
  edit: (filaments: SetFilament[]) => SetFilament[],
): Promise<FilamentSet> =>
  setupStep('Edit filaments', () => editActiveSetInner(edit));

export const setCalibrationOnly = (slot: number, on: boolean): Promise<void> =>
  setupStep(on ? 'Keep for calibration only' : 'Use in mixes', () =>
    setCalibrationOnlyInner(slot, on),
  );

export const setFilamentCount = (n: number): Promise<void> =>
  setupStep('Change filament count', () => setFilamentCountInner(n));

export const saveSet = (
  set: FilamentSet,
  select?: boolean,
  from?: FilamentSet,
): Promise<void> =>
  setupStep('Edit filament set', () => saveSetInner(set, select, from));

export const copySet = (
  src: FilamentSet,
  name?: string,
): Promise<FilamentSet> =>
  setupStep('Copy filament set', () => copySetInner(src, name));

export const renameSet = (id: string, name: string): Promise<void> =>
  setupStep('Rename filament set', () => renameSetInner(id, name));

export const deleteSet = (id: string): Promise<void> =>
  setupStep('Delete filament set', () => deleteSetInner(id));

export const addPrinter = (
  p: PrinterProfile,
  select?: boolean,
): Promise<void> =>
  setupStep('Change printer', () => addPrinterInner(p, select));

export const deletePrinter = (id: string): Promise<void> =>
  setupStep('Delete printer', () => deletePrinterInner(id));

// ---- recalculation (calibration/recalculate.ts) -------------------------------------------------------

/** The calibrations whose optics the active set shows. */
export const recordsInUse = (): CalibrationRecord[] => [
  ...new Set(
    matchSetFits(activeSet(), 'v1').flatMap((m) => (m ? [m.record] : [])),
  ),
];

/** A table of a set as the recalculated calibration gives it, with what it was composed from. */
export interface PlannedTable {
  set: string;
  calibration: Cal.Calibration;
  inputs: string;
}

const inputsUnder = (set: FilamentSet, store: CalibrationStore): string =>
  JSON.stringify([
    set.filaments,
    activePrinter().id,
    composeInputs(set, 'v1', store).slice(0, 3),
  ]);

/**
 * The tables every saved set that shows record `old` needs once `meta` and `filaments` take its place. `fitted` is
 * the fit's own model and table: a set whose calibrated filaments have exactly its optics takes it, as after a new
 * calibration; another is baked from its calibrations. Nothing is stored or shown.
 */
export async function planReplacement(
  old: string,
  meta: FitMeta,
  filaments: FilamentOptics[],
  fitted: {
    keys: string[];
    model: Model;
    table: Cal.Calibration['table'];
    before: number;
    after: number;
    n: number;
  },
  opts: {
    signal?: AbortSignal;
    workers?: number;
    onProgress?: (f: number) => void;
  },
): Promise<PlannedTable[]> {
  const store = replaceRecord(calibrations(), old, meta, filaments).store;
  const uses = (s: FilamentSet) =>
    setFamily(s).family === 'v1' &&
    matchSetFits(s, 'v1').some((m) => m?.record.id === old);
  const affected = allSets().filter(uses);
  const out: PlannedTable[] = [];
  for (const [at, s] of affected.entries()) {
    const matches = matchSetFits(s, 'v1', store);
    const terms = termsOfSet(s, matches);
    if (isMixed(terms)) await prepareConversions(terms.fits);
    const flags = matches.map(Boolean);
    const all = flags.every(Boolean);
    const keys = setKeys(s);
    const same = (a: readonly number[], b: readonly number[]) =>
      a.every((v, i) => v === b[i]);
    const own =
      !isMixed(terms) &&
      JSON.stringify(keys) === JSON.stringify(fitted.keys) &&
      matches.every((m, i) => {
        const f = fitted.model.filaments[i];
        return (
          !m ||
          (same(m.entry.optics.mut, f.mut) && same(m.entry.optics.alb, f.alb))
        );
      });
    let calibration: Cal.Calibration;
    if (own)
      calibration = {
        model: fitted.model,
        table: fitted.table,
        meta: {
          identity: setIdentity(s),
          printer: printerKey(activePrinter()),
          ...(all
            ? {}
            : {
                partial: true,
                calibratedKeys: keys.filter((_, i) => flags[i]),
              }),
          fittedAt: meta.fittedAt,
          before: fitted.before,
          after: fitted.after,
          nObservations: fitted.n,
          ...stamps('fit', 'model'),
        },
        roofWeight: roofWeightOf(s),
      };
    else {
      const [filled, modelOptions] = composeInputs(s, 'v1', store);
      const built = await buildSetTable(filled, {
        maxComponents: activePrinter().maxMixComponents,
        modelOptions,
        uncalibrated: false,
        signal: opts.signal,
        workers: opts.workers,
        onProgress: (done, total) =>
          opts.onProgress?.((at + done / total) / affected.length),
      });
      calibration = {
        model: built.model,
        table: built.table,
        meta: {
          fittedAt: meta.fittedAt,
          identity: setIdentity(s),
          estimateKey: estimateKey(filled, activePrinter()),
          ...stamps('model'),
          ...(all ? {} : { partial: true }),
          ...(isMixed(terms) ? { sharedTerms: termsKey(terms) } : {}),
        },
        roofWeight: roofWeightOf(s),
      };
    }
    out.push({ set: s.id, calibration, inputs: inputsUnder(s, store) });
  }
  return out;
}

/** What `undoReplacement` needs. */
export interface Replacement {
  id: string;
  old: string;
  entries: Retired[];
  /** the stored table of each affected set before, by slot */
  before: { slot: string; text: string | null }[];
}

/** The slot's stored table (null: none) back in place, and the active set made active again. */
async function putTables(tables: Replacement['before']): Promise<void> {
  for (const { slot, text } of tables)
    if (text === null) await Cal.dropCalibration(slot);
    else await Cal.storeSlotText(slot, text);
}

/**
 * Put a recalculated calibration in use, with its tables: the old colours stay until then. Null, and nothing
 * changed, when what it was computed from has changed meanwhile.
 */
export async function applyReplacement(
  old: string,
  meta: FitMeta,
  filaments: FilamentOptics[],
  tables: readonly PlannedTable[],
  /** stores the readings behind the new record, before it is recorded; false: they were not taken */
  readings: () => Promise<boolean>,
): Promise<Replacement | null> {
  await queue.catch(() => undefined);
  const current = () => {
    const store = calibrations();
    const record = store.records.find((r) => r.id === old);
    if (storeUnsaved() || !record || !recordsInUse().some((r) => r.id === old))
      return false;
    const next = replaceRecord(store, old, meta, filaments).store;
    return tables.every((t) => {
      const s = allSets().find((x) => x.id === t.set);
      return !!s && inputsUnder(s, next) === t.inputs;
    });
  };
  if (!current() || !(await readings())) return null;
  return holdingRefine(async () => {
    const before = [];
    for (const t of tables) {
      const set = allSets().find((x) => x.id === t.set)!;
      const slot = calKey(set);
      before.push({ slot, text: await Cal.storedText(slot) });
      // kept before the record counts: a tab that sees the record finds its table
      if (
        !(await keepTable(
          setKeys(set),
          JSON.stringify(Cal.toFile(t.calibration)),
        ))
      )
        return null;
    }
    if (!current()) return null;
    let id = '';
    let entries: Retired[] = [];
    changeCalibrations((s) => {
      const done = replaceRecord(s, old, meta, filaments);
      ({ id, entries } = done);
      return done.store;
    });
    for (const t of tables) {
      const set = allSets().find((x) => x.id === t.set)!;
      await Cal.storeSlotText(
        calKey(set),
        JSON.stringify(Cal.toFile(t.calibration)),
      );
      seedTables.delete(set.id);
      dirtySlots.delete(set.id);
    }
    // the app says itself that colours changed
    toldUpTo = newestFit(activeSet());
    cancelRebake();
    await applyActive();
    return { id, old, entries, before };
  });
}

/** Bring the old calibration and its colours back. `tried` marks it, so that it is not recalculated again. */
export async function undoReplacement(
  done: readonly Replacement[],
  tried: Record<string, string>,
): Promise<void> {
  await queue.catch(() => undefined);
  cancelRebake();
  await holdingRefine(async () => {
    for (const r of [...done].reverse()) {
      changeCalibrations((s) => {
        const next = takeBack(s, r.id, r.entries);
        return { ...next, tried: { ...next.tried, ...tried } };
      });
      await putTables(r.before);
    }
    seedTables.clear();
    dirtySlots.clear();
    toldUpTo = newestFit(activeSet());
    await applyActive();
  });
}

/** The table a set shows, as the base of a new bake of it (its filaments, roles and most filaments per mix). */
export async function tableBase(
  set: FilamentSet,
): Promise<Cal.Calibration['table']> {
  return (
    (allSets().some((s) => s.id === set.id)
      ? (await Cal.loadStored(calKey(set)))?.table
      : undefined) ?? quickTable(set, activePrinter().maxMixComponents)
  );
}
