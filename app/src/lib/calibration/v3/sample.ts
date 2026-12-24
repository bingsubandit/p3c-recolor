// Pixel sampling inside projected quads (WS3). Pixel (i, j) has its centre at (i + 0.5, j + 0.5).
import { linearToSrgb, srgbToLinear, type RGB } from '../../color';
import type { ImageLike, Pt } from '../measure';
import type { GlareStats } from './types';
import { QUALITY } from '../photoQuality';
import { median } from '../stats';

export interface QuadPixels {
  /**
   * 3 per pixel: encoded values (0-255) from the 8-bit data, or, when `linear` is set, linear-light floats
   * (0-1, unclamped) from `ImageLike.dataF32` (RAW-decoded, linear sRGB).
   */
  rgb: number[];
  n: number;
  /** `rgb` holds linear floats (the image's `linear` + `dataF32`); `enc` then has the sRGB-encoded 0-255 copy */
  linear?: boolean;
  /** linear input only: sRGB-encoded 0-255 values of `rgb`, used for ordering, clip and crush levels */
  enc?: number[];
  /** 2 per pixel: the pixel centre (x, y), only when asked for (`withPos`) */
  pos?: number[];
}

const toEnc = (v: number): number => linearToSrgb(v) * 255;

/** Pixels whose centre lies inside the convex quad (either winding), clamped to the image. */
export function quadPixels(
  img: ImageLike,
  q: Pt[],
  withPos = false,
): QuadPixels {
  const xs = q.map((p) => p.x),
    ys = q.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)));
  const x1 = Math.min(img.width - 1, Math.ceil(Math.max(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const y1 = Math.min(img.height - 1, Math.ceil(Math.max(...ys)));
  const area = q.reduce((s, p, i) => {
    const n = q[(i + 1) % q.length];
    return s + (p.x * n.y - n.x * p.y);
  }, 0);
  const sgn = area >= 0 ? 1 : -1;
  const f32 = img.linear ? img.dataF32 : undefined;
  const rgb: number[] = [];
  const pos: number[] = [];
  let n = 0;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5,
        py = y + 0.5;
      let inside = true;
      for (let i = 0; i < q.length && inside; i++) {
        const a = q[i],
          b = q[(i + 1) % q.length];
        if (sgn * ((b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x)) < 0)
          inside = false;
      }
      if (!inside) continue;
      const k = (y * img.width + x) * 4;
      const src = f32 ?? img.data;
      rgb.push(src[k], src[k + 1], src[k + 2]);
      if (withPos) pos.push(px, py);
      n++;
    }
  const extra = withPos ? { pos } : {};
  if (f32) return { rgb, n, linear: true, enc: rgb.map(toEnc), ...extra };
  return { rgb, n, ...extra };
}

const lum = (r: number, g: number, b: number): number =>
  0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Decode an encoded 0-255 value: sRGB, or already linear for RAW input. */
export const decode = (v: number, raw?: boolean): number =>
  raw ? v / 255 : srgbToLinear(v / 255);

export interface Stat {
  lin: RGB;
  n: number;
  clipFrac: number;
  crushFrac: number;
  /** robust relative spread of the luminance: half the 16-84 percentile range over the median */
  spread: number;
}

/** Order of the pixels by luminance (indices into the pixel list). */
function lumOrder(px: QuadPixels): { order: number[]; lum: number[] } {
  const l: number[] = [];
  const e = px.enc ?? px.rgb;
  for (let i = 0; i < px.n; i++)
    l.push(lum(e[3 * i], e[3 * i + 1], e[3 * i + 2]));
  const order = l.map((_, i) => i).sort((a, b) => l[a] - l[b]);
  return { order, lum: l };
}

/**
 * The statistic of a set of pixels. 'median': per-channel median (as samplePatch). 'p30': the mean of the
 * pixels in the 10th to 50th luminance percentile (m2.py's p30, which drops glare highlights and the deepest
 * shadow lines), averaged in the encoded space as m2.py does.
 */
export function statOf(
  px: QuadPixels,
  stat: 'median' | 'p30',
  raw?: boolean,
): Stat {
  const n = px.n;
  if (!n) return { lin: [0, 0, 0], n: 0, clipFrac: 0, crushFrac: 0, spread: 0 };
  let clip = 0,
    crush = 0;
  const e = px.enc ?? px.rgb;
  for (let i = 0; i < n; i++) {
    const m = Math.max(e[3 * i], e[3 * i + 1], e[3 * i + 2]);
    if (m >= QUALITY.clipLevel) clip++;
    if (m <= QUALITY.crushLevel) crush++;
  }
  const { order, lum: l } = lumOrder(px);
  const q = (f: number) => l[order[Math.min(n - 1, Math.floor(f * (n - 1)))]];
  const med = q(0.5);
  const spread = (q(0.84) - q(0.16)) / 2 / Math.max(1e-6, med);
  let lin: RGB;
  // linear float input: statistics are taken in the encoded copy, exactly as for 8-bit data, then decoded as
  // sRGB (the median of the linear values equals the decoded median of the encoded ones)
  const dec = (v: number) =>
    px.linear ? srgbToLinear(v / 255) : decode(v, raw);
  if (stat === 'median') {
    if (px.linear)
      lin = [0, 1, 2].map((c) =>
        median(Array.from({ length: n }, (_, i) => px.rgb[3 * i + c])),
      ) as RGB;
    else
      lin = [0, 1, 2].map((c) =>
        dec(median(Array.from({ length: n }, (_, i) => e[3 * i + c]))),
      ) as RGB;
  } else {
    const a = Math.floor(n * 0.1);
    const b = Math.max(a + 1, Math.floor(n * 0.5));
    const sel = order.slice(a, b);
    lin = [0, 1, 2].map((c) =>
      dec(sel.reduce((s, i) => s + e[3 * i + c], 0) / sel.length),
    ) as RGB;
  }
  return { lin, n, clipFrac: clip / n, crushFrac: crush / n, spread };
}

/** Luminance percentile (0-1) of the pixels, in the encoded space. */
export function lumPercentile(px: QuadPixels, f: number): number {
  if (!px.n) return NaN;
  const { order, lum: l } = lumOrder(px);
  return l[order[Math.min(px.n - 1, Math.floor(f * (px.n - 1)))]];
}

/** Mean encoded luminance of the 10th-50th percentile pixels (the p30 level). */
export function p30Level(px: QuadPixels): number {
  if (!px.n) return NaN;
  const { order, lum: l } = lumOrder(px);
  const a = Math.floor(px.n * 0.1);
  const b = Math.max(a + 1, Math.floor(px.n * 0.5));
  const sel = order.slice(a, b);
  return sel.reduce((s, i) => s + l[i], 0) / sel.length;
}

/** Linear value of one channel triple of pixel i (RAW: already linear; else decoded sRGB). */
function linPixel(px: QuadPixels, i: number, raw?: boolean): RGB {
  const e = px.rgb;
  if (px.linear) return [e[3 * i], e[3 * i + 1], e[3 * i + 2]];
  return [
    decode(e[3 * i], raw),
    decode(e[3 * i + 1], raw),
    decode(e[3 * i + 2], raw),
  ];
}

const mean3 = (v: RGB): number => (v[0] + v[1] + v[2]) / 3;

/** Normalised autocorrelation peak of a profile at lags 2..maxLag (0 when flat or too short). */
function autocorrPeak(p: number[], maxLag: number): number {
  const n = p.length;
  if (n < 10) return 0;
  const m = p.reduce((s, v) => s + v, 0) / n;
  const d = p.map((v) => v - m);
  const den = d.reduce((s, v) => s + v * v, 0);
  if (den <= 0) return 0;
  let best = 0;
  for (let lag = 2; lag <= Math.min(maxLag, n >> 1); lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += d[i] * d[i + lag];
    best = Math.max(best, (s / den) * (n / (n - lag)));
  }
  return best < 0.5 ? 0 : Math.min(1, best);
}

/**
 * Glare statistics of a window (needs `quadPixels(..., true)`): the upper tail p90/p30 and its excess, periodic
 * stripes across either axis of the quad (pixel-wide bins of the luminance profile, trend removed), and the
 * shift of the bright tail toward neutral chromaticity (a coloured window whose highlights are greyer than its
 * body reflects the light source, not the plastic).
 */
export function glareStats(px: QuadPixels, q: Pt[], raw?: boolean): GlareStats {
  const n = px.n;
  if (n < 12 || !px.pos) return { tail: 1, excess: 0, stripe: 0, chroma: 0 };
  const lin = Array.from({ length: n }, (_, i) => linPixel(px, i, raw));
  const l = lin.map(mean3);
  const order = l.map((_, i) => i).sort((a, b) => l[a] - l[b]);
  const at = (f: number) => l[order[Math.min(n - 1, Math.floor(f * (n - 1)))]];
  const p90 = at(0.9),
    p30 = at(0.3);
  const tail = p90 / Math.max(1e-6, p30);
  // pixel noise alone spreads p90 - p30 by 1.81 sigma; the lower half (p50 - p16 = sigma) has no glare in it
  const sdLow = Math.max(0, at(0.5) - at(0.16));
  const excess = Math.max(0, p90 - p30 - 1.81 * sdLow);
  // stripes: luminance profile along each edge direction of the quad
  let stripe = 0;
  const o = q[0];
  for (const e of [q[1], q[3]]) {
    const len = Math.hypot(e.x - o.x, e.y - o.y);
    if (len < 10) continue;
    {
      const ax = (e.x - o.x) / len,
        ay = (e.y - o.y) / len;
      const sum = new Map<number, [number, number]>();
      for (let i = 0; i < n; i++) {
        const c = Math.floor(
          (px.pos[2 * i] - o.x) * ax + (px.pos[2 * i + 1] - o.y) * ay,
        );
        const a = sum.get(c) ?? [0, 0];
        a[0] += l[i];
        a[1]++;
        sum.set(c, a);
      }
      const keys = [...sum.keys()].sort((a, b) => a - b);
      // keep the bins with a good pixel count (edges of the window have partial rows)
      const prof = keys
        .filter((k) => sum.get(k)![1] >= 3)
        .map((k) => sum.get(k)![0] / sum.get(k)![1]);
      if (prof.length < 10) continue;
      // remove a linear trend
      const m = prof.length;
      const mx = (m - 1) / 2,
        my = prof.reduce((s, v) => s + v, 0) / m;
      let sxy = 0,
        sxx = 0;
      prof.forEach((v, i) => {
        sxy += (i - mx) * (v - my);
        sxx += (i - mx) ** 2;
      });
      const b = sxx > 0 ? sxy / sxx : 0;
      const flat = prof.map((v, i) => v - (my + b * (i - mx)));
      const amp = Math.sqrt(flat.reduce((s, v) => s + v * v, 0) / m) / my;
      stripe = Math.max(stripe, Math.min(1, amp * 10) * autocorrPeak(flat, 14));
    }
  }
  // chromaticity of the bright tail against the body
  const chromaOf = (idx: number[]): RGB => {
    const s: RGB = [0, 0, 0];
    for (const i of idx) for (let c = 0; c < 3; c++) s[c] += lin[i][c];
    const t = s[0] + s[1] + s[2];
    return t > 0 ? [s[0] / t, s[1] / t, s[2] / t] : [1 / 3, 1 / 3, 1 / 3];
  };
  const dist = (c: RGB): number =>
    Math.hypot(c[0] - 1 / 3, c[1] - 1 / 3, c[2] - 1 / 3);
  const body = order.slice(Math.floor(n * 0.1), Math.floor(n * 0.5));
  const hi = order.slice(Math.floor(n * 0.85));
  const dBody = dist(chromaOf(body)),
    dHi = dist(chromaOf(hi));
  const chroma =
    dBody >= 0.04 ? Math.max(0, Math.min(1, (dBody - dHi) / dBody)) : 0;
  return { tail, excess, stripe, chroma };
}
