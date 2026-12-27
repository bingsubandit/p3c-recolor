// The pixels of one rectangle of a photo, packed for the stored picture (photos.ts). Pure; runs in picture.worker.ts.
//
// 8-bit photos: the decoded values themselves. Per row the cheapest of five predictors, then deflate; lossless.
//
// RAW photos: linear values in steps of one noise sigma. A noise model variance = a x + b is fitted to the
// rectangle; on the square-root curve t(x) = (2 / a)(sqrt(a x + b) - sqrt(b)) (linear below zero) that noise is 1
// everywhere; t is rounded in steps of 1 with a seeded offset added before and subtracted after (subtractive
// dither), then packed like the 8-bit values. A rounded value may cross the clip level, so which channels of which
// pixels are clipped is kept beside it.
import { mulberry32 } from '../rng';
import { CLIP_LIN } from './measure';

const DITHER_SEED = 7;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The pixels of a rectangle, three values each: 8-bit codes, or linear values with those below zero. */
export interface Cut extends Rect {
  rgb: Uint8Array<ArrayBuffer> | Float32Array<ArrayBuffer>;
}

export interface Region extends Rect {
  /** the residuals need two byte planes */
  wide: boolean;
  data: Uint8Array;
  /** RAW only: the noise model variance = a x + b */
  noise?: { a: number; b: number };
  /** RAW only: per pixel, bit c set where channel c is at the clip level */
  clipped?: Uint8Array;
}

const stream = (
  s: CompressionStream | DecompressionStream,
  data: Uint8Array,
): Promise<Uint8Array> => {
  const w = s.writable.getWriter();
  // a failure shows on the reading side
  w.write(data as Uint8Array<ArrayBuffer>).catch(() => {});
  w.close().catch(() => {});
  return new Response(s.readable).arrayBuffer().then((b) => new Uint8Array(b));
};
export const deflate = (d: Uint8Array) =>
  stream(new CompressionStream('deflate-raw'), d);
export const inflate = (d: Uint8Array) =>
  stream(new DecompressionStream('deflate-raw'), d);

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
  // single precision: browsers differ in the last bits of pow and log
  return { a: Math.fround(best.a), b: Math.fround(best.b) };
}

const curve = (a: number, b: number, x: number): number =>
  x >= 0 ? (2 / a) * (Math.sqrt(a * x + b) - Math.sqrt(b)) : x / Math.sqrt(b);
function uncurve(a: number, b: number, t: number): number {
  if (t < 0) return t * Math.sqrt(b);
  const s = (a * t) / 2 + Math.sqrt(b);
  return (s * s - b) / a;
}

/** Five predictors of value `i` of a row-major picture of one channel. */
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
  if (mode === 3) return (A + B) >> 1;
  return (A + B + C + D + 2) >> 2;
}

/** Channels apart; per row a byte naming the predictor, then the low bytes; the high bytes follow all rows. */
function pack(q: Int32Array[], w: number, h: number) {
  const low = new Uint8Array(3 * h * (w + 1)),
    high = new Uint8Array(3 * w * h);
  const row = new Int32Array(w),
    best = new Int32Array(w);
  let wide = false,
    lo = 0,
    hi = 0;
  for (let c = 0; c < 3; c++)
    for (let y = 0; y < h; y++) {
      let cost = Infinity,
        mode = 0;
      for (let m = 0; m < 5; m++) {
        let s = 0;
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          const e = q[c][i] - predict(q[c], m, x, y, i, w);
          row[x] = e >= 0 ? 2 * e : -2 * e - 1;
          s += row[x];
        }
        if (s < cost) {
          cost = s;
          mode = m;
          best.set(row);
        }
      }
      low[lo++] = mode;
      for (let x = 0; x < w; x++) {
        low[lo++] = best[x] & 255;
        const top = best[x] >> 8;
        high[hi++] = top;
        if (top) wide = true;
      }
    }
  const bytes = new Uint8Array(low.length + (wide ? high.length : 0));
  bytes.set(low);
  if (wide) bytes.set(high, low.length);
  return { wide, bytes };
}

function unpack(
  bytes: Uint8Array,
  wide: boolean,
  w: number,
  h: number,
): Int32Array[] {
  const q = [0, 1, 2].map(() => new Int32Array(w * h));
  let lo = 0,
    hi = 3 * h * (w + 1);
  for (let c = 0; c < 3; c++)
    for (let y = 0; y < h; y++) {
      const mode = bytes[lo++];
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const z = bytes[lo++] | (wide ? bytes[hi++] << 8 : 0);
        q[c][i] =
          predict(q[c], mode, x, y, i, w) + (z & 1 ? -(z + 1) / 2 : z / 2);
      }
    }
  return q;
}

export async function encodeCut({ rgb, ...rect }: Cut): Promise<Region> {
  const { width: w, height: h } = rect;
  const n = w * h;
  const q = [0, 1, 2].map(() => new Int32Array(n));
  let noise: Region['noise'];
  let clipped: Uint8Array | undefined;
  if (rgb instanceof Float32Array) {
    noise = fitNoise(rgb, w, h);
    const rng = mulberry32(DITHER_SEED);
    clipped = new Uint8Array(n);
    for (let i = 0; i < n * 3; i++) {
      const p = (i / 3) | 0,
        c = i % 3;
      q[c][p] = Math.round(curve(noise.a, noise.b, rgb[i]) + rng() - 0.5);
      if (rgb[i] >= CLIP_LIN) clipped[p] |= 1 << c;
    }
  } else for (let i = 0; i < n * 3; i++) q[i % 3][(i / 3) | 0] = rgb[i];
  const { wide, bytes } = pack(q, w, h);
  return {
    ...rect,
    wide,
    data: await deflate(bytes),
    ...(noise ? { noise, clipped: await deflate(clipped!) } : {}),
  };
}

/** A region's values back, three per pixel: the 8-bit codes, or linear values with the dither removed. */
export async function decodeRegion(
  r: Region,
): Promise<{
  rgb: Uint8Array | Float32Array;
  clipped?: Uint8Array;
}> {
  const n = r.width * r.height;
  const q = unpack(await inflate(r.data), r.wide, r.width, r.height);
  if (!r.noise) {
    const rgb = new Uint8Array(n * 3);
    for (let i = 0; i < n * 3; i++) rgb[i] = q[i % 3][(i / 3) | 0];
    return { rgb };
  }
  const { a, b } = r.noise;
  const rng = mulberry32(DITHER_SEED);
  const rgb = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++)
    rgb[i] = uncurve(a, b, q[i % 3][(i / 3) | 0] - (rng() - 0.5));
  // a small copy (smallPicture.ts) keeps a share of clipped pixels instead
  return r.clipped ? { rgb, clipped: await inflate(r.clipped) } : { rgb };
}
