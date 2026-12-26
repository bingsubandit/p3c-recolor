// The user-state file: export of everything the site remembers, and the import that merges a file into this device.
// One file for the whole site (Maia, Dec 21); nothing is sent anywhere and nothing is automatic beyond local storage.
// Import never changes what is here without asking: an item that exists with other content is a conflict, listed
// before anything is written, and kept unless the user chooses the file's version.
import { BUILD_ID } from '../buildId';
import * as Cal from '../calibration/store';
import {
  fitsForWrite,
  loadLibrary,
  lookupOptics,
  putOptics,
  saveLibrary,
  replaceSharedV1,
  setSharedV2,
  sharedV1,
  sharedV2,
  type Library,
  type LibraryEntry,
  type SharedTerms,
  type SharedTermsV2,
} from '../calibration/library';
import {
  MAX_RECORDS,
  printedCards,
  printedSwatches,
} from '../calibration/cardPlanStore';
import { addReadings } from '../calibration/readings';
import * as Corr from '../corrections';
import {
  isUntouchedDefault,
  LEGACY_KEYS_OF_SPOOLS,
  SETUP_VERSION,
  upgradeSetup,
  usedOldSet,
} from '../defaultSets';
import {
  BUILTIN_SET,
  DEFAULT_SET_ID,
  GENERIC_SET,
  LEGACY_SET_ID,
  type FilamentSet,
  type SetFilament,
} from '../filaments';
import { P3C_ID } from '../printers';
import { SET_CAL_PREFIX, allSets, restoreSetup, setIdentity } from '../sets';
import { KEYS, lsReadJSON, lsWriteJSON } from '../state/storage';
import {
  BUILTIN_IDENTITIES,
  LEGACY_MATERIAL,
  filamentKey,
  identityOfLegacy,
} from './identity';
import {
  parseUserState,
  type CalibrationRecord,
  type Filament,
  type Loadout,
  type Printer,
  type UserState,
} from './schema';
import { ESTIMATE_SKIPPED } from './migrate';
import { buildUserStateFromLegacy } from './store';

export const USER_STATE_FILE = 'p3c_recolor_my_setup.json';

/** The whole user state as file text: printers, filaments, loadouts, calibrations (with their tables), corrections. */
export async function exportUserStateText(now = new Date()): Promise<string> {
  const { state } = await buildUserStateFromLegacy(now);
  return JSON.stringify({ ...state, appBuild: BUILD_ID });
}

/** How many stored records a saved file leaves out because they cannot be read. */
export async function unreadRecords(): Promise<number> {
  const { report } = await buildUserStateFromLegacy();
  return report.skipped.filter((p) => p.reason !== ESTIMATE_SKIPPED).length;
}

/** Read a file's text as a user state; throws a message the user can read. */
export function readUserStateFile(text: string): UserState {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('The file is not valid JSON.');
  }
  const { state } = parseUserState(j);
  if (!state) {
    const kind = (j as { kind?: unknown } | null)?.kind;
    throw new Error(
      kind === 'user-state'
        ? 'File from a newer version. Reload and try again.'
        : 'Not a setup file.',
    );
  }
  return state;
}

// ---- plan ---------------------------------------------------------------------------------------------------

export interface ImportConflict {
  kind: 'printer' | 'loadout' | 'correction';
  id: string;
  name: string;
}
export interface ImportPlan {
  state: UserState;
  added: {
    filaments: number;
    printers: number;
    loadouts: number;
    calibrations: number;
    corrections: number;
    printedCards: number;
    printedSwatches: number;
  };
  /** items of the file that are on this device already, with the same content */
  present: number;
  conflicts: ImportConflict[];
  /** things the user should know that are not conflicts (filament colours kept, items that cannot be restored) */
  notes: string[];
}

const canon = (x: unknown): string =>
  JSON.stringify(x, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : v,
  );

const headKeys = (s: { filaments: readonly SetFilament[] }): string[] =>
  s.filaments.map((f) => filamentKey(identityOfLegacy(f)));

