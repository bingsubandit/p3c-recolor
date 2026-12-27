// What a calibration keeps of each photo, so that a later reading method can be applied without a new print or
// photo: a small picture of the card (the card and 6 mm around it at 6 px per mm) in IndexedDB, and the numbers
// of the original reading (ShotFacts) in the readings block, which outlives the pictures. The picture is built
// from pixels alone, so no place, time, camera or file name can come with it. Nothing here is used for a live
// reading.
//
// Format of a region. Linear sRGB; area average down to the target scale; a noise model variance = a x + b fitted
// to the averaged picture; the square-root curve t(x) = (2 / a)(sqrt(a x + b) - sqrt(b)) (linear below zero), on
// which the noise is 1 everywhere; rounding in steps of 1 with a seeded offset added before and subtracted after
// (subtractive dither); per row the cheapest of five predictors; deflate. A second layer holds the share of
// clipped source pixels of each averaged pixel.
//
// Reading it back: linear interpolation on the grid of the original photo, and `ImageLike.pixCorr`, the correlated
// area of the interpolated pixels (the guards' standard errors count area / pixCorr independent samples).
import { linearToSrgb, srgbToLinear, type RGB } from '../color';
import { mulberry32 } from '../rng';
import { KEYS, hasIdb, idbKeys, idbWrite, idbDelete } from '../state/storage';
import type { CardPlan } from './card';
import type { CardMeasurement, Corners } from './cardMeasure';
import type { CardSide } from './cardSide';
import { PIX_CORR } from './guards';
import { CLIP_LIN, paperHalf, type ImageLike, type Pt } from './measure';
import { P3_TO_SRGB, type PhotoColorSpace } from './photoDecode';
import type { QualityIssue } from './photoQuality';
import type { LensWarp } from './raw/lens';

/** Background kept around the four corners, card mm: the foot (1.5 mm) and its tab (4 mm) need 5.5. */
export const CROP_MARGIN_MM = 6;
/** Pixels per card mm of the small picture; a photo with fewer is not resized. */
export const PICTURE_PX_PER_MM = 6;
const DITHER_SEED = 7;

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

export interface CropGeometry {
  x: number;
  y: number;
  /** size of the crop in photo px */
  cw: number;
  ch: number;
  /** size of the small picture */
  w: number;
  h: number;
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
  crop: CropGeometry;
  paper?: Pt;
  missing: { black: boolean; white: boolean };
  front: boolean;
  side?: CardSide;
  raw?: ShotInput['raw'];
  warnings?: string[];
  verdicts: Record<string, string>;
  issues: { code: string; severity: string; nubs: number[] }[];
  /** the original reading of every cell, or why there is none */
  measured?: Omit<CardMeasurement, 'unreadable'> & {
    unreadable: [number, string][];
  };
  error?: string;
}

/** The photo px of the crop and the size of the small picture, from the corners and the card's size. */
export function cropGeometry(
  corners: Corners,
  image: { width: number; height: number },
  plan: Pick<CardPlan, 'width' | 'height'>,
): CropGeometry {
  const [a, b, c, d] = corners;
  const len = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y);
  const pxPerMm =
    ((len(a, b) + len(d, c)) / plan.width +
      (len(a, d) + len(b, c)) / plan.height) /
    4;
  const m = CROP_MARGIN_MM * pxPerMm;
  const xs = corners.map((p) => p.x),
    ys = corners.map((p) => p.y);
  const clamp = (v: number, hi: number) => Math.min(hi, Math.max(0, v));
  const x = clamp(Math.floor(Math.min(...xs) - m), image.width - 1);
  const y = clamp(Math.floor(Math.min(...ys) - m), image.height - 1);
  const cw = clamp(Math.ceil(Math.max(...xs) + m) + 1, image.width) - x || 1;
  const ch = clamp(Math.ceil(Math.max(...ys) + m) + 1, image.height) - y || 1;
  const f = Math.max(1, pxPerMm / PICTURE_PX_PER_MM);
  return {
    x,
    y,
    cw,
    ch,
    w: Math.max(1, Math.round(cw / f)),
    h: Math.max(1, Math.round(ch / f)),
  };
}

