// The readings a calibration was fitted to, kept beside the fit so that a later fit can pool them with new ones.
// A block is self-contained: the filaments by identity in slot order, the model the fit started from, the options
// it ran with and the values it consumed. `refitInputs` gives back the arguments of `fitAll`; numbers are stored
// in full precision, so the same build reproduces the fit bit for bit. The numbers of every photo's reading are kept
// too (`shots`); its pixels are not here but in a picture of the card (photos.ts).
import type { RGB } from '../color';
import type { FilamentTransparency } from '../filaments';
import { BUILD_ID } from '../buildId';
import {
  defaultFitSearch,
  type FitOptions,
  type Observation,
} from '../lightmodel/calibrate';
import { modelFromJson, type Model, type ModelJson } from '../lightmodel/model';
import { PREDICT_API_VERSION } from '../lightmodel/predictApi';
import {
  KEYS,
  hasIdb,
  idbOp,
  idbWrite,
  mayGiveUp,
  setReadingsUnsaved,
} from '../state/storage';
import { hash53, type CardPlan } from './card';
import type { ShotFacts } from './photos';
import { readingSes } from './cardCoverageRun';
import type { DroppedReading } from './combine';
import { loadLibrary, type Library } from './library';
import { calibrations } from './recordStore';
import type { MeasuredNub } from './measure';
import { buildObservations } from './observations';
import { stamps } from './stages';
import { modelToJson } from './store';

export const READINGS_SCHEMA = 1;

/** One cell as one photo read it (`MeasuredNub`). */
export interface PhotoReading {
  /** 1-based position among the photos of the calibration */
  photo: number;
  lin: RGB;
  rel?: RGB;
  relSe?: RGB;
  refK?: RGB;
  refW?: RGB;
  norm?: string;
  /** it went into the combined value: no warning and not set aside as back light or glare */
  used: boolean;
  /** set aside as this (combine.ts); absent in blocks of earlier builds */
  why?: DroppedReading['kind'];
}

export interface Reading {
  /** nub index in the card plan */
  cell: number;
  /** 0-based indices into the block's `filaments` */
  slots: number[];
  ratios: number[];
  /** the value the fit consumed: white-normalised linear RGB, the photos combined */
  lin: RGB;
  /** standard error as the coverage step consumed it (model scale); the fit itself weighs readings equally */
  se?: RGB;
  photos: PhotoReading[];
}

export interface ReadingsFilament {
  /** filament identity, which is also the key its optics are stored under */
  key: string;
  hex: string;
  td?: number;
  material?: string;
  transparency?: FilamentTransparency;
}

/** What the calibration run knows; `completeReadings` adds what recording the fit knows. */
export interface ReadingsDraft {
  card: { planId: string; design: string };
  /** the values of the black and white base that relative readings were scaled to */
  scale: { whiteBase?: RGB; blackBase?: RGB };
  /** viewing angle of every observation, degrees */
  angle: number;
  /** the model the fit started from */
  start: ModelJson;
  options: Pick<
    FitOptions,
    | 'rounds'
    | 'free'
    | 'freePairs'
    | 'photons'
    | 'finalPhotons'
    | 'search'
    | 'priorSigma'
    | 'seed'
  >;
  /** in the order the fit consumed them (the order seeds the Monte Carlo) */
  readings: Reading[];
  /** the whole plan of the printed card (absent in blocks of earlier builds, like `shots`) */
  plan?: CardPlan;
  /** every photo's own reading of every cell, with what it took to make it */
  shots?: ShotFacts[];
  /** the user chose to fit despite a refusal */
  fitAnyway?: boolean;
  /** versions of the reading and combining methods (stages.ts); absent = 1 */
  read?: number;
  combine?: number;
}

export interface ReadingsBlock extends ReadingsDraft {
  schema: typeof READINGS_SCHEMA;
  id: string;
  /** the fit time of the calibration record it belongs to */
  fittedAt: string;
  appBuild: string;
  fit: { family: 'v1'; forward: string; search: string };
  printer: string;
  process: {
    layerHeight?: number;
    wallLoops?: number;
    lineWidth?: number;
    mixedSublayer?: boolean;
    infill?: string;
  };
  /** of a recalculated block: the block id the pictures of its photos are stored under */
  picturesOf?: string;
  /** in slot order */
  filaments: ReadingsFilament[];
  /** optics this fit recorded */
  fitted: { key: string; mut: RGB; alb: RGB }[];
}

const whyDropped = (
  dropped: readonly DroppedReading[],
  cell: number,
  photo: number,
): Pick<PhotoReading, 'why'> => {
  const d = dropped.find((x) => x.cell === cell && x.photo === photo);
  return d ? { why: d.kind } : {};
};

