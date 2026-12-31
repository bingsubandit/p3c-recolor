// The unified user state (`p3c-recolor.user-state.v1`): everything the site remembers about the user's printers,
// filaments and calibrations in one document, the same shape in storage and in an exported file.
import { P3C_ID, isRetiredPrinterId } from '../printers';
import type { RGB } from '../color';
import { cardPlanId, hash53 } from '../calibration/card';
import {
  validSwatch,
  type PrintedCard,
  type PrintedSwatch,
} from '../calibration/cardPlanStore';
import { parseFilePicture, type FilePicture } from '../calibration/pictureFile';
import {
  parseSwatchReading,
  type SwatchReading,
} from '../calibration/swatchRecord';
import { parseReadings, type ReadingsBlock } from '../calibration/readings';
import {
  parseTdSource,
  type FilamentTransparency,
  type TdSource,
} from '../filaments';

export const USER_STATE_VERSION = 1;

export interface Filament {
  /** `filamentKey` of its identity */
  key: string;
  brand: string;
  line?: string;
  colour: string;
  material: string;
  /** attributes, not identity */
  hex?: string;
  td?: number;
  /** where `td` came from; display only */
  tdSource?: TdSource;
  /** `td` is the top of a database's scale, so the real value is at least this; display only */
  tdAtLeast?: boolean;
  transparency?: FilamentTransparency;
  /** every legacy key seen for it (library keys, `id:` forms, old set identities), for lookups */
  aliases: string[];
}

export interface Printer {
  id: string;
  /** catalogue model id */
  modelId?: string;
  name: string;
  heads: number;
  maxMixComponents?: number;
  builtin?: boolean;
  /** uploaded project template and what was read from it, as the setup stored them */
  template?: Record<string, unknown>;
  info?: Record<string, unknown>;
}

export interface Loadout {
  id: string;
  name: string;
  /** printer it was made for; absent when the legacy set had none */
  printerId?: string;
  /** filament keys in head order; null = an empty head */
  heads: (string | null)[];
  /** indexes into `heads` of the filaments kept for calibration only; absent: none */
  calibrationOnly?: number[];
  createdAt?: string;
  lastUsedAt?: string;
}

export interface FilamentOptics {
  key: string;
  mut: RGB;
  alb: RGB;
  base?: RGB;
  /** Henyey-Greenstein asymmetry (v2) */
  g?: number;
  /**
   * Not fitted: the estimate the record's fit held this filament at (black and white of the `lmmap` fit). It counts
   * only beside that record's fitted filaments (calibration/records.ts `lookupSetFits`).
   */
  asReference?: true;
}

export type CalibrationSource = 'calibration' | 'import' | 'migrated';

export interface CalibrationRecord {
  /** hash of the content (printer model, family, optics): the same fit is the same record */
  id: string;
  fittedAt: string;
  /** catalogue model id of the printer it was fitted on (P3C when the legacy data recorded none) */
  printerModel: string;
  process?: Record<string, unknown>;
  family: 'v1' | 'v2';
  /** the record this one was recalculated from (calibration/recalculate.ts): same pictures, newer methods */
  replaces?: string;
  /** versions of the fit method and the light model (calibration/stages.ts); absent = 1 */
  fit?: number;
  model?: number;
  /** shared terms of the fit (v1: rback, ri, layer, depth; v2: its own set); absent when not stored */
  shared?: Record<string, unknown>;
  filaments: FilamentOptics[];
  /** filaments held fixed that the fit depended on */
  conditionedOn?: { key: string; calibrationId?: string }[];
  source: CalibrationSource;
  provenance?: string;
  cardPlanId?: string;
  summary?: {
    before?: number;
    after?: number;
    nObservations?: number;
    partial?: boolean;
  };
  roofWeight?: number;
  /** out of matching until the user attaches it */
  held?: true;
  /** what this fit was fitted to; absent = no readings. Not part of the record's identity */
  readings?: ReadingsBlock;
}