export function shotFacts(
  s: ShotInput,
  photo: number,
  plan: Pick<CardPlan, 'width' | 'height'>,
): ShotFacts {
  const m = typeof s.result === 'string' ? undefined : s.result;
  return {
    photo,
    size: { width: s.image.width, height: s.image.height },
    space: s.image.linear ? 'linear' : (s.image.colorSpace ?? 'srgb'),
    corners: s.corners.map((p) => ({ x: p.x, y: p.y })) as Corners,
    ...(s.cornerCov ? { cornerCov: s.cornerCov } : {}),
    byHand: !s.cornerCov,
    crop: cropGeometry(s.corners, s.image, plan),
    ...(s.paper ? { paper: { x: s.paper.x, y: s.paper.y } } : {}),
    missing: s.missing,
    front: s.front,
    ...(s.side ? { side: s.side } : {}),
    ...(s.raw ? { raw: s.raw } : {}),
    ...(s.warnings?.length ? { warnings: s.warnings } : {}),
    verdicts: s.verdicts,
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

// ---- the noise correlation of a small picture ---------------------------------------------------------------

/** The photo's own correlation along one axis, as a filter: sum of covariances over variance = 8 / 3. */
const PHOTO_KERNEL = [0.25, 0.5, 0.25];

/**
 * How much the sum of covariances over variance grows along one axis when pixels correlated like the photo's are
 * averaged over `f` and interpolated back linearly, relative to the photo's own 8 / 3. Both filters are applied to
 * unit noise on a line of 40 averaged pixels; the figures are taken over its middle.
 */
export function axisCorrelationGain(f: number): number {
  if (f <= 1) return 1;
  const R = 40,
    n = Math.round(R * f);
  const box = Array.from({ length: R }, (_, i) => {
    const out = new Array<number>(n).fill(0);
    for (let x = 0; x < n; x++) {
      const w = Math.max(0, Math.min(x + 1, (i + 1) * f) - Math.max(x, i * f));
      if (w)
        for (let j = -1; j <= 1; j++)
          if (x + j >= 0 && x + j < n)
            out[x + j] += (w / f) * PHOTO_KERNEL[j + 1];
    }
    return out;
  });
  const rows = Array.from({ length: n }, (_, x) => {
    const p = Math.max(0, Math.min(R - 1, (x + 0.5) / f - 0.5));
    const i = Math.min(R - 2, Math.floor(p)),
      a = p - i;
    return box[i].map((v, q) => (1 - a) * v + a * box[i + 1][q]);
  });
  const total = new Array<number>(n).fill(0);
  for (const r of rows) r.forEach((v, q) => (total[q] += v));
  let variance = 0,
    covariance = 0;
  for (let x = Math.round(n * 0.3); x < Math.round(n * 0.7); x++)
    rows[x].forEach((v, q) => {
      variance += v * v;
      covariance += v * total[q];
    });
  return covariance / variance / (8 / 3);
}

/** `ImageLike.pixCorr` of a region resized by `fx`, `fy`. */
export const pixCorrOf = (fx: number, fy: number): number =>
  PIX_CORR * axisCorrelationGain(fx) * axisCorrelationGain(fy);

// ---- encoding -----------------------------------------------------------------------------------------------

export interface Region extends CropGeometry {
  /** noise model of the small picture: variance = a x + b */
  a: number;
  b: number;
  /** the residuals need two byte planes */
  wide: boolean;
  data: Uint8Array;
  clip: Uint8Array;
}

/** One record per photo, in the `kv` store. */
export interface PictureRecord {
  v: 1;
  width: number;
  height: number;
  space: PhotoColorSpace | 'linear';
  card: Region;
  paper?: Region;
}

/** A rectangle of the photo as linear sRGB, three floats per pixel, negative values kept. */
function linearRect(
  img: ImageLike,
  g: Pick<CropGeometry, 'x' | 'y' | 'cw' | 'ch'>,
  below?: Below,
): Float32Array {
  const out = new Float32Array(g.cw * g.ch * 3);
  const f32 = img.linear ? img.dataF32 : undefined;
  const lut = f32
    ? undefined
    : Float64Array.from({ length: 256 }, (_, v) => srgbToLinear(v / 255));
  const p3 = !f32 && img.colorSpace === 'display-p3';
  for (let y = 0; y < g.ch; y++)
    for (let x = 0; x < g.cw; x++) {
      const s = ((y + g.y) * img.width + x + g.x) * 4,
        d = (y * g.cw + x) * 3;
      if (f32) for (let c = 0; c < 3; c++) out[d + c] = f32[s + c];
      else if (p3) {
        const r = lut![img.data[s]],
          gr = lut![img.data[s + 1]],
          b = lut![img.data[s + 2]];
        for (let c = 0; c < 3; c++) {
          const m = P3_TO_SRGB[c];
          out[d + c] = m[0] * r + m[1] * gr + m[2] * b;
        }
      } else for (let c = 0; c < 3; c++) out[d + c] = lut![img.data[s + c]];
    }
  if (below)
    for (let i = 0; i < below.at.length; i++) {
      const at = below.at[i],
        p = Math.floor(at / 4);
      const x = (p % img.width) - g.x,
        y = Math.floor(p / img.width) - g.y;
      if (x >= 0 && y >= 0 && x < g.cw && y < g.ch)
        out[(y * g.cw + x) * 3 + (at % 4)] = below.by[i];
    }
  return out;
}

/** For each of `n` output pixels, the source pixels it covers along one axis and their shares. */
function boxWeights(src: number, n: number): [number, number][][] {
  const f = src / n;
  return Array.from({ length: n }, (_, i) => {
    const a = i * f,
      b = (i + 1) * f;
    const out: [number, number][] = [];
    for (let j = Math.floor(a); j < b - 1e-9 && j < src; j++)
      out.push([j, (Math.min(b, j + 1) - Math.max(a, j)) / f]);
    return out;
  });
}

function average(src: Float32Array, g: CropGeometry) {
  const d = new Float32Array(g.w * g.h * 3);
  const clip = new Uint8Array(g.w * g.h);
  const wx = boxWeights(g.cw, g.w),
    wy = boxWeights(g.ch, g.h);
  for (let y = 0; y < g.h; y++)
    for (let x = 0; x < g.w; x++) {
      const o = y * g.w + x;
      let share = 0;
      for (const [j, q] of wy[y])
        for (const [i, p] of wx[x]) {
          const s = (j * g.cw + i) * 3,
            z = p * q;
          for (let c = 0; c < 3; c++) d[o * 3 + c] += z * src[s + c];
          if (
            src[s] >= CLIP_LIN ||
            src[s + 1] >= CLIP_LIN ||
            src[s + 2] >= CLIP_LIN
          )
            share += z;
        }
      clip[o] = Math.round(255 * Math.min(1, share));
    }
  return { d, clip };
}

/** variance = a x + b from second differences along rows, robust per brightness level, then over the levels. */
function fitNoise(d: Float32Array, w: number, h: number) {
  const BINS = 24;
  const diff: number[][] = Array.from({ length: BINS }, () => []),
    level: number[][] = Array.from({ length: BINS }, () => []);
  for (let y = 0; y < h; y++)
    for (let x = 1; x < w - 1; x += 2)
      for (let c = 0; c < 3; c++) {
        const i = (y * w + x) * 3 + c;
        const bin = Math.floor(
          BINS * Math.sqrt(Math.max(0, Math.min(0.999, d[i]))),
        );
        diff[bin].push(Math.abs(d[i - 3] + d[i + 3] - 2 * d[i]));
        level[bin].push(d[i]);
      }
  const med = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1];
  const pts = diff.flatMap((v, i) =>
    v.length > 200
      ? [
          {
            x: Math.max(0, med(level[i])),
            // a second difference of independent noise has 6 times its variance
            v: Math.max((med(v) / 0.6745) ** 2 / 6, 1e-12),
          },
        ]
      : [],
  );
  // the variance of 16-bit rounding is the least any picture holds
  const floor = (1 / 65535) ** 2 / 12;
  let best = { a: 1e-6, b: 1e-6 },
    cost = Infinity;
  if (pts.length)
    for (let la = -9; la <= -2; la += 0.05)
      for (let lb = Math.log10(floor); lb <= -4; lb += 0.1) {
        const a = 10 ** la,
          b = 10 ** lb;
        let c = 0;
        for (const p of pts) c += Math.abs(Math.log((a * p.x + b) / p.v));
        if (c < cost) {
          cost = c;
          best = { a, b };
        }
      }
  return best;
}

const curve = (a: number, b: number, x: number): number =>
  x >= 0 ? (2 / a) * (Math.sqrt(a * x + b) - Math.sqrt(b)) : x / Math.sqrt(b);
const uncurve = (a: number, b: number, t: number): number =>
  t >= 0 ? (((a * t) / 2 + Math.sqrt(b)) ** 2 - b) / a : t * Math.sqrt(b);

/** The five predictors of value `i` of a row-major picture of one channel. */
function predict(
  q: Int32Array,
  mode: number,
  x: number,
  y: number,
  i: number,
  w: number,
): number {
  const A = x ? q[i - 1] : y ? q[i - w] : 0,
    B = y ? q[i - w] : A,
    C = x && y ? q[i - w - 1] : B,
    D = y && x < w - 1 ? q[i - w + 1] : B;
  if (mode === 0) return A;
  if (mode === 1) return B;
  if (mode === 2)
    return C >= Math.max(A, B)
      ? Math.min(A, B)
      : C <= Math.min(A, B)
        ? Math.max(A, B)
        : A + B - C;
  if (mode === 3) return Math.round((A + B) / 2);
  return Math.round((A + B + C + D) / 4);
}

const compress = (kind: 'c' | 'd', data: Uint8Array): Promise<Uint8Array> => {
  const s =
    kind === 'c'
      ? new CompressionStream('deflate-raw')
      : new DecompressionStream('deflate-raw');
  const w = s.writable.getWriter();
  // a failure shows on the reading side
  w.write(data as Uint8Array<ArrayBuffer>).catch(() => {});
  w.close().catch(() => {});
  return new Response(s.readable).arrayBuffer().then((b) => new Uint8Array(b));
};

/** Encode one rectangle of a photo. */
export async function encodeRegion(
  img: ImageLike,
  g: CropGeometry,
  below?: Below,
): Promise<Region> {
  const { d, clip } = average(linearRect(img, g, below), g);
  const { a, b } = fitNoise(d, g.w, g.h);
  const n = g.w * g.h;
  const rng = mulberry32(DITHER_SEED);
  const q = [0, 1, 2].map(() => new Int32Array(n));
  for (let i = 0; i < n * 3; i++)
    q[i % 3][(i / 3) | 0] = Math.round(curve(a, b, d[i]) + rng() - 0.5);
  // channels apart; per row a byte naming the predictor, then the low bytes; the high bytes follow all rows
  const low = new Uint8Array(3 * g.h * (g.w + 1)),
    high = new Uint8Array(3 * n);
  const row = new Int32Array(g.w),
    best = new Int32Array(g.w);
  let wide = false,
    lo = 0,
    hi = 0;
  for (let c = 0; c < 3; c++)
    for (let y = 0; y < g.h; y++) {
      let cost = Infinity,
        mode = 0;
      for (let m = 0; m < 5; m++) {
        let s = 0;
        for (let x = 0; x < g.w; x++) {
          const i = y * g.w + x;
          const e = q[c][i] - predict(q[c], m, x, y, i, g.w);
          row[x] = e >= 0 ? 2 * e : -2 * e - 1;
          s += Math.log2(1 + row[x]);
        }
        if (s < cost) {
          cost = s;
          mode = m;
          best.set(row);
        }
      }
      low[lo++] = mode;
      for (let x = 0; x < g.w; x++) {
        low[lo++] = best[x] & 255;
        const top = best[x] >> 8;
        high[hi++] = top;
        if (top) wide = true;
      }
    }
  const all = new Uint8Array(low.length + (wide ? high.length : 0));
  all.set(low);
  if (wide) all.set(high, low.length);
  return {
    ...g,
    a,
    b,
    wide,
    data: await compress('c', all),
    clip: await compress('c', clip),
  };
}

/** The small picture of a region: linear values (dither removed) and the clipped share (0..255). */
export async function decodeRegion(
  r: Region,
): Promise<{ d: Float32Array; clip: Uint8Array }> {
  const all = await compress('d', r.data);
  const n = r.w * r.h;
  const q = [0, 1, 2].map(() => new Int32Array(n));
  const lowLength = 3 * r.h * (r.w + 1);
  let lo = 0,
    hi = lowLength;
  for (let c = 0; c < 3; c++)
    for (let y = 0; y < r.h; y++) {
      const mode = all[lo++];
      for (let x = 0; x < r.w; x++) {
        const i = y * r.w + x;
        const z = all[lo++] | (r.wide ? all[hi++] << 8 : 0);
        q[c][i] =
          predict(q[c], mode, x, y, i, r.w) + (z & 1 ? -(z + 1) / 2 : z / 2);
      }
    }
  const rng = mulberry32(DITHER_SEED);
  const d = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++)
    d[i] = uncurve(r.a, r.b, q[i % 3][(i / 3) | 0] - (rng() - 0.5));
  return { d, clip: await compress('d', r.clip) };
}

