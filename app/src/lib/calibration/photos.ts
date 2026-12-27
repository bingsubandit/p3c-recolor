// What a calibration keeps of each photo, so that a later reading method can be applied without a new print or
// photo: a picture of the card (the card and 6 mm around it, at the size the photo was read at) in IndexedDB, and
// the numbers of the original reading (ShotFacts) in the readings block, which outlives the pictures. The picture
// is built from pixels alone, so no place, time, camera or file name can come with it (packing: pictureCodec.ts).
// Nothing here is used for a live reading.
import { linearToSrgb } from '../color';
import { KEYS, hasIdb, idbKeys, idbWrite, idbDelete } from '../state/storage';
import { runWorkerOnce } from '../workers';
import type { CardPlan } from './card';
import {
  cardHomography,
  cellStrips,
  sampleWin,
  stripWin,
  type CardMeasurement,
  type Corners,
} from './cardMeasure';
import { CARD } from './cardGeometry';
import type { CardSide } from './cardSide';
import {
  CLIP_LIN,
  MAX_NUB_BLACK,
  paperHalf,
  type ImageLike,
  type Pt,
} from './measure';
import type { PhotoColorSpace } from './photoDecode';
import {
  decodeRegion,
  encodeCut,
  type Cut,
  type Rect,
  type Region,
} from './pictureCodec';
import {
  shrinkPicture,
  smallPixels,
  type SmallPictureRecord,
} from './smallPicture';
import PictureWorker from './picture.worker?worker&inline';
import type { QualityIssue } from './photoQuality';
import type { LensWarp } from './raw/lens';

/** Background kept around the four corners, card mm: the foot (1.5 mm) and its tab (4 mm) need 5.5. */
export const CROP_MARGIN_MM = 6;

/** Negative linear values a RAW decode cut to zero: `by[i]` belongs at `dataF32[at[i]]`. */
export interface Below {
  at: Uint32Array;
  by: Float32Array;
}

/** One photo as the marker holds it when its reading is used. */
export interface ShotInput {
  image: ImageLike;
  below?: Below;
  corners: Corners;
  /** the detector's covariance; absent: the corners were placed by hand */
  cornerCov?: number[][];
  paper?: Pt;
  missing: { black: boolean; white: boolean };
  /** the user says the photo shows the front, against the colours */
  front: boolean;
  side?: CardSide;
  result: CardMeasurement | string;
  /** guard verdict of every window read ('' = passed), by the window's key */
  verdicts: Record<string, string>;
  issues: readonly QualityIssue[];
  raw?: {
    matrix: number[];
    whiteBalance: number[];
    lens?: LensWarp;
  };
  warnings?: string[];
}

/** The numbers of one photo, kept with the readings (they stay when the pictures are given up). */
export interface ShotFacts {
  /** 1-based position among the photos of the calibration, as `PhotoReading.photo` */
  photo: number;
  size: { width: number; height: number };
  space: PhotoColorSpace | 'linear';
  corners: Corners;
  cornerCov?: number[][];
  byHand: boolean;
  /** the rectangle of the photo the picture holds */
  crop: Rect;
  paper?: Pt;
  missing: { black: boolean; white: boolean };
  front: boolean;
  side?: CardSide;
  raw?: ShotInput['raw'];
  warnings?: string[];
  verdicts: Record<string, string>;
  issues: { code: string; severity: string; nubs: number[] }[];
  /** black strips (indices of the plan's strips) left out of the card-wide reference for reading too bright */
  brightStrips?: number[];
  /** the original reading of every cell, or why there is none */
  measured?: Omit<CardMeasurement, 'unreadable'> & {
    unreadable: [number, string][];
  };
  error?: string;
}

/**
 * The black strips the reader leaves out of the card-wide reference for reading too bright. measureCard does not
 * say which: this asks its own window reader for the same window (the strip between the middle of the top and the
 * bottom patch row) and applies the same limit. A strip out of place (g3) is not judged: its window may miss it.
 */
