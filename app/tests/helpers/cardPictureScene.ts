// Synthetic card photos with sensor noise, JPEG- and RAW-like, for the tests of the stored card picture
// (lib/calibration/photos.ts).
import { linearToSrgb, srgbToLinear } from '../../src/lib/color';
import {
  planCard,
  type CardNub,
  type CardPlan,
} from '../../src/lib/calibration/card';
import {
  cardHomography,
  measureCard,
  project,
  type Corners,
} from '../../src/lib/calibration/cardMeasure';
import { encodedToLinearSrgb } from '../../src/lib/calibration/photoDecode';
import type { ImageLike } from '../../src/lib/calibration/measure';
import type { PictureRecord } from '../../src/lib/calibration/photos';
import { mulberry32 } from '../../src/lib/rng';
import { renderScene, type SceneOpts } from './cardScene';

export const plan = planCard();
export const COV = Array.from({ length: 8 }, (_, i) =>
  Array.from({ length: 8 }, (_, j) => (i === j ? 0.09 : 0)),
);

/** Unit noise correlated like a photo's: white noise through [1 2 1] / 4 along both axes. */
function noiseField(w: number, h: number, seed: number): Float32Array {
  const r = mulberry32(seed);
  const n = w * h * 3;
  const a = new Float32Array(n),
    b = new Float32Array(n),
    out = new Float32Array(n);
  for (let i = 0; i < n; i++)
    a[i] = Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
  const pass = (src: Float32Array, dst: Float32Array, step: number) => {
    for (let i = 0; i < n; i++)
      dst[i] =
        0.5 * src[i] +
        0.25 * src[i < step ? i : i - step] +
        0.25 * src[i + step < n ? i + step : i];
  };
  pass(a, b, 3);
  pass(b, out, 3 * w);
  for (let i = 0; i < n; i++) out[i] /= 0.375;
  return out;
}

export interface Base {
  w: number;
  h: number;
  lin: Float32Array;
  corners: Corners;
}
export function base(o: SceneOpts, p: CardPlan = plan): Base {
  const s = renderScene(p, { noise: 0, light: 0.1, lightDir: 20, ...o });
  const { width: w, height: h, data } = s.image;
  const lut = Array.from({ length: 256 }, (_, v) => srgbToLinear(v / 255));
  const lin = new Float32Array(w * h * 3);
  for (let p = 0; p < w * h; p++)
    for (let c = 0; c < 3; c++)
      // a smooth shade in float takes the values off the 8-bit levels of the rendering
      lin[p * 3 + c] =
        lut[data[p * 4 + c]] *
        (0.93 + (0.04 * (p % w)) / w - (0.03 * Math.floor(p / w)) / h);
  return { w, h, lin, corners: s.corners };
}

/** The base with sensor noise, as the JPEG or the RAW path delivers it (`level` 1: ordinary). */
export function shoot(
  b: Base,
  raw: boolean,
  level: number,
  seed: number,
): ImageLike {
  const z = level ? noiseField(b.w, b.h, seed) : undefined;
  const data = new Uint8ClampedArray(b.w * b.h * 4).fill(255);
  const dataF32 = raw ? new Float32Array(b.w * b.h * 4).fill(1) : undefined;
  for (let p = 0; p < b.w * b.h; p++)
    for (let c = 0; c < 3; c++) {
      const x = b.lin[p * 3 + c],
        n = z ? z[p * 3 + c] * level : 0;
      if (dataF32) {
        dataF32[p * 4 + c] = Math.max(
          0,
          x + n * Math.sqrt(1e-4 * Math.max(0, x) + 9e-8),
        );
        data[p * 4 + c] = 255 * linearToSrgb(Math.min(1, dataF32[p * 4 + c]));
      } else
        data[p * 4 + c] = Math.round(255 * linearToSrgb(Math.min(1, x)) + n);
    }
  return {
    width: b.w,
    height: b.h,
    data,
    ...(dataF32 ? { linear: true as const, dataF32 } : {}),
  };
}