/** The draft of one card calibration, from exactly what was handed to the fit. */
export function draftReadings(a: {
  plan: Pick<CardPlan, 'planId' | 'design' | 'nubs'>;
  /** the accepted readings, as given to `buildObservations` */
  measured: MeasuredNub[];
  /** every photo's own measurement, and the readings the combination set aside */
  photos: MeasuredNub[][];
  dropped: readonly DroppedReading[];
  start: Model;
  options: ReadingsDraft['options'] & { signal?: unknown };
  fullPlan?: CardPlan;
  shots?: ShotFacts[];
  fitAnyway?: boolean;
}): ReadingsDraft {
  const obs = buildObservations(a.plan, a.measured);
  const se = new Map(readingSes(a.measured));
  const { rounds, free, freePairs, photons, finalPhotons } = a.options;
  const { search, priorSigma, seed } = a.options;
  return {
    card: { planId: a.plan.planId, design: a.plan.design },
    ...(a.fullPlan ? { plan: a.fullPlan } : {}),
    ...(a.shots?.length ? { shots: a.shots } : {}),
    ...(a.fitAnyway ? { fitAnyway: true } : {}),
    ...stamps('read', 'combine'),
    scale: {
      ...(a.measured[0]?.whiteBase
        ? { whiteBase: a.measured[0].whiteBase }
        : {}),
      ...(a.measured[0]?.blackBase
        ? { blackBase: a.measured[0].blackBase }
        : {}),
    },
    angle: 90,
    start: modelToJson(a.start),
    options: {
      rounds,
      free,
      freePairs,
      photons,
      finalPhotons,
      ...(search ? { search, priorSigma, seed } : {}),
    },
    readings: a.measured.map((m, i) => ({
      cell: m.index,
      slots: obs[i].slots,
      ratios: obs[i].ratios,
      lin: m.lin,
      ...(se.has(m.index) ? { se: se.get(m.index) } : {}),
      photos: a.photos.flatMap((nubs, k) =>
        nubs
          .filter((n) => n.index === m.index)
          .map((n) => ({
            ...whyDropped(a.dropped, m.index, k + 1),
            photo: k + 1,
            lin: n.lin,
            ...(n.rel ? { rel: n.rel } : {}),
            ...(n.relSe ? { relSe: n.relSe } : {}),
            ...(n.refK ? { refK: n.refK } : {}),
            ...(n.refW ? { refW: n.refW } : {}),
            ...(n.norm ? { norm: n.norm } : {}),
            used:
              !n.warning &&
              !a.dropped.some((d) => d.cell === m.index && d.photo === k + 1),
          })),
      ),
    })),
  };
}

export function completeReadings(
  draft: ReadingsDraft,
  recorded: Pick<
    ReadingsBlock,
    'fittedAt' | 'printer' | 'process' | 'filaments' | 'fitted'
  >,
): ReadingsBlock {
  const block = {
    schema: READINGS_SCHEMA,
    appBuild: BUILD_ID,
    fit: {
      family: 'v1' as const,
      forward: PREDICT_API_VERSION,
      search: draft.options.search ?? defaultFitSearch(),
    },
    ...recorded,
    ...draft,
  } satisfies Omit<ReadingsBlock, 'id'>;
  return { id: hash53(JSON.stringify(block)), ...block };
}

/** The arguments of `fitAll` that reproduce the fit of a block. */
export function refitInputs(b: ReadingsBlock): {
  model: Model;
  obs: Observation[];
  options: ReadingsDraft['options'];
} {
  return {
    model: modelFromJson(b.start),
    obs: b.readings.map((r) => ({
      slots: r.slots,
      ratios: r.ratios,
      angle: b.angle,
      measuredLin: r.lin,
    })),
    options: b.options,
  };
}

// ---- validation ---------------------------------------------------------------------------------------------

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const num = (x: unknown): x is number =>
  typeof x === 'number' && Number.isFinite(x);
const str = (x: unknown): x is string => typeof x === 'string';
const rgb = (x: unknown): boolean =>
  Array.isArray(x) && x.length === 3 && x.every(num);
const list = (x: unknown, ok: (v: unknown) => boolean): boolean =>
  Array.isArray(x) && x.every(ok);

/** An untrusted value as a readings block, or null when it is not a complete one of a schema this app reads. */
export function parseReadings(x: unknown): ReadingsBlock | null {
  if (!isObj(x) || x.schema !== READINGS_SCHEMA) return null;
  const { start, options, filaments } = x;
  if (
    !str(x.id) ||
    !str(x.fittedAt) ||
    !str(x.printer) ||
    !num(x.angle) ||
    !isObj(x.card) ||
    !isObj(x.fit) ||
    !isObj(x.scale) ||
    !isObj(x.process) ||
    !isObj(options) ||
    !isObj(start) ||
    !list(filaments, (f) => isObj(f) && str(f.key)) ||
    !list(x.fitted, (f) => isObj(f) && str(f.key) && rgb(f.mut) && rgb(f.alb))
  )
    return null;
  const n = (filaments as unknown[]).length;
  const slot = (s: unknown) => num(s) && Number.isInteger(s) && s >= 0 && s < n;
  const complete =
    list(start.mut, rgb) &&
    list(start.albedo, rgb) &&
    [start.rback, start.ri, start.layer, start.depth].every(num) &&
    list(
      x.readings,
      (r) =>
        isObj(r) &&
        num(r.cell) &&
        list(r.slots, slot) &&
        list(r.ratios, num) &&
        rgb(r.lin) &&
        list(r.photos, (p) => isObj(p) && num(p.photo) && rgb(p.lin)),
    );
  return complete ? (x as unknown as ReadingsBlock) : null;
}

