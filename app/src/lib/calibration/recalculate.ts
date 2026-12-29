// A saved calibration brought up to date after an app update, from its own stored pictures and readings (U.18).
// A stage whose version went up (stages.ts) is redone from the data kept for it: the pictures are read again
// (reread.ts), the photos combined, the filaments fitted from a clean start and the colours baked, with the code a
// new calibration runs. The old colours stay until the new tables are stored. The result replaces the old one when it
// is finite and determines every filament the old one did; the fit's own objective does not judge between them.
// The old calibration stays, and counts as up to date, when the same photos read again give the same readings within
// their errors under unchanged combining, fit and light model, when the result is one that is stored already, or when
// there is no usable result. Anything else (an error, no room) leaves it due, for at most ATTEMPTS starts.
import * as Corr from '../corrections';
import type { RGB } from '../color';
import type { FilamentSet } from '../filaments';
import { defaultWorkerCount } from '../workers';
import { modelFromJson, type Model } from '../lightmodel/model';
import { sharedOf } from './library';
import * as Sets from '../sets';
import { idbOp, keepingStored, roomFor } from '../state/storage';
import { currentTable } from './store';
import { withDataLock } from '../userState/lock';
import type { CalibrationRecord, FilamentOptics } from '../userState/schema';
import type { CardPlan } from './card';
import { combineMeasurements } from './combine';
import { crossPhotoAgreement, logReading } from './guards';
import type { Observation } from '../lightmodel/calibrate';
import type { MeasuredNub } from './measure';
import { buildObservations } from './observations';
import { holdRefine } from './refine';
import { pictureKey, type ShotFacts, type StoredPicture } from './photos';
import {
  addReadings,
  completeReadings,
  readingsOfText,
  readingsText,
  type ReadingsBlock,
} from './readings';
import { calibrations, changeCalibrations, storeUnsaved } from './recordStore';
import type { FitMeta } from './records';
import { rereadAway } from './recalcWork';
import { gaveNothing, storedNubs } from './reread';
import { fitCard } from './runCalibration';
import { stamps, STAGES, versionOf, type Stage } from './stages';
import type { SwatchReading } from './swatchRecord';
import {
  putSwatchReading,
  swatchCards,
  swatchReadings,
  swatchRows,
} from './swatchPhotos';

/** Off until the reader of stage `read` 3 is reviewed; `?recalc` turns it on for one page. */
export const AUTO_RECALCULATE = false;
export const recalculationOn = (): boolean =>
  AUTO_RECALCULATE ||
  (typeof location !== 'undefined' &&
    new URLSearchParams(location.search).has('recalc'));

export const stageSignature = (): string =>
  [STAGES.read, STAGES.combine, STAGES.fit, STAGES.model].join('.');

/** The first stage of this calibration that is older than today's, if any. */
export function staleFrom(
  record: Pick<CalibrationRecord, 'fit' | 'model'>,
  block: Pick<ReadingsBlock, 'read' | 'combine'>,
): Stage | undefined {
  const stamp = {
    read: block.read,
    combine: block.combine,
    fit: record.fit,
    model: record.model,
  };
  return (['read', 'combine', 'fit', 'model'] as const).find(
    (s) => versionOf(stamp[s]) < STAGES[s],
  );
}

const sameOptics = (
  a: { mut: readonly number[]; alb: readonly number[] },
  b: { mut: readonly number[]; alb: readonly number[] },
) =>
  a.mut.every((v, i) => v === b.mut[i]) &&
  a.alb.every((v, i) => v === b.alb[i]);

/** The readings the record was fitted to: of its date and printer, with its optics. */
export function blockOf(
  record: CalibrationRecord,
  blocks: readonly ReadingsBlock[],
): ReadingsBlock | undefined {
  const near = blocks.filter(
    (b) =>
      b.fit.family === record.family &&
      b.fittedAt === record.fittedAt &&
      b.printer === record.printerModel &&
      b.fitted.length,
  );
  const has = (f: { key: string; mut: RGB; alb: RGB }) =>
    record.filaments.some((o) => o.key === f.key && sameOptics(o, f));
  return (
    near.find((b) => b.fitted.every(has)) ??
    near.find((b) => b.fitted.some(has))
  );
}

