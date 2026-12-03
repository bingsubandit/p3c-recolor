// Pixel sampling inside projected quads (WS3). Pixel (i, j) has its centre at (i + 0.5, j + 0.5).
import { srgbToLinear, type RGB } from '../../color';
import type { ImageLike, Pt } from '../measure';
import { QUALITY } from '../photoQuality';
import { median } from '../stats';

export interface QuadPixels {
  /** encoded values (0-255) of the pixels whose centre is inside the quad, 3 per pixel */
  rgb: number[];
  n: number;
}

/** Pixels whose centre lies inside the convex quad (either winding), clamped to the image. */
export function quadPixels(img: ImageLike, q: Pt[]): QuadPixels {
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
  const rgb: number[] = [];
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
      rgb.push(img.data[k], img.data[k + 1], img.data[k + 2]);
      n++;
    }
  return { rgb, n };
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
  for (let i = 0; i < px.n; i++)
    l.push(lum(px.rgb[3 * i], px.rgb[3 * i + 1], px.rgb[3 * i + 2]));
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
  for (let i = 0; i < n; i++) {
    const m = Math.max(px.rgb[3 * i], px.rgb[3 * i + 1], px.rgb[3 * i + 2]);
    if (m >= QUALITY.clipLevel) clip++;
    if (m <= QUALITY.crushLevel) crush++;
  }
  const { order, lum: l } = lumOrder(px);
  const q = (f: number) => l[order[Math.min(n - 1, Math.floor(f * (n - 1)))]];
  const med = q(0.5);
  const spread = (q(0.84) - q(0.16)) / 2 / Math.max(1e-6, med);
  let lin: RGB;
  if (stat === 'median') {
    lin = [0, 1, 2].map((c) =>
      decode(
        median(Array.from({ length: n }, (_, i) => px.rgb[3 * i + c])),
        raw,
      ),
    ) as RGB;
  } else {
    const a = Math.floor(n * 0.1);
    const b = Math.max(a + 1, Math.floor(n * 0.5));
    const sel = order.slice(a, b);
    lin = [0, 1, 2].map((c) =>
      decode(sel.reduce((s, i) => s + px.rgb[3 * i + c], 0) / sel.length, raw),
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