const untouched = (l: Loadout): boolean =>
  l.id === DEFAULT_SET_ID &&
  l.name === GENERIC_SET.name &&
  !l.calibrationOnly?.length &&
  canon(l.heads) === canon(headKeys(GENERIC_SET));

/** The filament keys something of the user's holds: a set other than the default as it came, or a calibration. */
const ownKeys = (s: UserState): Set<string> =>
  new Set([
    ...s.loadouts
      .filter((l) => !untouched(l))
      .flatMap((l) => l.heads.filter((h): h is string => !!h)),
    ...s.calibrations.flatMap((r) => r.filaments.map((f) => f.key)),
  ]);

/**
 * A file of an earlier version lists the set that was built into the app, used or not. It is read as a set of the
 * user's when the file shows use of it (`usedOldSet`'s signs), and left out when it does not.
 */
function upgradeFile(state: UserState): UserState {
  const old = state.loadouts.find(
    (l) => l.id === LEGACY_SET_ID && l.name === BUILTIN_SET.name,
  );
  if (!old) return state;
  const spool = (k: string | null) => !!k && LEGACY_KEYS_OF_SPOOLS.includes(k);
  const used =
    state.active?.loadoutId === LEGACY_SET_ID ||
    state.calibrations.some(
      (r) => r.setId === LEGACY_SET_ID || r.filaments.some((f) => spool(f.key)),
    ) ||
    !!state.corrections?.some(
      (c) => c.held || c.parts?.some((p) => spool(p.key)),
    ) ||
    !!state.printedCards?.length ||
    !!state.printedSwatches?.length ||
    state.loadouts.some((l) => l !== old && l.heads.some(spool));
  return {
    ...state,
    loadouts: state.loadouts.flatMap((l) =>
      l !== old ? [l] : used ? [{ ...l, name: GENERIC_SET.name }] : [],
    ),
  };
}
const isBuiltinPrinter = (p: Printer): boolean =>
  p.id === P3C_ID || p.builtin === true;

/** What importing a file would do on this device, computed without writing anything. */
export async function planImport(file: UserState): Promise<ImportPlan> {
  const incoming = upgradeFile(file);
  const { state: cur } = await buildUserStateFromLegacy();
  const plan: ImportPlan = {
    state: incoming,
    added: {
      filaments: 0,
      printers: 0,
      loadouts: 0,
      calibrations: 0,
      corrections: 0,
      printedCards: 0,
      printedSwatches: 0,
    },
    present: 0,
    conflicts: [],
    notes: [],
  };
  const have = <T>(xs: readonly T[] | undefined, id: (t: T) => string) =>
    new Map((xs ?? []).map((x) => [id(x), x]));

  const own = ownKeys(cur);
  const curFil = have(cur.filaments, (f) => f.key);
  let attrs = 0;
  for (const f of incoming.filaments) {
    const c = curFil.get(f.key);
    if (!c) plan.added.filaments++;
    else if (
      own.has(f.key) &&
      ((f.hex ?? null) !== (c.hex ?? null) || (f.td ?? null) !== (c.td ?? null))
    )
      attrs++;
  }
  if (attrs)
    plan.notes.push(
      `${attrs} filament${attrs === 1 ? ' has' : 's have'} a different colour or TD in the file; the ones on this device are kept.`,
    );

  const curPrinters = have(cur.printers, (p) => p.id);
  for (const p of incoming.printers) {
    if (isBuiltinPrinter(p)) continue;
    const c = curPrinters.get(p.id);
    if (!c) plan.added.printers++;
    else if (canon(c) === canon(p)) plan.present++;
    else plan.conflicts.push({ kind: 'printer', id: p.id, name: p.name });
  }
  const curLoadouts = have(cur.loadouts, (l) => l.id);
  for (const l of incoming.loadouts) {
    if (untouched(l)) continue;
    const c = curLoadouts.get(l.id);
    // the default set as it came is nothing of this device's: the file's simply takes its place
    if (!c || (untouched(c) && canon(c) !== canon(l))) plan.added.loadouts++;
    else if (
      canon([c.name, c.heads, c.calibrationOnly ?? []]) ===
      canon([l.name, l.heads, l.calibrationOnly ?? []])
    )
      plan.present++;
    else plan.conflicts.push({ kind: 'loadout', id: l.id, name: l.name });
  }
  const curCal = have(cur.calibrations, (c) => c.id);
  let unplaced = 0;
  for (const r of incoming.calibrations) {
    if (curCal.has(r.id)) plan.present++;
    else if (r.filaments.some((f) => f.key.startsWith('?slot|'))) unplaced++;
    else plan.added.calibrations++;
  }
  if (unplaced)
    plan.notes.push(
      `${unplaced} calibration${unplaced === 1 ? ' does' : 's do'} not say which filaments ${unplaced === 1 ? 'it was' : 'they were'} made for and cannot be restored.`,
    );
  const curCorr = have(cur.corrections, (c) => c.id);
  for (const c of incoming.corrections ?? []) {
    const k = curCorr.get(c.id);
    if (!k) plan.added.corrections++;
    else if (canon(k.lin) === canon(c.lin)) plan.present++;
    else
      plan.conflicts.push({
        kind: 'correction',
        id: c.id,
        name: 'a colour you corrected by eye',
      });
  }
  const curCards = new Set((cur.printedCards ?? []).map((c) => c.planId));
  for (const c of incoming.printedCards ?? []) {
    if (curCards.has(c.planId)) plan.present++;
    else plan.added.printedCards++;
  }
  const curSwatches = new Set((cur.printedSwatches ?? []).map((s) => s.id));
  for (const s of incoming.printedSwatches ?? []) {
    if (curSwatches.has(s.id)) plan.present++;
    else plan.added.printedSwatches++;
  }
  return plan;
}