/** Each photo's readings as stored with the block, by photo position, at the reading version of the block. */
export function storedPhotos(
  block: ReadingsBlock,
  plan: CardPlan,
): MeasuredNub[][] {
  const out: MeasuredNub[][] = [];
  if (block.shots?.length) {
    for (const s of block.shots) out[s.photo - 1] = storedNubs(s, plan);
  } else {
    // blocks from before the photos were kept: the accepted cells alone
    const white = block.scale.whiteBase,
      black = block.scale.blackBase;
    for (const r of block.readings)
      for (const p of r.photos) {
        const nubs = (out[p.photo - 1] ??= []);
        const span = (c: number) =>
          Math.abs((white?.[c] ?? 0.85) - (black?.[c] ?? 0.022));
        nubs.push({
          index: r.cell,
          raw: p.lin,
          lin: p.lin,
          // the model scale spans the two bases (cardCoverageRun.ts `readingSes`)
          ...(p.relSe
            ? {
                relSe: p.relSe,
                se: p.relSe.map((v, c) => v * span(c)) as RGB,
              }
            : {}),
          ...(p.rel ? { rel: p.rel } : {}),
          ...(p.refK ? { refK: p.refK } : {}),
          ...(p.refW ? { refW: p.refW } : {}),
          norm: p.norm ?? 'kw',
          ...(white ? { whiteBase: white } : {}),
          ...(black ? { blackBase: black } : {}),
          ...(!p.used && !p.why ? { warning: 'set aside' } : {}),
        } as MeasuredNub);
      }
  }
  return Array.from(out, (x) => x ?? []);
}

// a read that fails throws: the calibration stays due
const storedPicture = async (key: string) =>
  (await idbOp('kv', 'readonly', (s) => s.get(key))) as
    StoredPicture | undefined;

/**
 * Whether the same photos read twice differ beyond their stated reading errors: guard G6 (guards.ts) per cell and
 * photo without a between-photo scatter, one family over all readings. A reading in only one of the two differs.
 */
export function readingsDiffer(
  a: readonly MeasuredNub[][],
  b: readonly MeasuredNub[][],
  cells: ReadonlySet<number>,
): boolean {
  const of = (p: readonly MeasuredNub[] | undefined) =>
    (p ?? []).filter((n) => cells.has(n.index));
  const counts = Array.from(
    { length: Math.max(a.length, b.length) },
    (_, i) => of(a[i]).length,
  );
  const family = counts.reduce((x, y) => x + y, 0);
  return counts.some((n, i) => {
    const other = new Map(of(b[i]).map((x) => [x.index, x]));
    return (
      other.size !== n ||
      of(a[i]).some((x) => {
        const y = other.get(x.index);
        if (!y) return true;
        if (x.lin.every((v, c) => v === y.lin[c])) return false;
        if (!x.se || !y.se) return true;
        const two = [logReading(x.lin, x.se), logReading(y.lin, y.se)];
        return crossPhotoAgreement(two, 0, family).flag;
      })
    );
  });
}

/**
 * The photos' readings for a recalculation: read again from the pictures when the reading method is newer and every
 * photo that gave readings has a usable full picture, else as stored (a small copy from a setup file does not
 * replace stored readings).
 */
export async function photosOf(
  block: ReadingsBlock,
  plan: CardPlan,
  signal?: AbortSignal,
  onProgress?: (fraction: number) => void,
): Promise<{
  photos: MeasuredNub[][];
  read: number;
  shots?: ShotFacts[];
}> {
  const stored = {
    photos: storedPhotos(block, plan),
    read: versionOf(block.read),
    shots: block.shots,
  };
  if (stored.read >= STAGES.read || !block.shots?.length) return stored;
  const photos = stored.photos.map((): MeasuredNub[] => []);
  const shots: ShotFacts[] = [];
  for (const [at, s] of block.shots.entries()) {
    onProgress?.(at / block.shots.length);
    if (gaveNothing(s)) {
      shots.push(s);
      continue;
    }
    const picture = await storedPicture(
      pictureKey(block.fittedAt, block.picturesOf ?? block.id, s.photo),
    );
    const nubs =
      picture && !('small' in picture)
        ? await rereadAway(
            { picture, shot: s, plan, bases: block.scale },
            signal,
          )
        : undefined;
    // with one photo unreadable, fewer photos would be worse than the older reading of all of them
    if (!nubs) return stored;
    photos[s.photo - 1] = nubs;
    shots.push({ ...s, measured: { ...s.measured!, nubs } });
  }
  return { photos, read: STAGES.read, shots };
}