// ---- store --------------------------------------------------------------------------------------------------
// IndexedDB, so readings never take the localStorage room the calibrations are saved in. When a write is refused, whole
// blocks go, those of superseded fits first, oldest first. New blocks that could not be stored are held in memory, for
// File > Save my setup and the next write, and the user is told.

let queue: Promise<unknown> = Promise.resolve();
/** New blocks that could not be stored. */
let pending: ReadingsBlock[] = [];

async function readText(): Promise<string | null> {
  if (!hasIdb()) return null;
  const t = await idbOp('kv', 'readonly', (s) => s.get(KEYS.readings));
  return typeof t === 'string' ? t : null;
}

/** The stored entries as they are (also ones of a newer schema, which a rewrite must not lose). */
async function entries(): Promise<unknown[]> {
  const t = await readText();
  try {
    const j = JSON.parse(t ?? 'null') as { blocks?: unknown } | null;
    return Array.isArray(j?.blocks) ? (j.blocks as unknown[]) : [];
  } catch {
    return [];
  }
}

/** Fit times that a stored fit still has: their blocks are not superseded. */
function liveFitTimes(lib: Library, out = new Set<string>()): Set<string> {
  const parts = [lib, ...Object.values(lib.sets ?? {})];
  for (const l of [...parts, lib.quarantine, lib.history])
    for (const e of Object.values(l?.entries ?? {})) {
      out.add(e.fittedAt);
      if (e.other) out.add(e.other.fittedAt);
    }
  for (const r of calibrations().records) out.add(r.fittedAt);
  return out;
}

/** Returns the blocks that were stored. */
async function save(all: unknown[]): Promise<unknown[]> {
  const live = liveFitTimes(loadLibrary());
  const at = (x: unknown) => String((x as { fittedAt?: unknown }).fittedAt);
  // the order blocks are given up in
  const victims = [...all].sort(
    (a, b) =>
      Number(live.has(at(a))) - Number(live.has(at(b))) ||
      (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0),
  );
  const gone = new Set<unknown>();
  for (const next of [...(mayGiveUp() ? victims : []), undefined]) {
    const blocks = all.filter((b) => !gone.has(b));
    if (!blocks.length) break;
    if (await idbWrite('kv', KEYS.readings, JSON.stringify({ blocks })))
      return blocks;
    gone.add(next);
  }
  return [];
}

/** Add blocks that are not stored yet. Never throws: blocks that cannot be stored are held for the session. */
export function addReadings(blocks: readonly ReadingsBlock[]): Promise<void> {
  if (!blocks.length) return Promise.resolve();
  const run = async () => {
    const wanted = [
      ...pending,
      ...blocks.filter((b) => !pending.some((p) => p.id === b.id)),
    ];
    let lost = wanted;
    try {
      const have = await entries();
      const ids = new Set(have.map((b) => (b as { id?: unknown }).id));
      const more = wanted.filter((b) => !ids.has(b.id));
      const stored = more.length ? await save([...have, ...more]) : have;
      lost = more.filter((b) => !stored.includes(b));
    } catch {
      /* IndexedDB missing or failing: nothing was stored */
    }
    pending = lost;
    setReadingsUnsaved(lost.length > 0);
  };
  // the lock keeps another tab from writing between this read and write; without Web Locks, best effort
  const locks = globalThis.navigator?.locks;
  const locked = () => (locks ? locks.request(KEYS.readings, run) : run());
  const done = queue.then(locked).catch(() => {});
  queue = done;
  return done;
}

/** Forget the blocks held in memory: the calibrations they belong to were cleared. */
export function dropPendingReadings(): void {
  pending = [];
  setReadingsUnsaved(false);
}

/** The stored text with the blocks held in memory, for a setup file. */
export async function readingsForSave(): Promise<string | null> {
  const text = await readingsText();
  if (!pending.length) return text;
  let blocks: unknown[] = [];
  try {
    const j = JSON.parse(text ?? 'null') as { blocks?: unknown } | null;
    if (Array.isArray(j?.blocks)) blocks = j.blocks;
  } catch {
    /* unreadable: the held blocks alone */
  }
  return JSON.stringify({ blocks: [...blocks, ...pending] });
}

/** The stored text, after any write under way. */
export async function readingsText(): Promise<string | null> {
  await queue;
  return readText().catch(() => null);
}

/** The blocks of a stored text that this app reads. */
export function readingsOfText(t: string | undefined): ReadingsBlock[] {
  try {
    const j = JSON.parse(t ?? 'null') as { blocks?: unknown } | null;
    return Array.isArray(j?.blocks)
      ? j.blocks.flatMap((b) => parseReadings(b) ?? [])
      : [];
  } catch {
    return [];
  }
}