/** One plain-language line per kind of change, for the message after an import and for the question before it. */
export function describeAdded(a: ImportPlan['added']): string {
  const parts = [
    a.printers && `${a.printers} printer${a.printers === 1 ? '' : 's'}`,
    a.loadouts && `${a.loadouts} filament set${a.loadouts === 1 ? '' : 's'}`,
    a.calibrations &&
      `${a.calibrations} calibration${a.calibrations === 1 ? '' : 's'}`,
    a.corrections &&
      `${a.corrections} colour correction${a.corrections === 1 ? '' : 's'}`,
    a.printedCards &&
      `${a.printedCards} printed card${a.printedCards === 1 ? '' : 's'}`,
    a.printedSwatches &&
      `${a.printedSwatches} printed swatch${a.printedSwatches === 1 ? '' : 'es'}`,
  ].filter((x): x is string => !!x);
  return parts.length ? parts.join(', ') : 'nothing new';
}

// ---- apply --------------------------------------------------------------------------------------------------

const time = (iso: string | undefined): number => {
  const t = Date.parse(iso ?? '');
  return Number.isFinite(t) ? t : -Infinity;
};

/** The library's view of a filament of the file: its name as the legacy set knew it (the shipped five keep theirs). */
function setFilamentOf(
  key: string,
  filaments: ReadonlyMap<string, Filament>,
): SetFilament | undefined {
  const f = filaments.get(key);
  if (!f) return undefined;
  const builtin = BUILTIN_IDENTITIES.find((b) => filamentKey(b) === key);
  return {
    slot: 0,
    ...(f.brand ? { brand: f.brand } : {}),
    name: builtin?.legacyName ?? f.colour,
    hex: f.hex ?? '#808080',
    ...(f.td !== undefined ? { td: f.td } : {}),
    ...(f.td !== undefined && f.tdSource ? { tdSource: f.tdSource } : {}),
    ...(f.td !== undefined && f.tdAtLeast ? { tdAtLeast: true } : {}),
    // PLA is what a filament without a material means (identity.ts), so it is not written back
    ...(f.material && f.material !== LEGACY_MATERIAL
      ? { material: f.material }
      : {}),
    ...(f.transparency ? { transparency: f.transparency } : {}),
  };
}