/** The set whose slots the block was fitted in, or one made from what the block records. */
function setOf(block: ReadingsBlock): FilamentSet {
  const saved = Sets.allSets().find(
    (s) =>
      s.filaments.length === block.filaments.length &&
      s.filaments.every((f, i) => {
        const b = block.filaments[i];
        return (
          Sets.filamentKeyOf(f) === b.key && f.hex === b.hex && f.td === b.td
        );
      }),
  );
  return (
    saved ?? {
      id: 'recalculate',
      name: 'recalculate',
      filaments: block.filaments.map(({ key, ...f }, i) => ({
        ...f,
        slot: i + 1,
        name: key,
      })),
    }
  );
}

/** What replaced these optics since, so that a filament held fixed is held at its recalculated values. */
function latestOptics(
  key: string,
  optics: { mut: RGB; alb: RGB },
): { mut: RGB; alb: RGB } {
  const store = calibrations();
  let record = store.records.find((r) =>
    r.filaments.some((f) => f.key === key && sameOptics(f, optics)),
  );
  let out = optics;
  while (record) {
    const next = store.records.find(
      (r) => r.replaces === record!.id && !store.undone?.includes(r.id),
    );
    const f = next?.filaments.find((x) => x.key === key);
    if (!f) break;
    out = f;
    record = next;
  }
  return { mut: out.mut, alb: out.alb };
}

export interface RecalculateOptions {
  signal: AbortSignal;
  workers?: number;
  /** `?calphotons`, a code-path test */
  photons?: number;
  /** resolves when a result may be shown (no calibration or export under way) */
  ready?: () => Promise<void>;
  onProgress?: (fraction: number) => void;
}

export interface Recalculated {
  meta: FitMeta;
  filaments: FilamentOptics[];
  fitted: Parameters<typeof Sets.planReplacement>[3];
  block: ReadingsBlock;
}

const usable = (m: Model): boolean =>
  m.filaments.every(
    (f) =>
      f.mut.every((v) => Number.isFinite(v) && v > 0) &&
      f.alb.every((v) => v >= 0 && v <= 1),
  );

/** The filaments of a record as `model` has them. */
const opticsOf = (
  model: Model,
  keys: readonly string[],
  moved: readonly number[],
  /** held by the fit at their estimate (fitCard), kept as references */
  references: readonly number[] = [],
): FilamentOptics[] => [
  ...new Map(
    [...references, ...moved].map((i) => {
      const f = model.filaments[i];
      const base = model.measuredBase?.[i] as RGB | undefined;
      const optics: FilamentOptics = {
        key: keys[i],
        mut: [...f.mut] as RGB,
        alb: [...f.alb] as RGB,
        ...(base ? { base: [...base] as RGB } : {}),
        ...(references.includes(i) ? { asReference: true as const } : {}),
      };
      return [keys[i], optics];
    }),
  ).values(),
];

/** What a record was fitted to: its references are no result of it. */
const fittedOf = (r: { filaments: readonly FilamentOptics[] }) =>
  r.filaments.filter((f) => !f.asReference);

/** Whether a stored record holds exactly these fitted optics under today's light model. */
const isStored = (filaments: readonly FilamentOptics[]): boolean =>
  calibrations().records.some(
    (r) =>
      r.family === 'v1' &&
      versionOf(r.model) >= STAGES.model &&
      fittedOf(r).length === filaments.length &&
      filaments.every((f) =>
        r.filaments.some((o) => o.key === f.key && sameOptics(o, f)),
      ),
  );

