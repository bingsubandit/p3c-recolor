// What a by-eye correction read from swatch photos keeps, so that a later reading method can be applied without a
// new print or photo: one record per "Apply measured colours" in IndexedDB (the swatch plan, the numbers of every
// photo's reading, the colours recorded from them) and, per photo, the card picture of photos.ts. A record belongs
// to its corrections by their value: it lasts while one of the stored corrections, or of those of the Clear backup,
// still has a colour it recorded. A colour typed in, imported or recorded before has no record.
import { hash53 } from './card';
import { cardReadings, measureCard, type Corners } from './cardMeasure';
import { cardSide } from './cardSide';
import { combineMeasurements, type DroppedReading } from './combine';
import type { MeasuredNub } from './measure';
import {
  readPicture,
  shotFacts,
  withOwnBlackStrips,
  savePictures,
  pictureKey,
  type ShotFacts,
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
 * Read the stored pictures of a record again with today's reading, as the dialog did: the mixes' measured colours
 * (`swatchMeasurements`). Undefined when a picture is gone. For full-size pictures; a small copy from a setup file
 * is read by the rules of smallPicture.ts, which this does not follow.
 */
export async function rereadSwatch(r: SwatchReading) {
  const swatch = rebuildSwatchPlan(r.plan);
  const measured: MeasuredNub[] = [];
  for (const [k, { plan, offset }] of swatch.cards.entries()) {
    const photos: MeasuredNub[][] = [];
    for (const shot of r.cards[k].shots) {
      const p = await storedPicture(
        pictureKey(r.takenAt, swatchBlock(r.id, k), shot.photo),
      );
      if (!p) return undefined;
      photos.push(await readShot(p, shot, plan, r.scale));
    }
    const asked = plan.nubs
      .filter((n) => n.kind === 'recipe')
      .map((n) => n.index);
    measured.push(
      ...combineMeasurements(photos, asked).nubs.map((n) => ({
        ...n,
        index: n.index + offset,
      })),
    );
  }
  return swatchMeasurements(swatch, measured);
}

async function readShot(
  picture: StoredPicture,
  shot: ShotFacts,
  plan: SwatchPlan['cards'][number]['plan'],
  scale: SwatchReading['scale'],
): Promise<MeasuredNub[]> {
  const image = await readPicture(picture);
  const input = {
    image,
    corners: shot.corners as Corners,
    cornerCov: shot.cornerCov,
    paper: shot.paper,
    missing: shot.missing,
  };
  const verdicts: Record<string, string> = {};
  try {
    const m = measureCard(input, plan, scale, verdicts);
    // a cell the original reading refused stays refused
    const had = new Set(shot.measured?.nubs.map((n) => n.index));
    const read = cardReadings(
      withOwnBlackStrips(m, { ...input, verdicts }, plan),
      plan,
    ).filter((n) => had.has(n.index));
    return !shot.front && cardSide(read, plan).side === 'back' ? [] : read;
  } catch {
    return [];
  }
}
