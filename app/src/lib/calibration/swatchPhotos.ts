// What a by-eye correction read from swatch photos keeps, so that a later reading method can be applied without a
// new print or photo: one record per "Apply measured colours" in IndexedDB (the swatch plan, the numbers of every
// photo's reading, the colours recorded from them) and, per photo, the card picture of photos.ts. A record belongs
// to its corrections by their value: it lasts while one of the stored corrections, or of those of the Clear backup,
// still has a colour it recorded. A colour typed in, imported or recorded before has no record.
import { hash53 } from './card';
import { combineMeasurements, type DroppedReading } from './combine';
import { rereadAway } from './recalcWork';
import { storedNubs } from './reread';
import type { MeasuredNub } from './measure';
import {
  shotFacts,
  savePictures,
  pictureKey,
  type ShotInput,
  type StoredPicture,
} from './photos';
import { stamps } from './stages';
import {
  parseSwatchReading,
  swatchBlock,
  SWATCH_READING_SCHEMA,
  type AppliedColour,
  type SwatchReading,
} from './swatchRecord';
import {
  rebuildSwatchPlan,
  serializeSwatchPlan,
  swatchMeasurements,
  type SwatchPlan,
} from './swatch';
import {
  hasIdb,
  idbOp,
  idbWrite,
  KEYS,
  reportStorageFailure,
} from '../state/storage';
import { withDataLock } from '../userState/lock';

/** The entries of a stored text as they are (also ones of a newer schema, which a rewrite must not lose). */
function entriesOf(text: string | null | undefined): unknown[] {
  try {
    const j = JSON.parse(text ?? 'null') as { records?: unknown } | null;
    return Array.isArray(j?.records) ? (j.records as unknown[]) : [];
  } catch {
    return [];
  }
}
export const swatchReadingsOfText = (
  text: string | null | undefined,
): SwatchReading[] =>
  entriesOf(text).flatMap((x) => parseSwatchReading(x) ?? []);

async function storedText(): Promise<string | null> {
  if (!hasIdb()) return null;
  const t = await idbOp('kv', 'readonly', (s) => s.get(KEYS.swatchReadings));
  return typeof t === 'string' ? t : null;
}
export const swatchReadings = async (): Promise<SwatchReading[]> =>
  swatchReadingsOfText(await storedText());

let queue: Promise<unknown> = Promise.resolve();
/** Change the stored entries; one writer at a time, also across tabs where Web Locks exist. Never throws. */
function change(f: (entries: unknown[]) => unknown[] | null): Promise<boolean> {
  const run = async (): Promise<boolean> => {
    if (!hasIdb()) return false;
    const next = f(entriesOf(await storedText()));
    if (!next) return true;
    if (!next.length) {
      await idbOp('kv', 'readwrite', (s) => s.delete(KEYS.swatchReadings));
      return true;
    }
    const ok = await idbWrite(
      'kv',
      KEYS.swatchReadings,
      JSON.stringify({ records: next }),
    );
    if (!ok) reportStorageFailure();
    return ok;
  };
  const locks = globalThis.navigator?.locks;
  const locked = () =>
    locks ? locks.request(KEYS.swatchReadings, run) : run();
  const done = queue.then(locked).catch(() => false);
  queue = done;
  return done;
}

/** Store the records that are not there yet. */
export function addSwatchReadings(
  records: readonly SwatchReading[],
): Promise<boolean> {
  if (!records.length) return Promise.resolve(true);
  return change((have) => {
    const ids = new Set(have.map((x) => (x as { id?: unknown }).id));
    const more = records.filter((r) => !ids.has(r.id));
    return more.length ? [...have, ...more] : null;
  });
}

/** Drop the records of this schema that `used` rejects. */
export const keepSwatchReadings = (
  used: (r: SwatchReading) => boolean,
): Promise<boolean> =>
  change((have) => {
    const next = have.filter((x) => {
      const r = parseSwatchReading(x);
      return !r || used(r);
    });
    return next.length < have.length ? next : null;
  });