/** One record recalculated from its readings block; null: it stays as it is. Stores and shows nothing. */
export async function recalculateRecord(
  record: CalibrationRecord,
  block: ReadingsBlock,
  {
    signal,
    workers = defaultWorkerCount(),
    photons,
    onProgress,
  }: RecalculateOptions,
): Promise<Recalculated | null> {
  const stale = staleFrom(record, block);
  const plan = block.plan;
  if (!stale || !plan || record.family !== 'v1') return null;
  const accepted = new Set(block.readings.map((r) => r.cell));
  const { photos, read, shots } = await photosOf(block, plan, signal, (f) =>
    onProgress?.(0.05 * f),
  );
  signal.throwIfAborted();
  // the same readings under the same combining, fit and light model give the same calibration
  if (
    versionOf(block.combine) >= STAGES.combine &&
    versionOf(record.fit) >= STAGES.fit &&
    versionOf(record.model) >= STAGES.model &&
    !readingsDiffer(storedPhotos(block, plan), photos, accepted)
  )
    return null;
  const combined = combineMeasurements(
    photos,
    plan.nubs.filter((n) => n.kind === 'recipe').map((n) => n.index),
  );
  const fitted = combined.nubs.filter((n) => accepted.has(n.index));
  const set = setOf(block);
  const base = await Sets.tableBase(set);
  const before = modelFromJson(block.start);
  const inUse = (): Model => ({
    ...before,
    filaments: before.filaments.map((f, i) =>
      latestOptics(block.filaments[i].key, f),
    ),
  });
  const keys = block.filaments.map((f) => f.key);
  const movedIn = (free: number[], obs: Observation[]) =>
    [...new Set(obs.flatMap((o) => o.slots))].filter((f) => free.includes(f));
  // no table is baked for a result that is not going to be used
  const unwanted = (model: Model, free: number[], obs: Observation[]) => {
    const moved = movedIn(free, obs);
    return (
      !fittedOf(record).every((f) => moved.some((i) => keys[i] === f.key)) ||
      !usable(model) ||
      isStored(opticsOf(model, keys, moved))
    );
  };
  const fittedReference = [plan.refs.black, plan.refs.white].some(
    (nub) =>
      nub !== undefined &&
      fittedOf(record).some(
        (f) => f.key === keys[plan.nubs[nub].recipe.slots[0] - 1],
      ),
  );
  const run = await fitCard({
    set,
    everyReading: fittedReference,
    inUse,
    base: () => base,
    plan,
    fitted,
    accepted: new Set(fitted.map((n) => n.index)),
    cardPhotos: { photos, dropped: combined.dropped },
    shots,
    fitAnyway: block.fitAnyway,
    photons,
    workers,
    signal,
    unwanted,
    onEstimate: (nth, f) => onProgress?.(0.05 + 0.05 * (nth + f)),
    onProgress: (stage, f) => {
      if (stage === 'fit') onProgress?.(0.15 + 0.45 * f);
      else if (stage === 'bake') onProgress?.(0.6 + 0.25 * f);
    },
  });
  if (!run) return null;
  const { res, readings, obs, free, references } = run;
  const model = res.fit.model;
  if (unwanted(model, free, obs)) return null;
  const moved = movedIn(free, obs);
  const filaments = opticsOf(model, keys, moved, references);
  const {
    id: _id,
    filaments: _f,
    replaces: _r,
    shared,
    fit: _fit,
    model: _model,
    held: _held,
    legacyTable: _t,
    readings: _b,
    ...kept
  } = record;
  const meta: FitMeta = {
    ...kept,
    shared: {
      ...sharedOf(
        model,
        record.fittedAt,
        (shared?.roofWeight as number | undefined) ?? record.roofWeight,
      ),
    },
    ...stamps('fit', 'model'),
  };
  // the reading's version is that of what was used, which is older without its pictures
  const { read: _stamp, ...draft } = readings;
  const next = completeReadings(
    Object.assign(draft, read > 1 ? { read } : {}, {
      picturesOf: block.picturesOf ?? block.id,
    }),
    {
      fittedAt: block.fittedAt,
      printer: block.printer,
      process: block.process,
      filaments: block.filaments,
      fitted: moved.map((i) => ({ key: keys[i], ...model.filaments[i] })),
    },
  );
  return {
    meta,
    filaments,
    fitted: {
      keys,
      model,
      table: res.table,
      before: res.summary.before,
      after: res.summary.after,
      n: buildObservations(plan, fitted).length,
    },
    block: next,
  };
}

// ---- swatch photos ------------------------------------------------------------------------------------------