const num = (x: unknown): x is number =>
  typeof x === 'number' && Number.isFinite(x);

function sharedV1Of(r: CalibrationRecord): SharedTerms | undefined {
  const s = r.shared as Partial<SharedTerms> | undefined;
  if (!s || !num(s.rback) || !num(s.ri) || !num(s.layer) || !num(s.depth))
    return undefined;
  const roofWeight = s.roofWeight ?? r.roofWeight;
  return {
    rback: s.rback,
    ri: s.ri,
    layer: s.layer,
    depth: s.depth,
    fittedAt: typeof s.fittedAt === 'string' ? s.fittedAt : r.fittedAt,
    ...(roofWeight ? { roofWeight } : {}),
  };
}
function sharedV2Of(r: CalibrationRecord): SharedTermsV2 | undefined {
  const s = r.shared as Partial<SharedTermsV2> | undefined;
  if (
    !s ||
    !num(s.ri) ||
    !num(s.layer) ||
    !num(s.depth) ||
    !s.interior ||
    !s.blackModel
  )
    return undefined;
  return {
    ri: s.ri,
    interior: s.interior,
    blackModel: s.blackModel,
    ...(s.black ? { black: s.black } : {}),
    layer: s.layer,
    depth: s.depth,
    fittedAt: typeof s.fittedAt === 'string' ? s.fittedAt : r.fittedAt,
    plate: s.plate ?? 'v3',
    photos: Array.isArray(s.photos) ? s.photos : [],
    ...((s.roofWeight ?? r.roofWeight)
      ? { roofWeight: s.roofWeight ?? r.roofWeight }
      : {}),
    ...(s.deposit !== undefined ? { deposit: s.deposit } : {}),
  };
}

/** Put the fits of one record into the library (a set's container, or the held ones). Returns whether anything was written. */
function recordIntoLibrary(
  lib: Library,
  r: CalibrationRecord,
  filaments: ReadonlyMap<string, Filament>,
): boolean {
  let wrote = false;
  if (r.held) {
    const q = (lib.quarantine ??= { entries: {} });
    for (const fo of r.filaments) {
      const f = setFilamentOf(fo.key, filaments);
      if (!f) continue;
      const k = `${fo.key}|${r.family}`;
      if (q.entries[k]) continue;
      const e: LibraryEntry = {
        id: fo.key,
        ...(f.brand ? { brand: f.brand } : {}),
        name: f.name,
        ...(f.material ? { material: f.material } : {}),
        hex: f.hex,
        ...(f.td !== undefined ? { td: f.td } : {}),
        optics: { mut: fo.mut, alb: fo.alb },
        ...(fo.base ? { base: fo.base } : {}),
        fittedAt: r.fittedAt,
        source: r.source,
        printer: r.printerModel,
        family: r.family,
        ...(fo.g !== undefined ? { g: fo.g } : {}),
      };
      q.entries[k] = e;
      wrote = true;
    }
    const sh = r.family === 'v1' ? sharedV1Of(r) : sharedV2Of(r);
    if (sh && wrote)
      q.sharedByFamily = { ...q.sharedByFamily, [r.family]: sh } as never;
    return wrote;
  }
  const container = fitsForWrite(lib, r.setId ?? 'imported');
  const written = new Set<LibraryEntry>();
  for (const fo of r.filaments) {
    const f = setFilamentOf(fo.key, filaments);
    if (!f) continue;
    const old = lookupOptics(f, container, r.family);
    if (old && time(old.fittedAt) >= time(r.fittedAt)) continue;
    written.add(
      putOptics(container, f, {
        optics: { mut: fo.mut, alb: fo.alb },
        ...(fo.base ? { base: fo.base } : {}),
        fittedAt: r.fittedAt,
        source: r.source,
        printer: r.printerModel,
        family: r.family,
        ...(fo.g !== undefined ? { g: fo.g } : {}),
        setId: r.setId ?? 'imported',
      }),
    );
    wrote = true;
  }
  if (wrote && r.family === 'v1') {
    const sh = sharedV1Of(r);
    const own = sharedV1(container);
    if (sh && (!own || time(own.fittedAt) <= time(sh.fittedAt)))
      replaceSharedV1(container, sh, written);
    else if (sh) {
      // an older record: its fits keep their own terms where the set's differ
      const { rback, ri, layer, depth } = sh;
      if (
        own!.rback !== rback ||
        own!.ri !== ri ||
        own!.layer !== layer ||
        own!.depth !== depth
      )
        for (const e of written) e.shared = { rback, ri, layer, depth };
    }
  } else if (wrote) {
    const sh = sharedV2Of(r);
    const own = sharedV2(container);
    if (sh && (!own || time(own.fittedAt) <= time(sh.fittedAt)))
      setSharedV2(container, sh);
  }
  return wrote;
}