export function brightBlackStrips(
  s: Pick<ShotInput, 'image' | 'corners' | 'missing' | 'verdicts'>,
  plan: Pick<CardPlan, 'width' | 'height' | 'strips'>,
): number[] {
  const H = cardHomography(plan.width, plan.height, s.corners);
  if (!H || s.missing.black) return [];
  return plan.strips.flatMap((strip, i) => {
    const verdict = s.verdicts[`s${i}`];
    if (strip.kind !== 'black' || strip.nub < 0) return [];
    // a strip with an edge in it (g4) is judged too: glare over part of the strip fails that test
    if (verdict === undefined || verdict === 'g3') return [];
    const med = sampleWin(
      s.image,
      H,
      stripWin(strip, CARD.patch / 2, plan.height - CARD.patch / 2),
    );
    return med.reduce((a, v) => a + v, 0) / 3 > MAX_NUB_BLACK ? [i] : [];
  });
}

/** `MeasuredNub` text of a patch whose own black strip reads too bright. */
export const BESIDE_BRIGHT_TEXT = 'the black strip beside it reads too bright';

/**
 * measureCard's result without the patches beside a black strip that reads too bright. A patch needs its own good black
 * strip as it needs its own white one: measureCard takes a patch's black from its row's window of that strip, and
 * that window can pass the limit while the strip as a whole does not, so the strip's glare would be subtracted
 * from the patch as black.
 */
export function withOwnBlackStrips(
  m: CardMeasurement,
  s: Pick<ShotInput, 'image' | 'corners' | 'missing' | 'verdicts'>,
  plan: CardPlan,
): CardMeasurement {
  const bright = brightBlackStrips(s, plan);
  const unreadable = new Map(m.unreadable);
  const nubs = m.nubs.filter((read) => {
    const n = plan.nubs[read.index];
    if (n.kind !== 'recipe') return true;
    if (!bright.includes(plan.strips.indexOf(cellStrips(plan, n.col).k)))
      return true;
    unreadable.set(n.index, BESIDE_BRIGHT_TEXT);
    return false;
  });
  return nubs.length === m.nubs.length ? m : { ...m, nubs, unreadable };
}

/** Photo px per mm of card, from the corners and the card's size. */
export function pxPerMm(
  [a, b, c, d]: Corners,
  plan: Pick<CardPlan, 'width' | 'height'>,
): number {
  const len = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y);
  return (
    ((len(a, b) + len(d, c)) / plan.width +
      (len(a, d) + len(b, c)) / plan.height) /
    4
  );
}

/** The rectangle of the photo around the card: the corners' bounding box and the margin. */
export function cropRect(
  corners: Corners,
  image: { width: number; height: number },
  plan: Pick<CardPlan, 'width' | 'height'>,
): Rect {
  const m = CROP_MARGIN_MM * pxPerMm(corners, plan);
  const xs = corners.map((p) => p.x),
    ys = corners.map((p) => p.y);
  return within(
    image,
    Math.min(...xs) - m,
    Math.min(...ys) - m,
    Math.max(...xs) + m,
    Math.max(...ys) + m,
  );
}