export interface SwatchChange {
  before: SwatchReading;
  values: ReturnType<typeof Corr.replaceValues>;
}

const swatchStale = (r: SwatchReading) =>
  versionOf(r.read) < STAGES.read || versionOf(r.combine) < STAGES.combine;

/** A swatch reading read again: its corrections that are still in place take the new values. Null: none did. */
export async function recalculateSwatch(
  r: SwatchReading,
): Promise<SwatchChange | null> {
  const got = await swatchCards(r);
  if (!got) return null;
  const { swatch, cards } = got;
  const all = new Set(
    swatch.cards.flatMap((c) => c.plan.nubs.map((n) => n.index)),
  );
  if (
    versionOf(r.combine) >= STAGES.combine &&
    !cards.some((c) => readingsDiffer(c.stored, c.read, all))
  )
    return null;
  const rows = swatchRows(
    swatch,
    cards.map((c) => c.read),
  );
  const changes = rows.flatMap((row) => {
    const entry = swatch.entries.find((e) => e.nub === row.nub)!;
    const card = swatch.cards[entry.card];
    const recipe = card.plan.nubs[row.nub - card.offset].recipe;
    const parts = recipe.slots.map((slot, i) =>
      [
        swatch.slots.find((s) => s.slot === slot)?.id ?? '',
        recipe.ratios[i],
      ] as [string, number],
    );
    const name = Corr.materialRecipe(parts);
    const applied = r.applied.find((a) => a.recipe === name);
    return applied && applied.lin.some((v, c) => v !== row.lin[c])
      ? [{ recipe: name, from: applied.lin, to: row.lin }]
      : [];
  });
  const values = Corr.replaceValues(changes);
  if (!values.length) return null;
  await putSwatchReading({
    ...r,
    ...stamps('read', 'combine'),
    applied: r.applied.map((a) => {
      const v = values.find((x) => x.recipe === a.recipe);
      return v ? { recipe: a.recipe, lin: v.to } : a;
    }),
  });
  return { before: r, values };
}

// ---- the run --------------------------------------------------------------------------------------------------

export interface Done {
  cards: Sets.Replacement[];
  swatches: SwatchChange[];
}

const tried = () => calibrations().tried ?? {};
const mark = (id: string) =>
  changeCalibrations((s) => ({
    ...s,
    tried: { ...s.tried, [id]: stageSignature() },
  }));

/**
 * How often one stage version is tried (an assumption, not a measurement): enough for a tab closed on the way or a
 * passing error, without repeating minutes of work at every start for good.
 */
export const ATTEMPTS = 3;

/** Count a start before it is made. False: none is left, or the count cannot be stored. */
function begin(id: string): boolean {
  const at = stageSignature();
  const had = calibrations().attempts?.[id];
  const n = had?.at === at ? had.n : 0;
  if (n >= ATTEMPTS) return false;
  changeCalibrations((s) => ({
    ...s,
    attempts: { ...s.attempts, [id]: { at, n: n + 1 } },
  }));
  return !storeUnsaved();
}

/**
 * Bytes a recalculation stores at most: the readings text with one more block (less than twice the text) and, for
 * each set, a table twice (the kept copy and the set's slot).
 */
async function bytesFor(): Promise<number> {
  const readings = (await readingsText())?.length ?? 0;
  const table = JSON.stringify(currentTable()).length;
  return 2 * readings + 2 * table * Sets.allSets().length;
}

/** The oldest calibration of the active set that is due, with its readings. */
async function nextDue(seen: ReadonlySet<string>) {
  const blocks = readingsOfText((await readingsText()) ?? undefined);
  const due = Sets.recordsInUse()
    .filter((r) => !seen.has(r.id) && tried()[r.id] !== stageSignature())
    .sort((a, b) => (a.fittedAt < b.fittedAt ? -1 : 1));
  for (const record of due) {
    const block = blockOf(record, blocks);
    if (block && staleFrom(record, block)) return { record, block };
  }
  return undefined;
}

