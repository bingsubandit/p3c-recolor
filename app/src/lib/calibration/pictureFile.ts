// The card pictures in the setup file: the small copy (smallPicture.ts) of every photo of the calibrations in use,
// base64 in the file's JSON. The readings in the same file hold each photo's original numbers and verdicts. A
// picture problem (missing, damaged, too large, no room) leaves the picture out and nothing else.
import { hasIdb, idbKeys, idbOp, idbWrite, KEYS } from '../state/storage';
import type { UserState } from '../userState/schema';
import { hash53 } from './card';
import { pictureKey, pictureKeyParts, pxPerMm, smallCopy } from './photos';
import type { ShotFacts, StoredPicture } from './photos';
import { inUse } from './pictureOrder';
import { readingsText, readingsOfText } from './readings';
import type { SmallPictureRecord, SmallRegion } from './smallPicture';
import { swatchReadings } from './swatchPhotos';
import { swatchBlock, type SwatchReading } from './swatchRecord';

/** Longest base64 text of one layer, and longest side of a photo, that a file may bring. */
const MAX_TEXT = 4e6,
  MAX_SIDE = 8192;
/** Pictures made at the same time. */
const AT_ONCE = 3;

type ShotCorners = Pick<ShotFacts, 'photo' | 'corners'>;

type FileRegion = Omit<SmallRegion, 'data' | 'share'> & {
  data: string;
  share: string;
};