/** The calibration slot a record's table came from, written back when that slot is empty and the filaments agree. */
async function restoreSlot(
  r: CalibrationRecord,
  headKeys: readonly string[] | undefined,
  set: Parameters<typeof setIdentity>[0],
): Promise<boolean> {
  const t = r.legacyTable;
  if (!t || r.held || !r.setId || !headKeys) return false;
  if (canon(headKeys) !== canon(t.order)) return false;
  const key =
    r.setId === LEGACY_SET_ID ? Cal.STORAGE_KEY : SET_CAL_PREFIX + r.setId;
  if (await Cal.loadStored(key)) return false;
  const bases = r.filaments.map((f) => f.base);
  const model = {
    ...(r.shared ?? {}),
    mut: r.filaments.map((f) => f.mut),
    albedo: r.filaments.map((f) => f.alb),
    ...(bases.every(Boolean) ? { measuredBase: bases } : {}),
    ...(r.family === 'v2'
      ? { family: 'v2', g: r.filaments.map((f) => f.g ?? 0) }
      : {}),
  };
  const s = r.summary ?? {};
  const file = {
    app: 'p3c-recolor',
    kind: 'calibration',
    version: r.family === 'v2' ? 2 : 1,
    meta: {
      fittedAt: r.fittedAt,
      printer: r.printerModel,
      identity: setIdentity(set),
      ...(s.before !== undefined ? { before: s.before } : {}),
      ...(s.after !== undefined ? { after: s.after } : {}),
      ...(s.nObservations !== undefined
        ? { nObservations: s.nObservations }
        : {}),
      ...(s.partial ? { partial: true } : {}),
      ...(r.provenance ? { provenance: r.provenance } : {}),
    },
    model,
    table: t.table,
    ...(r.roofWeight ? { roofWeight: r.roofWeight } : {}),
  };
  const text = JSON.stringify(file);
  try {
    Cal.parseCalibration(text);
  } catch {
    return false;
  }
  await Cal.storeSlotText(key, text);
  return true;
}

const profileOf = (p: Printer): Record<string, unknown> => ({
  id: p.id,
  name: p.name,
  physicalSlots: p.heads,
  maxMixComponents: p.maxMixComponents ?? 3,
  ...(p.modelId ? { modelId: p.modelId } : {}),
  ...(p.template ? { template: p.template } : {}),
  ...(p.info ? { info: p.info } : {}),
});

/**
 * Write the file's content into this device's stores and report what happened. Conflicting items keep this device's
 * version unless `replace`. The caller reloads the setup afterwards (`Sets.restoreSetup`, `Corr.loadPersisted`).
 */