async function run(opts: RecalculateOptions, done: Done): Promise<void> {
  const ready = opts.ready ?? (() => Promise.resolve());
  const seen = new Set<string>();
  // no finer bake of a table that is about to be replaced; a calibration that is kept is refined afterwards
  let release: (() => void) | undefined;
  try {
    for (;;) {
      await ready();
      opts.signal.throwIfAborted();
      // a session that cannot save would recalculate the same at every start
      if (storeUnsaved()) return;
      const due = await nextDue(seen);
      if (!due) break;
      const { record, block } = due;
      seen.add(record.id);
      if (!(await roomFor(await bytesFor()))) return;
      if (!begin(record.id)) continue;
      release ??= holdRefine();
      try {
        const result = await recalculateRecord(record, block, opts);
        opts.signal.throwIfAborted();
        if (!result) {
          mark(record.id);
          continue;
        }
        const tables = await Sets.planReplacement(
          record.id,
          result.meta,
          result.filaments,
          result.fitted,
          {
            signal: opts.signal,
            workers: opts.workers,
            onProgress: (f) => opts.onProgress?.(0.85 + 0.15 * f),
          },
        );
        await ready();
        opts.signal.throwIfAborted();
        const stored = async () => {
          await addReadings([result.block]);
          return readingsOfText((await readingsText()) ?? undefined).some(
            (b) => b.id === result.block.id,
          );
        };
        const applied = await withDataLock(() =>
          keepingStored(() =>
            Sets.applyReplacement(
              record.id,
              result.meta,
              result.filaments,
              tables,
              stored,
            ),
          ),
        );
        if (applied) done.cards.push(applied);
      } catch (e) {
        // this one waits for another start; the others go on
        if (opts.signal.aborted) throw e;
        console.warn('recalculation failed', e);
      }
    }
  } finally {
    release?.();
  }
  for (const r of await swatchReadings()) {
    if (!swatchStale(r) || tried()[r.id] === stageSignature()) continue;
    await ready();
    opts.signal.throwIfAborted();
    if (!(await roomFor(await bytesFor()))) return;
    if (!begin(r.id)) continue;
    try {
      const change = await withDataLock(() =>
        keepingStored(() => recalculateSwatch(r)),
      );
      if (change) done.swatches.push(change);
      mark(r.id);
    } catch (e) {
      if (opts.signal.aborted) throw e;
      console.warn('recalculation failed', e);
    }
  }
}

const LOCK = 'p3c-recolor.recalculate';

/**
 * Recalculate what is due, one tab at a time (another tab takes the result in from storage). A tab that is closed
 * on the way loses the calibration it was on, which is done again at the next start. Null: another tab is at it.
 */
export async function recalculateDue(
  opts: RecalculateOptions,
): Promise<Done | null> {
  const job = async (): Promise<Done> => {
    const done: Done = { cards: [], swatches: [] };
    try {
      await run(opts, done);
    } catch (e) {
      // what is applied already stays, and can be taken back
      if (!done.cards.length && !done.swatches.length) throw e;
    }
    return done;
  };
  const locks = globalThis.navigator?.locks;
  if (!locks) return job();
  return (await locks.request(LOCK, { ifAvailable: true }, async (lock) =>
    lock ? await job() : null,
  )) as Done | null;
}

/** Bring back the colours from before a run; what was taken back is not recalculated again. */
export async function undoRecalculation(done: Done): Promise<void> {
  const marks = Object.fromEntries(
    [
      ...done.cards.map((c) => c.old),
      ...done.swatches.map((s) => s.before.id),
    ].map((id) => [id, stageSignature()]),
  );
  // under the lock, so that no tidying sees a record whose colours no correction has
  await withDataLock(async () => {
    for (const s of done.swatches) {
      Corr.replaceValues(
        s.values.map((v) => ({ recipe: v.recipe, from: v.to, to: v.from })),
      );
      await putSwatchReading(s.before);
    }
  });
  await Sets.undoReplacement(done.cards, marks);
}

// ---- progress ---------------------------------------------------------------------------------------------------

let progress: number | null = null;
const listeners = new Set<() => void>();
/** 0..1 while a calibration is being recalculated, else null. */
export const getProgress = (): number | null => progress;
export function subscribeProgress(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function setProgress(f: number | null): void {
  // whole percents, so the page is not drawn again for every step of a fit
  const next = f === null ? null : Math.round(f * 100) / 100;
  if (next === progress) return;
  progress = next;
  for (const l of listeners) l();
}