export interface FilePicture {
  fittedAt: string;
  block: string;
  photo: number;
  /** hash of `picture` as written, against damage */
  check: string;
  picture: Omit<SmallPictureRecord, 'card' | 'paper'> & {
    card: FileRegion;
    paper?: FileRegion;
  };
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromBase64 = (s: string): Uint8Array =>
  Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const regionToFile = (r: SmallRegion): FileRegion => ({
  ...r,
  data: toBase64(r.data),
  share: toBase64(r.share),
});

export function toFilePicture(
  fittedAt: string,
  block: string,
  photo: number,
  p: SmallPictureRecord,
): FilePicture {
  const picture = {
    ...p,
    card: regionToFile(p.card),
    ...(p.paper ? { paper: regionToFile(p.paper) } : {}),
  } as FilePicture['picture'];
  return {
    fittedAt,
    block,
    photo,
    check: hash53(JSON.stringify(picture)),
    picture,
  };
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const whole = (x: unknown, min: number, max: number): x is number =>
  Number.isInteger(x) && (x as number) >= min && (x as number) <= max;
const positive = (x: unknown): boolean =>
  typeof x === 'number' && Number.isFinite(x) && x > 0;
const text = (x: unknown): x is string =>
  typeof x === 'string' && x.length <= MAX_TEXT;

/** Whether `x` is a region inside a photo of the given size. */
function isRegion(x: unknown, width: number, height: number): boolean {
  if (!isObj(x) || !isObj(x.from) || !isObj(x.noise)) return false;
  const { from, noise } = x;
  return (
    whole(x.x, 0, width - 1) &&
    whole(x.y, 0, height - 1) &&
    whole(from.width, 1, width - x.x) &&
    whole(from.height, 1, height - x.y) &&
    whole(x.width, 1, from.width) &&
    whole(x.height, 1, from.height) &&
    typeof x.wide === 'boolean' &&
    positive(noise.a) &&
    positive(noise.b) &&
    text(x.data) &&
    text(x.share)
  );
}

/** An untrusted entry of a setup file as it may be stored, or null. */
export function parseFilePicture(x: unknown): FilePicture | null {
  if (!isObj(x) || !isObj(x.picture)) return null;
  const p = x.picture;
  const ok =
    typeof x.fittedAt === 'string' &&
    !x.fittedAt.includes('|') &&
    typeof x.block === 'string' &&
    !x.block.includes('|') &&
    whole(x.photo, 1, 1000) &&
    p.v === 1 &&
    p.small === true &&
    (p.space === 'srgb' || p.space === 'display-p3' || p.space === 'linear') &&
    whole(p.width, 1, MAX_SIDE) &&
    whole(p.height, 1, MAX_SIDE) &&
    isRegion(p.card, p.width, p.height) &&
    (p.paper === undefined || isRegion(p.paper, p.width, p.height)) &&
    x.check === hash53(JSON.stringify(p));
  return ok ? (x as unknown as FilePicture) : null;
}

const regionFromFile = (r: FileRegion): SmallRegion => ({
  ...r,
  data: fromBase64(r.data),
  share: fromBase64(r.share),
});

export const fromFilePicture = ({
  picture: { card, paper, ...head },
}: FilePicture): SmallPictureRecord => ({
  ...head,
  card: regionFromFile(card),
  ...(paper ? { paper: regionFromFile(paper) } : {}),
});

const stored = async (key: string): Promise<StoredPicture | undefined> =>
  (await idbOp('kv', 'readonly', (s) => s.get(key))) as
    StoredPicture | undefined;

/** The pictures a setup file of `state` carries: of the calibrations in use and of its swatch readings. */
export async function savedPictures(
  state: UserState,
  swatches: readonly SwatchReading[] = [],
): Promise<FilePicture[]> {
  if (!hasIdb()) return [];
  try {
    const used = inUse({
      records: state.calibrations,
      retired: state.retired ?? [],
    });
    const blocks = new Map(
      [
        ...state.calibrations.flatMap((r) => r.readings ?? []),
        ...(state.supersededReadings ?? []),
      ]
        .filter((b) => used.has(b.fittedAt))
        .map((b) => [b.id, b]),
    );
    /** block id -> each photo's corners and the card's size */
    const cards = new Map<
      string,
      { plan?: { width: number; height: number }; shots?: ShotCorners[] }
    >([
      ...blocks,
      ...swatches.flatMap((r) =>
        r.cards.map((c, k) =>
          [swatchBlock(r.id, k), { plan: c.size, shots: c.shots }] as const,
        ),
      ),
    ]);
    // a recalculated block reads the pictures of the block it came from
    for (const b of blocks.values())
      if (b.picturesOf && !cards.has(b.picturesOf))
        cards.set(b.picturesOf, b);
    const keys = (await idbKeys('kv')).filter((k) =>
      k.startsWith(KEYS.photoPrefix),
    );
    const one = async (key: string): Promise<FilePicture | undefined> => {
      const { fittedAt, block, photo } = pictureKeyParts(key);
      const b = cards.get(block);
      if (!b) return undefined;
      try {
        const p = await stored(key);
        const corners = b.shots?.find((s) => s.photo === photo)?.corners;
        if (!p || !b.plan || !corners) return undefined;
        const small = await smallCopy(p, pxPerMm(corners, b.plan));
        return toFilePicture(fittedAt, block, photo, small);
      } catch {
        return undefined;
      }
    };
    keys.sort();
    const made: (FilePicture | undefined)[] = [];
    // a few workers at a time: more only compete with the page
    for (let i = 0; i < keys.length; i += AT_ONCE)
      made.push(...(await Promise.all(keys.slice(i, i + AT_ONCE).map(one))));
    return made.filter((p) => p !== undefined);
  } catch {
    return [];
  }
}

/**
 * Store the pictures of a loaded file, for the readings and swatch readings that are stored. What is there under the same photo stays,
 * so a small copy never replaces a full-size picture.
 */
export async function loadPictures(
  pictures: readonly FilePicture[],
): Promise<void> {
  if (!hasIdb() || !pictures.length) return;
  try {
    const blocks = new Set(
      readingsOfText((await readingsText()) ?? undefined).flatMap((b) => [
        b.id,
        ...(b.picturesOf ? [b.picturesOf] : []),
      ]),
    );
    for (const r of await swatchReadings())
      r.cards.forEach((_, k) => blocks.add(swatchBlock(r.id, k)));
    for (const f of pictures) {
      const key = pictureKey(f.fittedAt, f.block, f.photo);
      try {
        if (blocks.has(f.block) && (await stored(key)) === undefined)
          await idbWrite('kv', key, fromFilePicture(f));
      } catch {
        /* this picture is left out */
      }
    }
  } catch {
    /* nothing can be read, so nothing is written */
  }
}