export async function applyImport(
  plan: ImportPlan,
  replace: boolean,
): Promise<string> {
  const inc = plan.state;
  const { state: cur } = await buildUserStateFromLegacy();
  const skipped = new Set(
    replace ? [] : plan.conflicts.map((c) => `${c.kind}:${c.id}`),
  );
  const own = ownKeys(cur);
  const filaments = new Map<string, Filament>([
    ...inc.filaments.map((f) => [f.key, f] as const),
    // this device's attributes win, except those only the default set as it came has
    ...cur.filaments
      .filter(
        (f) => own.has(f.key) || !inc.filaments.some((x) => x.key === f.key),
      )
      .map((f) => [f.key, f] as const),
  ]);

  // ---- printers and filament sets (the setup key)
  type StoredSets = {
    printers?: Record<string, unknown>[];
    sets?: { id: string; name: string; filaments: SetFilament[] }[];
    printerId?: string;
    setId?: string;
  };
  const raw_ = lsReadJSON(KEYS.setup) as StoredSets | null;
  const stored = raw_
    ? (upgradeSetup(raw_, usedOldSet({})) as StoredSets)
    : null;
  const setup = {
    printers: [...(stored?.printers ?? [])],
    // nothing stored: the sets this device shows
    sets: [...(stored?.sets ?? allSets())],
    printerId: stored?.printerId,
    setId: stored?.setId,
  };
  let added = 0;
  const put = <T extends { id: string }>(xs: T[], x: T) => {
    const i = xs.findIndex((y) => y.id === x.id);
    if (i < 0) xs.push(x);
    else xs[i] = x;
  };
  for (const p of inc.printers) {
    if (isBuiltinPrinter(p) || skipped.has(`printer:${p.id}`)) continue;
    put(setup.printers as { id: string }[], profileOf(p) as { id: string });
  }
  for (const l of inc.loadouts) {
    if (untouched(l) || skipped.has(`loadout:${l.id}`)) continue;
    const fs = l.heads.map((h) =>
      h ? setFilamentOf(h, filaments) : undefined,
    );
    if (fs.some((f) => !f)) continue;
    put(setup.sets, {
      id: l.id,
      name: l.name,
      filaments: fs.map((f, i) => ({
        ...f!,
        // the file keeps no short labels; the old built-in set had its own
        ...(l.id === LEGACY_SET_ID && l.heads[i] === LEGACY_KEYS_OF_SPOOLS[i]
          ? { abbr: BUILTIN_SET.filaments[i].abbr }
          : {}),
        slot: i + 1,
        ...(l.calibrationOnly?.includes(i) ? { calibrationOnly: true } : {}),
      })),
    });
    added++;
  }
  // the old built-in set takes the place of a default set nobody has touched
  if (
    inc.loadouts.some((l) => l.id === LEGACY_SET_ID) &&
    setup.sets.some((s) => s.id === LEGACY_SET_ID)
  ) {
    const i = setup.sets.findIndex((s) => isUntouchedDefault(s as FilamentSet));
    if (i >= 0) {
      setup.sets.splice(i, 1);
      if (!setup.setId || setup.setId === DEFAULT_SET_ID)
        setup.setId = LEGACY_SET_ID;
    }
  }
  // a device with no setup of its own takes the file's active printer and set
  if (!stored && inc.active) {
    if (inc.active.printerId) setup.printerId = inc.active.printerId;
    if (inc.active.loadoutId) setup.setId = inc.active.loadoutId;
  }
  if (stored || setup.printers.length || added)
    lsWriteJSON(KEYS.setup, { ...setup, v: SETUP_VERSION });

  // ---- calibrations: fits into the library, tables into their slots
  const heads = new Map<string, readonly string[]>();
  for (const l of [...cur.loadouts, ...inc.loadouts])
    if (l.heads.every((h): h is string => !!h)) heads.set(l.id, l.heads);
  heads.set(LEGACY_SET_ID, headKeys(BUILTIN_SET));
  const curCal = new Set(cur.calibrations.map((c) => c.id));
  const incoming = inc.calibrations.filter(
    (r) =>
      !curCal.has(r.id) && !r.filaments.some((f) => f.key.startsWith('?slot|')),
  );
  // the library is read and written without a wait between, so fits another tab saves are not lost
  const lib = loadLibrary();
  let fits = 0;
  let tables = 0;
  for (const r of incoming) if (recordIntoLibrary(lib, r, filaments)) fits++;
  if (fits) saveLibrary(lib);
  for (const r of incoming) {
    // the old spools' slot can be filled whether or not their set is listed
    const sets = [...setup.sets, BUILTIN_SET] as {
      id: string;
      filaments: SetFilament[];
    }[];
    const set = r.setId ? sets.find((s) => s.id === r.setId) : undefined;
    if (set && (await restoreSlot(r, heads.get(set.id), set as never)))
      tables++;
  }
  // readings are matched to their record by fit time and optics, so they are added whichever version was kept
  await addReadings([
    ...inc.calibrations.flatMap((r) => r.readings ?? []),
    ...(inc.supersededReadings ?? []),
  ]);

  // ---- corrections
  let corrections = 0;
  const raw = lsReadJSON(KEYS.correctionsBySet) as {
    sets?: Record<string, Record<string, { lin: unknown; parts: unknown }>>;
  } | null;
  const buckets = raw?.sets ?? {};
  const curCorr = new Map((cur.corrections ?? []).map((c) => [c.id, c]));
  for (const c of inc.corrections ?? []) {
    if (c.held || !c.parts || skipped.has(`correction:${c.id}`)) continue;
    const old = curCorr.get(c.id);
    if (old && canon(old.lin) === canon(c.lin)) continue;
    const parts = c.parts
      .map((p) => [p.key, p.ratio.toFixed(4)] as [string, string])
      .sort((x, y) => (x[0] + x[1] < y[0] + y[1] ? -1 : 1));
    for (const h of heads.values()) {
      if (!parts.every(([k]) => h.includes(k))) continue;
      const b = JSON.stringify([...h].sort());
      (buckets[b] ??= {})[JSON.stringify(parts)] = { lin: c.lin, parts };
      corrections++;
    }
  }
  if (corrections)
    lsWriteJSON(KEYS.correctionsBySet, { version: 2, sets: buckets });
  const held = (inc.corrections ?? []).filter((c) => c.held && c.slotKey);
  if (held.length) {
    const q = (lsReadJSON(KEYS.correctionsQuarantine) as {
      observed?: Record<string, unknown>;
    } | null) ?? { observed: {} };
    const observed = { ...q.observed };
    for (const c of held) observed[c.slotKey!] ??= c.lin;
    lsWriteJSON(KEYS.correctionsQuarantine, { version: 1, observed });
  }

  // ---- printed cards, viewer light
  const known = new Set(printedCards().map((c) => c.planId));
  const more = (inc.printedCards ?? []).filter((c) => !known.has(c.planId));
  if (more.length)
    lsWriteJSON(
      KEYS.printedCards,
      [...printedCards(), ...more].slice(0, MAX_RECORDS),
    );
  const haveSwatches = new Set(printedSwatches().map((s) => s.id));
  const moreSwatches = (inc.printedSwatches ?? []).filter(
    (s) => !haveSwatches.has(s.id),
  );
  if (moreSwatches.length)
    lsWriteJSON(
      KEYS.printedSwatches,
      [...printedSwatches(), ...moreSwatches].slice(0, MAX_RECORDS),
    );
  if (inc.prefs?.viewerLight && !lsReadJSON(KEYS.viewerLight))
    lsWriteJSON(KEYS.viewerLight, inc.prefs.viewerLight);

  Corr.loadPersisted();
  await restoreSetup();
  const lines = [`Setup loaded: ${describeAdded(plan.added)} added.`];
  if (tables)
    lines.push(`${tables} colour table${tables === 1 ? '' : 's'} restored.`);
  if (plan.conflicts.length)
    lines.push(
      replace
        ? `${plan.conflicts.length} item${plan.conflicts.length === 1 ? '' : 's'} replaced from the file.`
        : `${plan.conflicts.length} item${plan.conflicts.length === 1 ? '' : 's'} differing from the file kept.`,
    );
  return lines.join(' ');
}