/** The whole pixels from (x0, y0) to (x1, y1) that the photo has (at least one). */
function within(
  image: { width: number; height: number },
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Rect {
  const clamp = (v: number, hi: number) => Math.min(hi, Math.max(0, v));
  const x = clamp(Math.floor(x0), image.width - 1),
    y = clamp(Math.floor(y0), image.height - 1);
  return {
    x,
    y,
    width: clamp(Math.ceil(x1) + 1, image.width) - x || 1,
    height: clamp(Math.ceil(y1) + 1, image.height) - y || 1,
  };
}

export function shotFacts(
  s: ShotInput,
  photo: number,
  plan: Pick<CardPlan, 'width' | 'height' | 'strips'>,
): ShotFacts {
  const m = typeof s.result === 'string' ? undefined : s.result;
  const bright = brightBlackStrips(s, plan);
  return {
    photo,
    size: { width: s.image.width, height: s.image.height },
    space: s.image.linear ? 'linear' : (s.image.colorSpace ?? 'srgb'),
    corners: s.corners.map((p) => ({ x: p.x, y: p.y })) as Corners,
    ...(s.cornerCov ? { cornerCov: s.cornerCov } : {}),
    byHand: !s.cornerCov,
    crop: cropRect(s.corners, s.image, plan),
    ...(s.paper ? { paper: { x: s.paper.x, y: s.paper.y } } : {}),
    missing: s.missing,
    front: s.front,
    ...(s.side ? { side: s.side } : {}),
    ...(s.raw ? { raw: s.raw } : {}),
    ...(s.warnings?.length ? { warnings: s.warnings } : {}),
    verdicts: s.verdicts,
    ...(bright.length ? { brightStrips: bright } : {}),
    issues: s.issues.map(({ code, severity, nubs }) => ({
      code,
      severity,
      nubs,
    })),
    ...(m
      ? { measured: { ...m, unreadable: [...m.unreadable] } }
      : { error: s.result as string }),
  };
}

// ---- the picture --------------------------------------------------------------------------------------------

/**
 * One record per photo, in the `kv` store: this full-size one, or, where it was loaded from a setup file, the small
 * copy of it (smallPicture.ts, which also says how such a copy may be read again).
 */
export type StoredPicture = PictureRecord | SmallPictureRecord;

export interface PictureRecord {
  v: 1;
  /** size of the photo the regions are cut from */
  width: number;
  height: number;
  space: PhotoColorSpace | 'linear';
  card: Region;
  paper?: Region;
}

/** A copy of the pixels of a rectangle: the decoded 8-bit values, or a RAW photo's linear ones. */
export function cutPixels(img: ImageLike, r: Rect, below?: Below): Cut {
  const f32 = img.linear ? img.dataF32 : undefined;
  const source = f32 ?? img.data;
  const rgb = f32
    ? new Float32Array(r.width * r.height * 3)
    : new Uint8Array(r.width * r.height * 3);
  for (let y = 0; y < r.height; y++)
    for (let x = 0; x < r.width; x++) {
      const s = ((y + r.y) * img.width + x + r.x) * 4,
        d = (y * r.width + x) * 3;
      for (let c = 0; c < 3; c++) rgb[d + c] = source[s + c];
    }
  if (f32 && below)
    for (let i = 0; i < below.at.length; i++) {
      const at = below.at[i],
        p = Math.floor(at / 4);
      const x = (p % img.width) - r.x,
        y = Math.floor(p / img.width) - r.y;
      if (x >= 0 && y >= 0 && x < r.width && y < r.height)
        rgb[(y * r.width + x) * 3 + (at % 4)] = below.by[i];
    }
  return { ...r, rgb };
}

/** The photo px `samplePatch` reads for the marked paper. */
function paperRect(img: ImageLike, paper: Pt): Rect {
  const half = paperHalf(img);
  return within(
    img,
    paper.x - half,
    paper.y - half,
    paper.x + half,
    paper.y + half,
  );
}

export async function encodePicture(
  s: Pick<ShotInput, 'image' | 'below' | 'corners' | 'paper'>,
  plan: Pick<CardPlan, 'width' | 'height'>,
  encode: (cut: Cut) => Promise<Region> = encodeCut,
): Promise<PictureRecord> {
  const rects = [
    cropRect(s.corners, s.image, plan),
    ...(s.paper ? [paperRect(s.image, s.paper)] : []),
  ];
  const cuts = rects.map((r) => cutPixels(s.image, r, s.below));
  const head = {
    v: 1 as const,
    width: s.image.width,
    height: s.image.height,
    space: s.image.linear
      ? ('linear' as const)
      : (s.image.colorSpace ?? 'srgb'),
  };
  const [card, paper] = await Promise.all(cuts.map(encode));
  return { ...head, card, ...(paper ? { paper } : {}) };
}

/** What the worker is asked: to pack a rectangle, or to make the small copy of a picture. */
export type PictureJob =
  { cut: Cut } | { shrink: PictureRecord; pxPerMm: number };

/** In a worker; on the main thread where there are none (tests). */
async function away<T>(
  job: PictureJob,
  here: () => Promise<T>,
  transfer: Transferable[] = [],
): Promise<T> {
  if (typeof Worker === 'undefined') return here();
  return runWorkerOnce<T, { done?: T; error?: string }>(
    new PictureWorker(),
    job,
    {
      transfer,
      onMessage: ({ done, error }) => {
        if (!done) throw new Error(error);
        return { value: done };
      },
    },
  );
}

const encodeAway = (cut: Cut): Promise<Region> =>
  away({ cut }, () => encodeCut(cut), [cut.rgb.buffer]);

/** The small copy of a stored picture; one that is small already is itself. */
export const smallCopy = async (
  p: StoredPicture,
  px: number,
): Promise<SmallPictureRecord> =>
  'small' in p
    ? p
    : away({ shrink: p, pxPerMm: px }, () => shrinkPicture(p, px));

/**
 * The picture on the pixel grid of the photo (black outside what was kept). 8-bit photos give their decoded values
 * back; a RAW picture is linear, cut at zero as its decoder cuts the photo, and clipped exactly where it was. A
 * small copy is linear too, and is read by the rules of smallPicture.ts.
 */
export async function readPicture(p: StoredPicture): Promise<ImageLike> {
  const n = p.width * p.height * 4;
  const data = new Uint8ClampedArray(n);
  const small = 'small' in p;
  const dataF32 =
    small || p.space === 'linear' ? new Float32Array(n) : undefined;
  const above = Math.fround(CLIP_LIN * (1 + 1e-6)),
    under = Math.fround(CLIP_LIN * (1 - 1e-6));
  if (small)
    for (const r of [p.paper, p.card]) {
      if (!r) continue;
      const rgb = await smallPixels(r, p.space === 'linear');
      for (let y = 0; y < r.from.height; y++)
        for (let x = 0; x < r.from.width; x++) {
          const i = (y * r.from.width + x) * 3,
            o = ((y + r.y) * p.width + x + r.x) * 4;
          for (let c = 0; c < 3; c++) {
            dataF32![o + c] = rgb[i + c];
            data[o + c] = Math.round(
              255 * linearToSrgb(Math.max(0, Math.min(1, rgb[i + c]))),
            );
          }
          data[o + 3] = 255;
          dataF32![o + 3] = 1;
        }
    }
  for (const r of small ? [] : [p.paper, p.card]) {
    if (!r) continue;
    const { rgb, clipped } = await decodeRegion(r);
    for (let y = 0; y < r.height; y++)
      for (let x = 0; x < r.width; x++) {
        const i = y * r.width + x,
          o = ((y + r.y) * p.width + x + r.x) * 4;
        for (let c = 0; c < 3; c++) {
          let v = rgb[i * 3 + c];
          if (dataF32) {
            v =
              clipped![i] & (1 << c)
                ? Math.max(v, above)
                : Math.max(0, Math.min(v, under));
            dataF32[o + c] = v;
            data[o + c] = Math.round(255 * linearToSrgb(Math.min(1, v)));
          } else data[o + c] = v;
        }
        data[o + 3] = 255;
        if (dataF32) dataF32[o + 3] = 1;
      }
  }
  const size = { width: p.width, height: p.height, data };
  return dataF32
    ? { ...size, linear: true as const, dataF32 }
    : { ...size, colorSpace: p.space as PhotoColorSpace };
}

// ---- store --------------------------------------------------------------------------------------------------

/** The key of a picture: the fit time first (the oldest is given up first), then the readings block and photo. */
export const pictureKey = (
  fittedAt: string,
  block: string,
  photo: number,
): string => `${KEYS.photoPrefix}${fittedAt}|${block}|${photo}`;
export const pictureKeyParts = (key: string) => {
  const [fittedAt, block, photo] = key
    .slice(KEYS.photoPrefix.length)
    .split('|');
  return { fittedAt, block, photo: Number(photo) };
};

/** Store the pictures of one readings block; a picture that cannot be made or stored is left out. */
export async function savePictures(
  block: { id: string; fittedAt: string },
  shots: readonly { photo: number; input: ShotInput }[],
  plan: Pick<CardPlan, 'width' | 'height'>,
): Promise<void> {
  if (!hasIdb()) return;
  for (const { photo, input } of shots) {
    try {
      await idbWrite(
        'kv',
        pictureKey(block.fittedAt, block.id, photo),
        await encodePicture(input, plan, encodeAway),
      );
    } catch {
      /* no CompressionStream, or out of memory: the readings are kept without the picture */
    }
  }
}

/** How the `block` part of a swatch photo's picture key starts (swatchPhotos.ts). */
export const SWATCH_BLOCK = 'swatch-';

/** Delete the pictures of blocks that are not in `keep`; `swatchOnly`: of swatch photos alone. */
export async function prunePictures(
  keep: ReadonlySet<string>,
  swatchOnly = false,
): Promise<void> {
  for (const key of await idbKeys('kv')) {
    if (!key.startsWith(KEYS.photoPrefix)) continue;
    const { block } = pictureKeyParts(key);
    if (!keep.has(block) && (!swatchOnly || block.startsWith(SWATCH_BLOCK)))
      await idbDelete('kv', key);
  }
}