/** The reading without the camera's rounding: the mean over six noisy shots left as floats. */
export function truthOf(b: Base, raw: boolean, level: number, p = plan) {
  const sum = new Map<number, number[]>();
  for (let seed = 101; seed <= 106; seed++) {
    const z = noiseField(b.w, b.h, seed);
    const data = new Uint8ClampedArray(b.w * b.h * 4).fill(255);
    const dataF32 = new Float32Array(b.w * b.h * 4).fill(1);
    for (let i = 0; i < b.lin.length; i++) {
      const x = b.lin[i],
        n = z[i] * level;
      const v = raw
        ? x + n * Math.sqrt(1e-4 * Math.max(0, x) + 9e-8)
        : srgbToLinear(Math.max(0, linearToSrgb(x) + n / 255));
      const o = Math.floor(i / 3) * 4 + (i % 3);
      dataF32[o] = Math.max(0, v);
      data[o] = 255 * linearToSrgb(Math.min(1, dataF32[o]));
    }
    const m = cells(
      read(
        { width: b.w, height: b.h, data, linear: true, dataF32 },
        b.corners,
        p,
      ),
      p,
    );
    for (const [i, n] of m) {
      const e = sum.get(i) ?? [0, 0, 0, 0];
      sum.set(i, [e[0] + n.lin[0], e[1] + n.lin[1], e[2] + n.lin[2], e[3] + 1]);
    }
  }
  return new Map(
    [...sum].map(([i, e]) => [i, [e[0] / e[3], e[1] / e[3], e[2] / e[3]]]),
  );
}

export const read = (image: ImageLike, corners: Corners, p = plan) =>
  measureCard({ image, corners, cornerCov: COV }, p);
export const cells = (m: ReturnType<typeof read>, p = plan) =>
  new Map(m.nubs.filter((n) => n.index < p.cells).map((n) => [n.index, n]));
export const bytes = (p: PictureRecord) =>
  [p.card, p.paper].reduce(
    (s, r) => s + (r ? r.data.length + (r.clipped?.length ?? 0) : 0),
    0,
  );

/** The photo px of the middle half of a cell. */
export function cellWindow(
  b: { corners: Corners },
  n: CardNub,
  p: CardPlan = plan,
): [number, number][] {
  const H = cardHomography(p.width, p.height, b.corners)!;
  const at = (u: number, v: number): [number, number] => {
    const q = project(H, u, v);
    return [Math.round(q.x), Math.round(q.y)];
  };
  const du = (n.u1 - n.u0) / 4,
    dv = (n.v1 - n.v0) / 4;
  // every pixel of the upright rectangle inside it
  const [p0, p1, p2, p3] = [
    at(n.u0 + du, n.v0 + dv),
    at(n.u1 - du, n.v0 + dv),
    at(n.u1 - du, n.v1 - dv),
    at(n.u0 + du, n.v1 - dv),
  ];
  const out: [number, number][] = [];
  for (let y = Math.max(p0[1], p1[1]); y <= Math.min(p2[1], p3[1]); y++)
    for (let x = Math.max(p0[0], p3[0]); x <= Math.min(p1[0], p2[0]); x++)
      out.push([x, y]);
  return out;
}

/** Mean linear light of each window, three channels each. */
export function meanLight(
  img: ImageLike,
  windows: [number, number][][],
): number[] {
  return windows.flatMap((w) => {
    const sum = [0, 0, 0];
    for (const [x, y] of w) {
      const o = (y * img.width + x) * 4;
      const v = img.dataF32
        ? [img.dataF32[o], img.dataF32[o + 1], img.dataF32[o + 2]]
        : encodedToLinearSrgb(img.data[o], img.data[o + 1], img.data[o + 2]);
      for (let c = 0; c < 3; c++) sum[c] += v[c] / w.length;
    }
    return sum;
  });
}
