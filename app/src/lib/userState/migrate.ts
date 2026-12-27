// Pure migration of every legacy storage key into one UserState. It reads the stored texts it is given and never
// writes or deletes anything; a part that cannot be read or mapped is skipped with its reason, never guessed.
import { validSwatch } from '../calibration/cardPlanStore';
import type { RGB } from '../color';
import {
  isUntouchedDefault,
  upgradeSetup,
  usedOldSet,
  withDefault,
} from '../defaultSets';
import {
  LEGACY_SET_ID,
  parseTdSource,
  type FilamentSet,
  type SetFilament,
} from '../filaments';
import { P3C_ID, P3C_PROFILE, isRetiredPrinterId } from '../printers';
import { cardPlanId } from '../calibration/card';
import { readingsOfText, type ReadingsBlock } from '../calibration/readings';
import {
  filamentId,
  sharedV1,
  sharedV2,
  type Library,
  type LibraryEntry,
} from '../calibration/library';
import { loadLightPrefs } from '../viewerLightPrefs';
import { KEYS } from '../state/storage';
import { filamentKey, identityOfLegacy } from './identity';
import {
  calibrationId,
  emptyUserState,
  type CalibrationRecord,
  type CalibrationSource,
  type CorrectionRecord,
  type Filament,
  type FilamentOptics,
  type Loadout,
  type Printer,
  type Problem,
  type UserState,
} from './schema';

/** Stored texts by storage key (localStorage or the IndexedDB `kv` copy); a key with nothing stored is absent. */
export type LegacyTexts = Record<string, string | undefined>;

/** A skipped part that is no loss: it can be computed again. */
export const ESTIMATE_SKIPPED = 'an automatic estimate, not a calibration';