export interface CorrectionRecord {
  id: string;
  lin: RGB;
  /** the materials and ratios of the recipe */
  parts: { key: string; ratio: number }[];
}

export interface UserState {
  app: 'p3c-recolor';
  kind: 'user-state';
  version: 1;
  savedAt: string;
  appBuild?: string;
  filaments: Filament[];
  printers: Printer[];
  loadouts: Loadout[];
  calibrations: CalibrationRecord[];
  /** filaments forgotten from a record (calibration/records.ts) */
  retired?: {
    record: string;
    key: string;
    at: string;
    held?: true;
    forgot?: true;
  }[];
  /** baked tables that came with calibrations: the stored calibration text, verbatim, and its filament order */
  tables?: { order: string[]; text: string }[];
  /** filament key -> earlier keys of the same spool (calibration/records.ts) */
  aliases?: Record<string, string[]>;
  corrections?: CorrectionRecord[];
  printedCards?: PrintedCard[];
  printedSwatches?: PrintedSwatch[];
  /** readings of fits that no record holds any more (fitted again since), kept for a later pooled fit */
  supersededReadings?: ReadingsBlock[];
  /** what corrections read from swatch photos were read from (calibration/swatchPhotos.ts) */
  swatchReadings?: SwatchReading[];
  /** of an exported file: the small card pictures of the calibrations in use and of the swatch readings */
  pictures?: FilePicture[];
  active?: { printerId?: string; loadoutId?: string };
  setupConfirmed?: true;
  /** device preferences carried along (viewer lighting) */
  prefs?: { viewerLight?: unknown };
}

export const emptyUserState = (savedAt: string): UserState => ({
  app: 'p3c-recolor',
  kind: 'user-state',
  version: USER_STATE_VERSION,
  savedAt,
  filaments: [],
  printers: [],
  loadouts: [],
  calibrations: [],
});

/** Stable id of a calibration record: printer model, family and each filament's optics. */
export const calibrationId = (
  printerModel: string,
  family: string,
  filaments: readonly FilamentOptics[],
): string =>
  hash53(
    JSON.stringify([
      printerModel,
      family,
      [...filaments]
        .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
        .map((f) => [f.key, f.mut, f.alb, f.g ?? null]),
    ]),
  );

// ---- validator ----------------------------------------------------------------------------------------------

export interface Problem {
  where: string;
  reason: string;
}
export interface ParsedUserState {
  /** null when the document is not a user state of a version this app reads */
  state: UserState | null;
  problems: Problem[];
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown): x is string => typeof x === 'string' && x !== '';
const num = (x: unknown): x is number =>
  typeof x === 'number' && Number.isFinite(x);
const rgb = (x: unknown): x is RGB =>
  Array.isArray(x) && x.length === 3 && x.every(num);

/**
 * Read an untrusted document (storage or a file) field by field. A bad item is dropped with its reason, a
 * document of another kind or a newer version gives `state: null`; this never throws.
 */