/** The photo px of the paper patch `samplePatch` reads, with one averaged pixel to spare on every side. */
function paperGeometry(img: ImageLike, paper: Pt, f: number): CropGeometry {
  const half = paperHalf(img),
    m = Math.ceil(2 * f);
  const x = Math.max(0, Math.floor(paper.x - half) - m),
    y = Math.max(0, Math.floor(paper.y - half) - m);
  const cw =
    Math.max(x + 1, Math.min(img.width, Math.ceil(paper.x + half) + m + 1)) - x,
    ch =
      Math.max(y + 1, Math.min(img.height, Math.ceil(paper.y + half) + m + 1)) -
      y;
  return {
    x: Math.min(x, img.width - 1),
    y: Math.min(y, img.height - 1),
    cw,
    ch,
    w: Math.max(1, Math.round(cw / f)),
    h: Math.max(1, Math.round(ch / f)),
  };
}

export async function encodePicture(
  s: Pick<ShotInput, 'image' | 'below' | 'corners' | 'paper'>,
  plan: Pick<CardPlan, 'width' | 'height'>,
): Promise<PictureRecord> {
  const g = cropGeometry(s.corners, s.image, plan);
  const paper = s.paper
    ? await encodeRegion(
        s.image,
        paperGeometry(s.image, s.paper, g.cw / g.w),
        s.below,
      )
    : undefined;
  return {
    v: 1,
    width: s.image.width,
    height: s.image.height,
    space: s.image.linear ? 'linear' : (s.image.colorSpace ?? 'srgb'),
    card: await encodeRegion(s.image, g, s.below),
    ...(paper ? { paper } : {}),
  };
}