export interface MigrationReport {
  /** what could not be read or mapped, and why */
  skipped: Problem[];
  /** filaments with more than one non-held fit of different optics: stage 2's newest-wins rule picks among them */
  filamentsWithSeveralFits: number;
  counts: Record<string, number>;
}
export interface Migration {
  state: UserState;
  report: MigrationReport;
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const rgbOf = (x: unknown): RGB | undefined =>
  Array.isArray(x) &&
  x.length === 3 &&
  x.every((v) => typeof v === 'number' && Number.isFinite(v))
    ? ([x[0], x[1], x[2]] as RGB)
    : undefined;
const byKey =
  <T>(f: (t: T) => string) =>
  (a: T, b: T) =>
    f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0;
const sourceOf = (s: LibraryEntry['source']): CalibrationSource =>
  s === 'import' ? 'import' : s === 'calibration' ? 'calibration' : 'migrated';

/** Migrate every legacy key. `savedAt` is a parameter so that migrating twice gives the same document. */
export function migrateLegacy(texts: LegacyTexts, savedAt: string): Migration {
  const skipped: Problem[] = [];
  const skip = (where: string, reason: string) =>
    skipped.push({ where, reason });
  const read = (key: string): unknown => {
    const t = texts[key];
    if (t === undefined) return undefined;
    try {
      return JSON.parse(t) as unknown;
    } catch {
      skip(key, 'not valid JSON');
      return undefined;
    }
  };
  const state = emptyUserState(savedAt);

  // ---- setup: printers, sets, active ids
  const stored = read(KEYS.setup);
  const setup =
    stored === undefined || isObj(stored)
      ? (upgradeSetup(
          (stored ?? null) as Record<string, unknown> | null,
          usedOldSet(texts),
        ) ?? undefined)
      : stored;
  const customSets: FilamentSet[] = [];
  let activePrinter: string | undefined;
  let activeSet: string | undefined;
  const printers = new Map<string, Printer>();
  printers.set(
    P3C_ID,
    printerOf(P3C_PROFILE as unknown as Record<string, unknown>)!,
  );
  if (isObj(setup)) {
    (Array.isArray(setup.printers) ? setup.printers : []).forEach((p, i) => {
      if (isObj(p) && isRetiredPrinterId(p.id)) return;
      const r = printerOf(p);
      if (r) printers.set(r.id, r);
      else skip(`${KEYS.setup} printers[${i}]`, 'not a printer profile');
    });
    (Array.isArray(setup.sets) ? setup.sets : []).forEach((s, i) => {
      const r = setOf(s);
      if (r) customSets.push(r);
      else skip(`${KEYS.setup} sets[${i}]`, 'not a filament set');
    });
    if (typeof setup.printerId === 'string')
      activePrinter = isRetiredPrinterId(setup.printerId)
        ? P3C_ID
        : setup.printerId;
    if (typeof setup.setId === 'string') activeSet = setup.setId;
  } else if (setup !== undefined) skip(KEYS.setup, 'not an object');
  const sets = withDefault(customSets);

  // ---- filaments, from every set (the old built-in set is listed first, so its published attributes win)
  const filaments = new Map<string, Filament>();
  const keyOfLegacy = new Map<string, string>(); // legacy library key -> filament key
  const addFilament = (f: SetFilament): string => {
    const key = filamentKey(identityOfLegacy(f));
    const alias = f.hex ? filamentId(f) : undefined;
    const have = filaments.get(key);
    if (have) {
      if (alias && !have.aliases.includes(alias)) have.aliases.push(alias);
    } else {
      const id = identityOfLegacy(f);
      filaments.set(key, {
        key,
        brand: id.brand,
        ...(id.line ? { line: id.line } : {}),
        colour: id.colour,
        material: id.material,
        ...(f.hex ? { hex: f.hex } : {}),
        ...(f.td !== undefined ? { td: f.td } : {}),
        ...(f.td !== undefined && f.tdSource ? { tdSource: f.tdSource } : {}),
        ...(f.td !== undefined && f.tdAtLeast ? { tdAtLeast: true } : {}),
        ...(f.transparency ? { transparency: f.transparency } : {}),
        aliases: alias ? [alias] : [],
      });
    }
    if (alias) keyOfLegacy.set(alias, key);
    // a library written since fits are keyed by identity stores the filament key itself
    keyOfLegacy.set(key, key);
    return key;
  };
  // two brandless filaments of a colour are one identity: the untouched default set adds its attributes last, so
  // that it never stands in for those of a set of the user's
  for (const s of [...sets].sort(
    (a, b) => Number(isUntouchedDefault(a)) - Number(isUntouchedDefault(b)),
  ))
    for (const f of s.filaments) addFilament(f);
  /** a filament key read from storage: the known filament, else one made from the key itself */
  const addKey = (key: string): string => {
    if (!filaments.has(key)) {
      const [brand, line, colour, material] = key.split('|');
      filaments.set(key, {
        key,
        brand,
        ...(line ? { line } : {}),
        colour,
        material,
        aliases: [],
      });
    }
    return key;
  };
  const keyOfEntry = (e: LibraryEntry, set?: FilamentSet): string => {
    const known = keyOfLegacy.get(e.id);
    if (known) return known;
    // a fit whose filament no set holds any more: identity from the entry itself
    const m =
      e.material ??
      set?.filaments.find((f) => filamentId(f) === e.id)?.material;
    const f: SetFilament = {
      slot: 0,
      ...(e.brand ? { brand: e.brand } : {}),
      name: e.name,
      hex: e.hex,
      ...(e.td !== undefined ? { td: e.td } : {}),
      ...(m ? { material: m } : {}),
    };
    return addFilament(f);
  };

  // ---- loadouts
  const loadouts: Loadout[] = sets.map((s) => ({
    id: s.id,
    name: s.name,
    ...(s.id === activeSet && activePrinter
      ? { printerId: activePrinter }
      : {}),
    heads: s.filaments.map((f) => keyOfLegacy.get(filamentId(f)) ?? null),
    ...(s.filaments.some((f) => f.calibrationOnly)
      ? {
          calibrationOnly: s.filaments.flatMap((f, i) =>
            f.calibrationOnly ? [i] : [],
          ),
        }
      : {}),
  }));

  // ---- calibrations: the stored slots (localStorage or IndexedDB), then the library
  const records: CalibrationRecord[] = [];
  const libRaw = read(KEYS.library);
  const lib =
    isObj(libRaw) && isObj(libRaw.entries)
      ? (libRaw as unknown as Library)
      : undefined;
  if (libRaw !== undefined && !lib)
    skip(KEYS.library, 'not a filament library');
  const slotKeys = [
    KEYS.calibration,
    ...Object.keys(texts).filter((k) =>
      k.startsWith(KEYS.calibrationSetPrefix),
    ),
  ];
  for (const k of [...new Set(slotKeys)].sort()) {
    const setId =
      k === KEYS.calibration
        ? LEGACY_SET_ID
        : k.slice(KEYS.calibrationSetPrefix.length);
    const r = slotRecord(k, read(k), setId, addFilament, skip);
    if (r) records.push(r);
  }
  const slotCount = records.length;
  if (lib) {
    for (const [setId, l] of Object.entries(lib.sets ?? {}))
      records.push(
        ...libraryRecords(
          l,
          setId,
          false,
          sets.find((s) => s.id === setId),
          keyOfEntry,
          skip,
        ),
      );
    const q = lib.quarantine;
    if (isObj(q) && isObj(q.entries))
      records.push(
        ...libraryRecords(
          {
            version: 2,
            entries: q.entries as Record<string, LibraryEntry>,
            sharedByFamily:
              q.sharedByFamily ?? (q.shared ? { v1: q.shared } : undefined),
          },
          undefined,
          true,
          undefined,
          keyOfEntry,
          skip,
        ),
      );
    // fits a Reset took out of matching: held, kept in the file
    const h = lib.history;
    if (isObj(h) && isObj(h.entries))
      records.push(
        ...libraryRecords(
          {
            version: 2,
            entries: h.entries as Record<string, LibraryEntry>,
            sharedByFamily:
              h.sharedByFamily ?? (h.shared ? { v1: h.shared } : undefined),
          },
          undefined,
          true,
          undefined,
          keyOfEntry,
          skip,
        ),
      );
    if (Object.keys(lib.entries).length)
      records.push(
        ...libraryRecords(lib, undefined, true, undefined, keyOfEntry, skip),
      );
  }
  // a library group the stored slot of the same set already contains is the same fit: keep the slot record
  const slots = records.slice(0, slotCount);
  const merged = [
    ...slots,
    ...records
      .slice(slotCount)
      .filter(
        (g) =>
          g.held ||
          !slots.some(
            (s) =>
              s.setId === g.setId &&
              s.family === g.family &&
              g.filaments.every((f) =>
                s.filaments.some(
                  (o) =>
                    o.key === f.key && same(o.mut, f.mut) && same(o.alb, f.alb),
                ),
              ),
          ),
      ),
  ];
  const calibrations = new Map<string, CalibrationRecord>();
  for (const r of merged) calibrations.set(r.id, calibrations.get(r.id) ?? r);

  const superseded = attachReadings(
    [...calibrations.values()],
    readingsOfText(texts[KEYS.readings]),
  );

  // ---- corrections
  const corrections = new Map<string, CorrectionRecord>();
  const v2 = read(KEYS.correctionsBySet);
  if (isObj(v2) && isObj(v2.sets)) {
    for (const bucket of Object.values(v2.sets)) {
      if (!isObj(bucket)) continue;
      for (const e of Object.values(bucket)) {
        const c = correctionOf(e, addFilament, addKey);
        if (c) corrections.set(c.id, c);
        else skip(KEYS.correctionsBySet, 'a correction could not be read');
      }
    }
  } else if (v2 !== undefined)
    skip(KEYS.correctionsBySet, 'not a corrections store');
  for (const k of [KEYS.corrections, KEYS.correctionsQuarantine]) {
    const j = read(k);
    if (j === undefined) continue;
    if (!isObj(j) || !isObj(j.observed)) {
      skip(k, 'not a corrections store');
      continue;
    }
    for (const [slotKey, v] of Object.entries(j.observed)) {
      const lin = rgbOf(isObj(v) && 'lin' in v ? v.lin : v);
      if (!lin) {
        skip(k, `correction ${slotKey} has no colour`);
        continue;
      }
      const c: CorrectionRecord = {
        id: `held:${slotKey}`,
        lin,
        slotKey,
        held: true,
      };
      corrections.set(c.id, corrections.get(c.id) ?? c);
    }
  }

  // ---- printed cards, viewer light
  const cards = read(KEYS.printedCards);
  const printedCards = (Array.isArray(cards) ? cards : []).filter((c, i) => {
    const p = isObj(c) && isObj(c.plan) ? c.plan : undefined;
    const ok =
      !!p &&
      typeof c.planId === 'string' &&
      Array.isArray(p.nubs) &&
      Array.isArray(p.strips) &&
      cardPlanId(p as never) === c.planId;
    if (!ok)
      skip(`${KEYS.printedCards}[${i}]`, 'not a card plan of its own id');
    return ok;
  });
  if (cards !== undefined && !Array.isArray(cards))
    skip(KEYS.printedCards, 'not a list');
  const swatches = read(KEYS.printedSwatches);
  const printedSwatches = (Array.isArray(swatches) ? swatches : []).filter(
    (s, i) => {
      const ok = validSwatch(s);
      if (!ok)
        skip(`${KEYS.printedSwatches}[${i}]`, 'not a swatch of its own id');
      return ok;
    },
  );
  if (swatches !== undefined && !Array.isArray(swatches))
    skip(KEYS.printedSwatches, 'not a list');
  const light = texts[KEYS.viewerLight];
  const lightPrefs =
    light === undefined ? undefined : loadLightPrefs({ getItem: () => light });

  const out: UserState = {
    ...state,
    filaments: [...filaments.values()].sort(byKey((f) => f.key)),
    printers: [...printers.values()].sort(byKey((p) => p.id)),
    loadouts,
    calibrations: [...calibrations.values()].sort(
      byKey((c) => c.fittedAt + c.id),
    ),
    ...(corrections.size
      ? { corrections: [...corrections.values()].sort(byKey((c) => c.id)) }
      : {}),
    ...(printedCards.length ? { printedCards } : {}),
    ...(printedSwatches.length ? { printedSwatches } : {}),
    ...(superseded.length ? { supersededReadings: superseded } : {}),
    ...(activePrinter || activeSet
      ? {
          active: {
            ...(activePrinter && printers.has(activePrinter)
              ? { printerId: activePrinter }
              : {}),
            ...(activeSet && sets.some((s) => s.id === activeSet)
              ? { loadoutId: activeSet }
              : {}),
          },
        }
      : {}),
    ...(lightPrefs ? { prefs: { viewerLight: lightPrefs } } : {}),
  };
  return {
    state: out,
    report: {
      skipped,
      filamentsWithSeveralFits: severalFits(out.calibrations),
      counts: {
        filaments: out.filaments.length,
        printers: out.printers.length,
        loadouts: out.loadouts.length,
        calibrations: out.calibrations.length,
        held: out.calibrations.filter((c) => c.held).length,
        corrections: out.corrections?.length ?? 0,
        printedCards: printedCards.length,
        printedSwatches: printedSwatches.length,
      },
    },
  };
}

const same = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Give each block to the one record of its fit: same fit time and printer, holding optics the block recorded.
 * Returns the blocks of fits that no record holds any more.
 */
export function attachReadings(
  records: CalibrationRecord[],
  blocks: ReadingsBlock[],
): ReadingsBlock[] {
  return blocks.filter((b) => {
    // a recalculation keeps the date: the record with all of the block's optics before one that shares some
    const fits = (c: CalibrationRecord, part: 'every' | 'some') =>
      !c.readings &&
      c.family === b.fit.family &&
      c.fittedAt === b.fittedAt &&
      c.printerModel === b.printer &&
      b.fitted[part]((f) =>
        c.filaments.some(
          (o) => o.key === f.key && same(o.mut, f.mut) && same(o.alb, f.alb),
        ),
      );
    const r =
      records.find((c) => b.fitted.length && fits(c, 'every')) ??
      records.find((c) => fits(c, 'some'));
    if (r) r.readings = b;
    return !r;
  });
}

function severalFits(records: CalibrationRecord[]): number {
  const seen = new Map<string, Set<string>>();
  for (const r of records)
    if (!r.held && r.family === 'v1')
      for (const f of r.filaments) {
        const s = seen.get(f.key) ?? new Set();
        s.add(JSON.stringify([f.mut, f.alb]));
        seen.set(f.key, s);
      }
  return [...seen.values()].filter((s) => s.size > 1).length;
}

function printerOf(p: unknown): Printer | undefined {
  if (
    !isObj(p) ||
    typeof p.id !== 'string' ||
    !p.id ||
    typeof p.name !== 'string' ||
    typeof p.physicalSlots !== 'number'
  )
    return undefined;
  return {
    id: p.id,
    name: p.name,
    heads: Math.max(1, Math.floor(p.physicalSlots)),
    ...(typeof p.modelId === 'string' ? { modelId: p.modelId } : {}),
    ...(typeof p.maxMixComponents === 'number'
      ? { maxMixComponents: p.maxMixComponents }
      : {}),
    ...(p.builtin === true ? { builtin: true } : {}),
    ...(isObj(p.template) ? { template: p.template } : {}),
    ...(isObj(p.info) ? { info: p.info } : {}),
  };
}

export function setOf(s: unknown): FilamentSet | undefined {
  if (!isObj(s) || typeof s.name !== 'string' || !Array.isArray(s.filaments))
    return undefined;
  const filaments: SetFilament[] = [];
  for (const [i, f] of s.filaments.entries()) {
    if (!isObj(f) || typeof f.name !== 'string' || typeof f.hex !== 'string')
      return undefined;
    filaments.push({
      slot: typeof f.slot === 'number' ? f.slot : i + 1,
      ...(typeof f.id === 'string' ? { id: f.id } : {}),
      ...(typeof f.brand === 'string' ? { brand: f.brand } : {}),
      name: f.name,
      hex: f.hex,
      ...(typeof f.td === 'number' ? { td: f.td } : {}),
      ...(typeof f.td === 'number' && parseTdSource(f.tdSource)
        ? { tdSource: parseTdSource(f.tdSource) }
        : {}),
      ...(typeof f.td === 'number' && f.tdAtLeast === true
        ? { tdAtLeast: true }
        : {}),
      ...(typeof f.material === 'string' ? { material: f.material } : {}),
      ...(isObj(f.transparency)
        ? { transparency: f.transparency as never }
        : {}),
      ...(f.calibrationOnly === true ? { calibrationOnly: true } : {}),
    });
  }
  return {
    id:
      typeof s.id === 'string' && s.id
        ? s.id
        : `set-${filaments.length}-${s.name}`,
    name: s.name,
    filaments,
  };
}

type Skip = (where: string, reason: string) => void;

/** A stored calibration slot (the CalibrationFile of store.ts) as one record, or null with a skip reason. */
export function slotRecord(
  key: string,
  j: unknown,
  setId: string,
  addFilament: (f: SetFilament) => string,
  skip: Skip,
): CalibrationRecord | null {
  if (j === undefined) return null;
  const where = key;
  if (
    !isObj(j) ||
    j.kind !== 'calibration' ||
    !isObj(j.model) ||
    !isObj(j.table)
  ) {
    skip(where, 'not a calibration');
    return null;
  }
  const m = j.model;
  const mut = Array.isArray(m.mut) ? m.mut.map(rgbOf) : [];
  const alb = Array.isArray(m.albedo) ? m.albedo.map(rgbOf) : [];
  if (
    !mut.length ||
    mut.length !== alb.length ||
    mut.some((x) => !x) ||
    alb.some((x) => !x)
  ) {
    skip(where, 'the model has no readable filaments');
    return null;
  }
  const meta = isObj(j.meta) ? j.meta : {};
  // a table of converted fits holds no measurement of its own: the library has the fits it was baked from
  if (
    meta.uncalibrated === true ||
    j.table.uncalibrated === true ||
    typeof meta.sharedTerms === 'string'
  ) {
    skip(where, ESTIMATE_SKIPPED);
    return null;
  }
  // which filament each slot of the table was made for: the recorded identity, never the position
  let keys: string[] | undefined;
  if (typeof meta.identity === 'string') {
    try {
      const tuples = JSON.parse(meta.identity) as unknown;
      if (
        Array.isArray(tuples) &&
        tuples.length === mut.length &&
        tuples.every((t) => Array.isArray(t) && typeof t[1] === 'string')
      )
        keys = tuples.map((t: unknown[]) =>
          addFilament({
            slot: 0,
            ...(typeof t[0] === 'string' ? { brand: t[0] } : {}),
            name: t[1] as string,
            hex: typeof t[2] === 'string' ? t[2] : '',
            ...(typeof t[4] === 'string' ? { material: t[4] } : {}),
          }),
        );
    } catch {
      /* falls through to held */
    }
  }
  const held = !keys;
  const slotKeys = keys ?? mut.map((_, i) => `?slot|${i + 1}`);
  const v2 = m.family === 'v2';
  const gs = Array.isArray(m.g) ? m.g : [];
  const base = Array.isArray(m.measuredBase) ? m.measuredBase.map(rgbOf) : [];
  const filaments: FilamentOptics[] = slotKeys.map((k, i) => ({
    key: k,
    mut: mut[i]!,
    alb: alb[i]!,
    ...(base[i] ? { base: base[i] } : {}),
    ...(v2 && typeof gs[i] === 'number' ? { g: gs[i] as number } : {}),
  }));
  const {
    mut: _m,
    albedo: _a,
    g: _g,
    measuredBase: _b,
    family: _f,
    note: _n,
    ...shared
  } = m;
  const printerModel =
    typeof meta.printer === 'string' && meta.printer ? meta.printer : P3C_ID;
  const family = v2 ? 'v2' : 'v1';
  const fittedAt =
    typeof meta.fittedAt === 'string'
      ? meta.fittedAt
      : new Date(0).toISOString();
  return {
    id: calibrationId(printerModel, family, filaments),
    fittedAt,
    printerModel,
    family,
    shared,
    filaments,
    source: meta.provenance ? 'import' : 'calibration',
    ...(typeof meta.provenance === 'string'
      ? { provenance: meta.provenance }
      : held
        ? {
            provenance: 'the file does not say which filaments it was made for',
          }
        : {}),
    summary: {
      ...(typeof meta.before === 'number' ? { before: meta.before } : {}),
      ...(typeof meta.after === 'number' ? { after: meta.after } : {}),
      ...(typeof meta.nObservations === 'number'
        ? { nObservations: meta.nObservations }
        : {}),
      ...(meta.partial === true ? { partial: true } : {}),
    },
    ...(typeof j.roofWeight === 'number' ? { roofWeight: j.roofWeight } : {}),
    ...(held ? { held: true as const } : {}),
    setId,
    legacyTable: { order: slotKeys, table: j.table },
  };
}

/** The fits of one library (a set's own, the quarantine or the old shared one), grouped by fit time. */
function libraryRecords(
  lib: Library,
  setId: string | undefined,
  held: boolean,
  set: FilamentSet | undefined,
  keyOfEntry: (e: LibraryEntry, set?: FilamentSet) => string,
  skip: Skip,
): CalibrationRecord[] {
  type Fit = {
    key: string;
    optics: FilamentOptics;
    fittedAt: string;
    source: CalibrationSource;
    printer: string;
    family: 'v1' | 'v2';
    /** terms kept on the entry: they differ from the set's */
    own?: LibraryEntry['shared'];
  };
  const fits: Fit[] = [];
  for (const [id, e] of Object.entries(lib.entries ?? {})) {
    if (!isObj(e) || typeof e.name !== 'string' || !isObj(e.optics)) {
      skip(`library ${setId ?? 'held'} ${id}`, 'not a fit');
      continue;
    }
    const key = keyOfEntry(
      { ...e, id: typeof e.id === 'string' ? e.id : id },
      set,
    );
    const one = (r: {
      optics: { mut: RGB; alb: RGB };
      g?: number;
      base?: RGB;
      fittedAt: string;
      source: LibraryEntry['source'];
      printer?: string;
      family?: 'v1' | 'v2';
      shared?: LibraryEntry['shared'];
    }) => {
      const mut = rgbOf(r.optics.mut);
      const alb = rgbOf(r.optics.alb);
      if (!mut || !alb || typeof r.fittedAt !== 'string')
        return skip(`library ${setId ?? 'held'} ${id}`, 'bad optics');
      fits.push({
        key,
        optics: {
          key,
          mut,
          alb,
          ...(rgbOf(r.base) ? { base: rgbOf(r.base) } : {}),
          ...(typeof r.g === 'number' ? { g: r.g } : {}),
        },
        fittedAt: r.fittedAt,
        source: sourceOf(r.source),
        printer:
          typeof r.printer === 'string' && r.printer ? r.printer : P3C_ID,
        family: r.family === 'v2' ? 'v2' : 'v1',
        ...(r.family !== 'v2' && r.shared ? { own: r.shared } : {}),
      });
    };
    one(e);
    if (isObj(e.other)) one(e.other as never);
  }
  const groups = new Map<string, Fit[]>();
  for (const f of fits) {
    const g = `${f.family}|${f.fittedAt}|${f.printer}|${f.source}${f.own ? `|${JSON.stringify(f.own)}` : ''}`;
    groups.set(g, [...(groups.get(g) ?? []), f]);
  }
  const sharedOf = (family: 'v1' | 'v2') =>
    family === 'v1' ? sharedV1(lib) : sharedV2(lib);
  const newest = (family: 'v1' | 'v2') =>
    [...groups.values()]
      .filter((g) => g[0].family === family)
      .sort(byKey((g) => g[0].fittedAt))
      .at(-1);
  return [...groups.values()].map((g) => {
    const { family, fittedAt, printer, source } = g[0];
    const s = sharedOf(family);
    const exact = s?.fittedAt === fittedAt;
    const carries = !!s && (exact || newest(family) === g);
    const filaments = g.map((x) => x.optics);
    return {
      id: calibrationId(printer, family, filaments),
      fittedAt,
      printerModel: printer,
      family,
      ...(g[0].own
        ? { shared: { ...g[0].own, fittedAt } }
        : carries
          ? { shared: { ...s } }
          : {}),
      filaments,
      source,
      ...(g[0].own
        ? {}
        : carries && !exact
          ? { provenance: `shared terms are those fitted at ${s.fittedAt}` }
          : s && !carries
            ? { provenance: 'the shared terms of this fit were not stored' }
            : {}),
      ...(held ? { held: true as const } : {}),
      ...(setId ? { setId } : {}),
    };
  });
}

/** A v2 correction: its recipe's materials (JSON `[brand, name, hex, td, material]`) become filament keys. */
function correctionOf(
  e: unknown,
  addFilament: (f: SetFilament) => string,
  addKey: (key: string) => string,
): CorrectionRecord | undefined {
  if (!isObj(e) || !Array.isArray(e.parts)) return undefined;
  const lin = rgbOf(e.lin);
  if (!lin) return undefined;
  const parts: { key: string; ratio: number }[] = [];
  for (const p of e.parts) {
    if (!Array.isArray(p) || typeof p[0] !== 'string') return undefined;
    const ratio = Number(p[1]);
    if (!Number.isFinite(ratio)) return undefined;
    let t: unknown;
    try {
      t = JSON.parse(p[0]);
    } catch {
      t = undefined;
    }
    if (Array.isArray(t) && typeof t[1] === 'string') {
      // an identity stored as `[brand, name, hex, td, material]`
      parts.push({
        key: addFilament({
          slot: 0,
          ...(typeof t[0] === 'string' ? { brand: t[0] } : {}),
          name: t[1],
          hex: typeof t[2] === 'string' ? t[2] : '',
          ...(typeof t[4] === 'string' ? { material: t[4] } : {}),
        }),
        ratio,
      });
    } else if (t === undefined && p[0].split('|').length === 4) {
      // a filament key (brand|line|colour|material)
      parts.push({ key: addKey(p[0]), ratio });
    } else return undefined;
  }
  parts.sort((a, b) => (a.key + a.ratio < b.key + b.ratio ? -1 : 1));
  return {
    id: `${parts.map((p) => `${p.key}@${p.ratio}`).join('+')}`,
    lin,
    parts,
  };
}