export function parseUserState(raw: unknown): ParsedUserState {
  const problems: Problem[] = [];
  const bad = (where: string, reason: string) =>
    problems.push({ where, reason });
  if (!isObj(raw) || raw.app !== 'p3c-recolor' || raw.kind !== 'user-state') {
    bad('document', 'not a user state');
    return { state: null, problems };
  }
  if (!num(raw.version) || raw.version > USER_STATE_VERSION) {
    bad('document', `version ${String(raw.version)} is not understood`);
    return { state: null, problems };
  }
  const list = <T>(
    name: string,
    ok: (x: Record<string, unknown>) => string | null,
    pick: (x: Record<string, unknown>) => T,
    idOf: (t: T) => string,
  ): T[] => {
    const src = raw[name];
    if (src === undefined) return [];
    if (!Array.isArray(src)) {
      bad(name, 'not a list');
      return [];
    }
    const seen = new Set<string>();
    const out: T[] = [];
    src.forEach((x, i) => {
      const why = isObj(x) ? ok(x) : 'not an object';
      if (why || !isObj(x)) return bad(`${name}[${i}]`, why ?? 'not an object');
      const t = pick(x);
      if (seen.has(idOf(t))) return bad(`${name}[${i}]`, 'duplicate');
      seen.add(idOf(t));
      out.push(t);
    });
    return out;
  };
  const filaments = list<Filament>(
    'filaments',
    (x) =>
      str(x.key) && str(x.colour) && typeof x.brand === 'string'
        ? null
        : 'missing key, brand or colour',
    (x) => x as unknown as Filament,
    (f) => f.key,
  ).map(({ tdSource: stored, tdAtLeast: atLeast, ...f }) => ({
    ...f,
    ...(typeof f.td === 'number' && parseTdSource(stored)
      ? { tdSource: parseTdSource(stored) }
      : {}),
    ...(typeof f.td === 'number' && atLeast === true
      ? { tdAtLeast: true }
      : {}),
    material: typeof f.material === 'string' ? f.material : '',
    aliases: Array.isArray(f.aliases) ? f.aliases.filter(str) : [],
  }));
  const printers = list<Printer>(
    'printers',
    (x) =>
      str(x.id) && str(x.name) && num(x.heads)
        ? null
        : 'missing id, name or heads',
    (x) => x as unknown as Printer,
    (p) => p.id,
  ).filter((p) => !isRetiredPrinterId(p.id));
  const printerIdOf = (id: string): string =>
    isRetiredPrinterId(id) ? P3C_ID : id;
  const loadouts = list<Loadout>(
    'loadouts',
    (x) =>
      str(x.id) &&
      str(x.name) &&
      Array.isArray(x.heads) &&
      x.heads.every((h) => h === null || str(h))
        ? null
        : 'missing id, name or heads',
    (x) => x as unknown as Loadout,
    (l) => l.id,
  ).map(({ calibrationOnly: only, ...l }) => ({
    ...l,
    ...(Array.isArray(only)
      ? { calibrationOnly: only.filter((i) => Number.isInteger(i)) }
      : {}),
    ...(l.printerId ? { printerId: printerIdOf(l.printerId) } : {}),
  }));
  const calibrations = list<CalibrationRecord>(
    'calibrations',
    (x) =>
      str(x.id) &&
      str(x.fittedAt) &&
      str(x.printerModel) &&
      (x.family === 'v1' || x.family === 'v2') &&
      Array.isArray(x.filaments) &&
      x.filaments.every(
        (f) => isObj(f) && str(f.key) && rgb(f.mut) && rgb(f.alb),
      )
        ? null
        : 'missing field or bad optics',
    (x) => x as unknown as CalibrationRecord,
    (c) => c.id,
  ).map((c) => {
    if (c.readings === undefined || parseReadings(c.readings)) return c;
    bad(`calibrations.${c.id}.readings`, 'not a readings block');
    const { readings: _r, ...rest } = c;
    return rest;
  });
  const supersededReadings = list<ReadingsBlock>(
    'supersededReadings',
    (x) => (parseReadings(x) ? null : 'not a readings block'),
    (x) => x as unknown as ReadingsBlock,
    (b) => b.id,
  );
  const swatchReadings = list<SwatchReading>(
    'swatchReadings',
    (x) => (parseSwatchReading(x) ? null : 'not a swatch reading'),
    (x) => x as unknown as SwatchReading,
    (r) => r.id,
  );
  const pictures = list<FilePicture>(
    'pictures',
    (x) => (parseFilePicture(x) ? null : 'not a readable picture'),
    (x) => x as unknown as FilePicture,
    (p) => `${p.block}|${p.photo}`,
  );
  const corrections = list<CorrectionRecord>(
    'corrections',
    (x) =>
      str(x.id) && rgb(x.lin) && Array.isArray(x.parts)
        ? null
        : 'missing id, colour or parts',
    (x) => x as unknown as CorrectionRecord,
    (c) => c.id,
  );
  const printedCards = list<PrintedCard>(
    'printedCards',
    (x) => {
      const p = x.plan as { nubs?: unknown; strips?: unknown } | undefined;
      return str(x.planId) &&
        isObj(p) &&
        Array.isArray(p.nubs) &&
        Array.isArray(p.strips) &&
        cardPlanId(p as never) === x.planId
        ? null
        : 'not a card plan of its own id';
    },
    (x) => x as unknown as PrintedCard,
    (c) => c.planId,
  );
  const printedSwatches = list<PrintedSwatch>(
    'printedSwatches',
    (x) => (validSwatch(x) ? null : 'not a swatch of its own id'),
    (x) => x as unknown as PrintedSwatch,
    (s) => s.id,
  );
  const retired = list<NonNullable<UserState['retired']>[number]>(
    'retired',
    (x) => (str(x.record) && str(x.key) && str(x.at) ? null : 'missing field'),
    (x) => x as unknown as NonNullable<UserState['retired']>[number],
    (r) => `${r.record}|${r.key}`,
  );
  const tables = list<NonNullable<UserState['tables']>[number]>(
    'tables',
    (x) =>
      str(x.text) && Array.isArray(x.order) && x.order.every(str)
        ? null
        : 'missing field',
    (x) => x as unknown as NonNullable<UserState['tables']>[number],
    (t) => `${t.order.join()}|${t.text}`,
  );
  const aliases = Object.fromEntries(
    Object.entries(isObj(raw.aliases) ? raw.aliases : {}).flatMap(([k, v]) =>
      Array.isArray(v) && v.every(str) ? [[k, v as string[]]] : [],
    ),
  );
  const active = isObj(raw.active)
    ? {
        ...(str(raw.active.printerId)
          ? { printerId: printerIdOf(raw.active.printerId) }
          : {}),
        ...(str(raw.active.loadoutId)
          ? { loadoutId: raw.active.loadoutId }
          : {}),
      }
    : undefined;
  const state: UserState = {
    app: 'p3c-recolor',
    kind: 'user-state',
    version: USER_STATE_VERSION,
    savedAt: str(raw.savedAt) ? raw.savedAt : new Date(0).toISOString(),
    ...(str(raw.appBuild) ? { appBuild: raw.appBuild } : {}),
    filaments,
    printers,
    loadouts,
    calibrations,
    ...(retired.length ? { retired } : {}),
    ...(tables.length ? { tables } : {}),
    ...(Object.keys(aliases).length ? { aliases } : {}),
    ...(corrections.length ? { corrections } : {}),
    ...(printedCards.length ? { printedCards } : {}),
    ...(printedSwatches.length ? { printedSwatches } : {}),
    ...(supersededReadings.length ? { supersededReadings } : {}),
    ...(swatchReadings.length ? { swatchReadings } : {}),
    ...(pictures.length ? { pictures } : {}),
    ...(active && Object.keys(active).length ? { active } : {}),
    ...(raw.setupConfirmed === true ? { setupConfirmed: true as const } : {}),
    ...(isObj(raw.prefs) ? { prefs: raw.prefs } : {}),
  };
  for (const l of loadouts)
    for (const h of l.heads)
      if (h && !filaments.some((f) => f.key === h))
        bad(`loadouts.${l.id}`, `names the unknown filament ${h}`);
  return { state, problems };
}

/**
 * A document of before the one calibration store: a calibration that names its set or carries its table, or one held
 * without the list of what is retired. Its version number is today's.
 */
export const isOlderState = (s: UserState): boolean =>
  s.calibrations.some(
    (r) => 'setId' in r || 'legacyTable' in r || (!!r.held && !s.retired),
  );