/**
 * The picture on the pixel grid of the original photo (black outside what was kept), read like a linear photo.
 * A pixel over a mostly clipped source has its brightest channel at the clip level at least; a RAW picture is cut
 * at zero, as its decoder cuts the photo.
 */
export async function readPicture(p: PictureRecord): Promise<ImageLike> {
  const n = p.width * p.height * 4;
  const dataF32 = new Float32Array(n),
    data = new Uint8ClampedArray(n);
  for (const r of [p.paper, p.card]) {
    if (!r) continue;
    const { d, clip } = await decodeRegion(r);
    const fx = r.cw / r.w,
      fy = r.ch / r.h;
    const at = (m: number, f: number, size: number) => {
      const t = Math.max(0, Math.min(size - 1, (m + 0.5) / f - 0.5));
      const i = Math.max(0, Math.min(size - 2, Math.floor(t)));
      return [i, t - i, Math.min(size - 1, i + 1)] as const;
    };
    const X = Array.from({ length: r.cw }, (_, x) => at(x, fx, r.w));
    for (let y = 0; y < r.ch; y++) {
      const [j, v, j1] = at(y, fy, r.h);
      const cy = Math.min(r.h - 1, Math.floor((y + 0.5) / fy));
      for (let x = 0; x < r.cw; x++) {
        const [i, u, i1] = X[x];
        const o = ((y + r.y) * p.width + x + r.x) * 4;
        const rgb: RGB = [0, 0, 0];
        for (let c = 0; c < 3; c++) {
          const value =
            (1 - v) *
              ((1 - u) * d[(j * r.w + i) * 3 + c] +
                u * d[(j * r.w + i1) * 3 + c]) +
            v *
              ((1 - u) * d[(j1 * r.w + i) * 3 + c] +
                u * d[(j1 * r.w + i1) * 3 + c]);
          rgb[c] = p.space === 'linear' ? Math.max(0, value) : value;
        }
        if (
          clip[cy * r.w + Math.min(r.w - 1, Math.floor((x + 0.5) / fx))] > 127
        ) {
          const top = rgb.indexOf(Math.max(...rgb));
          rgb[top] = Math.max(rgb[top], Math.fround(CLIP_LIN) + 1e-6);
        }
        for (let c = 0; c < 3; c++) {
          dataF32[o + c] = rgb[c];
          data[o + c] = 255 * linearToSrgb(Math.max(0, Math.min(1, rgb[c])));
        }
        dataF32[o + 3] = 1;
        data[o + 3] = 255;
      }
    }
  }
  const fx = p.card.cw / p.card.w,
    fy = p.card.ch / p.card.h;
  return {
    width: p.width,
    height: p.height,
    data,
    linear: true,
    dataF32,
    ...(fx > 1 || fy > 1 ? { pixCorr: pixCorrOf(fx, fy) } : {}),
  };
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
        await encodePicture(input, plan),
      );
    } catch {
      /* no CompressionStream, or out of memory: the readings are kept without the picture */
    }
  }
}

/** Delete the pictures of readings blocks that are not in `keep`. */
export async function prunePictures(keep: ReadonlySet<string>): Promise<void> {
  for (const key of await idbKeys('kv'))
    if (
      key.startsWith(KEYS.photoPrefix) &&
      !keep.has(pictureKeyParts(key).block)
    )
      await idbDelete('kv', key);
}