/** What the dialog holds when the colours are applied. */
export interface SwatchCapture {
  swatch: SwatchPlan;
  scale: SwatchReading['scale'];
  /** per card: the photos as their markers hold them, by position, and the readings the combination set aside */
  shots: readonly (ShotInput | undefined)[][];
  dropped: readonly (readonly DroppedReading[])[];
  applied: AppliedColour[];
}

/**
 * Keep the photos behind recorded colours. The corrections must be stored before this is called. Under the data lock,
 * so that no tidying (userState/clear.ts) sees a record without its pictures or the other way round.
 */
export const saveSwatchReading = (
  c: SwatchCapture,
  now = new Date(),
): Promise<void> => withDataLock(() => save(c, now));

async function save(c: SwatchCapture, now: Date): Promise<void> {
  const takenAt = now.toISOString();
  const plan = serializeSwatchPlan(c.swatch);
  const cards = c.swatch.cards.map(({ plan: p }, k) => ({
    size: { width: p.width, height: p.height },
    shots: (c.shots[k] ?? []).flatMap((s, i) =>
      s ? [shotFacts(s, i + 1, p)] : [],
    ),
    dropped: [...(c.dropped[k] ?? [])],
  }));
  if (!cards.some((k) => k.shots.length)) return;
  const record: SwatchReading = {
    schema: SWATCH_READING_SCHEMA,
    id: hash53(JSON.stringify([takenAt, plan, c.applied])),
    takenAt,
    ...stamps('read', 'combine'),
    scale: c.scale,
    plan,
    cards,
    applied: c.applied,
  };
  if (!(await addSwatchReadings([record]))) return;
  for (const [k, { plan: p }] of c.swatch.cards.entries())
    await savePictures(
      { id: swatchBlock(record.id, k), fittedAt: takenAt },
      (c.shots[k] ?? []).flatMap((s, i) =>
        s ? [{ photo: i + 1, input: s }] : [],
      ),
      p,
    );
}

const storedPicture = async (key: string): Promise<StoredPicture | undefined> =>
  (await idbOp('kv', 'readonly', (s) => s.get(key))) as
    StoredPicture | undefined;

/**
 * Each card of a record: its photos' readings as stored, and read again from the pictures with today's reading (a
 * small copy from a setup file does not replace the stored ones). Undefined when a picture is gone or cannot be used.
 */
export async function swatchCards(r: SwatchReading) {
  const swatch = rebuildSwatchPlan(r.plan);
  const cards: {
    stored: MeasuredNub[][];
    read: MeasuredNub[][];
  }[] = [];
  for (const [k, { plan }] of swatch.cards.entries()) {
    const stored: MeasuredNub[][] = [],
      read: MeasuredNub[][] = [];
    for (const shot of r.cards[k].shots) {
      const p = await storedPicture(
        pictureKey(r.takenAt, swatchBlock(r.id, k), shot.photo),
      );
      const before = storedNubs(shot, plan);
      const after =
        p && !('small' in p)
          ? await rereadAway({ picture: p, shot, plan, bases: r.scale })
          : p && before;
      if (!after) return undefined;
      stored.push(before);
      read.push(after);
    }
    cards.push({ stored, read });
  }
  return { swatch, cards };
}

/** The mixes' measured colours from the photos of each card (`swatchMeasurements`). */
export function swatchRows(
  swatch: SwatchPlan,
  photos: readonly MeasuredNub[][][],
) {
  const measured = swatch.cards.flatMap(({ plan, offset }, k) =>
    combineMeasurements(
      photos[k],
      plan.nubs.filter((n) => n.kind === 'recipe').map((n) => n.index),
    ).nubs.map((n) => ({ ...n, index: n.index + offset })),
  );
  return swatchMeasurements(swatch, measured);
}

/** The colours of a record read again, as the dialog got them. */
export async function rereadSwatch(r: SwatchReading) {
  const got = await swatchCards(r);
  return (
    got &&
    swatchRows(
      got.swatch,
      got.cards.map((c) => c.read),
    )
  );
}

/** Put a record in the place of the one with its id. */
export const putSwatchReading = (record: SwatchReading): Promise<boolean> =>
  change((have) =>
    have.map((x) => ((x as { id?: unknown }).id === record.id ? record : x)),
  );
